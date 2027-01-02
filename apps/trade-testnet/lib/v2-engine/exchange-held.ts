import { ccc } from "@ckb-ccc/core";

type RawScript = { code_hash: string; hash_type: string; args: string };
type Reviewed = { transaction: { outputs: readonly { capacity: unknown; lock: unknown; type?: unknown }[] };
  inputs: readonly { capacity: unknown; lock: unknown; type?: unknown }[]; walletIndex: number };

/** CKB this transaction newly stores with the wallet's tokens, read from the exact transaction that gets signed. */
export function heldWithTokens(review: Reviewed, owner: ccc.Script) {
  const change = heldChange(review, owner);
  return change > 0n ? change : 0n;
}

/** The same change with its sign: selling the last of a token frees the CKB stored with it. */
export function heldChange(review: Reviewed, owner: ccc.Script) {
  const sum = (cells: Reviewed["inputs"], own: (lock: unknown) => boolean) =>
    cells.reduce((total, cell) => cell.type && own(cell.lock) ? total + BigInt(String(cell.capacity)) : total, 0n);
  const raw = (lock: unknown) => {
    const value = lock as RawScript;
    return owner.eq({ codeHash: value.code_hash, hashType: value.hash_type, args: value.args } as ccc.ScriptLike);
  };
  return sum(review.transaction.outputs, raw) -
    sum(review.inputs.slice(review.walletIndex), lock => owner.eq(lock as ccc.ScriptLike));
}
