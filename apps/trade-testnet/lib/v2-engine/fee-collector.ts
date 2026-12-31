import { ccc } from "@ckb-ccc/core";
import { assembleFundedTransaction, fundedLE as le, fundedOccupiedCapacity as occupied, fundedPointBytes, readFundedLE, type FundedWallet,
  type OrderCell } from "./funded-orders.ts";
import { buildFixedMarketTrade } from "./fixed-market-transaction.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";

const noIndex = 0xffffffffn;
const zero = "00".repeat(32);
const bps = 10_000n;
type Draft = { tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint };
type Registration = { dep: ccc.CellDepLike; type: ccc.ScriptLike; beneficiary: string };
type Charge = { payer: number; grossBefore: bigint; grossAfter: bigint; platform?: OrderCell; community?: OrderCell; registration?: Registration };
type CollectorPolicy = { codeHash: string; platformOwner: string; rate: bigint; communityShare: bigint; owner: ccc.ScriptLike };

export function collectorLock(codeHash: string, beneficiary: string, tag: string) {
  if (!/^0x[0-9a-f]{64}$/.test(beneficiary) || !/^0x[0-9a-f]{64}$/.test(tag)) throw Error("Invalid collector identity");
  return ccc.Script.from({ codeHash, hashType: "data1", args: `0x01${beneficiary.slice(2)}${tag.slice(2)}` });
}

function readCollector(cell: OrderCell, codeHash: string) {
  const lock = ccc.Script.from(cell.lock);
  if (lock.codeHash !== codeHash || lock.hashType !== "data1" || !/^0x01[0-9a-f]{128}$/.test(lock.args) || cell.type || cell.data !== "0x" ||
      cell.capacity < occupied(lock)) throw Error("Invalid live collector");
  return `0x${lock.args.slice(4, 68)}`;
}

