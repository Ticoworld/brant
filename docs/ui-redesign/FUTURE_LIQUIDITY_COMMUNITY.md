# Liquidity and Community: design specification (not implemented)

Prototype surfaces live only in the gated `/design-lab`. Nothing here is a public feature. All numbers in the prototype are placeholders. Phase gating in `BRANT_DIRECTION_LOCK.md` applies: no Phase 2 or 3 implementation is authorised.

## Shared rules
1. Empty is shown as empty. No order book, depth, volume or APY is drawn unless the system can substantiate it.
2. Every number states its basis (realized, estimated, illustrative) and its freshness.
3. Anything with fund risk shows worst-case exposure in both assets and the independent exit status of that market. Recovery is described as qualified only where it has been.
4. Fee splits are displayed as the actual protocol parameters once frozen; the illustrative table in the direction lock is not shown to users.

## Liquidity
**Funded orders (Phase 3).** Ticket reuses the trade ticket layout: side, quantity, limit price, expiry, funds locked. States: open, partially filled, filled, expired, cancelled, withdrawable. Resting orders appear beside executable curve quotes, labelled "Resting order", never merged into a fake depth chart. Cancel shows what is actually guaranteed by the protocol.
**Maker participation.** Maker terms page: pair, inventory committed, price rule, fee, term, withdrawal path. Counterparties see the same terms.
**Liquidity positions.** Position card: committed assets, current composition, realized fees (period stated), unrealized price exposure, withdrawal availability. No headline APY; returns only as realized fees over a stated window. Risk disclosure is mandatory before commit and persistent on the card.
**External routes and dollar markets.** Quote rows gain a `Route` field (Native curve, Resting order, External rail). Each route states settlement venue and asset identity (for example a Base USDC swap leaves USDC on Base). Dollar pairs reuse the market ledger with a `Rail` column and a visible rail-status badge. A route is hidden, not greyed, when unavailable.
**Data needed.** Position balances and composition, realized fee ledger by period, per-market recovery qualification flag, route metadata (venue, asset identity, settlement time, fee).

## Community
**Community page.** Curated existing markets with the Markets ledger component; active traders (the definition is printed on the page), genuine volume, eligible fees earned. No chat, feed, profile or governance elements. A community does not need a token.
**Attribution.** Code/link with plain disclosure: what is attributed, when a fee becomes eligible, exclusions (self-referral, related accounts, wash activity). A user sees who referred them before their first trade.
**Campaigns.** Time-bounded, opt-in, ranked on eligible fees (never raw turnover), reviewed for manipulation, rewards never guaranteed. Rankings show opt-in participants only.
**Earned fees.** Ledger of realized, eligible fees with trade reference and payout status. Testnet figures carry a persistent "simulated, not real earnings" label.
**Data needed.** Attribution record per trade, eligibility flag and reason, fee split per trade, campaign definition and opt-in state, anti-manipulation review status.

## Navigation when shipped
Primary: Trade, Liquidity, Launch, Community. Account: Portfolio, Activity. The bottom tab bar on mobile shows Trade, Liquidity, Launch, Community, Portfolio, with Activity under Portfolio.
