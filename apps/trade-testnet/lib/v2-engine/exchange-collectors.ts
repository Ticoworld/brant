import { ccc } from "@ckb-ccc/core";
import { collectorFeeAmounts, discoverFeeCollectors } from "./fee-collector.ts";
import { fundedRpcPoint, type FundedRpc } from "./funded-order-recovery.ts";
import type { OrderCell } from "./funded-orders.ts";
import type { ExchangeManifest } from "./exchange-manifest.ts";

export type ExchangePoint = OrderCell["outPoint"];
export const exchangePointKey = (point: ExchangePoint) => `${point.txHash}:${BigInt(point.index)}`;

function script(raw: { code_hash: string; hash_type: ccc.ScriptLike["hashType"]; args: string }) {
  return ccc.Script.from({ codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args });
}

async function available(rpc: FundedRpc, point: ExchangePoint) {
  return (await rpc("get_live_cell", [fundedRpcPoint(point), false, true]))?.status === "live";
}

// A transaction hash commits to its inputs, so they can be read once.
const poolInputs = new Map<string, string[]>();
function rememberInputs(hash: string, points: string[]) {
  poolInputs.set(hash, points);
  while (poolInputs.size > 8_192) poolInputs.delete(poolInputs.keys().next().value!);
  return points;
}

export async function pendingExchangeSpends(rpc: FundedRpc) {
  const pool = await rpc("get_raw_tx_pool", [false]);
  if (!Array.isArray(pool?.pending) || !Array.isArray(pool?.proposed)) throw Error("CKB transaction pool is unavailable");
  const hashes = [...new Set<string>([...pool.pending, ...pool.proposed])];
  const spent = new Set<string>();
  for (const hash of hashes) for (const key of poolInputs.get(hash) ?? []) spent.add(key);
  const unread = hashes.filter(hash => !poolInputs.has(hash));
  for (let offset = 0; offset < unread.length; offset += 96) {
    await Promise.all(unread.slice(offset, offset + 96).map(async hash => {
      const inputs = (await rpc("get_transaction", [hash, "0x2"]))?.transaction?.inputs as { previous_output: { tx_hash: string; index: string } }[] | undefined;
      // A transaction that just left the pool has no body here. Read it again next time.
      if (!inputs) return;
      for (const key of rememberInputs(hash, inputs.map(({ previous_output: point }) =>
        exchangePointKey({ txHash: point.tx_hash, index: point.index })))) spent.add(key);
    }));
  }
  return spent;
}

async function registrationAt(rpc: FundedRpc, point: ExchangePoint, codeHash: string) {
  const live = await rpc("get_live_cell", [fundedRpcPoint(point), true, true]);
  const output = live?.cell?.output;
  if (live?.status !== "live" || !live.block_hash || !output?.type) return;
  const type = script(output.type);
  const owner = script(output.lock).hash();
  const beneficiary: unknown = live.cell.data.content;
  if (type.hashType !== "data1" || type.codeHash !== codeHash || !/^0x[0-9a-f]{128}$/.test(type.args) ||
      !type.args.startsWith(owner) || typeof beneficiary !== "string" || !/^0x[0-9a-f]{64}$/.test(beneficiary)) return;
  return { dep: { outPoint: point, depType: "code" as const }, type, beneficiary };
}

