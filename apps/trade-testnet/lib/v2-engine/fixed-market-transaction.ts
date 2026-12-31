import { ccc } from "@ckb-ccc/core";
import { encodeFixedCurveTerms, fixedCurveQuote, fixedCurveReserve, writeFixedMarketLE, type FixedCurveTerms } from "./fixed-curve.ts";
import { decodeFixedCustodyLeaf, decodeFixedCustodyState, encodeFixedCustodyState } from "./fixed-custody.ts";
import { accrueFixedFees, claimFixedFees, decodeFixedMarketState, encodeFixedFeeState, encodeFixedFeeTerms, zeroFixedFees, type FixedFeeRecipient } from "./fixed-market-fees.ts";

type LiveCell = Readonly<{
  outPoint: { txHash: string; index: string };
  capacity: bigint;
  lock: ccc.ScriptLike;
  type?: ccc.ScriptLike;
  data: string;
}>;

type Proof = Readonly<{ old_root: string; new_root: string; format: string; contract_witness: { hex: string } }>;
type CustodyCells = readonly [LiveCell, LiveCell];
type MarketCells = readonly [LiveCell, LiveCell, ...CustodyCells];
type Script = ReturnType<typeof ccc.Script.from>;
const UNIT = 100_000_000n;
const MAX_CAPACITY = (1n << 64n) - 1n;

function minimumCapacity(lock: Script, type?: Script, bytes = 0) {
  return BigInt(8 + lock.occupiedSize + (type?.occupiedSize ?? 0) + bytes) * UNIT;
}

function funding(cells: readonly LiveCell[], fixed: readonly LiveCell[], owner: Script, fee: bigint) {
  if (!cells.length || fee < 0n) throw Error("Incomplete market funding");
  const points = new Set<string>();
  for (const cell of [...fixed, ...cells]) {
    const index = BigInt(cell.outPoint.index);
    const key = `${cell.outPoint.txHash.toLowerCase()}:${index}`;
    if (!/^0x[0-9a-f]{64}$/i.test(cell.outPoint.txHash) || index < 0n || index > 0xffffffffn ||
        points.has(key) || cell.capacity <= 0n || cell.capacity > MAX_CAPACITY) {
      throw Error("Invalid or duplicate input");
    }
    points.add(key);
  }
  const ownerHash = owner.hash();
  return cells.reduce((total, cell) => {
    if (cell.type || cell.data !== "0x" || ccc.Script.from(cell.lock).hash() !== ownerHash) {
      throw Error("Funding input is not a plain cell of the reviewed owner");
    }
    return total + cell.capacity;
  }, 0n);
}

function custodyProof(proof: Proof, currentRoot: Uint8Array, ownerHash: string,
                      operation: number, change: bigint) {
  const hex32 = /^0x[0-9a-f]{64}$/i;
  if (proof.format !== "brant-phase2-smt-transition-v1" ||
      proof.old_root !== ccc.hexFrom(currentRoot) || !hex32.test(proof.new_root)) {
    throw Error("Custody proof does not apply to the current root");
  }
  const witness = ccc.bytesFrom(proof.contract_witness.hex);
  const proofLength = witness.length >= 12 ? new DataView(witness.buffer, witness.byteOffset).getUint32(8, true) : 0;
  if (ccc.hexFrom(witness.slice(0, 4)) !== "0x4232534d" || witness[4] !== 1 ||
      witness[5] !== operation || witness[6] !== 1 || witness[7] !== 0 ||
      !proofLength || witness.length > 65536 || witness.length !== 108 + proofLength ||
      ccc.hexFrom(witness.slice(12, 44)) !== ownerHash) {
    throw Error("Custody proof does not match the reviewed wallet operation");
  }
  const old = decodeFixedCustodyLeaf(witness.slice(44, 76));
  const next = decodeFixedCustodyLeaf(witness.slice(76, 108));
  const revision = operation === 0 ? 0n : old.revision + 1n;
  if (next.status === 0 || (operation === 0 && old.status !== 0) ||
      next.revision !== revision || next.balance - old.balance !== change) {
    throw Error("Custody proof changes different wallet terms");
  }
  return { witness: proof.contract_witness.hex, root: ccc.bytesFrom(proof.new_root) };
}

