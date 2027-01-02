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

/** Start reading wallet cells while the rest of a review is being prepared. */
export function eagerFunding(wallet: AsyncGenerator<OrderCell>): AsyncGenerator<OrderCell> {
  const first = wallet.next();
  first.catch(() => {});
  return (async function* () {
    for (let item = await first; !item.done; item = await wallet.next()) yield item.value;
  })();
}

export const walletCannotFund = "Available wallet cells cannot fund this review including fees and required capacity";

export async function* discoverExchangeFunding(rpc: FundedRpc, input: {
  genesis: string; owner: ccc.Script; asset?: ccc.Script; blocked: ReadonlySet<string>; protectedCodes?:ExchangeManifest["codes"];
}) {
  const { owner, asset } = input;
  const blocked=new Set(input.blocked);
  for(const code of Object.values(input.protectedCodes??{}))blocked.add(exchangePointKey(code.outPoint));
  const [genesis, tip, indexed, pending] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"),
    rpc("get_indexer_tip"), pendingExchangeSpends(rpc)]);
  if (genesis !== input.genesis || !tip?.hash || !indexed?.block_hash ||
      (indexed.block_hash!==tip.hash && await rpc("get_block_hash",[indexed.block_number])!==indexed.block_hash)) {
    throw Error("Wallet funding index is catching up");
  }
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
    const lookup = (page.objects as {out_point:{tx_hash:string;index:string};
      output:{type?:{code_hash:string;hash_type:string;args:string}|null};output_data?:string}[]).flatMap(item=>{
      const outPoint = { txHash: item.out_point.tx_hash as string, index: item.out_point.index as string };
      const key = exchangePointKey(outPoint);
      if (seen.has(key) || blocked.has(key) || pending.has(key)) return [];
      seen.add(key);
      const type = item.output.type;
      if (type && (!asset || type.code_hash !== asset.codeHash || type.hash_type !== asset.hashType || type.args !== asset.args)) return [];
      if (type ? !/^0x[0-9a-f]{32}$/.test(item.output_data??"") : item.output_data !== "0x") return [];
      return [{outPoint,type}];
    });
    const check=async({outPoint,type}:typeof lookup[number]):Promise<OrderCell|undefined>=>{
      const live=await rpc("get_live_cell", [fundedRpcPoint(outPoint),true,true]);
      if (live?.status !== "live" || !live.block_hash) return;
      const { output, data } = live.cell;
      if (!owner.eq({ codeHash: output.lock.code_hash, hashType: output.lock.hash_type, args: output.lock.args }) ||
          output.type?.code_hash !== type?.code_hash || output.type?.hash_type !== type?.hash_type || output.type?.args !== type?.args) {
        throw Error("Wallet funding differs from the indexed cell");
      }
      if (type ? !/^0x[0-9a-f]{32}$/.test(data.content) : data.content !== "0x") return;
      return {outPoint,capacity:BigInt(output.capacity),data:data.content,lock:owner,type:type?asset:undefined};
    };
    for(let offset=0;offset<lookup.length;offset+=32){
      const cells=await Promise.all(lookup.slice(offset,offset+32).map(check));
      const canonical=await rpc("get_block_hash",[tip.number]);
      if(canonical!==tip.hash||(indexed.block_hash!==tip.hash&&
        await rpc("get_block_hash",[indexed.block_number])!==indexed.block_hash))throw Error("Chain reorganized during wallet funding discovery");
      for(const cell of cells)if(cell)yield cell;
    }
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
  throw Error(walletCannotFund);
}
