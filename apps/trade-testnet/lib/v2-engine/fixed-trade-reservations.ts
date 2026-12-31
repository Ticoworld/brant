import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

type Point = { txHash: string; index: string };
type Scope = { genesis: string; owner: string };
type Reservation = Scope & { id: string; txHash: string };
type Rpc = (method: string, params: unknown[]) => Promise<unknown>;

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

function pointKey({ txHash, index }: Point) {
  const outputIndex = BigInt(index);
  if (!hashPattern.test(txHash) || outputIndex < 0n || outputIndex > 0xffffffffn) throw Error("Invalid funding outpoint");
  return `${txHash}:${outputIndex}`;
}

/** Use the same persistent SQLite database as the application funding journal.
 * One transaction reserves the complete input group or leaves no reservation.
 * A submitted attempt holds its inputs until canonical reconciliation. */
export function fixedTradeReservations(db: DatabaseSync) {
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
    db.prepare(`DELETE FROM phase2_trade_funding WHERE review_id IN (
      SELECT id FROM phase2_trade_review WHERE submitted=0 AND expires_at<=?)`).run(now);
    db.prepare("DELETE FROM phase2_trade_review WHERE submitted=0 AND expires_at<=?").run(now);
  }
  function owned(handle: Reservation) {
    return db.prepare(`SELECT submitted FROM phase2_trade_review
      WHERE id=? AND genesis=? AND owner=? AND tx_hash=?`).get(handle.id, handle.genesis, handle.owner, handle.txHash);
  }
  function drop(handle: Reservation) {
    db.prepare("DELETE FROM phase2_trade_funding WHERE review_id=?").run(handle.id);
    db.prepare("DELETE FROM phase2_trade_review WHERE id=?").run(handle.id);
  }
  return {
    points(scope: Scope, except?: Reservation) {
      return atomic(() => {
        cleanup(Date.now());
        const skip = except && except.genesis === scope.genesis && except.owner === scope.owner && owned(except) ? except.id : "";
        const rows = db.prepare(`SELECT f.point FROM phase2_trade_funding f JOIN phase2_trade_review r
          ON r.id=f.review_id WHERE f.genesis=? AND r.owner=? AND r.id!=?`).all(scope.genesis, scope.owner, skip);
        return new Set(rows.map(row => String(row.point)));
      });
    },
    reserve(scope: Scope, txHash: string, funding: readonly Point[]) {
      if (!hashPattern.test(scope.genesis) || !hashPattern.test(scope.owner) || !hashPattern.test(txHash)) {
        throw Error("Invalid reviewed funding identity");
      }
      const points = new Set(funding.map(pointKey));
      if (!points.size || points.size !== funding.length) throw Error("Duplicate or empty funding group");
      return atomic(() => {
        const now = Date.now();
        cleanup(now);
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
        db.prepare("INSERT INTO phase2_trade_review VALUES (?,?,?,?,?,0)").run(handle.id, scope.genesis, scope.owner, txHash, now + 15 * 60_000);
        const insert = db.prepare("INSERT INTO phase2_trade_funding VALUES (?,?,?)");
        for (const point of points) insert.run(scope.genesis, point, handle.id);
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
    markSubmitted(handle: Reservation) {
      atomic(() => {
        cleanup(Date.now());
        if (!owned(handle)) throw Error("Funding reservation expired or changed");
        db.prepare("UPDATE phase2_trade_review SET submitted=1 WHERE id=?").run(handle.id);
      });
    },
    releaseUnsigned(handle: Reservation) {
      atomic(() => {
        const current = owned(handle);
        if (!current) return;
        if (current.submitted) throw Error("Submitted funding needs canonical reconciliation");
        drop(handle);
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
        drop(handle);
        return true;
      });
    },
  };
}
