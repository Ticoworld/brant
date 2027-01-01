import { ccc } from "@ckb-ccc/core";
import { assembleFundedTransaction, balanceFundedAssets, fundedLE as le, fundedOccupiedCapacity as occupied,
  fundedPointBytes as pointBytes, fundedTokenAmount, plainTokenProfile, readFundedLE as read,
  type FundedOutput, type FundedWallet, type OrderCell } from "./funded-orders.ts";
import { canonicalFundedTransaction, findFundedSpender, fundedOutputOf, fundedRpcPoint, type FundedRpc } from "./funded-order-recovery.ts";

export type VaultLevel = { side: "ask" | "bid"; total: bigint; remaining: bigint; quote: bigint };
type Book = { maker: string; asset: string; parent: OrderCell["outPoint"] | null; slot: bigint; levels: readonly VaultLevel[] };
export type LiveVault = { cell: OrderCell; book: Book };
type VaultFunding = FundedWallet & { codeHash: string; type: ccc.ScriptLike };

const header = ({ maker, asset, parent, slot }: Book) => `03${maker.slice(2)}${asset.slice(2)}${parent ? pointBytes(parent) : "00".repeat(36)}${le(slot, 4)}`;
const row = (level: VaultLevel) => `${level.side === "ask" ? "00" : "01"}${le(level.total, 16)}${le(level.remaining, 16)}${le(level.quote, 8)}`;
const ledgerRoot = (book: Book) => ccc.hashCkb(`0x${book.levels.map(row).join("")}`).slice(2);
const vaultLock = (codeHash: string, book: Book) => ccc.Script.from({ codeHash, hashType: "data1",
  args: `0x03${ccc.hashCkb(`0x${header(book)}${ledgerRoot(book)}`).slice(2)}` });

const PUBLICATION_MAGIC = "0x42324d56";
// Standard CKB secp limits each witness it signs to 32 KiB. The signed
// extra witnesses can carry an arbitrary number of ordered chunks.
const PUBLICATION_CHUNK = 2 * (32_768 - 4);
function publicationWitnesses(book: Book) {
  const encoded = header(book) + book.levels.map(row).join("");
  const witnesses: string[] = [];
  for (let offset = 0; offset < encoded.length; offset += PUBLICATION_CHUNK) {
    witnesses.push(PUBLICATION_MAGIC + encoded.slice(offset, offset + PUBLICATION_CHUNK));
  }
  return witnesses;
}

function cumulative(level: VaultLevel, remaining: bigint) {
  if (level.total <= 0n || remaining < 0n || remaining > level.total || level.quote <= 0n) throw Error("Invalid vault level");
  return (level.quote * (level.total - remaining) + (level.side === "ask" ? level.total - 1n : 0n)) / level.total;
}

function quoteLevel(level: VaultLevel, quantity: bigint) {
  const remaining = level.remaining - quantity;
  if (quantity < 0n || remaining < 0n) throw Error("Fill exceeds executable level");
  const grossBefore = cumulative(level, level.remaining);
  const grossAfter = cumulative(level, remaining);
  const gross = grossAfter - grossBefore;
  if (quantity && (!gross || (remaining && grossAfter === level.quote))) throw Error("Fill would round to zero gross");
  return { remaining, gross, grossBefore, grossAfter };
}

function liabilities(book: Book) {
  let tokens = 0n, capacity = 0n;
  for (const level of book.levels) {
    const executed = cumulative(level, level.remaining);
    if (level.side === "ask") tokens += level.remaining;
    else capacity += level.quote - executed;
  }
  return { tokens, capacity };
}

function checkedVault(live: LiveVault, codeHash: string, type: ccc.ScriptLike) {
  const { cell, book } = live;
  plainTokenProfile(type);
  if (!vaultLock(codeHash, book).eq(cell.lock) || book.slot !== BigInt(cell.outPoint.index) ||
      !cell.type || !ccc.Script.from(type).eq(cell.type) || ccc.Script.from(type).hash() !== book.asset) {
    throw Error("Vault opening, asset or position differs from the cell commitment");
  }
  const funded = fundedTokenAmount(cell), floor = occupied(cell.lock, type, cell.data);
  const owed = liabilities(book);
  if (funded < owed.tokens || cell.capacity < floor + owed.capacity) throw Error("Vault liabilities exceed collateral");
  return { funded, floor };
}

