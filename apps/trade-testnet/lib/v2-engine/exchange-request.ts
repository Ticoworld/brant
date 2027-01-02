import { ccc } from "@ckb-ccc/core";
import { exchangeOutPoint, type ExchangeBook } from "./exchange-manifest.ts";
import type { ExchangeOperation } from "./exchange-operations.ts";

export function exchangeBook(value: unknown): ExchangeBook {
  if (value !== "standalone" && value !== "standaloneFee" && value !== "vault" && value !== "vaultFee") throw Error("Choose an exchange book");
  return value;
}

export function exchangeSide(value: unknown): "ask" | "bid" {
  if (value !== "ask" && value !== "bid") throw Error("Choose a buy or a sell");
  return value;
}

export function exchangeQuantity(value: unknown) {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,38}$/.test(value) || BigInt(value) >= 1n << 128n) {
    throw Error("Quantity must fit a positive CKB token amount");
  }
  return BigInt(value);
}

export function exchangeHash(value: unknown) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/.test(value)) throw Error("Invalid chain identity");
  return value;
}

export function parseExchangeOperation(raw: unknown): ExchangeOperation {
  const input = (raw ?? {}) as Record<string, unknown>;
  const optionalPoint = (value: unknown) => value === undefined ? undefined : exchangeOutPoint(value);
  if (input.action === "post" || input.action === "exit") {
    const maker = { book: exchangeBook(input.book), type: ccc.Script.from(input.type as ccc.ScriptLike), root: optionalPoint(input.root) };
    if (input.action === "exit") return { ...maker, action: "exit" };
    if (!Array.isArray(input.levels) || !input.levels.length) throw Error("Enter at least one price level");
    return { ...maker, action: "post", levels: input.levels.map(row =>
      ({ side: exchangeSide(row.side), quantity: exchangeQuantity(row.quantity), quote: exchangeQuantity(row.quote) })) };
  }
  if (input.action === "launch") return { action: "launch", supply: exchangeQuantity(input.supply), raise: exchangeQuantity(input.raise),
    collectorFees: input.collectorFees === true };
  if (input.action === "curveTrade" || input.action === "withdraw") {
    const market = { initialization: exchangeHash(input.initialization), collectorFees: input.collectorFees === true,
      quantity: exchangeQuantity(input.quantity) };
    if (input.action === "withdraw") return { ...market, action: "withdraw" };
    if (input.side !== "buy" && input.side !== "sell") throw Error("Choose a buy or a sell");
    return { ...market, action: "curveTrade", side: input.side, referral: optionalPoint(input.referral),
      maxGross:input.maxGross===undefined?undefined:exchangeQuantity(input.maxGross) };
  }
  if (input.action === "register") {
    if (typeof input.shards !== "number" || !Number.isSafeInteger(input.shards) || input.shards < 0) throw Error("Choose a whole shard count");
    if (input.curated !== undefined && !Array.isArray(input.curated)) throw Error("Invalid community market selection");
    return { action: "register", shards: input.shards, curated: input.curated?.map(exchangeHash) };
  }
  if (input.action === "claim") {
    if (!Array.isArray(input.shards)) throw Error("Choose the fee collectors to close");
    return { action: "claim", shards: input.shards.map(exchangeOutPoint) };
  }
  throw Error("Choose an exchange operation");
}
