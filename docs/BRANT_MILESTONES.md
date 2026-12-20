# Brant delivery milestones

Companion to [the sole direction lock](../BRANT_DIRECTION_LOCK.md). All milestones start OPEN unless documented as verified. Phase 1 is active; Phase 2–5 implementation is locked until Phase 1 passes and the founder authorizes the next scoped work order. Commercial discovery, feedback and non-transactional partner discussions may run throughout. A phase is not a calendar promise. Existing code is retained; qualify rather than rewrite.

## Phase 1 — Foundation: trust, speed, accessibility and early users
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P1.1 / WO2 | **PASS, closed.** Bounded independent recovery for the registered RVK market. | Owner-approved Pudge withdrawal and canonical replay with the local Brant backend stopped. See the [qualification record](CURRENT_STATE.md#p11--wo2-independent-public-exit--pass-2026-12-11). |
| P1.2 / TP03 | **PASS within demonstrated scope, closed.** Founder accepted combined release `1b4c613`. | Engineering `e6aa51a`, combined production qualification and targeted follow-up for Claude’s `b7a7ec1`. See the [qualification record](ui-redesign/QUALIFICATION.md#wo-release-01-combined-production-build). |
| P1.3 | **PARTIAL.** P1.3-C isolated application integration exercised with a disposable MetaMask-shaped provider. | Canonical app Buy and Sell, rejection without submission, retained mixed-wallet native receipts and an independent unsigned withdrawal review. Real UTXO Global and MetaMask extension acceptance plus JoyID native qualification remain open. See [P1.3-C acceptance](BRANT_P1_3_C_ACCEPTANCE.md) and the [2026-12-20 execution checkpoint](BRANT_P1_3_EXECUTION_20261220.md). |
| P1.4 | Early user trial and operations. | Controlled testnet users from Phase 1; independent feedback, first-trade success, reasons for abandonment, returning users, operational readiness, documented issues and corrections. No invitation to unsafe or unqualified write flows. |

P1.3-C authorized bounded isolated integration of the recovered candidate. Contract changes, deployment and public signing or submission have separate approval gates. See the [active task pointer](NEXT_CODEX_TASK.md) for the acceptance sequence. P1.4 remains queued. The [P1.4 controlled user-trial checklist](BRANT_P1_4_TRIAL_CHECKLIST.md) is prepared for PM authorization and does not authorize invitations. In parallel, identify 3–5 communities, issuers or wallet partners, ask what they trade and why they would return, discuss Swapbook support, rail maturity and maker participation, and collect audit scope and quotes. Avoid promising funds, integrations or contracts. Phase 1 requires acceptance of all four rows with actual scope, public verification and founder sign-off.

## Phase 2 — Market growth and community
| ID | Work | Acceptance evidence |
| --- | --- | --- |
| P2.1 | Improve existing launch/market discovery, realistic configurable terms. | Real supported public testnet creator journey, accurate reserve/fee/capacity accounting, native/compatible asset identity and no founder-funded trading liquidity. |
| P2.2 | Validate tiered fee economics and community attribution. | Simulations of fee competition, reward viability and operating costs; exact accounting and bounded on-chain routing in testnet, disclosed terms, no self-referral or fake-volume reward claims. |
| P2.3 | Community pages and campaigns. | Existing communities can curate existing markets without minting a token; attributable activity, opt-in time-bounded rankings, feedback and returning users. No social-app bloat. |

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
