import { ccc } from "@ckb-ccc/core";
import { buildCollectorLaunchTrade, buildCollectorWithdrawal, collectorLock, discoverFeeCollectors } from "./fee-collector.ts";
import { discoverCommunityRecords, exchangePointKey, pendingExchangeSpends, selectExchangeCollectors, type ExchangePoint } from "./exchange-collectors.ts";
import { discoverExchangeFunding, eagerFunding, exchangeWalletTerms, fundExchangeReview, walletCannotFund } from "./exchange-funding.ts";
import { exchangeCodeDep, type ExchangeBook, type ExchangeManifest } from "./exchange-manifest.ts";
import { exchangeToken } from "./exchange-sweep.ts";
import { buildFixedCustodyWithdrawal, buildFixedMarketLaunch, buildFixedMarketTrade, quoteFixedMarketTrade } from "./fixed-market-transaction.ts";
import { recoverFixedMarket } from "./fixed-market-recovery.ts";
import { readFixedMarketLE } from "./fixed-curve.ts";
import { recoverFundedOrder, type FundedRpc } from "./funded-order-recovery.ts";
import { assembleFundedTransaction, buildFundedExit, buildFundedOrders, fundedOccupiedCapacity, fundedPointBytes,
  type FundedWallet, type OrderCell } from "./funded-orders.ts";
import { buildVaultExit, buildVaultPublication, recoverMakerVault } from "./maker-vault.ts";

type Level = { side: "ask" | "bid"; quantity: bigint; quote: bigint };
type Maker = { book: ExchangeBook; type: ccc.Script; root?: ExchangePoint };
type Market = { initialization: string; collectorFees: boolean };
export type ExchangeOperation =
  | { action: "launch"; supply: bigint; raise: bigint; collectorFees: boolean }
  | ({ action: "curveTrade"; quantity: bigint; side: "buy" | "sell"; referral?: ExchangePoint; maxGross?:bigint } & Market)
  | ({ action: "withdraw"; quantity: bigint } & Market)
  | ({ action: "post"; levels: Level[] } & Maker)
  | ({ action: "exit" } & Maker)
  | { action: "register"; shards: number; curated?: string[] }
  | { action: "claim"; shards: ExchangePoint[] };

type State = Awaited<ReturnType<typeof recoverFixedMarket>>;
type Proof = Parameters<typeof buildFixedMarketTrade>[0]["proof"];
export type ExchangeProver = (input: {
  domain: State["domain"]; op: number; owners: State["positions"]; updates: State["positions"];
}) => Promise<Proof>;

type Draft = { tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint };
type Builder = (funding: FundedWallet) => Draft | Promise<Draft>;

const unit = 100_000_000n;
const xudtProfile = "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95";
export const communityMarketsMagic = "0x42524331";

export function exchangeWithdrawalProofRequest(state: State, ownerHash: string, quantity: bigint) {
  const old = state.positions.find(entry => entry.owner_lock_hash === ownerHash);
  const next = BigInt(old?.balance ?? "0") - quantity;
  if (quantity <= 0n || next < 0n) throw Error("The connected wallet's token balance is too low");
  return { domain: state.domain, op: 5, owners: state.positions,
    updates: [{ owner_lock_hash: ownerHash, balance: next.toString(), revision: (BigInt(old?.revision ?? "0") + 1n).toString(), active: next > 0n }] };
}

function launchPins(manifest: ExchangeManifest, fee: boolean) {
  const { codes } = manifest;
  const market = fee ? codes.collectorMarket : codes.launchMarket;
  const custody = fee ? codes.collectorCustody : codes.launchCustody;
  const initializer = fee ? codes.collectorInitializer : codes.launchInitializer;
  const xudt = manifest.tokens.find(pin => pin.codeHash === xudtProfile && pin.hashType === "data1");
  if (!xudt) throw Error("The launch token script is unavailable");
  return { market, custody, initializer, xudt };
}