function exitWitness(live: LiveVault, authorizer: number) {
  return ccc.WitnessArgs.from({ lock: `0x01${le(BigInt(authorizer), 4)}${header(live.book)}${ledgerRoot(live.book)}` }).toHex();
}

export function buildVaultPublication(input: VaultFunding & { levels: readonly VaultLevel[]; replacing?: LiveVault }) {
  const maker = ccc.Script.from(input.owner).hash();
  const type = ccc.Script.from(input.type);
  plainTokenProfile(type);
  const book = { maker, asset: type.hash(), parent: null, slot: 0n, levels: input.levels };
  if (!book.levels.length) throw Error("Vault needs at least one level");
  const owed = liabilities(book), lock = vaultLock(input.codeHash, book);
  const data = `0x${le(owed.tokens, 16)}`;
  const capacity = occupied(lock, type, data) + owed.capacity;
  const fixed = input.replacing ? [input.replacing.cell] : [];
  const witnesses = input.replacing ? [exitWitness(input.replacing, 1)] : [];
  if (input.replacing && input.replacing.book.maker !== maker) throw Error("Vault replacement requires the maker");
  const existing = input.replacing ? checkedVault(input.replacing, input.codeHash, type).funded : 0n;
  const outputs: FundedOutput[] = [{ lock, type, data, capacity }];
  balanceFundedAssets(input.wallet, new Map([[book.asset, { type, amount: existing - owed.tokens }]]), outputs, input.owner);
  return { ...assembleFundedTransaction(input, fixed, outputs, witnesses, publicationWitnesses(book)),
    book, occupied: occupied(lock, type, data), liabilities: owed };
}

function fillVault(live: LiveVault, quantities: readonly bigint[], slot: bigint, codeHash: string, type: ccc.ScriptLike) {
  const { cell, book } = live;
  const { funded, floor } = checkedVault(live, codeHash, type);
  if (book.levels.length !== quantities.length || !quantities.some(quantity => quantity > 0n)) throw Error("Invalid vault fill vector");
  let earned = 0n, spent = 0n, sold = 0n, bought = 0n;
  const levels = book.levels.map((level, index) => {
    const quantity = quantities[index];
    const { remaining, gross } = quoteLevel(level, quantity);
    if (level.side === "ask") { earned += gross; sold += quantity; }
    else { spent += gross; bought += quantity; }
    return { ...level, remaining };
  });
  const next = { ...book, parent: cell.outPoint, slot, levels };
  const tokens = funded - sold + bought, capacity = cell.capacity - spent + earned;
  const owed = liabilities(next);
  if (tokens < owed.tokens || capacity < floor + owed.capacity) throw Error("Successor would be insolvent");
  const output = { lock: vaultLock(codeHash, next), type, data: `0x${le(tokens, 16)}`, capacity };
  return { book: next, output, askGross: earned, bidGross: spent, tokenDelta: sold - bought };
}

export function quoteMakerVault(live: LiveVault, quantities: readonly bigint[], codeHash: string, type: ccc.ScriptLike) {
  const filled = fillVault(live, quantities, 0n, codeHash, type);
  const grossBefore = live.book.levels.reduce((sum, level) => sum + cumulative(level, level.remaining), 0n);
  return { ...filled, grossBefore, grossAfter: grossBefore + filled.askGross + filled.bidGross };
}

export function buildVaultSweep(input: VaultFunding & { fills: readonly { live: LiveVault; quantities: readonly bigint[] }[];
  sparseWitness?: boolean }) {
  if (!input.fills.length) throw Error("Sweep needs at least one vault");
  const asset = ccc.Script.from(input.type).hash();
  const outputs: FundedOutput[] = [], witnesses: string[] = [];
  const states = input.fills.map(({ live, quantities }, index) => {
    const next = fillVault(live, quantities, BigInt(index), input.codeHash, input.type);
    outputs.push(next.output);
    const fills = quantities.flatMap((quantity, position) => quantity ? [le(BigInt(position), 4) + le(quantity, 16)] : []);
    const sparse = input.sparseWitness && 4 + fills.length * 20 < quantities.length * 16;
    const rows = sparse ? le(BigInt(quantities.length), 4) + live.book.levels.map(row).join("") + fills.join("") :
      live.book.levels.map((level, position) => row(level) + le(quantities[position], 16)).join("");
    witnesses.push(ccc.WitnessArgs.from({ lock: `0x${sparse ? "02" : "00"}${le(BigInt(index), 4)}${header(live.book)}${rows}` }).toHex());
    return next;
  });
  balanceFundedAssets(input.wallet, new Map([[asset, { type: input.type,
    amount: states.reduce((sum, state) => sum + state.tokenDelta, 0n) }]]), outputs, input.owner);
  return { ...assembleFundedTransaction(input, input.fills.map(fill => fill.live.cell), outputs, witnesses), states };
}

