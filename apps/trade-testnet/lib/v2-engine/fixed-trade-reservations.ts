import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { canonicalFundedTransaction, findFundedSpender, fundedOutputOf, fundedRpcPoint } from "./funded-order-recovery.ts";

type Point = { txHash: string; index: string };
type Scope = { genesis: string; owner: string };
export type FixedTradeReservation = Scope & { id: string; txHash: string };
type Reservation = FixedTradeReservation;
type Outcome = { state: "confirmed" | "competing-spend"; txHash: string } | { state: "released" };
type Rpc = (method: string, params: unknown[]) => Promise<unknown>;
type RpcInput = { previous_output: { tx_hash: string; index: string } };

const hashPattern = /^0x[0-9a-f]{64}$/;

function tableExists(db: DatabaseSync, name: string) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

export function activeFixedTradeFunding(db: DatabaseSync, genesis: string, owner?: string) {
  if (!tableExists(db, "phase2_trade_funding")) return [];
  const rows = db.prepare(`SELECT f.point FROM phase2_trade_funding f JOIN phase2_trade_review r
    ON r.id=f.review_id WHERE f.genesis=? AND (? IS NULL OR r.owner=?)
    AND (r.submitted=1 OR r.expires_at>?)`).all(genesis, owner ?? null, owner ?? null, Date.now());
  return rows.map(row => String(row.point));
}

/** Funding of submitted transactions only. An unsigned review holds nothing on chain. */
export function submittedFixedTradeFunding(db: DatabaseSync, genesis: string, owner: string) {
  if (!tableExists(db, "phase2_trade_funding")) return [];
  return db.prepare(`SELECT f.point FROM phase2_trade_funding f JOIN phase2_trade_review r
    ON r.id=f.review_id WHERE f.genesis=? AND r.owner=? AND r.submitted=1`).all(genesis, owner).map(row => String(row.point));
}

function pointKey({ txHash, index }: Point) {
  const outputIndex = BigInt(index);
  if (!hashPattern.test(txHash) || outputIndex < 0n || outputIndex > 0xffffffffn) throw Error("Invalid funding outpoint");
  return `${txHash}:${outputIndex}`;
}

/** Use the same persistent SQLite database as the application funding journal.
 * One transaction reserves the complete input group or leaves no reservation.
 * A submitted attempt holds its inputs until canonical reconciliation. */
