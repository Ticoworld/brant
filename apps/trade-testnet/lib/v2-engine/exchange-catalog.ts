import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { canonicalFundedTransaction, fundedOutputOf, type FundedRpc } from "./funded-order-recovery.ts";
import { discoverFeeCollectors } from "./fee-collector.ts";
import { exchangeToken } from "./exchange-sweep.ts";
import type { ExchangeManifest } from "./exchange-manifest.ts";
import type { ExchangePoint } from "./exchange-collectors.ts";
import { communityMarketsMagic } from "./exchange-operations.ts";

export type ExchangeMarket = { id: string; name: string; symbol: string; decimals: number; kind: "launch" | "xudt" | "sudt";
  type: ccc.ScriptLike; source: ExchangePoint; collectorFees: boolean };
type Identity = Pick<ExchangeMarket, "name" | "symbol" | "decimals">;

export function exchangeMarketIdentity(input: { name?: unknown; symbol?: unknown; decimals?: unknown }): Identity {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!name || name.length > 80 || !/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(symbol) ||
      typeof input.decimals !== "number" || !Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 8) {
    throw Error("Enter a name, a short ticker and token precision from 0 to 8 decimal places");
  }
  return { name, symbol, decimals: input.decimals };
}

export function exchangeCatalog(db: DatabaseSync, rpc: FundedRpc, manifest: ExchangeManifest) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS phase23_catalog (
      genesis TEXT NOT NULL, id TEXT NOT NULL, entry TEXT NOT NULL, publication TEXT, PRIMARY KEY(genesis,id)
    );
    CREATE TABLE IF NOT EXISTS phase23_community_trade (
      genesis TEXT NOT NULL, tx_hash TEXT NOT NULL, beneficiary TEXT NOT NULL, market TEXT NOT NULL,
      trader TEXT NOT NULL, volume TEXT NOT NULL, PRIMARY KEY(genesis,tx_hash)
    );
  `);
  const { genesis } = manifest;
  function market(entry: ExchangeMarket, publication: string | null) {
    db.prepare("INSERT OR IGNORE INTO phase23_catalog VALUES (?,?,?,?)").run(genesis, entry.id, JSON.stringify(entry), publication);
    return entry;
  }
  return {
    async list() {
      const rows = db.prepare(`SELECT c.entry FROM phase23_catalog c LEFT JOIN phase23_review r ON c.publication=r.id
        WHERE c.genesis=? AND (c.publication IS NULL OR r.state='confirmed') ORDER BY c.rowid DESC`).all(genesis);
      return rows.map(row => JSON.parse(String(row.entry)) as ExchangeMarket);
    },
    async import(source: ExchangePoint, label: Identity) {
      const tx = await canonicalFundedTransaction(rpc, source.txHash);
      const cell = fundedOutputOf(tx, Number(BigInt(source.index)));
      if (!cell.type || !/^0x[0-9a-f]{32}$/.test(cell.data)) throw Error("Choose a canonical plain token output");
      const type = ccc.Script.from(cell.type);
      const { kind } = exchangeToken(manifest, type);
      return market({ ...label, id: type.hash(), source, kind, type, collectorFees: false }, null);
    },
    launch(source: ExchangePoint, type: ccc.Script, label: Identity, collectorFees: boolean, publication: string) {
      return market({ ...label, id: type.hash(), source, kind: "launch", type, collectorFees }, publication);
    },
    attribute(input: { txHash: string; beneficiary: string; market: string; trader: string; volume: bigint }) {
      db.prepare("INSERT OR IGNORE INTO phase23_community_trade VALUES (?,?,?,?,?,?)")
        .run(genesis, input.txHash, input.beneficiary, input.market, input.trader, input.volume.toString());
    },
    async community(beneficiary: string | undefined, from: number, to: number, registration?: ExchangePoint) {
      const traders = new Map<string, bigint>(), markets = new Map<string, bigint>();
      let volume = 0n, claimableFees = 0n, refundableCapacity = 0n, cursor: string | undefined;
      const curated = new Set<string>();
      if (registration) {
        const publication = await canonicalFundedTransaction(rpc, registration.txHash);
        const cell = fundedOutputOf(publication, Number(BigInt(registration.index)));
        const type = cell.type ? ccc.Script.from(cell.type) : undefined;
        if (type?.codeHash !== manifest.codes.community.codeHash || type.hashType !== "data1" ||
            !/^0x[0-9a-f]{64}$/.test(cell.data) || (beneficiary && cell.data !== beneficiary)) {
          throw Error("The registration belongs to another payout wallet");
        }
        beneficiary = cell.data;
        for (const witness of publication.witnesses.slice(publication.inputs.length)) {
          const data = witness.slice(communityMarketsMagic.length);
          if (witness.startsWith(communityMarketsMagic) && /^(?:[0-9a-f]{64})+$/.test(data)) {
            for (let at = 0; at < data.length; at += 64) curated.add(`0x${data.slice(at, at + 64)}`);
          }
        }
      }
      if (!beneficiary) throw Error("Enter a payout wallet or community registration");
      const rows = db.prepare(`SELECT DISTINCT t.* FROM phase23_community_trade t JOIN phase23_review r
        ON t.tx_hash=r.tx_hash AND t.genesis=r.genesis WHERE t.genesis=? AND t.beneficiary=? AND r.state='confirmed'`).all(genesis, beneficiary);
      for (const row of rows) {
        const txHash = String(row.tx_hash);
        const receipt = await rpc("get_transaction", [txHash, "0x1"]);
        if (receipt?.tx_status?.status !== "committed") continue;
        const { block_number: height, block_hash: block } = receipt.tx_status;
        if (await rpc("get_block_hash", [height]) !== block) continue;
        const timestamp = Number(BigInt((await rpc("get_header", [block])).timestamp));
        if (timestamp < from || timestamp >= to) continue;
        const amount = BigInt(String(row.volume)), trader = String(row.trader), id = String(row.market);
        traders.set(trader, (traders.get(trader) ?? 0n) + amount);
        markets.set(id, (markets.get(id) ?? 0n) + amount);
        volume += amount;
      }
      const shards = [];
      do {
        const page = await discoverFeeCollectors(rpc, { genesis, codeHash: manifest.codes.collector.codeHash, beneficiary, cursor });
        for (const shard of page.cells) {
          claimableFees += shard.capacityAboveFloor;
          refundableCapacity += shard.cell.capacity - shard.capacityAboveFloor;
          shards.push({ outPoint: shard.cell.outPoint, fees: shard.capacityAboveFloor });
        }
        if (cursor && cursor === page.cursor) throw Error("Collector cursor did not advance");
        cursor = page.cursor;
      } while (cursor);
      return { beneficiary, from, to, claimableFees, refundableCapacity, volume, activeTraders: traders.size, shards,
        markets: [...new Set([...curated, ...markets.keys()])].map(id => ({ id, gross: markets.get(id) ?? 0n, curated: curated.has(id) })),
        leaderboard: [...traders].sort((a, b) => a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1)
          .map(([trader, gross]) => ({ trader, gross })) };
    },
  };
}
