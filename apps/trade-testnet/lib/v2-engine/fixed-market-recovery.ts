import { ccc } from "@ckb-ccc/core";
import { decodeFixedMarketState } from "./fixed-market-fees.ts";
import { decodeFixedCustodyLeaf, decodeFixedCustodyState } from "./fixed-custody.ts";
import { readFixedMarketLE } from "./fixed-curve.ts";
import { recoverMarketHistory, type Point, type Tx } from "./lineage.ts";

type Rpc = Parameters<typeof recoverMarketHistory>[0];
type Scope = {
  genesis: string;
  initialization: string;
  marketCode: string;
  custodyCode: string;
  initializerCode: string;
  tokenCode: string;
  collectorFees?: boolean;
};

function custodyOutput(tx: Tx, point: Point) {
  const index = Number(BigInt(point.index));
  const { capacity, lock, type } = tx.outputs[index];
  const script = (value: NonNullable<typeof type>) =>
    ccc.Script.from({ codeHash: value.code_hash, hashType: value.hash_type as ccc.HashType, args: value.args });
  return {
    outPoint: { txHash: point.tx_hash, index: point.index },
    capacity: BigInt(capacity), lock: script(lock), type: type ? script(type) : undefined, data: tx.outputs_data[index],
  };
}

function liveCells(history: Awaited<ReturnType<typeof recoverMarketHistory>>) {
  const latest = history.lineage.at(-1)!.transaction;
  return [custodyOutput(latest, history.pair[0]), custodyOutput(latest, history.pair[1])] as const;
}

function proofLeafUpdate(transaction: Tx) {
  const witness = ccc.bytesFrom(transaction.witnesses[transaction.inputs.length] ?? "0x");
  if (witness.length < 109 || ccc.hexFrom(witness.slice(0, 4)) !== "0x4232534d" ||
      witness[4] !== 1 || witness[6] !== 1 || witness[7] !== 0 ||
      new DataView(witness.buffer, witness.byteOffset).getUint32(8, true) !== witness.length - 108) {
    throw Error("Canonical Phase 2 custody witness is unavailable or uses another format");
  }
  return { operation: witness[5], owner: ccc.hexFrom(witness.slice(12, 44)),
    old: witness.slice(44, 76), next: witness.slice(76, 108) };
}

function requireTypeId(script: ccc.Script | undefined) {
  if (!script || script.hashType !== "type" || script.codeHash !== "0x" + "00".repeat(25) + "545950455f4944") {
    throw Error("Market marker is not a CKB Type ID");
  }
  return script.hash();
}

/** Replays actual canonical custody receipts using only CKB RPC and pinned
 * candidate identities. The full node validates all committed script groups.
 * The proof tool must reconstruct the returned live root before signing. */
