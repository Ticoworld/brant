# Brant delivery milestones

Companion to [the direction lock](../BRANT_DIRECTION_LOCK.md). P1.4 external testing and P2.1 isolated engineering are active in parallel under separate work orders. Commercial discovery, feedback and non-transactional partner discussions may run throughout. A phase is not a calendar promise.

## Phase 1 — Foundation: trust, speed, accessibility and early users
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P1.1 / WO2 | **PASS, closed.** Bounded independent recovery for the registered RVK market. | Owner-approved Pudge withdrawal and canonical replay with the local Brant backend stopped. See the [qualification record](CURRENT_STATE.md#p11--wo2-independent-public-exit--pass-2026-12-11). |
| P1.2 / TP03 | **PASS within demonstrated scope, closed.** Founder accepted combined release `1b4c613`. | Engineering `e6aa51a`, combined production qualification and targeted follow-up for Claude’s `b7a7ec1`. See the [qualification record](ui-redesign/QUALIFICATION.md#wo-release-01-combined-production-build). |
| P1.3 | **PASS within the demonstrated scope, closed.** PM authorized closeout from `e1b7a9f`. | Real JoyID main-key trade and backend-off withdrawal on JQT/Pudge. Real UTXO Global rejection, Buy, Sell, account switch and reload on JQT/Pudge. Real isolated MetaMask Buy, Sell and withdrawal, with owner-reported rejection corroborated on-chain. See [P1.3-C acceptance](BRANT_P1_3_C_ACCEPTANCE.md). |
| P1.4 | **Authorized, in progress.** Early user trial and operations. | Verify the dedicated Pudge preview, one independent tester journey and its on-chain receipts, feedback, defect resolution and final operational acceptance. See the [trial plan](BRANT_P1_4_TRIAL_CHECKLIST.md). |

P1.4 authorization covers a dedicated Pudge preview using the deployed JQT market and one independent tester session. Separate approval applies to owner-controlled signatures, contract deployment and legacy production cutover. Phase 1 closeout requires recorded tester evidence and founder sign-off. See the [active work order](NEXT_CODEX_TASK.md).

## Phase 2 — Native exchange development
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P2.1 | Native market foundation. | Fixed-point fractional markets, direct fragmented funding, exchange-wide CCC profiles, bounded fee routing and independently claimable proceeds. Qualify with isolated native settlement, concurrent trades, mixed wallets, restart recovery and backend-independent exits. |
| P2.2 | Existing-token liquidity. | Verified asset identity, funded liquidity, executable quotes, capacity and fee accounting, and preserved holder and liquidity-provider recovery rights. |
| P2.3 | Consumer and community functionality. | Launch and discovery, usable reviews and portfolio, community curation and auditable attribution. |
| P2.4 | Public qualification. | Separately authorized public testnet testing with independent wallet users, canonical receipts, recovery evidence and feedback. |

Gate: independent users can discover, trade and return; participants can explain the value; actual testnet results and commercial assumptions separately reported. No production fee freeze without review.

## Phase 3 — Liquidity growth
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P3.1 | Productize bounded funded orders; independent maker terms. | Funded buy/sell, partial/full fills as supported, cancellation/recovery, honest available depth, matched counterparties, capacity and fees; no unqualified general settlement claim. |
| P3.2 | Design and qualify secondary market transitions. | Compare AMM, funded orders and maker-supported paths; reserve/inventory/ownership/capacity conservation and preserved recovery; no forced AMM graduation. |
| P3.3 | Liquidity-provider experience. | Show exposure, actual executed fees/spreads, terms, losses and recoverable capital; participant-funded independent liquidity tests. |

Gate: whole lifecycle works with independently supplied test assets, user-reviewed terms and appropriate recovery. Research capability is not production readiness.

## Phase 4 — External reach
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P4.1 | Qualify external entry/exit and partners (Swapbook, Fiber/Lightning or other supported routes). | Exact assets/networks, executable quotes, fees, capacity, failure/refund/recovery, latency and independent participation. No native-dollar claim from cross-chain swaps. |
| P4.2 | Wallet/app distribution, minimal widget/API. | Real partner trial, reviewed security/fee terms, tracked successful user journeys; no assumption of wallet-user conversion. |
| P4.3 | Modular routing where actual liquidity warrants. | Compare executable depth, all-in costs and reliability against direct venues; integration optional, safe fallback. |

Gate: qualified partner flows extend actual user reach without introducing mandatory dependencies. Defer integrations with no viable inventory, settlement or demand.

## Phase 5 — Expansion, public testnet evidence and production decision
Run a focused three-week public testnet season, with early trials and measurement already occurring in earlier phases. Aim to recruit 3–5 independent groups; report actual participation, not targets as achievements. Track first-trade conversion, unique traders with disclosed deduplication limits, week-two returning wallets, community/partner referrals, fills vs attempts, warm latency, committed vs executed volume, failed/abandoned journeys, external route performance and independent exits. Distinguish fixture activity, founder testing and independent users. Testnet volume and fees are not real income.

If demand or partner participation is weak, diagnose the market offer or distribution, improve and repeat a bounded trial rather than adding more contracts. If results warrant funding, seek scoped development/security funding or a commercial co-founder with capital and distribution. Get written audit scope and quotes, reconcile evidence, produce mainnet go/no-go review including independent security, recovery, operational and legal requirements. No real customer funds until review and qualification pass; no automatic deployment. If no funding, maintain the testnet affordably and preserve the proven fallback.

## Reusable evidence
See [current state](CURRENT_STATE.md), [baseline](BRANT_BASELINE_QUALIFICATION.md), [TP01](BRANT_TP01_QUALIFICATION.md), [TP02](BRANT_TP02_QUALIFICATION.md), and [research capability registry](TRADE_CAPABILITY_REGISTRY.md). Public Buy/Sell, two browser withdrawals, standalone unsigned preparation, isolated reusable launch/fractional trades/funding consolidation are bounded evidence. Funded-order, atomic clearing and 1,536-order experiments are research, not public multi-user qualification. Old research directions are inactive; reuse evidence only under approved work orders.