function output(cell: Pick<LiveCell, "lock" | "type">, capacity: bigint, data: string) {
  const lock = ccc.Script.from(cell.lock);
  const type = cell.type ? ccc.Script.from(cell.type) : undefined;
  if (capacity > MAX_CAPACITY || capacity < minimumCapacity(lock, type, (data.length - 2) / 2)) {
    throw Error("Output capacity is outside the range allowed by its occupied bytes");
  }
  return { capacity: ccc.numToHex(capacity), lock, ...(type ? { type } : {}) };
}

function assemble(inputs: readonly LiveCell[], outputs: ReturnType<typeof output>[], outputsData: string[],
                  deps: readonly ccc.CellDepLike[], proof: string, fee: bigint) {
  const debited = inputs.reduce((sum, cell) => sum + cell.capacity, 0n);
  const credited = outputs.reduce((sum, cell) => sum + BigInt(cell.capacity), 0n);
  if (debited - credited !== fee) throw Error("Transaction capacity does not reconcile");
  return {
    version: "0x0",
    cellDeps: [...deps],
    headerDeps: [],
    inputs: inputs.map(cell => ({ previousOutput: cell.outPoint, since: "0x0" })),
    outputs,
    outputsData,
    witnesses: [...inputs.map(() => "0x"), proof],
  };
}

type WalletReview = {
  wallet: readonly LiveCell[];
  owner: ccc.ScriptLike;
  deps: readonly ccc.CellDepLike[];
  proof: Proof;
  fee: bigint;
  quantity: bigint;
};

type LaunchDomain = {
  genesis_hash: string;
  market_script_hash: string;
  xudt_type_script_hash: string;
  custody_marker_type_hash: string;
};

type LaunchCode = "initializer" | "market" | "custody" | "xudt";
const TYPE_ID = "0x" + "00".repeat(25) + "545950455f4944";
const bytes = ccc.bytesFrom;
const hex = ccc.hexFrom;

function issuerWitness(issuer: Script) {
  const fields = [bytes(issuer.toHex()), new Uint8Array(0), new Uint8Array(0), bytes("0x04000000")];
  let size = 4 * (fields.length + 1);
  const offsets = fields.map(field => {
    const offset = size;
    size += field.length;
    return ccc.numLeToBytes(BigInt(offset), 4);
  });
  const outputType = hex(ccc.bytesConcat(ccc.numLeToBytes(BigInt(size), 4), ...offsets, ...fields));
  return ccc.WitnessArgs.from({ lock: "0x", outputType }).toHex();
}

