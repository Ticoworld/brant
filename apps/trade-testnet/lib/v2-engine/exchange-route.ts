import { fixedCurveBuyWithinBudget, fixedCurveQuote, type FixedCurveTerms } from "./fixed-curve.ts";
import type { ExchangeBook } from "./exchange-manifest.ts";

type Point = { txHash: string; index: string };
export type BookLevel = { book: ExchangeBook; side: "ask" | "bid"; root: Point; outPoint: Point; position: number;
  total: bigint; remaining: bigint; quote: bigint };
export type RouteFill = { root: Point; outPoint: Point; positions: { position: number; quantity: bigint }[] };
export type TradeRoute = { venue: "curve" | ExchangeBook; quantity: bigint; gross: bigint; fee: bigint; best: bigint; fills: RouteFill[] };
type Curve = { terms: FixedCurveTerms; inventory: bigint };

const bps = 10_000n, precision = 10n ** 18n;
const feeRate = (venue: TradeRoute["venue"], curveFees: boolean) =>
  (venue === "curve" ? curveFees : venue.endsWith("Fee")) ? 30n : 0n;
/** Fees accrue on cumulative volume. One extra shannon covers either rounding boundary. */
const feeFor = (gross: bigint, rate: bigint) => rate && gross ? gross * rate / bps + 1n : 0n;

function cumulative(level: BookLevel, remaining: bigint) {
  return (level.quote * (level.total - remaining) + (level.side === "ask" ? level.total - 1n : 0n)) / level.total;
}
function levelGross(level: BookLevel, quantity: bigint) {
  const remaining = level.remaining - quantity;
  const after = cumulative(level, remaining), gross = after - cumulative(level, level.remaining);
  // The contract rejects fills that round to nothing or strand a worthless remainder.
  return gross > 0n && (!remaining || after !== level.quote) ? gross : undefined;
}

/** Marginal curve price in shannons for one whole token. */
export function curveSpot(terms: FixedCurveTerms, inventory: bigint, scale: bigint) {
  const sold = terms.supply - inventory;
  return (terms.linearReserve * terms.supply + 2n * terms.quadraticReserve * sold) * scale / (terms.supply * terms.supply);
}

function curveRoute(curve: Curve, curveFees: boolean, side: "buy" | "sell", amount: bigint): TradeRoute | undefined {
  const rate = feeRate("curve", curveFees);
  const best = curveSpot(curve.terms, curve.inventory, precision);
  if (side === "buy") {
    const { quantity, gross } = fixedCurveBuyWithinBudget(curve.terms, curve.inventory, amount > 2n ? (amount - (rate ? 2n : 0n)) * bps / (bps + rate) : 0n);
    return quantity ? { venue: "curve", quantity, gross, fee: feeFor(gross, rate), best, fills: [] } : undefined;
  }
  if (amount > curve.terms.supply - curve.inventory) return undefined;
  const gross = fixedCurveQuote(curve.terms, curve.inventory, "sell", amount);
  return { venue: "curve", quantity: amount, gross, fee: feeFor(gross, rate), best, fills: [] };
}

function bookRoute(book: ExchangeBook, levels: readonly BookLevel[], side: "buy" | "sell", amount: bigint): TradeRoute | undefined {
  const rate = feeRate(book, false);
  const fills = new Map<string, RouteFill>();
  let left = amount, quantity = 0n, gross = 0n, fee = 0n;
  for (const level of levels) {
    if (!left) break;
    let take = level.remaining;
    if (side === "buy") {
      const cost = (amount: bigint) => { const value = levelGross(level, amount); return value === undefined ? undefined : value + feeFor(value, rate); };
      const whole = cost(take);
      if (whole === undefined || whole > left) {
        let low = 0n, high = take - 1n;
        while (low < high) {
          const middle = (low + high + 1n) / 2n;
          const spent = cumulative(level, level.remaining - middle) - cumulative(level, level.remaining);
          if (spent + feeFor(spent, rate) <= left) low = middle; else high = middle - 1n;
        }
        take = low;
      }
    } else if (take > left) take = left;
    const value = take > 0n ? levelGross(level, take) : undefined;
    if (value === undefined) continue;
    const key = `${level.outPoint.txHash}:${level.outPoint.index}`;
    const fill = fills.get(key) ?? { root: level.root, outPoint: level.outPoint, positions: [] };
    fill.positions.push({ position: level.position, quantity: take });
    fills.set(key, fill);
    quantity += take; gross += value; fee += feeFor(value, rate);
    left -= side === "buy" ? value + feeFor(value, rate) : take;
  }
  if (!quantity || (side === "sell" && left)) return undefined;
  const first = levels[0];
  return { venue: book, quantity, gross, fee, best: first.quote * precision / first.total, fills: [...fills.values()] };
}

/** Choose the venue that gives the trader the most. A buy spends at most the budget, trade fee included.
 * Curve purchases stay in curve custody and book purchases go to the wallet, so a sale
 * can only use venues that accept the balance being sold. */
export function bestRoute(input: { side: "buy" | "sell"; amount: bigint; curve?: Curve; curveFees?: boolean;
  asks: readonly BookLevel[]; bids: readonly BookLevel[]; custody?: bigint; wallet?: bigint }): TradeRoute | undefined {
  const { side, amount } = input;
  if (amount <= 0n) return undefined;
  const levels = side === "buy" ? input.asks : input.bids;
  const routes: (TradeRoute | undefined)[] = [];
  if (input.curve && (side === "buy" || input.custody === undefined || input.custody >= amount)) {
    routes.push(curveRoute(input.curve, input.curveFees === true, side, amount));
  }
  if (side === "buy" || input.wallet === undefined || input.wallet >= amount) {
    for (const book of new Set(levels.map(level => level.book))) {
      routes.push(bookRoute(book, levels.filter(level => level.book === book), side, amount));
    }
  }
  return routes.reduce((best, route) => {
    if (!route || !best) return best ?? route;
    if (side === "sell") return route.gross - route.fee > best.gross - best.fee ? route : best;
    // A shallow book can fill only part of a budget. Prefer more tokens, then the lower price.
    return route.quantity > best.quantity || (route.quantity === best.quantity && route.gross + route.fee < best.gross + best.fee) ? route : best;
  }, undefined);
}

/** How far the average execution is from the best available price, in basis points. */
export function routeImpactBps(route: TradeRoute) {
  const average = route.gross * precision / route.quantity;
  const difference = average > route.best ? average - route.best : route.best - average;
  return route.best ? Number(difference * bps / route.best) : 0;
}