function readVaultFills(lock: string, book: Book) {
  if (!lock.startsWith(header(book), 10)) throw Error("Committed vault transition does not match the recovered book");
  if (lock.startsWith("00") && lock.length === 220 + book.levels.length * 114) {
    return book.levels.map((_, index) => read(lock.slice(302 + index * 114, 334 + index * 114)));
  }
  const start = 228 + book.levels.length * 82;
  if (!lock.startsWith("02") || lock.length <= start || (lock.length - start) % 40 ||
      read(lock.slice(220, 228)) !== BigInt(book.levels.length) ||
      lock.slice(228, start) !== book.levels.map(row).join("")) throw Error("Invalid committed sparse vault transition");
  const quantities = book.levels.map(() => 0n);
  let previous = -1;
  for (let offset = start; offset < lock.length; offset += 40) {
    const position = Number(read(lock.slice(offset, offset + 8)));
    const quantity = read(lock.slice(offset + 8, offset + 40));
    if (position <= previous || position >= quantities.length || !quantity) throw Error("Invalid sparse vault position");
    quantities[position] = quantity;
    previous = position;
  }
  return quantities;
}

export function buildVaultExit(input: VaultFunding & { live: LiveVault }) {
  const { live } = input;
  if (ccc.Script.from(input.owner).hash() !== live.book.maker) throw Error("Vault exit requires the maker");
  const { funded } = checkedVault(live, input.codeHash, input.type);
  const outputs: FundedOutput[] = [];
  balanceFundedAssets(input.wallet, new Map([[live.book.asset, { type: input.type, amount: funded }]]), outputs, input.owner);
  return assembleFundedTransaction(input, [live.cell], outputs, [exitWitness(live, 1)]);
}

function readBook(opening: string): Book {
  if (!opening.startsWith("03") || opening.length < 210 || (opening.length - 210) % 82) throw Error("Invalid vault book encoding");
  const levels: VaultLevel[] = [];
  for (let index = 210; index < opening.length; index += 82) {
    const data = opening.slice(index, index + 82), side = data.slice(0, 2);
    if (side !== "00" && side !== "01") throw Error("Invalid vault side");
    levels.push({ side: side === "00" ? "ask" : "bid", total: read(data.slice(2, 34)), remaining: read(data.slice(34, 66)), quote: read(data.slice(66)) });
  }
  const parent = opening.slice(130, 202);
  return { maker: `0x${opening.slice(2, 66)}`, asset: `0x${opening.slice(66, 130)}`, slot: read(opening.slice(202, 210)),
    parent: /^0+$/.test(parent) ? null : { txHash: `0x${parent.slice(0, 64)}`, index: ccc.numToHex(read(parent.slice(64))) }, levels };
}