export async function recoverExchangeLaunch(rpc: FundedRpc, manifest: ExchangeManifest, input: Market) {
  const pins = launchPins(manifest, input.collectorFees);
  return recoverFixedMarket(rpc, { genesis: manifest.genesis, ...input, marketCode: pins.market.codeHash,
    custodyCode: pins.custody.codeHash, initializerCode: pins.initializer.codeHash, tokenCode: pins.xudt.codeHash });
}

function makeDraft(tx: ccc.TransactionLike, fixed: readonly OrderCell[], funding: FundedWallet) {
  return { tx: ccc.Transaction.from(tx), inputs: [...fixed, ...funding.wallet], walletIndex: fixed.length, fee: funding.fee };
}

function marketFunding(funding: FundedWallet) {
  return { ...funding, wallet: funding.wallet.map(cell => ({ ...cell, type: cell.type ?? undefined })) };
}

export function summarizeExchangeOutputs(draft: Draft, owner: ccc.Script) {
  const capacity = (cell: OrderCell) => fundedOccupiedCapacity(cell.lock, cell.type, cell.data);
  const funding = draft.inputs.slice(draft.walletIndex);
  const result = { walletInput: 0n, occupiedBefore: 0n, walletOutput: 0n, occupied: 0n, returned: 0n, protocolCapacity: 0n };
  for (const cell of funding) {
    result.walletInput += cell.capacity;
    result.occupiedBefore += capacity(cell);
  }
  for (const [index, output] of draft.tx.outputs.entries()) {
    if (owner.eq(output.lock)) {
      const floor = fundedOccupiedCapacity(output.lock, output.type, draft.tx.outputsData[index]);
      result.walletOutput += output.capacity;
      result.occupied += floor;
      result.returned += output.capacity - floor;
    } else result.protocolCapacity += output.capacity;
  }
  return result;
}