export async function buildFixedMarketLaunch(review: Omit<WalletReview, "proof"> & {
  genesis: string;
  terms: FixedCurveTerms;
  codes: Record<LaunchCode, string>;
  fees?: readonly FixedFeeRecipient[];
  prove: (domain: LaunchDomain, ownerHash: string) => Promise<Proof> | Proof;
}) {
  const { genesis, terms, codes, deps, quantity, wallet, fee } = review;
  const owner = ccc.Script.from(review.owner);
  const walletCapacity = funding(wallet, [], owner, fee);
  const reserve = fixedCurveReserve(terms, quantity);
  if (quantity > 0n && reserve === 0n) throw Error("Initial purchase rounds to zero shannons");
  const anchor = wallet[0].outPoint;
  const anchorBytes = ccc.bytesConcat(anchor.txHash, ccc.numLeToBytes(BigInt(anchor.index), 4));
  const marker = (index: bigint) => ccc.Script.from({
    codeHash: TYPE_ID, hashType: "type",
    args: ccc.hashCkb(ccc.bytesConcat(ccc.numLeToBytes(0n, 8), anchorBytes, ccc.numLeToBytes(index, 8))),
  });
  const marketMarker = marker(1n);
  const custodyMarker = marker(3n);
  const data1 = (name: LaunchCode, args: Uint8Array | string) =>
    ccc.Script.from({ codeHash: codes[name], hashType: "data1", args: hex(args) });
  const market = data1("market", ccc.bytesConcat(encodeFixedCurveTerms(terms), marketMarker.hash(),
    review.fees ? encodeFixedFeeTerms(review.fees) : "0x"));
  const issuer = data1("initializer", ccc.bytesConcat(anchorBytes, market.hash()));
  const token = data1("xudt", issuer.hash());
  const domain = { market_script_hash: market.hash(), xudt_type_script_hash: token.hash(),
    genesis_hash: genesis, custody_marker_type_hash: custodyMarker.hash() };
  const custody = data1("custody", ccc.bytesConcat(market.hash(), token.hash(), genesis, custodyMarker.hash()));
  const emptyRoot = new Uint8Array(32);
  const initial = quantity ? custodyProof(await review.prove(domain, owner.hash()), emptyRoot, owner.hash(), 0, quantity) : undefined;
  const feeState = review.fees ? (reserve ? accrueFixedFees(review.fees, zeroFixedFees(), reserve) :
    { fee: 0n, state: zeroFixedFees() }) : undefined;
  const outputsData = [
    hex(ccc.bytesConcat(encodeFixedCustodyState(terms.supply - quantity, bytes(custodyMarker.hash())),
      review.fees && feeState ? encodeFixedFeeState(review.fees, feeState.state) : "0x")),
    hex(ccc.bytesConcat(market.hash(), token.hash())),
    hex(encodeFixedCustodyState(quantity, initial?.root ?? emptyRoot)),
    hex(ccc.bytesConcat(custody.hash(), token.hash())), "0x",
  ];
  const occupied = (lock: Script, type: Script, index: number) => minimumCapacity(lock, type, bytes(outputsData[index]).length);
  if (terms.capacityFloor < occupied(market, token, 0)) throw Error("Market floor is below the occupied capacity");
  const capacities = [
    terms.capacityFloor + reserve + (feeState?.fee ?? 0n), occupied(market, marketMarker, 1),
    occupied(custody, token, 2), occupied(custody, custodyMarker, 3),
  ];
  const change = walletCapacity - fee - capacities.reduce((sum, capacity) => sum + capacity, 0n);
  const outputs = [
    output({ lock: market, type: token }, capacities[0], outputsData[0]),
    output({ lock: market, type: marketMarker }, capacities[1], outputsData[1]),
    output({ lock: custody, type: token }, capacities[2], outputsData[2]),
    output({ lock: custody, type: custodyMarker }, capacities[3], outputsData[3]),
    output({ lock: owner }, change, "0x"),
  ];
  const tx = assemble(wallet, outputs, outputsData, deps, initial?.witness ?? "0x", fee);
  tx.witnesses[0] = issuerWitness(issuer);
  if (!initial) tx.witnesses.pop();
  return { tx: { ...tx, headerDeps: [genesis] }, domain, reserve, marketFee: feeState?.fee ?? 0n };
}

export function quoteFixedMarketTrade(market: LiveCell, side: "buy" | "sell", quantity: bigint) {
  const state = decodeFixedMarketState(ccc.Script.from(market.lock).args, market.data);
  if (market.capacity !== state.terms.capacityFloor + state.reserve + state.accrued) throw Error("Market capacity differs from its reserve and fees");
  const gross = fixedCurveQuote(state.terms, state.inventory, side, quantity);
  if (!gross) throw Error("Trade amount rounds to zero shannons");
  const accrual = state.fees ? accrueFixedFees(state.fees.recipients, state.fees.state, gross) : null;
  const marketFee = accrual?.fee ?? 0n;
  return { state, gross, marketFee, accrual, walletDebit: (side === "buy" ? gross : -gross) + marketFee };
}

