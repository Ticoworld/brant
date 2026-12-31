import { ccc } from "@ckb-ccc/core";
import { assertUnreserved } from "./funding-reservations-client.ts";
import { decodeFixedCurveTerms, fixedCurveQuote } from "./fixed-curve.ts";
import { decodeFixedCustodyState } from "./fixed-custody.ts";
import { buildFixedMarketTrade } from "./fixed-market-transaction.ts";
import { discoverFundingForLock, selectFundingForLock } from "./multi-funding.ts";
import { verifyInitializationLive } from "./initialization-live.ts";

type Rpc = Parameters<typeof verifyInitializationLive>[0];
type Draft = Omit<Parameters<typeof buildFixedMarketTrade>[0], "wallet" | "fee">;
type Dependency = Parameters<typeof verifyInitializationLive>[3][number];
type ReadReservations = (genesis: string, owner: string) => Promise<Set<string>>;
const MAX_WALLET_INPUTS = 124;

/** Construct a fee-inclusive review from independently verified plain cells.
 * The caller supplies the qualified wallet's final witness template. */
export async function prepareFixedMarketTrade(
  rpc: Rpc,
  draft: Draft & { genesis: string; dependencies: Dependency[]; feeRate: bigint; walletWitness: ccc.Hex },
  reservations: ReadReservations,
) {
  const owner = ccc.Script.from(draft.owner);
  if (draft.feeRate <= 0n || ccc.bytesFrom(draft.walletWitness).length === 0) throw Error("Missing reviewed wallet fee terms");
  if (await rpc("get_block_hash", ["0x0"]) !== draft.genesis) throw Error("Wrong trade genesis");
  const [cells, reserved] = await Promise.all([
    discoverFundingForLock(rpc, rpc, owner),
    reservations(draft.genesis, owner.hash()),
  ]);
  const args = ccc.bytesFrom(ccc.Script.from(draft.marketCells[0].lock).args);
  const terms = decodeFixedCurveTerms(args.slice(0, 41));
  const { amount: inventory } = decodeFixedCustodyState(ccc.bytesFrom(draft.marketCells[0].data));
  const gross = fixedCurveQuote(terms, inventory, draft.side, draft.quantity);
  const net = draft.side === "buy" ? gross : -gross;
  const changeFloor = BigInt(8 + owner.occupiedSize) * 100_000_000n;
  const select = (estimate: (count: number) => bigint) => selectFundingForLock(cells, owner,
    net, changeFloor, estimate, [...reserved], MAX_WALLET_INPUTS);
  const provisional = select(() => 0n);
  if (!provisional.selected.length) throw Error("Insufficient unreserved wallet capacity");
  const includeWallet = (selected: typeof provisional.selected) => selected.map(cell => ({ ...cell, type: undefined }));
  const template = ccc.Transaction.from(buildFixedMarketTrade({
    ...draft, wallet: includeWallet(provisional.selected), fee: 0n,
  }).tx);
  const firstWallet = draft.marketCells.length;
  template.setWitness(firstWallet, draft.walletWitness);
  const estimate = (count: number) => {
    if (count < 1) return 0n;
    const sized = template.clone();
    const walletInput = template.inputs[firstWallet];
    sized.inputs = [...template.inputs.slice(0, firstWallet), ...Array.from({ length: count }, () => walletInput)];
    sized.witnesses = [...template.witnesses.slice(0, firstWallet + 1),
      ...Array.from({ length: count - 1 }, () => "0x" as const), template.witnesses.at(-1)!];
    return sized.estimateFee(draft.feeRate);
  };
  const funded = select(estimate);
  if (!funded.selected.length) throw Error("Insufficient unreserved wallet capacity including network fee");
  const wallet = includeWallet(funded.selected);
  const tx = ccc.Transaction.from(buildFixedMarketTrade({ ...draft, wallet, fee: funded.fee }).tx);
  tx.setWitness(firstWallet, draft.walletWitness);
  if (tx.estimateFee(draft.feeRate) !== funded.fee) throw Error("Wallet fee estimate differs from reviewed transaction");
  const recheck = async () => {
    const current = await reservations(draft.genesis, owner.hash());
    for (const cell of wallet) assertUnreserved(current, cell.outPoint);
    await verifyInitializationLive(rpc, draft.genesis, [...draft.marketCells, ...wallet], draft.dependencies);
  };
  await recheck();
  return { tx, wallet, gross, fee: funded.fee, change: funded.change, recheck };
}