export function fixedTradeReservations(db: DatabaseSync, onClose?: (handle: Reservation, outcome: Outcome) => void) {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS phase2_trade_review (
      id TEXT PRIMARY KEY, genesis TEXT NOT NULL, owner TEXT NOT NULL, tx_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL, submitted INTEGER NOT NULL CHECK (submitted IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS phase2_trade_funding (
      genesis TEXT NOT NULL, point TEXT NOT NULL, review_id TEXT NOT NULL,
      PRIMARY KEY (genesis, point)
    );
    CREATE INDEX IF NOT EXISTS phase2_funding_by_review ON phase2_trade_funding (review_id);
    CREATE TABLE IF NOT EXISTS phase2_review_inputs (
      review_id TEXT NOT NULL, point TEXT NOT NULL, PRIMARY KEY (review_id, point)
    );
  `);
  function atomic<T>(apply: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = apply();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function cleanup(now: number) {
    db.prepare(`DELETE FROM phase2_review_inputs WHERE review_id IN (
      SELECT id FROM phase2_trade_review WHERE submitted=0 AND expires_at<=?)`).run(now);
    db.prepare(`DELETE FROM phase2_trade_funding WHERE review_id IN (
      SELECT id FROM phase2_trade_review WHERE submitted=0 AND expires_at<=?)`).run(now);
    db.prepare("DELETE FROM phase2_trade_review WHERE submitted=0 AND expires_at<=?").run(now);
  }
  function owned(handle: Reservation) {
    return db.prepare(`SELECT submitted FROM phase2_trade_review
      WHERE id=? AND genesis=? AND owner=? AND tx_hash=?`).get(handle.id, handle.genesis, handle.owner, handle.txHash);
  }
  function drop(handle: Reservation, outcome: Outcome) {
    db.prepare("DELETE FROM phase2_review_inputs WHERE review_id=?").run(handle.id);
    db.prepare("DELETE FROM phase2_trade_funding WHERE review_id=?").run(handle.id);
    db.prepare("DELETE FROM phase2_trade_review WHERE id=?").run(handle.id);
    onClose?.(handle, outcome);
  }
  function watchedPoints(handle: Reservation) {
    const inputs = db.prepare("SELECT point FROM phase2_review_inputs WHERE review_id=?").all(handle.id);
    // Older bookings tracked only wallet inputs. Those outpoints still provide proof of a conflict.
    return (inputs.length ? inputs : db.prepare("SELECT point FROM phase2_trade_funding WHERE review_id=?").all(handle.id))
      .map(row => String(row.point));
  }
  const journal = {
    /** Funding held by submitted transactions. Unsigned reviews do not reduce a balance. */
    submittedPoints(scope: Scope) {
      return new Set(db.prepare(`SELECT f.point FROM phase2_trade_funding f JOIN phase2_trade_review r
        ON r.id=f.review_id WHERE f.genesis=? AND r.owner=? AND r.submitted=1`).all(scope.genesis, scope.owner).map(row => String(row.point)));
    },
    points(scope: Scope, except?: Reservation) {
      return atomic(() => {
        cleanup(Date.now());
        const skip = except && except.genesis === scope.genesis && except.owner === scope.owner && owned(except) ? except.id : "";
        const rows = db.prepare(`SELECT f.point FROM phase2_trade_funding f JOIN phase2_trade_review r
          ON r.id=f.review_id WHERE f.genesis=? AND r.owner=? AND r.id!=?`).all(scope.genesis, scope.owner, skip);
        return new Set(rows.map(row => String(row.point)));
      });
    },
    reserve(scope: Scope, txHash: string, funding: readonly Point[], reviewedInputs: readonly Point[] = funding,
      onReserve?: (handle: Reservation, expiresAt: number) => void, options: { replace?: readonly string[]; takeover?: boolean } = {}) {
      if (!hashPattern.test(scope.genesis) || !hashPattern.test(scope.owner) || !hashPattern.test(txHash)) {
        throw Error("Invalid reviewed funding identity");
      }
      const points = new Set(funding.map(pointKey));
      if (!points.size || points.size !== funding.length) throw Error("Duplicate or empty funding group");
      const inputs = new Set(reviewedInputs.map(pointKey));
      if (inputs.size !== reviewedInputs.length || [...points].some(point => !inputs.has(point))) throw Error("Invalid reviewed input group");
      return atomic(() => {
        const now = Date.now();
        cleanup(now);
        const unsigned = db.prepare(`SELECT id, genesis, owner, tx_hash AS txHash FROM phase2_trade_review
          WHERE id=? AND genesis=? AND owner=? AND submitted=0`);
        const holder = db.prepare("SELECT review_id AS id FROM phase2_trade_funding WHERE genesis=? AND point=?");
        const superseded = new Set(options.replace ?? []);
        // Only the owner's unsigned reviews can be replaced. A submitted review keeps its inputs.
        if (options.takeover) for (const point of points) {
          const held = holder.get(scope.genesis, point);
          if (held) superseded.add(String(held.id));
        }
        for (const id of superseded) {
          const prior = unsigned.get(id, scope.genesis, scope.owner) as Reservation | undefined;
          if (prior) drop({ ...prior }, { state: "released" });
        }
        const alreadyReserved = db.prepare("SELECT 1 FROM phase2_trade_funding WHERE genesis=? AND point=?");
        const launch = tableExists(db, "atomic_launch_funding") ?
          db.prepare("SELECT 1 FROM atomic_launch_funding WHERE point=?") : undefined;
        const legacy = tableExists(db, "shared_launch") ?
          db.prepare("SELECT 1 FROM shared_launch WHERE anchor_key=?") : undefined;
        for (const point of points) {
          const launchPoint = `${scope.genesis}:${point}`;
          if (alreadyReserved.get(scope.genesis, point) || launch?.get(launchPoint) || legacy?.get(launchPoint)) {
            throw Error("Funding input is reserved");
          }
        }
        const handle = { ...scope, txHash, id: randomUUID() };
        const expiresAt = now + 15 * 60_000;
        db.prepare("INSERT INTO phase2_trade_review VALUES (?,?,?,?,?,0)").run(handle.id, scope.genesis, scope.owner, txHash, expiresAt);
        const insert = db.prepare("INSERT INTO phase2_trade_funding VALUES (?,?,?)");
        for (const point of points) insert.run(scope.genesis, point, handle.id);
        const addInput = db.prepare("INSERT INTO phase2_review_inputs VALUES (?,?)");
        for (const point of inputs) addInput.run(handle.id, point);
        onReserve?.(handle, expiresAt);
        return handle;
      });
    },
    assertUnsigned(handle: Reservation, funding: readonly Point[]) {
      const expected = new Set(funding.map(pointKey));
      atomic(() => {
        cleanup(Date.now());
        const current = owned(handle);
        const rows = db.prepare("SELECT point FROM phase2_trade_funding WHERE genesis=? AND review_id=?")
          .all(handle.genesis, handle.id);
        if (!current || current.submitted || expected.size !== funding.length || rows.length !== expected.size ||
            rows.some(row => !expected.has(String(row.point)))) throw Error("Funding reservation expired or changed");
      });
    },
    markSubmitted(handle: Reservation, onSubmit?: () => void) {
      atomic(() => {
        cleanup(Date.now());
        if (!owned(handle)) throw Error("Funding reservation expired or changed");
        db.prepare("UPDATE phase2_trade_review SET submitted=1 WHERE id=?").run(handle.id);
        onSubmit?.();
      });
    },
    releaseUnsigned(handle: Reservation) {
      atomic(() => {
        const current = owned(handle);
        if (!current) return;
        if (current.submitted) throw Error("Submitted funding needs canonical reconciliation");
        drop(handle, { state: "released" });
      });
    },
    async reconcile(handle: Reservation, rpc: Rpc) {
      if (!owned(handle)?.submitted) return false;
      const [genesis, record] = await Promise.all([rpc("get_block_hash", ["0x0"]),
        rpc("get_transaction", [handle.txHash]) as Promise<{
          tx_status?: { status: string; block_hash?: string; block_number?: string };
          transaction?: { hash: string };
        } | null>]);
      if (genesis !== handle.genesis || record?.tx_status?.status !== "committed" ||
          record.transaction?.hash !== handle.txHash || !record.tx_status.block_hash ||
          !record.tx_status.block_number ||
          await rpc("get_block_hash", [record.tx_status.block_number]) !== record.tx_status.block_hash) return false;
      return atomic(() => {
        if (!owned(handle)?.submitted) return false;
        drop(handle, { state: "confirmed", txHash: handle.txHash });
        return true;
      });
    },
    async reconcileCompetingSpend(handle: Reservation, competingTx: string, rpc: Rpc) {
      if (!hashPattern.test(competingTx) || competingTx === handle.txHash || !owned(handle)?.submitted) return false;
      const points = new Set(watchedPoints(handle));
      const [genesis, receipt, tip] = await Promise.all([
        rpc("get_block_hash", ["0x0"]), rpc("get_transaction", [competingTx, "0x1"]) as Promise<{
          tx_status?: { status: string; block_hash?: string; block_number?: string };
        } | null>, rpc("get_tip_header", []) as Promise<{ hash?: string } | null>,
      ]);
      const status = receipt?.tx_status;
      if (genesis !== handle.genesis || !tip?.hash || status?.status !== "committed" || !status.block_hash || !status.block_number) return false;
      const block = await rpc("get_block", [status.block_hash]) as {
        header?: { hash?: string; number?: string }; transactions?: { hash: string; inputs: RpcInput[] }[];
      } | null;
      if (block?.header?.hash !== status.block_hash || block.header.number !== status.block_number) return false;
      const tx = block.transactions?.find(entry => entry.hash === competingTx);
      if (!tx?.inputs.some(({ previous_output }) => points.has(pointKey({ txHash: previous_output.tx_hash, index: previous_output.index })))) return false;
      const [canonical, end] = await Promise.all([
        rpc("get_block_hash", [status.block_number]), rpc("get_tip_header", []) as Promise<{ hash?: string } | null>,
      ]);
      if (canonical !== status.block_hash || end?.hash !== tip.hash) return false;
      return atomic(() => {
        if (!owned(handle)?.submitted) return false;
        drop(handle, { state: "competing-spend", txHash: competingTx });
        return true;
      });
    },
    async reconcileObservedConflict(handle: Reservation, rpc: Rpc): Promise<boolean> {
      if (!owned(handle)?.submitted || await rpc("get_block_hash", ["0x0"]) !== handle.genesis) return false;
      const call = (method: string, params: unknown[] = []) => rpc(method, params);
      for (const value of watchedPoints(handle)) {
        const [txHash, index] = value.split(":");
        const status = await call("get_live_cell", [fundedRpcPoint({ txHash, index }), false]) as { status?: string } | null;
        if (status?.status === "live") continue;
        try {
          const origin = await canonicalFundedTransaction(call, txHash);
          const cell = fundedOutputOf(origin, Number(BigInt(index)));
          const spender = await findFundedSpender(call, cell);
          if (await journal.reconcileCompetingSpend(handle, spender.tx.hash, rpc)) return true;
        } catch {
          // Pending, reorged, delayed or pruned history is not proof of a competing spend.
        }
      }
      return false;
    },
  };
  return journal;
}
