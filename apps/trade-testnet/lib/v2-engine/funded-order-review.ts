import { ccc } from "@ckb-ccc/core";
import { signExchangeReview } from "./exchange-wallet.ts";
import type { OrderCell } from "./funded-orders.ts";
import type { fixedTradeReservations } from "./fixed-trade-reservations.ts";

type Review = {
  tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint;
};
type ReviewContext = { owner: ccc.ScriptLike; genesis: string; feeRate: bigint; verifyReservations?: () => Promise<void> };
type Reservations = ReturnType<typeof fixedTradeReservations>;

export function reserveFundedOrderReview(store: Reservations, review: Review, context: ReviewContext) {
  const scope = { genesis: context.genesis, owner: ccc.Script.from(context.owner).hash() };
  const funding = review.inputs.slice(review.walletIndex).map(cell => cell.outPoint);
  const all = review.tx.inputs.map(({ previousOutput }) => ({ txHash: previousOutput.txHash, index: ccc.numToHex(previousOutput.index) }));
  if (all.length !== review.inputs.length || review.tx.inputs.some((input, index) => !input.previousOutput.eq(review.inputs[index].outPoint))) {
    throw Error("Transaction inputs differ from the funding review");
  }
  const handle = store.reserve(scope, review.tx.hash(), funding, all);
  return {
    handle,
    async sign(signer: ccc.Signer) {
      return signFundedOrderReview(signer, review, { ...context, verifyReservations: async () => {
        if (review.tx.hash() !== handle.txHash) throw Error("Reserved transaction changed");
        store.assertUnsigned(handle, funding);
        await context.verifyReservations?.();
      } });
    },
    markSubmitted: () => store.markSubmitted(handle),
    releaseUnsigned: () => store.releaseUnsigned(handle),
  };
}

export async function signFundedOrderReview(signer: ccc.Signer, review: Review, context: ReviewContext) {
  const { genesis, feeRate, verifyReservations } = context;
  const owner = ccc.Script.from(context.owner);
  const verifyLive = async () => {
    await verifyReservations?.();
    const cells = await Promise.all(review.inputs.map(input => signer.client.getCellLiveNoCache(input.outPoint, true)));
    for (const [index, input] of review.inputs.entries()) {
      const cell = cells[index];
      if (!cell || !review.tx.inputs[index]?.previousOutput.eq(input.outPoint) ||
          cell.cellOutput.capacity !== input.capacity || !cell.cellOutput.lock.eq(input.lock) ||
          (cell.cellOutput.type?.hash() ?? null) !== (input.type ? ccc.Script.from(input.type).hash() : null) ||
          cell.outputData !== input.data) throw Error("An order or wallet input changed during review");
    }
  };
  const capacity = review.inputs.reduce((total, cell) => total + cell.capacity, 0n);
  if (capacity - review.tx.getOutputsCapacity() !== review.fee) throw Error("Network fee changed during review");
  return signExchangeReview(signer, review.tx, { genesis, feeRate, verifyLive, owner,
    inputs: review.inputs.map(cell => ({ ...cell, type: cell.type ?? undefined, data: ccc.hexFrom(cell.data) })),
    walletIndex: review.walletIndex });
}
