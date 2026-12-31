import { ccc } from "@ckb-ccc/core";
import { fundedRpcPoint, type FundedRpc } from "./funded-order-recovery.ts";
import { fundedTokenAmount, type FundedWallet, type OrderCell } from "./funded-orders.ts";
import { exchangePointKey, pendingExchangeSpends } from "./exchange-collectors.ts";
import { exchangeCodeDep, type ExchangeManifest } from "./exchange-manifest.ts";
import { isPinnedOmniLock } from "./isolated-omnilock.ts";
import { isPudgeOmniLock } from "./pudge-omnilock.ts";

const standardSecp = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";

export function exchangeWalletTerms(manifest: ExchangeManifest, owner: ccc.Script, joyWitnessBytes?: number) {
  const secp = { outPoint: manifest.wallets.secp.outPoint, depType: "depGroup" as const };
  if (owner.hashType === "type" && owner.codeHash === standardSecp && /^0x[0-9a-f]{40}$/.test(owner.args)) {
    return { deps: [secp], witnessBytes: 65 };
  }
  if ((manifest.chain === "ckb_testnet" ? isPudgeOmniLock(owner) : isPinnedOmniLock(owner)) &&
      owner.codeHash === manifest.wallets.omni.codeHash) {
    return { deps: [secp, exchangeCodeDep(manifest.wallets.omni)], witnessBytes: 85 };
  }
  if (owner.hashType === "type" && owner.codeHash === manifest.wallets.joy[0].codeHash && /^0x0001[0-9a-f]{40}$/.test(owner.args) &&
      joyWitnessBytes !== undefined && Number.isSafeInteger(joyWitnessBytes) && joyWitnessBytes >= 167 && joyWitnessBytes <= 32768) {
    return { deps: manifest.wallets.joy.map(exchangeCodeDep), witnessBytes: joyWitnessBytes };
  }
  throw Error("Select a supported CKB wallet. JoyID uses its main passkey and a reviewed witness size.");
}

export async function* discoverExchangeFunding(rpc: FundedRpc, input: {
  genesis: string; owner: ccc.Script; asset?: ccc.Script; blocked: ReadonlySet<string>;
}) {
  const { owner, asset, blocked } = input;
  const [genesis, tip, indexed, pending] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"),
    rpc("get_indexer_tip"), pendingExchangeSpends(rpc)]);
  if (genesis !== input.genesis || !tip?.hash || indexed?.block_hash !== tip.hash) throw Error("Wallet funding index is catching up");
  const query = { script: { code_hash: owner.codeHash, hash_type: owner.hashType, args: owner.args },
    script_type: "lock", script_search_mode: "exact", with_data: true };
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await rpc("get_cells", [query, "asc", "0x64", cursor ?? null]);
    if (!Array.isArray(page?.objects)) throw Error("Invalid wallet funding page");
    if (!page.objects.length) return;
    if (typeof page.last_cursor !== "string" || page.last_cursor === cursor) throw Error("Wallet funding cursor did not advance");
    cursor = page.last_cursor;
    const candidates: OrderCell[] = [];
    for (const item of page.objects) {
      const outPoint = { txHash: item.out_point.tx_hash as string, index: item.out_point.index as string };
      const key = exchangePointKey(outPoint);
      if (seen.has(key) || blocked.has(key) || pending.has(key)) continue;
      seen.add(key);
      const type = item.output.type;
      if (type && (!asset || type.code_hash !== asset.codeHash || type.hash_type !== asset.hashType || type.args !== asset.args)) continue;
      if (type ? !/^0x[0-9a-f]{32}$/.test(item.output_data) : item.output_data !== "0x") continue;
      const live = await rpc("get_live_cell", [fundedRpcPoint(outPoint), true, true]);
      if (live?.status !== "live" || !live.block_hash) continue;
      const { output, data } = live.cell;
      if (!owner.eq({ codeHash: output.lock.code_hash, hashType: output.lock.hash_type, args: output.lock.args }) ||
          output.type?.code_hash !== type?.code_hash || output.type?.hash_type !== type?.hash_type || output.type?.args !== type?.args) {
        throw Error("Wallet funding differs from the indexed cell");
      }
      if (type ? !/^0x[0-9a-f]{32}$/.test(data.content) : data.content !== "0x") continue;
      candidates.push({ outPoint, capacity: BigInt(output.capacity), data: data.content, lock: owner, type: type ? asset : undefined });
    }
    if (await rpc("get_block_hash", [tip.number]) !== tip.hash) throw Error("Chain reorganized during wallet funding discovery");
    for (const cell of candidates) yield cell;
  }
}

type Draft = { tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint };

/** Add real cells until the builder and signed-size fee both fit. */
export async function fundExchangeReview<T extends Draft>(wallet: AsyncIterable<OrderCell>, input: {
  owner: ccc.Script; deps: readonly ccc.CellDepLike[]; feeRate: bigint; witnessBytes: number; maxBytes: bigint;
  requiredTokens?: bigint; build: (funding: FundedWallet) => T | Promise<T>;
}) {
  const cells: OrderCell[] = [];
  let tokens = 0n;
  for await (const cell of wallet) {
    if (cell.type && tokens >= (input.requiredTokens ?? 0n)) continue;
    if (cell.type) tokens += fundedTokenAmount(cell);
    cells.push(cell);
    if (BigInt(cells.length) * 44n >= input.maxBytes) throw Error("Funding inputs exceed the CKB transaction size budget");
    if (tokens < (input.requiredTokens ?? 0n)) continue;
    try {
      let fee = 0n;
      for (;;) {
        const result = await input.build({ owner: input.owner, deps: input.deps, wallet: cells.slice(), fee });
        const tx = result.tx;
        const previous = tx.getWitnessArgs(result.walletIndex);
        tx.setWitnessArgsAt(result.walletIndex, { ...previous, lock: "0x" + "00".repeat(input.witnessBytes) });
        if (BigInt(tx.toBytes().length) > input.maxBytes) throw Error("Review exceeds the CKB transaction size budget");
        const next = tx.estimateFee(input.feeRate);
        if (fee >= next) return result;
        fee = next;
      }
    } catch (error) {
      if (!(error instanceof Error) || !/Insufficient (?:funding|wallet funding|wallet tokens)|Output capacity is outside|Output capacity does not fit/.test(error.message)) throw error;
    }
  }
  throw Error("Available wallet cells cannot fund this review including fees and required capacity");
}