/** Community records an owner still holds. Each one keeps a deposit until the owner closes it. */
export async function discoverCommunityRecords(rpc: FundedRpc, codeHash: string, owner: ccc.Script) {
  const ownerHash = owner.hash(), cells: OrderCell[] = [];
  let cursor: string | undefined;
  do {
    const page = await rpc("get_cells", [{ script: { code_hash: owner.codeHash, hash_type: owner.hashType, args: owner.args },
      script_type: "lock", script_search_mode: "exact", with_data: true,
      filter: { script: { code_hash: codeHash, hash_type: "data1", args: ownerHash } } }, "asc", "0x64", cursor ?? null]);
    if (!Array.isArray(page?.objects)) throw Error("Community record index returned an invalid page");
    for (const { out_point } of page.objects) {
      const live = await rpc("get_live_cell", [out_point, true]);
      const output = live?.cell?.output;
      if (live?.status !== "live" || !output?.type) continue;
      const lock = script(output.lock), type = script(output.type);
      if (!owner.eq(lock) || type.codeHash !== codeHash || type.hashType !== "data1" ||
          type.args.length !== 130 || !type.args.startsWith(ownerHash)) continue;
      cells.push({ outPoint: { txHash: out_point.tx_hash, index: out_point.index }, capacity: BigInt(output.capacity),
        lock, type, data: live.cell.data.content });
    }
    if (page.objects.length && page.last_cursor === cursor) throw Error("Community record cursor did not advance");
    cursor = page.objects.length ? page.last_cursor : undefined;
  } while (cursor);
  return cells;
}

export async function selectExchangeCollectors(rpc: FundedRpc, manifest: ExchangeManifest, input: {
  referral?: ExchangePoint;
  blocked?: ReadonlySet<string>;
  /** Collectors held by other unsigned reviews. Used only when no free collector remains. */
  avoid?: ReadonlySet<string>;
  charges: readonly { payer: number; grossBefore: bigint; grossAfter: bigint }[];
}) {
  const { platform, rateBps, communityBps } = manifest.feePolicy;
  const rate = BigInt(rateBps), communityShare = BigInt(communityBps);
  const scope = { genesis: manifest.genesis, codeHash: manifest.codes.collector.codeHash };
  const owed = input.charges.map(charge => collectorFeeAmounts(charge.grossBefore, charge.grossAfter, rate, communityShare));
  const total = owed.reduce((sum, amount) => sum + amount.platform + amount.community, 0n);
  const eligibleShare = owed.reduce((sum, amount) => sum + amount.community, 0n);
  const pending = total ? await pendingExchangeSpends(rpc) : new Set<string>();
  const find = async (beneficiary: string, excluding?: ExchangePoint) => {
    let cursor: string | undefined, held: OrderCell | undefined;
    do {
      const page = await discoverFeeCollectors(rpc, { ...scope, beneficiary, cursor });
      for (const { cell } of page.cells) {
        const key = exchangePointKey(cell.outPoint);
        if (input.blocked?.has(key) || pending.has(key) || (excluding && key === exchangePointKey(excluding))) continue;
        if (held && input.avoid?.has(key)) continue;
        if (!await available(rpc, cell.outPoint)) continue;
        if (!input.avoid?.has(key)) return cell;
        held = cell;
      }
      if (cursor && page.cursor === cursor) throw Error("Collector index cursor did not advance");
      cursor = page.cursor;
    } while (cursor);
    return held;
  };
  const platformCell = total ? await find(platform) : undefined;
  if (total && !platformCell) throw Error("All platform fee collectors are busy or unavailable. Refresh the trade.");
  const registration = input.referral && eligibleShare && !pending.has(exchangePointKey(input.referral)) ?
    await registrationAt(rpc, input.referral, manifest.codes.community.codeHash) : undefined;
  const community = registration ? await find(registration.beneficiary, platformCell?.outPoint) : undefined;
  const communityFee = community ? eligibleShare : 0n;
  const disclosure = !input.referral ? "No community referral selected." :
    !eligibleShare ? "This fill does not accrue a community share." :
    !registration ? "The community registration is unavailable. The platform receives the trade fee." :
    !community ? "The community collectors are busy or unavailable. The platform receives the trade fee." :
    "This trade credits the community collector shown in the review.";
  return {
    charges: input.charges.map(charge => ({ ...charge, platform: platformCell, community, registration: community ? registration : undefined })),
    shards: [platformCell, community].flatMap(cell => cell ? [cell.outPoint] : []),
    fees: { total, platform: total - communityFee, community: communityFee },
    attribution: community && registration ? { registration: registration.dep.outPoint, beneficiary: registration.beneficiary } : undefined,
    disclosure,
  };
}
