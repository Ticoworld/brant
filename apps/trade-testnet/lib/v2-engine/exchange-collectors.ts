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

export async function pendingExchangeSpends(rpc: FundedRpc) {
  const pool = await rpc("get_raw_tx_pool", [false]);
  if (!Array.isArray(pool?.pending) || !Array.isArray(pool?.proposed)) throw Error("CKB transaction pool is unavailable");
  const hashes = [...new Set<string>([...pool.pending, ...pool.proposed])];
  const spent = new Set<string>();
  for (let offset = 0; offset < hashes.length; offset += 24) {
    const transactions = await Promise.all(hashes.slice(offset, offset + 24).map(hash => rpc("get_transaction", [hash, "0x2"])));
    for (const record of transactions) for (const { previous_output: point } of record?.transaction?.inputs ?? []) {
      spent.add(exchangePointKey({ txHash: point.tx_hash, index: point.index }));
    }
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

export async function selectExchangeCollectors(rpc: FundedRpc, manifest: ExchangeManifest, input: {
  referral?: ExchangePoint;
  blocked?: ReadonlySet<string>;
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
    let cursor: string | undefined;
    do {
      const page = await discoverFeeCollectors(rpc, { ...scope, beneficiary, cursor });
      for (const { cell } of page.cells) {
        const key = exchangePointKey(cell.outPoint);
        if (input.blocked?.has(key) || pending.has(key) || (excluding && key === exchangePointKey(excluding))) continue;
        if (await available(rpc, cell.outPoint)) return cell;
      }
      if (cursor && page.cursor === cursor) throw Error("Collector index cursor did not advance");
      cursor = page.cursor;
    } while (cursor);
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
