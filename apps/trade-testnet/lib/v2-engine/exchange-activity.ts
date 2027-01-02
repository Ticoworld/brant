import { ccc } from "@ckb-ccc/core";
import { exchangePointKey } from "./exchange-collectors.ts";
import type { ExchangeManifest } from "./exchange-manifest.ts";
import { decodeFixedCustodyLeaf } from "./fixed-custody.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";

type Script = { code_hash: string; hash_type: ccc.HashType; args: string };
type Output = { capacity: string; lock: Script; type?: Script | null };
type Tx = { hash: string; cell_deps: { out_point: { tx_hash: string; index: string } }[];
  inputs: { previous_output: { tx_hash: string; index: string } }[]; outputs: Output[]; outputs_data: string[]; witnesses: string[] };
export type ChainActivity = { txHash: string; settledAt: number;
  detail?: { action: "post" | "exit" | "withdraw" | "claim"; market?: string; quantity?: string; released?: string } };

const typeHash = (type?: Script | null) => type ? ccc.Script.from({ codeHash: type.code_hash, hashType: type.hash_type, args: type.args }).hash() : undefined;
/** What a wallet did in one committed transaction never changes, so each is read once. */
const known = new Map<string, Promise<ChainActivity | undefined>>();

async function read(rpc: FundedRpc, manifest: ExchangeManifest, owner: string, hash: string): Promise<ChainActivity | undefined> {
  const reply = await rpc("get_transaction", [hash]), tx = reply?.transaction as Tx | undefined, status = reply?.tx_status;
  if (!tx || status?.status !== "committed") throw Error("The transaction is not committed");
  const { codes } = manifest, deps = new Set(tx.cell_deps.map(({ out_point: point }) => exchangePointKey({ txHash: point.tx_hash, index: point.index })));
  if (!Object.values(codes).some(pin => deps.has(exchangePointKey(pin.outPoint)))) return;
  const settledAt = Number(BigInt((await rpc("get_header", [status.block_hash])).timestamp));
  const spent = await Promise.all(tx.inputs.map(async ({ previous_output: point }) => {
    const origin = (await rpc("get_transaction", [point.tx_hash]))?.transaction as Tx | undefined, at = Number(BigInt(point.index));
    if (!origin?.outputs[at]) throw Error("A spent cell is unavailable");
    return origin.outputs[at];
  }));
  const sum = (cells: Output[]) => cells.reduce((total, cell) => total + BigInt(cell.capacity), 0n).toString();
  const custody = tx.witnesses[tx.inputs.length];
  if (custody?.startsWith("0x4232534d") && `0x${custody.slice(26, 90)}` === owner && custody.slice(12, 14) === "05") {
    const leaf = (at: number) => decodeFixedCustodyLeaf(ccc.bytesFrom(`0x${custody.slice(at, at + 64)}`)).balance;
    const held = spent.find(cell => cell.lock.code_hash === codes.collectorCustody.codeHash || cell.lock.code_hash === codes.launchCustody.codeHash);
    return { txHash: hash, settledAt, detail: { action: "withdraw", market: typeHash(held?.type), quantity: (leaf(90) - leaf(154)).toString() } };
  }
  const books = [codes.standalone, codes.standaloneFee, codes.vault, codes.vaultFee].map(pin => pin.codeHash);
  const closed = spent.flatMap((cell, at) => {
    if (!books.includes(cell.lock.code_hash)) return [];
    try {
      const lock = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(tx.witnesses[at])).lock;
      // An unfilled buy order holds no tokens, but its opening names the token it wanted.
      return lock?.startsWith("0x01") ? [{ cell, market: typeHash(cell.type) ?? (lock.length > 144 ? `0x${lock.slice(80, 144)}` : undefined) }] : [];
    } catch { return []; }
  });
  if (closed.length) {
    const market = closed.map(row => row.market).find(Boolean);
    return { txHash: hash, settledAt, detail: tx.outputs.some(cell => books.includes(cell.lock.code_hash)) ?
      { action: "post", market } : { action: "exit", market, released: sum(closed.map(row => row.cell)) } };
  }
  const rewards = spent.filter(cell => cell.lock.code_hash === codes.collector.codeHash || cell.type?.code_hash === codes.community.codeHash);
  // A trade also passes through a collector, and pays it back. Only a collection removes it.
  if (rewards.length && !tx.outputs.some(cell => cell.lock.code_hash === codes.collector.codeHash)) {
    return { txHash: hash, settledAt, detail: { action: "claim", released: sum(rewards) } };
  }
  return { txHash: hash, settledAt };
}

/** Everything a wallet signed on the exchange contracts, read from CKB rather than from Brant's own records.
 * A recovery sent straight to a node appears here like any other transaction. */
export async function chainActivity(rpc: FundedRpc, manifest: ExchangeManifest, owner: ccc.Script, pages = 3) {
  const hashes: string[] = [], hash = owner.hash();
  for (let cursor: string | undefined, page = 0; page < pages; page++) {
    const found = await rpc("get_transactions", [{ script: { code_hash: owner.codeHash, hash_type: owner.hashType, args: owner.args },
      script_type: "lock", script_search_mode: "exact", group_by_transaction: true }, "desc", "0x64", cursor ?? null]);
    if (!Array.isArray(found?.objects)) throw Error("The CKB index returned an invalid page");
    for (const row of found.objects) if (row.cells?.some(([side]: string[]) => side === "input")) hashes.push(row.tx_hash);
    if (found.objects.length < 100 || !found.last_cursor || found.last_cursor === cursor) break;
    cursor = found.last_cursor;
  }
  const rows = await Promise.all(hashes.map(tx => {
    const key = hash + tx;
    let value = known.get(key);
    if (!value) {
      value = read(rpc, manifest, hash, tx);
      known.set(key, value);
      value.catch(() => known.delete(key));
      while (known.size > 4_096) known.delete(known.keys().next().value!);
    }
    return value;
  }));
  return rows.filter(row => row !== undefined);
}