export async function recoverFixedMarket(rpc: Rpc, scope: Scope) {
  const initial = (index: string) => ({ tx_hash: scope.initialization, index });
  // Both lineages can reference the same block bodies. Preserve independent
  // live and canonical tip checks in each lookup.
  const blocks=new Map<string,Promise<unknown>>();
  const replay:Rpc=(method,params=[])=>{
    if(method!=="get_block")return rpc(method,params);
    const key=JSON.stringify(params);
    const cached=blocks.get(key);
    if(cached)return cached;
    const result=rpc(method,params);
    blocks.set(key,result);
    return result;
  };
  const [genesis, market, custody] = await Promise.all([
    rpc("get_block_hash", ["0x0"]),
    recoverMarketHistory(replay, [initial("0x0"), initial("0x1")]),
    recoverMarketHistory(replay, [initial("0x2"), initial("0x3")]),
  ]);
  if (genesis !== scope.genesis) throw Error("Wrong market genesis");
  const launch = custody.lineage[0].transaction;
  const marketCell = custodyOutput(launch, initial("0x0"));
  const custodyCell = custodyOutput(launch, initial("0x2"));
  const [marketAsset, marketMarker] = liveCells(market);
  const custodyCells = liveCells(custody);
  const marketTypeId = requireTypeId(marketMarker.type);
  const custodyTypeId = requireTypeId(custodyCells[1].type);
  const marketArgs = ccc.bytesFrom(marketCell.lock.args);
  const token = marketCell.type;
  if (marketCell.lock.codeHash !== scope.marketCode || marketCell.lock.hashType !== "data1" ||
      custodyCell.lock.codeHash !== scope.custodyCode || custodyCell.lock.hashType !== "data1" ||
      !token || token.codeHash !== scope.tokenCode || token.hashType !== "data1" ||
      !custodyCell.type?.eq(token) ||
      ccc.hexFrom(marketArgs.slice(41, 73)) !== marketTypeId) throw Error("Unexpected Phase 2 contract lineage");
  const anchor = launch.inputs[0].previous_output;
  const issuer = ccc.Script.from({ codeHash: scope.initializerCode, hashType: "data1", args: ccc.hexFrom(
    ccc.bytesConcat(anchor.tx_hash, ccc.numLeToBytes(BigInt(anchor.index), 4), marketCell.lock.hash()),
  ) });
  if (token.args !== issuer.hash()) throw Error("Unexpected Phase 2 issuer identity");
  const domain = { market_script_hash: marketCell.lock.hash(), xudt_type_script_hash: token.hash(),
    genesis_hash: scope.genesis, custody_marker_type_hash: custodyTypeId };
  if (custodyCell.lock.args !== ccc.hexFrom(ccc.bytesConcat(...Object.values(domain)))) throw Error("Custody domain changed");

  const saved = new Map<string, Uint8Array>();
  let previousTotal = 0n;
  let liveRoot = "";
  for (const [index, entry] of custody.lineage.entries()) {
    const { transaction } = entry;
    const outputIndex = transaction.outputs.findIndex(output => output.lock.code_hash === scope.custodyCode &&
      output.lock.hash_type === "data1" && output.lock.args === custodyCell.lock.args &&
      output.type?.code_hash === token.codeHash && output.type.hash_type === "data1" && output.type.args === token.args);
    if (outputIndex < 0) throw Error("Canonical custody output missing");
    const state = decodeFixedCustodyState(ccc.bytesFrom(transaction.outputs_data[outputIndex]));
    liveRoot = ccc.hexFrom(state.root);
    if (!index && !state.amount) {
      if (state.root.some(byte => byte !== 0)) throw Error("Empty custody root is not canonical");
      continue;
    }
    const { operation, owner, old, next } = proofLeafUpdate(transaction);
    const oldLeaf = decodeFixedCustodyLeaf(old);
    const nextLeaf = decodeFixedCustodyLeaf(next);
    const expected = saved.get(owner) ?? new Uint8Array(32);
    if (ccc.hexFrom(expected) !== ccc.hexFrom(old) || nextLeaf.status === 0 ||
        nextLeaf.revision !== (index ? oldLeaf.revision + 1n : 0n) ||
        (index ? ![1, 4, 5].includes(operation) : operation !== 0) ||
        previousTotal - oldLeaf.balance + nextLeaf.balance !== state.amount) {
      throw Error("Custody receipts do not reconcile");
    }
    saved.set(owner, next);
    previousTotal = state.amount;
  }

  if (scope.collectorFees && (marketArgs.length !== 73 ||
      (marketAsset.data.length !== 98 && marketAsset.data.length !== 106) ||
      (market.lineage.length > 1 && marketAsset.data.length !== 106) ||
      (marketAsset.data.length === 106 && readFixedMarketLE(ccc.bytesFrom(marketAsset.data), 48, 4) >= 100_000_000n))) {
    throw Error("Invalid recovered launch collector state");
  }
  const state = decodeFixedMarketState(marketAsset.lock.args, scope.collectorFees ? marketAsset.data.slice(0, 98) : marketAsset.data);
  if (ccc.hexFrom(state.custodyMarker) !== custodyTypeId || previousTotal > state.terms.supply - state.inventory ||
      marketAsset.capacity !== state.terms.capacityFloor + state.reserve + state.accrued) throw Error("Market reserve and custody do not reconcile");
  const positions = [...saved].map(([owner_lock_hash, value]) => {
    const leaf = decodeFixedCustodyLeaf(value);
    return { owner_lock_hash, balance: leaf.balance.toString(), revision: leaf.revision.toString(), active: leaf.status === 1 };
  });
  let volume = 0n, previousReserve = 0n, previousInventory = state.terms.supply;
  const executions: { side: "buy" | "sell"; timestampMs: string; gross: bigint; amount: bigint; txHash:string }[] = [];
  for (const entry of market.lineage) {
    const i = entry.transaction.outputs.findIndex(output => output.lock.code_hash === marketAsset.lock.codeHash &&
      output.lock.hash_type === marketAsset.lock.hashType && output.lock.args === marketAsset.lock.args &&
      output.type?.code_hash === token.codeHash && output.type.hash_type === token.hashType && output.type.args === token.args);
    if (i < 0) throw Error("Canonical curve output is missing");
    const data = entry.transaction.outputs_data[i];
    const row = decodeFixedMarketState(marketAsset.lock.args, scope.collectorFees ? data.slice(0, 98) : data);
    const gross = row.reserve > previousReserve ? row.reserve - previousReserve : previousReserve - row.reserve;
    const amount = row.inventory > previousInventory ? row.inventory - previousInventory : previousInventory - row.inventory;
    if (gross && amount) {
      volume += gross;
      executions.push({ side: row.reserve > previousReserve ? "buy" : "sell", timestampMs: entry.timestampMs, gross, amount,txHash:entry.transaction.hash });
    }
    previousInventory = row.inventory;
    previousReserve = row.reserve;
  }
  return { marketCells: [marketAsset, marketMarker, ...custodyCells] as const,
    custodyCells, domain, positions, custodyRoot: liveRoot, reserve: state.reserve, inventory: state.inventory, fees: state.fees,
    terms: state.terms, volume, executions };
}
