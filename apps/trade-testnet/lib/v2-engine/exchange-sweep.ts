import { ccc } from "@ckb-ccc/core";
import { attachCollectorFees, discoverFeeCollectors } from "./fee-collector.ts";
import { pendingExchangeSpends, selectExchangeCollectors, type ExchangePoint } from "./exchange-collectors.ts";
import { discoverExchangeFunding, eagerFunding, exchangeWalletTerms, fundExchangeReview, walletCannotFund } from "./exchange-funding.ts";
import { exchangeCodeDep, type ExchangeBook, type ExchangeManifest } from "./exchange-manifest.ts";
import type { exchangeReviewJournal, ReviewContext } from "./exchange-review-journal.ts";
import { recoverFundedOrder, type FundedRpc } from "./funded-order-recovery.ts";
import { buildFundedSweep, fundedOccupiedCapacity, plainTokenProfile, quoteFundedOrder, type OrderCell } from "./funded-orders.ts";
import { buildVaultSweep, quoteMakerVault, recoverMakerVault } from "./maker-vault.ts";

export type ExchangeFill = { root: ExchangePoint; outPoint: ExchangePoint; positions: readonly { position: number; quantity: bigint }[] };

export function exchangeToken(manifest: ExchangeManifest, type: ccc.Script) {
  const kind = plainTokenProfile(type);
  const pin = manifest.tokens.find(item => item.codeHash === type.codeHash && item.hashType === type.hashType);
  if (!pin) throw Error("This plain token profile is unavailable on the selected chain");
  return { kind, dep: exchangeCodeDep(pin) };
}