// The caller resolves the canonical singleton cells and revalidates all live
// inputs before signing. This builder only assembles the reviewed transaction.
export function buildFixedMarketTrade(review: WalletReview & { marketCells: MarketCells; side: "buy" | "sell" }) {
  const { marketCells, wallet, side, quantity, proof, fee, deps } = review;
  const owner = ccc.Script.from(review.owner);
  const [market, marker, custody, custodyMarker] = marketCells;
  const walletCapacity = funding(wallet, marketCells, owner, fee);
  const { state, gross, marketFee, accrual, walletDebit } = quoteFixedMarketTrade(market, side, quantity);
  const { inventory, custodyMarker: custodyMarkerType } = state;
  const { amount: custodyAmount, root: custodyRoot } = decodeFixedCustodyState(ccc.bytesFrom(custody.data));
  if (custodyAmount > state.terms.supply - inventory) throw Error("Invalid market custody");
  const buy = side === "buy";
  const signedQuantity = buy ? quantity : -quantity;
  const verified = custodyProof(proof, custodyRoot, owner.hash(), buy ? 1 : 4, signedQuantity);
  const outputsData = [
    hex(ccc.bytesConcat(encodeFixedCustodyState(inventory - signedQuantity, custodyMarkerType),
      state.fees && accrual ? encodeFixedFeeState(state.fees.recipients, accrual.state) : "0x")), marker.data,
    ccc.hexFrom(encodeFixedCustodyState(custodyAmount + signedQuantity, verified.root)), custodyMarker.data, "0x",
  ];
  const outputs = [
    output(market, market.capacity + walletDebit, outputsData[0]),
    output(marker, marker.capacity, marker.data),
    output(custody, custody.capacity, outputsData[2]),
    output(custodyMarker, custodyMarker.capacity, custodyMarker.data),
    output({ lock: owner }, walletCapacity - walletDebit - fee, "0x"),
  ];
  return { gross, marketFee, tx: assemble([...marketCells, ...wallet], outputs, outputsData, deps, verified.witness, fee) };
}

export function buildFixedFeeClaim(review: Omit<WalletReview, "proof"> & { marketCells: readonly [LiveCell, LiveCell] }) {
  const { marketCells, wallet, quantity, deps, fee } = review;
  const owner = ccc.Script.from(review.owner);
  const [market, marker] = marketCells;
  const walletCapacity = funding(wallet, marketCells, owner, fee);
  const state = decodeFixedMarketState(ccc.Script.from(market.lock).args, market.data);
  if (!state.fees || market.capacity !== state.terms.capacityFloor + state.reserve + state.accrued) {
    throw Error("Market fees are unavailable for this state");
  }
  const next = claimFixedFees(state.fees.recipients, state.fees.state, owner.hash(), quantity);
  const outputsData = [hex(ccc.bytesConcat(encodeFixedCustodyState(state.inventory, state.custodyMarker),
    encodeFixedFeeState(state.fees.recipients, next))), marker.data, "0x"];
  const outputs = [output(market, market.capacity - quantity, outputsData[0]), output(marker, marker.capacity, marker.data),
    output({ lock: owner }, walletCapacity + quantity - fee, "0x")];
  const tx = assemble([...marketCells, ...wallet], outputs, outputsData, deps, "0x", fee);
  tx.witnesses.pop();
  return tx;
}

export function buildFixedCustodyWithdrawal(review: WalletReview & { custodyCells: CustodyCells }) {
  const { custodyCells, wallet, quantity, proof, fee, deps } = review;
  const owner = ccc.Script.from(review.owner);
  const [custody, marker] = custodyCells;
  const walletCapacity = funding(wallet, custodyCells, owner, fee);
  const state = decodeFixedCustodyState(ccc.bytesFrom(custody.data));
  if (quantity <= 0n || quantity > state.amount || !custody.type) throw Error("Invalid withdrawal amount");
  const verified = custodyProof(proof, state.root, owner.hash(), 5, -quantity);
  const tokenData = new Uint8Array(16);
  writeFixedMarketLE(tokenData, 0, 16, quantity);
  const type = ccc.Script.from(custody.type);
  const tokenCapacity = minimumCapacity(owner, type, tokenData.length);
  const outputsData = [ccc.hexFrom(encodeFixedCustodyState(state.amount - quantity, verified.root)),
    marker.data, ccc.hexFrom(tokenData), "0x"];
  const outputs = [
    output(custody, custody.capacity, outputsData[0]),
    output(marker, marker.capacity, marker.data),
    output({ lock: owner, type }, tokenCapacity, outputsData[2]),
    output({ lock: owner }, walletCapacity - tokenCapacity - fee, "0x"),
  ];
  return { tokenCapacity, tx: assemble([...custodyCells, ...wallet], outputs, outputsData, deps, verified.witness, fee) };
}