export async function prepareExchangeOperation(rpc: FundedRpc, manifest: ExchangeManifest, operation: ExchangeOperation, context: {
  owner: ccc.Script; joyWitnessBytes?: number; walletBlocked: ReadonlySet<string>; collectorBlocked: ReadonlySet<string>;
  /** Points held by submitted transactions alone. Unsigned holds outside this set may be taken over. */
  walletHeld?: ReadonlySet<string>; collectorAvoid?: ReadonlySet<string>;
  prove?: ExchangeProver;
}) {
  const { owner } = context;
  const terms = exchangeWalletTerms(manifest, owner, context.joyWitnessBytes);
  const deps: ccc.CellDepLike[] = [...terms.deps];
  const { genesis, codes, feePolicy } = manifest;
  let build: Builder;
  let asset: ccc.Script | undefined, requiredTokens = 0n, gross = 0n, quantity = 0n;
  let route: Awaited<ReturnType<typeof selectExchangeCollectors>> | undefined;
  let collectorClaims = 0n, deposited = 0n, released = 0n;
  const fundingFrom = (blocked: ReadonlySet<string>, token?: ccc.Script) =>
    discoverExchangeFunding(rpc, { genesis, owner, asset: token, blocked, protectedCodes: codes });
  // Wallet, pool and collector reads do not depend on the operation. Start them together.
  const limits = Promise.all([rpc("tx_pool_info"), rpc("get_consensus")]);
  limits.catch(() => {});
  const early = operation.action === "post" ? undefined :
    eagerFunding(fundingFrom(context.walletBlocked, operation.action === "exit" ? operation.type : undefined));
  if (operation.action === "curveTrade" && operation.collectorFees) {
    void pendingExchangeSpends(rpc).catch(() => {});
    void discoverFeeCollectors(rpc, { genesis, codeHash: codes.collector.codeHash, beneficiary: feePolicy.platform }).catch(() => {});
  }
  if (operation.action === "post" || operation.action === "exit") {
    asset = operation.type;
    const pin = codes[operation.book];
    const codeHash = pin.codeHash;
    deps.push(exchangeToken(manifest, operation.type).dep, exchangeCodeDep(pin));
    const scope = { genesis, codeHash, type: operation.type };
    if (operation.book === "vault" || operation.book === "vaultFee") {
      const live = operation.root ? await recoverMakerVault(rpc, { ...scope, root: operation.root, collectorFees: operation.book === "vaultFee" }) : undefined;
      if (live && live.state !== "live") throw Error("The selected vault is already closed");
      if (operation.action === "post") {
        const levels = operation.levels.map(level => ({ ...level, total: level.quantity, remaining: level.quantity }));
        const ask = levels.reduce((sum, level) => sum + (level.side === "ask" ? level.total : 0n), 0n);
        const carried = live ? readFixedMarketLE(ccc.bytesFrom(live.cell.data), 0, 16) : 0n;
        requiredTokens = ask > carried ? ask - carried : 0n;
        build = funding => buildVaultPublication({ ...funding, ...scope, levels, replacing: live });
      } else {
        if (!live) throw Error("Enter the original vault publication");
        released = live.cell.capacity;
        build = funding => buildVaultExit({ ...funding, ...scope, live });
      }
    } else if (operation.action === "post") {
      requiredTokens = operation.levels.reduce((sum, level) => sum + (level.side === "ask" ? level.quantity : 0n), 0n);
      const orders = operation.levels.map(level => ({ ...level, type: operation.type }));
      build = funding => buildFundedOrders({ ...funding, codeHash, orders, compact: true });
    } else {
      if (!operation.root) throw Error("Enter the original order publication");
      const order = await recoverFundedOrder(rpc, { ...scope, root: operation.root });
      const recover = order.state === "live" ? [order.latest] : [];
      for (const { payment } of order.fills) {
        if (payment && (await rpc("get_live_cell", [{ tx_hash: payment.outPoint.txHash, index: payment.outPoint.index }, false, true])).status === "live") {
          recover.push(payment);
        }
      }
      if (!recover.length) throw Error("No live balance remains for this order");
      released = recover.reduce((sum, cell) => sum + cell.capacity, 0n);
      build = funding => buildFundedExit({ ...funding, codeHash, recover });
    }
  } else if (operation.action === "register" || operation.action === "claim") {
    const codeHash = codes.collector.codeHash;
    if (operation.action === "register") {
      deps.push(exchangeCodeDep(codes.community));
      if (!Number.isSafeInteger(operation.shards) || operation.shards < 0) throw Error("Enter a whole number of collector shards");
      const pool = await rpc("tx_pool_info");
      const consensus = await rpc("get_consensus");
      const roughBytes = BigInt(consensus.max_block_bytes) < BigInt(pool.tx_size_limit ?? consensus.max_block_bytes) ?
        BigInt(consensus.max_block_bytes) : BigInt(pool.tx_size_limit ?? consensus.max_block_bytes);
      if (BigInt(operation.shards) * BigInt(collectorLock(codeHash, owner.hash(), owner.hash()).occupiedSize) >= roughBytes) {
        throw Error("Collector outputs exceed the CKB transaction size budget");
      }
      build = funding => {
        const anchor = fundedPointBytes(funding.wallet[0].outPoint);
        const hash = owner.hash();
        const type = ccc.Script.from({ codeHash: codes.community.codeHash, hashType: "data1",
          args: hash + ccc.hashCkb(`0x${anchor}${"00".repeat(8)}`).slice(2) });
        const outputs = [{ lock: owner, type: type as ccc.Script | undefined, data: hash, capacity: fundedOccupiedCapacity(owner, type, hash) }];
        for (let at = 0; at < operation.shards; at++) {
          const tag = ccc.hashCkb(ccc.bytesConcat(`0x${anchor}`, ccc.numLeToBytes(BigInt(at), 8)));
          const lock = collectorLock(codeHash, hash, tag);
          outputs.push({ lock, type: undefined, data: "0x", capacity: fundedOccupiedCapacity(lock) });
        }
        deposited = outputs.reduce((sum, output) => sum + output.capacity, 0n);
        const curated = [...new Set(operation.curated ?? [])];
        const metadata = [];
        // Each CCC secp witness must fit the native lock's witness buffer.
        for (let at = 0; at < curated.length; at += 1023) {
          metadata.push(communityMarketsMagic + curated.slice(at, at + 1023).map(hash => hash.slice(2)).join(""));
        }
        return assembleFundedTransaction(funding, [], outputs, [], metadata);
      };
    } else {
      // Every trade with a fee needs a live platform collector. Closing all of them would stop trading.
      if (!operation.shards.length && owner.hash() === feePolicy.platform) {
        throw Error("This wallet receives the exchange's own trade fees. Closing its collectors would stop trading.");
      }
      deps.push(exchangeCodeDep(codes.collector));
      const asked = new Set(operation.shards.map(exchangePointKey));
      const cells: OrderCell[] = [];
      let cursor: string | undefined;
      do {
        const page = await discoverFeeCollectors(rpc, { genesis, codeHash, beneficiary: owner.hash(), cursor });
        for (const { cell, capacityAboveFloor } of page.cells) {
          if (!asked.size || asked.has(exchangePointKey(cell.outPoint))) {
            cells.push(cell);
            collectorClaims += capacityAboveFloor;
          }
        }
        if (cursor && cursor === page.cursor) throw Error("Collector index cursor did not advance");
        cursor = page.cursor;
      } while (cursor && (!asked.size || cells.length < asked.size));
      // Collecting everything also closes the community record, so the whole deposit returns.
      const records = asked.size ? [] : await discoverCommunityRecords(rpc, codes.community.codeHash, owner);
      if ((!cells.length && !records.length) || (asked.size && cells.length !== asked.size)) throw Error("A selected collector is no longer live");
      if (records.length) deps.push(exchangeCodeDep(codes.community));
      released = [...cells, ...records].reduce((sum, cell) => sum + cell.capacity, 0n);
      // Records use the wallet's own lock, so they join its inputs after the first plain cell, which carries the signature.
      build = funding => {
        const wallet = [...funding.wallet, ...records];
        return cells.length ? buildCollectorWithdrawal({ ...funding, wallet, codeHash, collectors: cells }) :
          assembleFundedTransaction({ ...funding, wallet }, [], [], []);
      };
    }
  } else {
    const pins = launchPins(manifest, operation.collectorFees);
    deps.push(exchangeCodeDep(pins.xudt), exchangeCodeDep(pins.custody));
    if (operation.action === "launch") {
      deps.push(exchangeCodeDep(pins.market), exchangeCodeDep(pins.initializer));
      const marketFloorBytes = 8n + 33n + 73n + 33n + 32n + (operation.collectorFees ? 52n : 48n);
      build = async funding => {
        const launch = await buildFixedMarketLaunch({ ...marketFunding(funding), genesis, quantity: 0n,
          terms: { supply: operation.supply, linearReserve: operation.raise, quadraticReserve: 0n, capacityFloor: marketFloorBytes * unit },
          codes: { market: pins.market.codeHash, xudt: pins.xudt.codeHash, initializer: pins.initializer.codeHash, custody: pins.custody.codeHash },
          prove: () => { throw Error("The creator starts with no tokens in custody"); },
        });
        const draft = makeDraft(launch.tx, [], funding);
        deposited = draft.tx.outputs.slice(0, 4).reduce((sum, cell) => sum + cell.capacity, 0n);
        return draft;
      };
    } else {
      const state = await recoverExchangeLaunch(rpc, manifest, operation);
      const ownerHash = owner.hash();
      const old = state.positions.find(entry => entry.owner_lock_hash === ownerHash);
      quantity = operation.quantity;
      const buying = operation.action === "curveTrade" && operation.side === "buy";
      const next = BigInt(old?.balance ?? "0") + (buying ? quantity : -quantity);
      if (next < 0n) throw Error("The connected wallet's token balance is too low");
      const [market] = state.marketCells;
      if(operation.action==="curveTrade"){
        gross=quoteFixedMarketTrade({...market,data:operation.collectorFees?market.data.slice(0,98):market.data},operation.side,quantity).gross;
        if(operation.side==="buy"&&operation.maxGross!==undefined&&gross>operation.maxGross)throw Error("The price changed. Refresh the quote before buying.");
      }
      if (!context.prove) throw Error("A local custody proof tool is required for this operation");
      const proof = await context.prove(operation.action === "withdraw" ? exchangeWithdrawalProofRequest(state, ownerHash, quantity) :
        { domain: state.domain, op: buying ? 1 : 4,
        owners: state.positions, updates: [{ owner_lock_hash: ownerHash, balance: next.toString(),
          revision: (BigInt(old?.revision ?? "0") + 1n).toString(), active: next > 0n }] });
      if (operation.action === "withdraw") {
        build = funding => {
          const exit = buildFixedCustodyWithdrawal({ ...marketFunding(funding), custodyCells: state.custodyCells, proof, quantity });
          return makeDraft(exit.tx, state.custodyCells, funding);
        };
      } else {
        deps.push(exchangeCodeDep(pins.market));
        const before = operation.collectorFees && market.data.length === 106 ? readFixedMarketLE(ccc.bytesFrom(market.data), 48, 4) : 0n;
        if (operation.collectorFees) {
          deps.push(exchangeCodeDep(codes.collector));
          route = await selectExchangeCollectors(rpc, manifest, { referral: operation.referral, blocked: context.collectorBlocked,
            avoid: context.collectorAvoid,
            charges: [{ payer: 0, grossBefore: before, grossAfter: before + gross }] });
        }
        build = funding => {
          const input = { ...marketFunding(funding), marketCells: state.marketCells, proof, side: operation.side, quantity };
          if (route) return buildCollectorLaunchTrade(input, { codeHash: codes.collector.codeHash, owner,
            platformOwner: feePolicy.platform, rate: BigInt(feePolicy.rateBps), communityShare: BigInt(feePolicy.communityBps) }, route.charges[0]);
          return makeDraft(buildFixedMarketTrade(input).tx, state.marketCells, funding);
        };
      }
    }
  }
  const [pool, consensus] = await limits;
  const blockBytes = BigInt(consensus.max_block_bytes), poolBytes = BigInt(pool.tx_size_limit ?? blockBytes);
  const feeRate = BigInt(pool.min_fee_rate);
  const fund = (wallet: AsyncIterable<OrderCell>) => fundExchangeReview(wallet, { owner, deps, requiredTokens, feeRate,
    witnessBytes: terms.witnessBytes, maxBytes: blockBytes < poolBytes ? blockBytes : poolBytes, build });
  const held = context.walletHeld;
  const review = await fund(early ?? fundingFrom(context.walletBlocked, asset)).catch(error => {
    if (!held || held.size === context.walletBlocked.size || !(error instanceof Error) || error.message !== walletCannotFund) throw error;
    return fund(fundingFrom(held, asset));
  });
  if (operation.action === "post") deposited = review.tx.outputs.filter(output => output.lock.codeHash === codes[operation.book].codeHash)
    .reduce((sum, output) => sum + output.capacity, 0n);
  return { review, feeRate, shards: route?.shards, quantity, gross, collectorClaims, deposited, released,
    accounting: summarizeExchangeOutputs(review, owner),
    fees: route?.fees ?? { total: 0n, platform: 0n, community: 0n }, attribution: route?.attribution, disclosure: route?.disclosure };
}