export async function recoverMakerVault(rpc: FundedRpc, input: { genesis: string; codeHash: string; type: ccc.ScriptLike;
  root: OrderCell["outPoint"]; collectorFees?: boolean; depthSnapshot?:boolean }) {
  const [genesis, tip, index] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (genesis !== input.genesis || !tip?.hash || !index?.block_hash ||
      (tip.hash !== index.block_hash && (!input.depthSnapshot ||
        await rpc("get_block_hash", [index.block_number]) !== index.block_hash))) throw Error("Wrong vault network or unsynchronized indexer");
  const tx = await canonicalFundedTransaction(rpc, input.root.txHash);
  const cell = fundedOutputOf(tx, Number(BigInt(input.root.index)));
  const publication = tx.witnesses.slice(tx.inputs.length).filter(witness => witness.startsWith(PUBLICATION_MAGIC));
  if (!publication.length) throw Error("Missing canonical vault publication");
  const book = readBook(publication.map(witness => witness.slice(PUBLICATION_MAGIC.length)).join(""));
  if (book.parent) throw Error("Recovery requires a vault publication");
  let authorized = false;
  for (const { previous_output } of tx.inputs) {
    if (/^0x0{64}$/.test(previous_output.tx_hash)) continue;
    const source = await canonicalFundedTransaction(rpc, previous_output.tx_hash);
    if (ccc.Script.from(fundedOutputOf(source, Number(BigInt(previous_output.index))).lock).hash() === book.maker) {
      authorized = true;
      break;
    }
  }
  if (!authorized) throw Error("Vault publication lacks a maker input");
  let live = { cell, book }, transitions = 0, state: "live" | "closed";
  for (;;) {
    checkedVault(live, input.codeHash, input.type);
    const status = await rpc("get_live_cell", [fundedRpcPoint(live.cell.outPoint), true]);
    if (status.status === "live") {
      const { output, data } = status.cell;
      if (BigInt(output.capacity) !== live.cell.capacity || data.content !== live.cell.data ||
          output.lock.code_hash !== input.codeHash || output.lock.hash_type !== "data1" ||
          output.lock.args !== ccc.Script.from(live.cell.lock).args || !output.type ||
          !ccc.Script.from(input.type).eq({ codeHash: output.type.code_hash, hashType: output.type.hash_type, args: output.type.args })) {
        throw Error("Live vault differs from its canonical output");
      }
      state = "live";
      break;
    }
    const { tx: spender, input: slot } = await findFundedSpender(rpc, live.cell);
    const lock = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(spender.witnesses[slot])).lock?.slice(2) ?? "";
    if (lock.startsWith("01")) { state = "closed"; break; }
    const quantities = readVaultFills(input.collectorFees ? lock.slice(0, 220) + lock.slice(300) : lock, live.book);
    const outputIndex = read(lock.slice(2, 10));
    const next = fillVault(live, quantities, outputIndex, input.codeHash, input.type);
    const actual = fundedOutputOf(spender, Number(outputIndex));
    if (!next.output.lock.eq(actual.lock) || next.output.capacity !== actual.capacity || next.output.data !== actual.data) {
      throw Error("Canonical vault successor differs from the authorized transition");
    }
    live = { cell: actual, book: next.book };
    transitions++;
  }
  const [end, indexEnd] = await Promise.all([rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (end.hash !== tip.hash || indexEnd?.block_hash !== tip.hash) {
    if (!input.depthSnapshot || await rpc("get_block_hash", [tip.number]) !== tip.hash ||
        (state==="live"&&(await rpc("get_live_cell", [fundedRpcPoint(live.cell.outPoint), false, true]))?.status!=="live")) {
      throw Error("Chain advanced during vault recovery");
    }
  }
  return { ...live, state, transitions };
}

/** Locate a vault publication by following canonical inputs at each successor.
 * The complete opening and each fill are checked again by forward recovery. */
async function findVaultPublication(rpc: FundedRpc, point: OrderCell["outPoint"], codeHash: string) {
  let current = point;
  for (;;) {
    const tx = await canonicalFundedTransaction(rpc, current.txHash);
    const cell = fundedOutputOf(tx, Number(BigInt(current.index)));
    const lock = ccc.Script.from(cell.lock);
    if (lock.codeHash !== codeHash || lock.hashType !== "data1" || !/^0x03[0-9a-f]{64}$/.test(lock.args)) {
      throw Error("Vault lineage points outside the selected contract");
    }
    const publications = tx.witnesses.slice(tx.inputs.length).filter(witness => witness.startsWith(PUBLICATION_MAGIC));
    if (publications.length) {
      const book = readBook(publications.map(witness => witness.slice(PUBLICATION_MAGIC.length)).join(""));
      if (book.slot === BigInt(current.index) && !book.parent && vaultLock(codeHash, book).eq(lock)) return current;
    }
    let parent: OrderCell["outPoint"] | undefined;
    for (const [slot, { previous_output }] of tx.inputs.entries()) {
      let opening;
      try {
        opening = tx.witnesses[slot] && ccc.WitnessArgs.fromBytes(ccc.bytesFrom(tx.witnesses[slot])).lock?.slice(2);
      } catch { continue; }
      if (!opening || opening.length < 220 || !["00", "02"].includes(opening.slice(0, 2)) ||
          read(opening.slice(2, 10)) !== BigInt(current.index)) continue;
      const source = await canonicalFundedTransaction(rpc, previous_output.tx_hash);
      const sourceCell = fundedOutputOf(source, Number(BigInt(previous_output.index)));
      const sourceLock = ccc.Script.from(sourceCell.lock);
      if (sourceLock.codeHash !== codeHash || sourceLock.hashType !== "data1") continue;
      if (parent) throw Error("Ambiguous canonical vault parent");
      parent = sourceCell.outPoint;
    }
    if (!parent) throw Error("Vault has no canonical publication or parent");
    current = parent;
  }
}

export async function discoverMakerVaultDepth(rpc: FundedRpc, input: { genesis: string; codeHash: string; type: ccc.ScriptLike;
  side: "ask" | "bid"; quantity?: bigint; cursor?: string; collectorFees?: boolean }) {
  plainTokenProfile(input.type);
  const [genesis, tip, indexed] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (genesis !== input.genesis || !tip?.hash || !indexed?.block_hash ||
      (tip.hash!==indexed.block_hash&&await rpc("get_block_hash", [indexed.block_number])!==indexed.block_hash)) {
    throw Error("Wrong network or stale vault indexer");
  }
  const type = ccc.Script.from(input.type);
  const page = await rpc("get_cells", [{
    script: { code_hash: type.codeHash, hash_type: type.hashType, args: type.args },
    script_type: "type", script_search_mode: "exact",
    filter: { script: { code_hash: input.codeHash, hash_type: "data1", args: "0x03" } },
  }, "asc", "0x64", input.cursor ?? null]);
  if (!Array.isArray(page?.objects)) throw Error("Vault indexer returned an invalid page");
  // Discovery and forward replay can read the same committed block. Cache
  // block bodies for this quote only, and always recheck canonical hashes.
  const blocks = new Map<string, Promise<unknown>>();
  const replay:FundedRpc=(method,params)=>{
    if(method!=="get_block"||typeof params?.[0]!=="string")return rpc(method,params);
    const hash=params[0];
    let block=blocks.get(hash);
    if(!block){block=rpc(method,params);blocks.set(hash,block);}
    return block;
  };
  const entries = [];
  for (const { out_point } of page.objects) {
    const point = { txHash: out_point.tx_hash as string, index: out_point.index as string };
    try {
      const root = await findVaultPublication(replay, point, input.codeHash);
      const recovered = await recoverMakerVault(replay, { ...input, root, depthSnapshot:true });
      if (recovered.state !== "live" || !ccc.OutPoint.from(point).eq(recovered.cell.outPoint)) continue;
      const levels = recovered.book.levels.flatMap((level, position) => {
        if (level.side !== input.side || !level.remaining) return [];
        const quantity = input.quantity === undefined || input.quantity > level.remaining ? level.remaining : input.quantity;
        try {
          const { gross, grossBefore, grossAfter } = quoteLevel(level, quantity);
          return [{ position, outPoint: point, quantity, gross, grossBefore, grossAfter }];
        } catch {
          return [];
        }
      });
      entries.push({ root, outPoint: point, collateral: { capacity: recovered.cell.capacity, tokens: fundedTokenAmount(recovered.cell) },
        fundedBook: liabilities(recovered.book), levels });
    } catch (error) {
      entries.push({ rejected: point, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  const [end, indexEnd] = await Promise.all([rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (end?.hash !== tip.hash || indexEnd?.block_hash !== tip.hash) {
    // A new block can extend the same indexed snapshot while recovery is in
    // flight. Authenticate that snapshot and recheck its quoted outpoints.
    if (await rpc("get_block_hash", [tip.number]) !== tip.hash) throw Error("Chain reorganized during vault discovery");
    const checked = await Promise.all(entries.map(async entry => {
      if (!entry.outPoint) return entry;
      const live = await rpc("get_live_cell", [fundedRpcPoint(entry.outPoint), false, true]);
      return live?.status === "live" ? entry : undefined;
    }));
    return { entries: checked.filter(entry => entry !== undefined),
      cursor: page.objects.length ? page.last_cursor as string : undefined, tip: tip.hash as string };
  }
  return { entries, cursor: page.objects.length ? page.last_cursor as string : undefined, tip: tip.hash as string };
}
