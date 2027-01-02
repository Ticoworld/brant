import { ccc } from "@ckb-ccc/core";
import { encodeFixedCustodyLeaf } from "./fixed-custody.ts";
import type { ExchangeProver } from "./exchange-operations.ts";

/** Builds the custody transition that Brant's native proof tool builds, in any JavaScript runtime.
 * A trader can then withdraw with only a wallet and a CKB node. The caller compares the old root
 * with the live custody cell, and the contract checks the whole transition again. */
type Node = { value: Uint8Array } | { base: Uint8Array; bits: Uint8Array; count: number };
type Leaf = { key: Uint8Array; value: Uint8Array };

const top = 255;
const ownerDomain = new TextEncoder().encode("BRANT-PHASE2-XUDT-OWNER-KEY-v1");
const empty = new Uint8Array(32);
const hash = (...parts: (Uint8Array | number[])[]) => ccc.bytesFrom(ccc.hashCkb(ccc.bytesConcat(...parts)));
const bit = (key: Uint8Array, at: number) => key[at >> 3] >> (at & 7) & 1;
const zero = (value: Uint8Array) => value.every(byte => byte === 0);

/** The key of the branch above `height`: every bit up to and including it is cleared. */
function parentPath(key: Uint8Array, height: number) {
  const path = new Uint8Array(32);
  if (height === top) return path;
  const start = height + 1;
  path.set(key.subarray(start >> 3), start >> 3);
  path[start >> 3] &= 0xff << (start & 7);
  return path;
}

const digest = (node: Node) => "value" in node ? node.value : hash([2], node.base, node.bits, [node.count]);

function beside(height: number, path: Uint8Array, node: Node, right: boolean): Node {
  const bits = "value" in node ? new Uint8Array(32) : node.bits.slice();
  if (right) bits[height >> 3] |= 1 << (height & 7);
  return "value" in node ? { base: hash([height], path, node.value), bits, count: 1 } :
    { base: node.base, bits, count: node.count + 1 & 0xff };
}

/** Merge a node with its sibling. An empty side is folded into a run of zeros. */
function merge(height: number, key: Uint8Array, node: Node | undefined, sibling: Node | undefined): Node | undefined {
  const path = parentPath(key, height), right = !!bit(key, height);
  if (node && sibling) {
    const [left, other] = right ? [sibling, node] : [node, sibling];
    return { value: hash([1, height], path, digest(left), digest(other)) };
  }
  return node ? beside(height, path, node, right) : sibling && beside(height, path, sibling, !right);
}

/** The subtree holding these leaves, which share every bit at or above `level`. */
function subtree(leaves: readonly Leaf[], level: number): Node | undefined {
  if (!leaves.length) return undefined;
  if (!level) return { value: leaves[0].value };
  const height = level - 1, { key } = leaves[0], own: Leaf[] = [], rest: Leaf[] = [];
  for (const leaf of leaves) (bit(leaf.key, height) === bit(key, height) ? own : rest).push(leaf);
  return merge(height, key, subtree(own, height), subtree(rest, height));
}

function fork(left: Uint8Array, right: Uint8Array) {
  for (let height = top; height >= 0; height--) if (bit(left, height) !== bit(right, height)) return height;
  throw Error("Two custody owners share a key");
}

export const custodyProof: ExchangeProver = async ({ domain, op, owners, updates }) => {
  if (updates.length !== 1) throw Error("A wallet changes one custody balance at a time");
  const scope = ccc.bytesConcat(domain.market_script_hash, domain.xudt_type_script_hash, domain.genesis_hash, domain.custody_marker_type_hash);
  const leafOf = (row: typeof owners[number]): Leaf => ({ key: hash(ownerDomain, scope, ccc.bytesFrom(row.owner_lock_hash)),
    value: encodeFixedCustodyLeaf({ balance: BigInt(row.balance), revision: BigInt(row.revision), status: row.active ? 1 : 2 }) });
  const update = leafOf(updates[0]), siblings = new Map<number, Leaf[]>();
  let old: Uint8Array = empty;
  for (const row of owners) {
    const leaf = leafOf(row);
    if (row.owner_lock_hash === updates[0].owner_lock_hash) { old = leaf.value; continue; }
    const height = fork(update.key, leaf.key);
    siblings.set(height, [...siblings.get(height) ?? [], leaf]);
  }
  const path = Array.from({ length: top + 1 }, (_, height) => subtree(siblings.get(height) ?? [], height));
  const rootOf = (value: Uint8Array) => {
    let node: Node | undefined = zero(value) ? undefined : { value };
    for (const [height, sibling] of path.entries()) node = merge(height, update.key, node, sibling);
    return ccc.hexFrom(node ? digest(node) : empty);
  };

  // Compiled proof opcodes: L reads the leaf, O skips empty siblings, P and Q carry one.
  const program: (Uint8Array | number[])[] = [[0x4c]];
  let skipped = 0;
  const skip = () => { if (skipped) program.push([0x4f, skipped & 0xff]); skipped = 0; };
  for (const sibling of path) {
    if (!sibling) { skipped++; continue; }
    skip();
    if ("value" in sibling) program.push([0x50], sibling.value);
    else program.push([0x51, sibling.count], sibling.base, sibling.bits);
  }
  skip();
  const proof = ccc.bytesConcat(...program);
  return { format: "brant-phase2-smt-transition-v1", old_root: rootOf(old), new_root: rootOf(update.value),
    contract_witness: { hex: ccc.hexFrom(ccc.bytesConcat("0x4232534d", [1, op, 1, 0], ccc.numLeToBytes(proof.length, 4),
      updates[0].owner_lock_hash, old, update.value, proof)) } };
};
