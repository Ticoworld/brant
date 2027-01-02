import type { FundedRpc } from "./funded-order-recovery.ts";

type Header = { number: string; hash: string };
type IndexTip = { block_number: string; block_hash: string };
type Transport = (calls: { method: string; params: unknown[] }[]) => Promise<({ result: unknown } | { error: string })[]>;

/** Always settles. A request that stalls must not leave everyone who shares its answer waiting.
 * AbortSignal.timeout alone is not enough: a stalled response outlived it on live Pudge. */
export async function withDeadline<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(Error("Pudge is not responding. Try again in a moment.")); controller.abort(); }, ms);
  });
  try { return await Promise.race([work(controller.signal), late]); }
  finally { clearTimeout(timer); }
}

/** Combine read calls issued in the same turn into one JSON-RPC request.
 * A batch is answered by one node, which also keeps its tip and index views consistent. */
export function batchedRpc(transport: Transport, limit = 32): FundedRpc {
  let queue: { method: string; params: unknown[]; resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  const flush = async (calls: typeof queue) => {
    try {
      const replies = await transport(calls.map(({ method, params }) => ({ method, params })));
      if (replies.length !== calls.length) throw Error("The CKB node returned an incomplete batch");
      for (const [position, reply] of replies.entries()) {
        if ("error" in reply) calls[position].reject(Error(`${calls[position].method}: ${reply.error}`));
        else calls[position].resolve(reply.result);
      }
    } catch (error) {
      for (const call of calls) call.reject(error);
    }
  };
  return (method, params = []) => new Promise((resolve, reject) => {
    const call = { method, params, resolve, reject };
    if (method === "send_transaction" || method === "estimate_cycles") return void flush([call]);
    queue.push(call);
    if (queue.length > 1) return;
    setTimeout(() => {
      const ready = queue;
      queue = [];
      for (let at = 0; at < ready.length; at += limit) void flush(ready.slice(at, at + limit));
    }, 0);
  });
}

class Recent<T> {
  #entries = new Map<string, T>();
  #limit: number;
  constructor(limit: number) { this.#limit = limit; }
  get(key: string) {
    const value = this.#entries.get(key);
    if (value !== undefined) { this.#entries.delete(key); this.#entries.set(key, value); }
    return value;
  }
  set(key: string, value: T) {
    this.#entries.set(key, value);
    while (this.#entries.size > this.#limit) this.#entries.delete(this.#entries.keys().next().value!);
  }
  drop(key: string, value: T) { if (this.#entries.get(key) === value) this.#entries.delete(key); }
}

/** Reuse chain reads for exactly as long as the chain proves them current.
 *
 * - Blocks and headers requested by hash never change.
 * - Canonical hashes and committed transactions stay valid while the last
 *   observed tip is still canonical. Each refresh asks the node for the hash at
 *   that height, and a different answer discards everything learned from it.
 * - Live cells and index pages are reused only within one tip.
 * - Transaction-pool reads, cycle estimates and submissions always reach the node. */
export function cachedChainReader(node: FundedRpc, options: { tipAgeMs?: number; now?: () => number; pollMs?: number } = {}): FundedRpc {
  const tipAge = options.tipAgeMs ?? 1_500, now = options.now ?? Date.now;
  const byHash = new Recent<Promise<unknown>>(1_024);
  let canonical = new Recent<Promise<unknown>>(8_192), current = new Recent<Promise<unknown>>(4_096);
  let heights = new Map<bigint, string>();
  let view: { tip: Header; index: IndexTip; at: number } | undefined;
  let syncing: Promise<NonNullable<typeof view>> | undefined;
  const brief = new Map<string, { until: number; value: Promise<unknown> }>();

  async function refresh() {
    const before = view;
    const [tip, index, anchor] = await Promise.all([node("get_tip_header"), node("get_indexer_tip"),
      before ? node("get_block_hash", [before.tip.number]) : undefined]) as [Header, IndexTip, string | undefined];
    if (!tip?.hash || !tip.number || !index?.block_hash) throw Error("The CKB node tip is unavailable");
    const height = BigInt(tip.number);
    if (before) {
      const known = BigInt(before.tip.number);
      if (tip.hash !== before.tip.hash) {
        // A balanced endpoint can answer from a node a block behind the last one.
        if (height <= known && heights.get(height) === tip.hash) {
          current = new Recent(4_096);
          return view = { ...before, at: now() };
        }
        // Advance with the indexer, so a fresh block does not interrupt a read.
        if (anchor === before.tip.hash && index.block_hash === before.tip.hash && height - known <= 2n) {
          return view = { ...before, index, at: now() };
        }
        if (height <= known || anchor !== before.tip.hash) {
          canonical = new Recent(8_192);
          heights = new Map();
        }
      }
      if (tip.hash !== before.tip.hash || index.block_hash !== before.index.block_hash) current = new Recent(4_096);
    }
    heights.set(height, tip.hash);
    if (heights.size > 256) heights.delete(heights.keys().next().value!);
    return view = { tip, index, at: now() };
  }
  // While people are using the app, follow the tip in the background so that
  // their requests do not each wait for it. Polling stops after 30 idle seconds.
  let lastUse = 0, timer: ReturnType<typeof setTimeout> | undefined;
  function follow() {
    if (!options.pollMs || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (now() - lastUse > 30_000) return;
      syncing ??= refresh().finally(() => { syncing = undefined; });
      void syncing.catch(() => {}).then(follow);
    }, options.pollMs);
    timer.unref?.();
  }
  async function sync() {
    lastUse = now();
    follow();
    if (view && now() - view.at < tipAge) return view;
    syncing ??= refresh().finally(() => { syncing = undefined; });
    return syncing;
  }
  function remember(store: Recent<Promise<unknown>>, method: string, params: unknown[], keep: (value: any) => boolean) {
    const key = method + JSON.stringify(params);
    const saved = store.get(key);
    if (saved) return saved;
    const value = node(method, params);
    store.set(key, value);
    value.then(result => { if (!keep(result)) store.drop(key, value); }, () => store.drop(key, value));
    return value;
  }
  function shortly(method: string, params: unknown[], age: number) {
    const key = method + JSON.stringify(params), saved = brief.get(key);
    if (saved && saved.until > now()) return saved.value;
    const value = node(method, params);
    brief.set(key, { until: now() + age, value });
    value.catch(() => brief.delete(key));
    return value;
  }

  return async (method, params = []) => {
    switch (method) {
      case "get_block":
      case "get_header":
        return remember(byHash, method, params, Boolean);
      case "get_consensus":
        return shortly(method, params, 600_000);
      case "tx_pool_info":
        return shortly(method, params, 3_000);
      case "get_raw_tx_pool":
        return shortly(method, params, 1_000);
      case "get_tip_header":
        return params.length ? node(method, params) : (await sync()).tip;
      case "get_indexer_tip":
        return (await sync()).index;
    }
    if (method === "get_block_hash" || method === "get_block_by_number") {
      const { tip } = await sync();
      const height = BigInt(params[0] as string);
      if (height > BigInt(tip.number)) return node(method, params);
      if (method === "get_block_hash" && height === BigInt(tip.number)) return tip.hash;
      return remember(canonical, method, params, Boolean);
    }
    if (method === "get_transaction") {
      const { tip } = await sync();
      return remember(canonical, method, params, result => result?.tx_status?.status === "committed" &&
        BigInt(result.tx_status.block_number ?? "0xffffffffffffffff") <= BigInt(tip.number));
    }
    if ((method === "get_live_cell" && params[2] !== true) || method === "get_cells" || method === "get_transactions") {
      const { tip, index } = await sync();
      if (method !== "get_live_cell" && index.block_hash !== tip.hash) return node(method, params);
      return remember(current, method, params, Boolean);
    }
    return node(method, params);
  };
}
