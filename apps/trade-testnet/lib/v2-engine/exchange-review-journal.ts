import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { cccA } from "@ckb-ccc/core/advanced";
import { fixedTradeReservations } from "./fixed-trade-reservations.ts";
import { exchangePointKey, type ExchangePoint } from "./exchange-collectors.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";
import type { OrderCell } from "./funded-orders.ts";

type State = "reviewed" | "submitted" | "confirmed" | "competing-spend" | "released" | "expired";
type Review = { tx: ccc.Transaction; inputs: readonly OrderCell[]; walletIndex: number; fee: bigint };
type Raw = ReturnType<typeof cccA.JsonRpcTransformers.transactionFrom>;
type Snapshot = { transaction: Raw; walletIndex: number; feeRate: string; fee: string };
/** A browser tab owns at most one unsigned review. Preparing another replaces it. */
export type ReviewContext = { session?: string; detail?: Record<string, unknown> };
type Row = { id: string; genesis: string; owner: string; tx_hash: string; expires_at: number; state: State;
  snapshot: string; signed: string | null; receipt: string | null };

const messages: Record<State, string> = {
  reviewed: "Ready for wallet approval.",
  submitted: "Approval is saved. Waiting for a chain receipt.",
  confirmed: "Confirmed on CKB. Wallet funding is released.",
  "competing-spend": "Another transaction used an input first. Wallet funding is released. Refresh before trading again.",
  released: "Review cancelled. Wallet funding is released.",
  expired: "Review expired. Refresh before approving.",
};

const toRaw = cccA.JsonRpcTransformers.transactionFrom;
const fromRaw = (raw: unknown) => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw as Raw));

