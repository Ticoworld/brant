import { ccc } from "@ckb-ccc/core";
import { signExchangeReview } from "./exchange-wallet.ts";
import type { OrderCell } from "./funded-orders.ts";

export async function signFundedOrderReview(signer: ccc.Signer, review: {
  tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint;
}, context: { owner: ccc.ScriptLike; genesis: string; feeRate: bigint; verifyReservations?: () => Promise<void> }) {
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