export async function discoverFeeCollectors(rpc: FundedRpc, scope: { genesis: string; codeHash: string; beneficiary: string; cursor?: string }) {
  const prefix = collectorLock(scope.codeHash, scope.beneficiary, `0x${zero}`).args.slice(0, 68);
  const [genesis, tip, indexed] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (genesis !== scope.genesis || !tip?.hash || indexed?.block_hash !== tip.hash) throw Error("Wrong collector network or stale indexer");
  const page = await rpc("get_cells", [{ script: { code_hash: scope.codeHash, hash_type: "data1", args: prefix },
    script_type: "lock", script_search_mode: "prefix", with_data: true }, "asc", "0x64", scope.cursor ?? null]);
  if (!Array.isArray(page?.objects)) throw Error("Collector indexer returned an invalid page");
  const cells = [];
  for (const { out_point } of page.objects) {
    const live = await rpc("get_live_cell", [out_point, true]);
    if (live.status !== "live") continue;
    const { output, data } = live.cell;
    const cell = { outPoint: { txHash: out_point.tx_hash, index: out_point.index }, capacity: BigInt(output.capacity),
      lock: ccc.Script.from({ codeHash: output.lock.code_hash, hashType: output.lock.hash_type, args: output.lock.args }),
      type: output.type ? ccc.Script.from({ codeHash: output.type.code_hash, hashType: output.type.hash_type, args: output.type.args }) : undefined,
      data: data.content };
    // Output-only publications are permissionless. Malformed cells do not qualify as shards.
    if (cell.type || cell.data !== "0x" || !/^0x01[0-9a-f]{128}$/.test(cell.lock.args)) continue;
    if (readCollector(cell, scope.codeHash) === scope.beneficiary) cells.push({ cell, capacityAboveFloor: cell.capacity - occupied(cell.lock) });
  }
  const [end, indexEnd] = await Promise.all([rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (end?.hash !== tip.hash || indexEnd?.block_hash !== tip.hash) throw Error("Chain advanced during collector discovery");
  return { cells, cursor: page.objects.length ? page.last_cursor as string : undefined, tip: tip.hash as string };
}

export function buildCollectorWithdrawal(input: FundedWallet & { codeHash: string; collectors: readonly OrderCell[] }) {
  const owner = ccc.Script.from(input.owner).hash();
  if (!input.collectors.length || input.collectors.some(cell => readCollector(cell, input.codeHash) !== owner)) {
    throw Error("Collector withdrawal requires its beneficiary");
  }
  const witness = ccc.WitnessArgs.from({ lock: `0x01${le(BigInt(input.collectors.length), 4)}` }).toHex();
  return assembleFundedTransaction(input, input.collectors, [], input.collectors.map(() => witness));
}

export function collectorFeeAmounts(before: bigint, after: bigint, rate: bigint, communityShare: bigint) {
  if (before < 0n || after <= before || rate < 0n || rate > bps || communityShare < 0n || communityShare > bps) throw Error("Invalid fee volume or rate");
  const prior = before * rate / bps, next = after * rate / bps;
  const community = next * communityShare / bps - prior * communityShare / bps;
  return { platform: next - prior - community, community };
}

/** Apply the audited fee profile's allocations before review or signing.
 * Candidate policy and script hashes are installed by the chain configuration. */
export function attachCollectorFees(draft: Draft, input: CollectorPolicy & { engine: "order" | "vault" | "launch"; charges: readonly Charge[] }) {
  const tx = draft.tx.clone();
  const owner = ccc.Script.from(input.owner);
  const changeIndex = tx.outputs.findLastIndex((output, index) => output.lock.eq(owner) && !output.type && tx.outputsData[index] === "0x");
  if (changeIndex < 0) throw Error("Fee review requires wallet change");
  const collectors = new Map<string, { cell: OrderCell; index: number; sum: bigint; rows: { key: number; value: string }[] }>();
  const seen = new Set<number>();
  const authorizations: ccc.Hex[] = [];
  let fees = 0n;
  let launchRoute: string | undefined;
  const allocate = (cell: OrderCell | undefined, expected: string, payer: number, role: number, amount: bigint) => {
    if (!amount) return noIndex;
    if (!cell || readCollector(cell, input.codeHash) !== expected) throw Error("An eligible recipient-funded collector is required");
    const key = fundedPointBytes(cell.outPoint);
    let record = collectors.get(key);
    if (!record) {
      record = { cell, index: draft.walletIndex + collectors.size, sum: 0n, rows: [] };
      collectors.set(key, record);
    }
    record.sum += amount;
    record.rows.push({ key: payer * 2 + role, value: le(BigInt(payer), 4) + le(BigInt(role), 1) + le(amount, 8) });
    fees += amount;
    return BigInt(record.index);
  };
  for (const charge of input.charges) {
    const { payer, grossBefore, grossAfter, platform, community, registration } = charge;
    if (!Number.isSafeInteger(payer) || payer < 0 || payer >= draft.walletIndex || seen.has(payer)) throw Error("Invalid fee payer index");
    seen.add(payer);
    const split = collectorFeeAmounts(grossBefore, grossAfter, input.rate, input.communityShare);
    const referred = registration && split.community > 0n;
    let third = zero;
    if (referred) {
      third = ccc.Script.from(registration.type).hash().slice(2);
      const dependency = ccc.CellDep.from(registration.dep);
      if (!tx.cellDeps.some(dep => dep.eq(dependency))) tx.cellDeps.push(dependency);
    }
    const platformIndex = allocate(platform, input.platformOwner, payer, 0, split.platform + (referred ? 0n : split.community));
    const communityIndex = referred ? allocate(community, registration.beneficiary, payer, 1, split.community) : noIndex;
    const route = le(platformIndex, 4) + le(communityIndex, 4) + third;
    authorizations.push(`0x42524631${le(BigInt(payer), 4)}${route}`);
    if (input.engine === "launch") {
      if (payer !== 0 || launchRoute) throw Error("Invalid launch fee payer");
      launchRoute = route;
    } else {
      const witness = tx.getWitnessArgs(payer);
      if (!witness?.lock) throw Error("Fee payer witness is missing");
      const at = input.engine === "order" ? witness.lock.length : 222;
      tx.setWitnessArgsAt(payer, { ...witness, lock: witness.lock.slice(0, at) + route + witness.lock.slice(at) });
    }
  }
  for (const { cell, index, sum, rows } of collectors.values()) {
    const beneficiary = readCollector(cell, input.codeHash);
    const at = tx.outputs.length;
    const next = collectorLock(input.codeHash, beneficiary, ccc.hashCkb(`0x${fundedPointBytes(cell.outPoint)}`));
    tx.outputs.push(ccc.CellOutput.from({ lock: next, capacity: cell.capacity + sum }));
    tx.outputsData.push("0x");
    const witness = ccc.WitnessArgs.from({ lock: `0x00${le(BigInt(at), 4)}${rows.sort((a, b) => a.key - b.key).map(row => row.value).join("")}` });
    tx.inputs.splice(index, 0, ccc.CellInput.from({ previousOutput: cell.outPoint, since: 0n }));
    tx.witnesses.splice(index, 0, witness.toHex());
  }
  tx.outputs[changeIndex].capacity -= fees;
  if (tx.outputs[changeIndex].capacity < occupied(owner)) throw Error("Insufficient wallet funding for exchange fees and change");
  if (launchRoute) tx.witnesses.push(`0x${le(BigInt(draft.walletIndex + collectors.size), 4)}${launchRoute}`);
  tx.witnesses.push(...authorizations);
  return { ...draft, tx, fees, inputs: [...draft.inputs.slice(0, draft.walletIndex), ...[...collectors.values()].map(entry => entry.cell),
    ...draft.inputs.slice(draft.walletIndex)], walletIndex: draft.walletIndex + collectors.size };
}

export function buildCollectorLaunchTrade(input: Parameters<typeof buildFixedMarketTrade>[0], policy: CollectorPolicy,
  route: Pick<Charge, "platform" | "community" | "registration">) {
  const [market, ...rest] = input.marketCells;
  const modulus = bps * bps;
  if (market.data.length !== 98 && market.data.length !== 106) throw Error("Unknown launch collector inventory layout");
  const prior = market.data.length === 106 ? readFundedLE(market.data.slice(98)) : 0n;
  if (prior >= modulus) throw Error("Invalid launch fee volume residue");
  const legacy = buildFixedMarketTrade({ ...input, marketCells: [{ ...market, data: market.data.slice(0, 98) }, ...rest] });
  const tx = ccc.Transaction.from(legacy.tx);
  tx.outputsData[0] += le((prior + legacy.gross) % modulus, 4);
  const draft = { tx, inputs: [...input.marketCells, ...input.wallet], walletIndex: input.marketCells.length, fee: input.fee };
  return { ...attachCollectorFees(draft, { ...policy, engine: "launch",
    charges: [{ ...route, payer: 0, grossBefore: prior, grossAfter: prior + legacy.gross }] }), gross: legacy.gross };
}