export async function prepareExchangeSweep(
  rpc: FundedRpc, manifest: ExchangeManifest, journal: ReturnType<typeof exchangeReviewJournal>, input: {
    book: ExchangeBook; type: ccc.Script; owner: ccc.Script; side: "ask" | "bid"; fills: readonly ExchangeFill[];
    referral?: ExchangePoint; joyWitnessBytes?: number; context?: ReviewContext;
  },
) {
  if (!input.fills.length) throw Error("Choose a live price level");
  const scope = { genesis: manifest.genesis, codeHash: manifest.codes[input.book].codeHash, type: input.type };
  const feeEnabled = input.book.endsWith("Fee");
  const vault = input.book === "vault" || input.book === "vaultFee";
  const terms = exchangeWalletTerms(manifest, input.owner, input.joyWitnessBytes);
  const deps = [...terms.deps, exchangeToken(manifest, input.type).dep, exchangeCodeDep(manifest.codes[input.book])];
  if (feeEnabled) deps.push(exchangeCodeDep(manifest.codes.collector));
  let quantity = 0n, gross = 0n, sponsoredCapacity = 0n;
  const charges = [];
  const orderFills: Parameters<typeof buildFundedSweep>[0]["fills"][number][] = [];
  const vaultFills: Parameters<typeof buildVaultSweep>[0]["fills"][number][] = [];
  const owner = input.owner, ownerHash = owner.hash(), session = input.context?.session;
  const requested = input.fills.reduce((sum, fill) => sum + fill.positions.reduce((all, level) => all + level.quantity, 0n), 0n);
  const requiredTokens = input.side === "bid" ? requested : 0n;
  const fundingFrom = (blocked: ReadonlySet<string>) => discoverExchangeFunding(rpc, { genesis: manifest.genesis, owner,
    asset: requiredTokens ? input.type : undefined, blocked, protectedCodes: manifest.codes });
  // Independent reads start together. Each result is still checked below.
  const limits = Promise.all([rpc("tx_pool_info"), rpc("get_consensus")]);
  limits.catch(() => {});
  let early: ReturnType<typeof fundingFrom> | undefined = eagerFunding(fundingFrom(journal.walletPoints(ownerHash, session)));
  if (feeEnabled) {
    void pendingExchangeSpends(rpc).catch(() => {});
    void discoverFeeCollectors(rpc, { genesis: manifest.genesis, codeHash: manifest.codes.collector.codeHash,
      beneficiary: manifest.feePolicy.platform }).catch(() => {});
  }
  const vaults = vault ? input.fills.map(fill => recoverMakerVault(rpc, { ...scope, root: fill.root, collectorFees: feeEnabled })) : [];
  const recoveredOrders = vault ? [] : input.fills.map(fill => recoverFundedOrder(rpc, { ...scope, root: fill.root }));
  for (const read of [...vaults, ...recoveredOrders]) read.catch(() => {});
  for (const [payer, fill] of input.fills.entries()) {
    if (!fill.positions.length || fill.positions.some(level => level.quantity <= 0n)) throw Error("Fill quantity must be positive");
    quantity += fill.positions.reduce((sum, level) => sum + level.quantity, 0n);
    if (vault) {
      const live = await vaults[payer];
      if (live.state !== "live" || !ccc.OutPoint.from(live.cell.outPoint).eq(fill.outPoint)) throw Error("Vault quote changed. Refresh the depth.");
      const quantities = live.book.levels.map(() => 0n);
      for (const level of fill.positions) {
        if (live.book.levels[level.position]?.side !== input.side || quantities[level.position]) throw Error("Invalid or duplicate vault level");
        quantities[level.position] = level.quantity;
      }
      const quote = quoteMakerVault(live, quantities, scope.codeHash, input.type);
      gross += quote.askGross + quote.bidGross;
      charges.push({ payer, grossBefore: quote.grossBefore, grossAfter: quote.grossAfter });
      vaultFills.push({ live, quantities });
    } else {
      if (fill.positions.length !== 1 || fill.positions[0].position !== 0) throw Error("Standalone orders have one price level");
      const order = await recoveredOrders[payer];
      if (order.state !== "live" || order.order.side !== input.side || !ccc.OutPoint.from(order.latest.outPoint).eq(fill.outPoint)) {
        throw Error("Order quote changed. Refresh the depth.");
      }
      const amount = fill.positions[0].quantity;
      const quote = quoteFundedOrder(order.latest, scope.codeHash, input.type, amount);
      gross += quote.gross;
      sponsoredCapacity += quote.sponsoredCapacity;
      charges.push({ payer, grossBefore: quote.grossBefore, grossAfter: quote.grossAfter });
      orderFills.push({ cell: order.latest, type: input.type, quantity: amount });
    }
  }
  const [pool, consensus] = await limits;
  const feeRate = BigInt(pool.min_fee_rate);
  const blockBytes = BigInt(consensus.max_block_bytes);
  const poolBytes = BigInt(pool.tx_size_limit ?? blockBytes);
  const maxBytes = blockBytes < poolBytes ? blockBytes : poolBytes;
  // A new review may race another browser for a shard. Retry allocation against the remaining live shards.
  let blocked: ReadonlySet<string> = journal.busyShards(), avoid: ReadonlySet<string> | undefined;
  if (input.context) {
    const holds = journal.collectorHolds(ownerHash, session);
    blocked = holds.submitted;
    avoid = holds.held;
  }
  for (;;) {
    const route = feeEnabled ? await selectExchangeCollectors(rpc, manifest, { blocked, avoid, charges, referral: input.referral }) : undefined;
    const fund = (wallet: AsyncGenerator<OrderCell>) => fundExchangeReview(wallet, {
      owner, deps, requiredTokens, feeRate, maxBytes, witnessBytes: terms.witnessBytes,
      build: funding => {
        const draft = vault ? buildVaultSweep({ ...funding, ...scope, fills: vaultFills, sparseWitness: true }) :
          buildFundedSweep({ ...funding, codeHash: scope.codeHash, fills: orderFills });
        return route ? attachCollectorFees(draft, { engine: vault ? "vault" : "order", codeHash: manifest.codes.collector.codeHash,
          owner, platformOwner: manifest.feePolicy.platform, rate: BigInt(manifest.feePolicy.rateBps),
          communityShare: BigInt(manifest.feePolicy.communityBps), charges: route.charges }) : draft;
      },
    });
    const wallet = early ?? fundingFrom(journal.walletPoints(ownerHash, session));
    early = undefined;
    const review = await fund(wallet).catch(error => {
      // Cells held by this wallet's other unsigned reviews are released rather than blocking a trade.
      if (!input.context || !(error instanceof Error) || error.message !== walletCannotFund) throw error;
      return fund(fundingFrom(journal.submittedPoints(ownerHash)));
    });
    try {
      const booking = journal.reserve(review, owner, feeRate, route?.shards, input.context && { ...input.context, detail: { ...input.context.detail, quantity, gross } });
      let occupied = 0n, returned = 0n;
      for (const [i, output] of review.tx.outputs.entries()) {
        if (!owner.eq(output.lock)) continue;
        const floor = fundedOccupiedCapacity(output.lock, output.type, review.tx.outputsData[i]);
        occupied += floor;
        returned += output.capacity - floor;
      }
      return { ...booking, owner, inputs: review.inputs, quantity, gross, sponsoredCapacity, occupied, returned,
        fees: route?.fees ?? { total: 0n, platform: 0n, community: 0n }, attribution: route?.attribution,
        disclosure: route?.disclosure ?? "This market uses the fee-free exchange contract." };
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "A fee collector was just reserved. Refresh the review." || !route?.shards.length) throw error;
      const current = journal.busyShards();
      const next = new Set([...blocked, ...current]);
      if (next.size === blocked.size) throw error;
      blocked = next;
    }
  }
}