export function exchangeReviewJournal(db: DatabaseSync, rpc: FundedRpc, genesis: string) {
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS phase23_review (
      id TEXT PRIMARY KEY, genesis TEXT NOT NULL, owner TEXT NOT NULL, tx_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL, state TEXT NOT NULL, snapshot TEXT NOT NULL, signed TEXT, receipt TEXT
    );
    CREATE INDEX IF NOT EXISTS phase23_review_owner ON phase23_review(genesis, owner, state);
    CREATE TABLE IF NOT EXISTS phase23_collector_lease (
      genesis TEXT NOT NULL, point TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(genesis, point)
    );
    CREATE INDEX IF NOT EXISTS phase23_lease_by_review ON phase23_collector_lease(id);
    CREATE TABLE IF NOT EXISTS phase24_review_context (
      id TEXT PRIMARY KEY, session TEXT, detail TEXT, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS phase24_context_by_session ON phase24_review_context(session);
  `);
  const reservations = fixedTradeReservations(db, (handle, outcome) => {
    db.prepare("UPDATE phase23_review SET state=?,receipt=?,signed=NULL WHERE id=?")
      .run(outcome.state, "txHash" in outcome ? outcome.txHash : null, handle.id);
    db.prepare("DELETE FROM phase23_collector_lease WHERE id=?").run(handle.id);
  });
  function row(id: string) {
    const value = db.prepare("SELECT * FROM phase23_review WHERE id=? AND genesis=?").get(id, genesis) as Row | undefined;
    if (!value) throw Error("Exchange review is unavailable");
    return value;
  }
  const handle = (value: Row) => ({ id: value.id, genesis, owner: value.owner, txHash: value.tx_hash });
  function sessionReviews(owner: string, session?: string) {
    return session ? db.prepare(`SELECT c.id FROM phase24_review_context c JOIN phase2_trade_review r ON r.id=c.id
      WHERE c.session=? AND r.genesis=? AND r.owner=? AND r.submitted=0`).all(session, genesis, owner).map(entry => String(entry.id)) : [];
  }
  function status(value: Row) {
    const state = value.state === "reviewed" && value.expires_at <= Date.now() ? "expired" : value.state;
    const context = db.prepare("SELECT detail,created_at FROM phase24_review_context WHERE id=?").get(value.id);
    return { id: value.id, txHash: value.tx_hash, state, message: messages[state], receipt: value.receipt,
      createdAt: context ? Number(context.created_at) : value.expires_at - 15 * 60_000,
      detail: context?.detail ? JSON.parse(String(context.detail)) as Record<string, unknown> : undefined };
  }
  async function reconcile(value: Row) {
    if (value.state !== "submitted") return status(value);
    if (!await reservations.reconcile(handle(value), rpc)) await reservations.reconcileObservedConflict(handle(value), rpc);
    return status(row(value.id));
  }
  async function deliver(value: Row) {
    const checked = await reconcile(value);
    if (checked.state !== "submitted" || !value.signed) return checked;
    if (await rpc("get_block_hash", ["0x0"]) !== genesis) throw Error("Wrong exchange chain");
    try {
      const existing = await rpc("get_transaction", [value.tx_hash, "0x1"]);
      if (["pending", "proposed", "committed"].includes(existing?.tx_status?.status)) return checked;
      const sent = await rpc("send_transaction", [JSON.parse(value.signed), "passthrough"]);
      if (sent !== value.tx_hash) throw Error("Unexpected submission hash");
    } catch {
      // An ambiguous submission retains funding until chain evidence resolves it.
      return reconcile(row(value.id));
    }
    return status(row(value.id));
  }
  return {
    walletPoints(owner: string, session?: string) {
      const points = reservations.points({ genesis, owner });
      for (const id of sessionReviews(owner, session)) {
        for (const row of db.prepare("SELECT point FROM phase2_trade_funding WHERE review_id=?").all(id)) points.delete(String(row.point));
      }
      return points;
    },
    submittedPoints(owner: string) { return reservations.submittedPoints({ genesis, owner }); },
    /** Separate collectors in a fresh submission from those an unsigned or stale review merely holds.
     * Submissions still in the transaction pool are excluded by the collector scan itself. */
    collectorHolds(owner: string, session?: string) {
      const own = new Set(sessionReviews(owner, session)), now = Date.now();
      const submitted = new Set<string>(), held = new Set<string>();
      for (const entry of db.prepare(`SELECT l.point,l.id,r.submitted,r.expires_at FROM phase23_collector_lease l
        JOIN phase2_trade_review r ON l.id=r.id WHERE l.genesis=?`).all(genesis)) {
        const fresh = Number(entry.expires_at) > now;
        if (entry.submitted && fresh) submitted.add(String(entry.point));
        else if ((entry.submitted || fresh) && !own.has(String(entry.id))) held.add(String(entry.point));
      }
      return { submitted, held };
    },
    busyShards() {
      const rows = db.prepare(`SELECT l.point FROM phase23_collector_lease l JOIN phase2_trade_review r ON l.id=r.id
        WHERE l.genesis=? AND (r.submitted=1 OR r.expires_at>?)`).all(genesis, Date.now());
      return new Set(rows.map(entry => String(entry.point)));
    },
    reserve(review: Review, owner: ccc.Script, feeRate: bigint, shards: readonly ExchangePoint[] = [], context?: ReviewContext) {
      const { tx, inputs, walletIndex, fee } = review;
      if (!Number.isSafeInteger(walletIndex) || walletIndex < 0 || walletIndex >= inputs.length || feeRate <= 0n ||
          tx.inputs.length !== inputs.length || inputs.some((cell, position) =>
            !tx.inputs[position].previousOutput.eq(cell.outPoint) || owner.eq(cell.lock) !== (position >= walletIndex)) ||
          inputs.reduce((sum, cell) => sum + cell.capacity, 0n) - tx.getOutputsCapacity() !== fee ||
          fee < tx.estimateFee(feeRate) ||
          shards.some(shard => !inputs.slice(0, walletIndex).some(cell => ccc.OutPoint.from(shard).eq(cell.outPoint)))) {
        throw Error("Exchange transaction differs from the funding or fee review");
      }
      const snapshot: Snapshot = { transaction: toRaw(tx), walletIndex, feeRate: feeRate.toString(), fee: fee.toString() };
      const points = inputs.map(cell => cell.outPoint);
      const booking = reservations.reserve({ genesis, owner: owner.hash() }, tx.hash(), points.slice(walletIndex), points, (saved, expires) => {
        db.prepare("DELETE FROM phase23_collector_lease WHERE id NOT IN (SELECT id FROM phase2_trade_review)").run();
        const now = Date.now();
        if (context) for (const point of shards) {
          // An unsigned hold yields to the review that is ready now. Its owner is asked to refresh before signing.
          db.prepare(`DELETE FROM phase23_collector_lease WHERE genesis=? AND point=? AND id NOT IN
            (SELECT id FROM phase2_trade_review WHERE submitted=1 AND expires_at>?)`).run(genesis, exchangePointKey(point), now);
        }
        const lease = db.prepare("INSERT OR IGNORE INTO phase23_collector_lease VALUES (?,?,?)");
        for (const point of shards) {
          if (!lease.run(genesis, exchangePointKey(point), saved.id).changes) throw Error("A fee collector was just reserved. Refresh the review.");
        }
        db.prepare("INSERT INTO phase23_review VALUES (?,?,?,?,?,'reviewed',?,NULL,NULL)")
          .run(saved.id, genesis, saved.owner, saved.txHash, expires, JSON.stringify(snapshot));
        if (context) db.prepare("INSERT INTO phase24_review_context VALUES (?,?,?,?)").run(saved.id, context.session ?? null,
          context.detail ? JSON.stringify(context.detail, (_, entry) => typeof entry === "bigint" ? entry.toString() : entry) : null, now);
      }, context ? { replace: sessionReviews(owner.hash(), context.session), takeover: true } : undefined);
      return { ...status(row(booking.id)), ...snapshot };
    },
    /** Confirm a saved review can still settle before asking the wallet to sign it. */
    async ready(id: string) {
      const value = row(id), current = status(value);
      if (current.state !== "reviewed") return { ...current, ready: false };
      const snapshot = JSON.parse(value.snapshot) as Snapshot;
      const lives = await Promise.all(snapshot.transaction.inputs.map(input => rpc("get_live_cell", [input.previous_output, false, true])));
      return { ...current, ready: lives.every(live => live?.status === "live") };
    },
    async status(id: string) { return reconcile(row(id)); },
    activity(owner: string) {
      const entries=db.prepare("SELECT * FROM phase23_review WHERE genesis=? AND owner=? AND state IN ('submitted','confirmed','competing-spend') ORDER BY rowid DESC")
        .all(genesis,owner) as Row[];
      return entries.map(status);
    },
    /** A review can settle without this server, when its approval reached CKB another way. Record what the chain shows. */
    settle(owner: string, txHash: string) {
      const value = db.prepare("SELECT * FROM phase23_review WHERE genesis=? AND owner=? AND tx_hash=? AND state IN ('reviewed','expired','released') ORDER BY rowid DESC LIMIT 1")
        .get(genesis, owner, txHash) as Row | undefined;
      if (!value) return false;
      if (value.state === "reviewed") reservations.releaseUnsigned(handle(value));
      db.prepare("UPDATE phase23_review SET state='confirmed',receipt=?,signed=NULL WHERE id=?").run(txHash, value.id);
      return true;
    },
    async recover(owner: string) {
      const entries = db.prepare(`SELECT * FROM phase23_review WHERE genesis=? AND owner=? AND state='submitted'`)
        .all(genesis, owner) as Row[];
      return Promise.all(entries.map(deliver));
    },
    release(id: string) {
      reservations.releaseUnsigned(handle(row(id)));
      return status(row(id));
    },
    async submit(id: string, raw?: unknown) {
      let value = row(id);
      if (value.state === "reviewed") {
        if(status(value).state==="expired")return status(value);
        if (!raw) throw Error("Wallet approval is required");
        const snapshot = JSON.parse(value.snapshot) as Snapshot;
        const reviewed = fromRaw(snapshot.transaction), signed = fromRaw(raw);
        const at = snapshot.walletIndex;
        const original = reviewed.getWitnessArgs(at), authorization = signed.getWitnessArgs(at);
        if (signed.hash() !== value.tx_hash || signed.witnesses.length !== reviewed.witnesses.length ||
            signed.witnesses.some((witness, position) => position !== at && witness !== reviewed.witnesses[position]) ||
            !authorization?.lock || authorization.lock === original?.lock ||
            (authorization.inputType ?? "0x") !== (original?.inputType ?? "0x") ||
            (authorization.outputType ?? "0x") !== (original?.outputType ?? "0x") ||
            signed.estimateFee(BigInt(snapshot.feeRate)) > BigInt(snapshot.fee)) throw Error("Wallet approval differs from the saved review");
        if (await rpc("get_block_hash", ["0x0"]) !== genesis) throw Error("Wrong exchange chain");
        const transaction = toRaw(signed);
        try {
          await rpc("estimate_cycles", [transaction]);
        } catch (error) {
          const lives = await Promise.all(transaction.inputs.map(input => rpc("get_live_cell", [input.previous_output, false])));
          if (lives.every(live => live?.status === "live")) throw error;
          // A lost race can fail estimation before submit. Save the review and
          // resolve it through the canonical competing-spend path.
        }
        value=row(id);
        if(value.state!=="reviewed")return deliver(value);
        if(status(value).state==="expired")return status(value);
        const payload = JSON.stringify(transaction);
        reservations.markSubmitted(handle(value), () => {
          const claim = db.prepare("UPDATE phase23_review SET state='submitted', signed=? WHERE id=? AND state='reviewed'").run(payload, id);
          if (!claim.changes) throw Error("Exchange approval was already recorded");
        });
        value = row(id);
      }
      return deliver(value);
    },
  };
}
