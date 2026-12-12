# Active work order — Phase 1 / P1.2 (TP03)

P1.1 / WO2 is closed with PASS in `9168353`. See [the qualification record](CURRENT_STATE.md#p11--wo2-independent-public-exit--pass-2026-12-11).

TP03 is active. Benchmark cold and warm quote preparation and qualify independent wallets competing for the same market on an isolated native chain. Verify fresh quotes, slippage, balance conservation, and transaction reconciliation. P1.3 remains queued.

TP03-A has two canonical browser fills and independently reconciled balances on the retained isolated market. TP03-B and TP03-C passed the requested isolated engineering qualification, including production backend restart recovery, three- and five-wallet browser batches, transient history recovery and five cold process measurements. Final acceptance of the combined candidate awaits Claude's visual checkpoint. See the [integration qualification](ui-redesign/INTEGRATION.md#tp03-closure-qualification).

## Historical WO2 work order

Authority: [direction lock](../BRANT_DIRECTION_LOCK.md), [milestones](BRANT_MILESTONES.md), AGENTS.md. Only WO2 is the immediate implementation work order. TP03 is next, after separate review and authorization. No Phase 2–5 feature work.

**Recorded evidence:** two owner-approved browser withdrawals committed on Pudge. With Roveko stopped, standalone collection/replay recovered the recorded owner's 6 internal RVK and 13 RVK in shared custody; standalone CLI prepared an unsigned exit review and checked live inputs/dependencies. See [exit handoff](WO2_EXIT_HANDOFF.md) and current state. The public read-only cycle estimate returned standard-lock failure at funding input 2 on an unsigned transaction; diagnose its actual cause and do not assume unsigned estimation is a contract bug. Independent UTXO Global signing handoff is unimplemented. Signed validation, owner approval, public commitment and canonical post-exit reconciliation remain open.

## Scoped outcome
Using Codex Local on main, check clean status, fetched head and deployment safeguards first. Reuse the existing recovery CLI and wallet flows. Establish the actual supported external wallet handoff and validate the reviewed transaction using isolated disposable fixtures; keep existing signing and intent verification safeguards. Document dependencies, unsupported cases and current recovery/security limitations. Prepare a separate owner-operated Pudge test plan. Stop for explicit owner approval before any public signing or broadcast; no automatic writes or deployment. A public accepted exit with backend off, exact committed hash and reconciled canonical balances is required for WO2 PASS. If unavailable, record PARTIAL and the exact blocker.

Keep historical tests, evidence and source intact. No general arbitrary-history security claim, unrelated protocol rewrite, new market contracts, maker integration, or next work order in this run. Update CURRENT_STATE with measured results and next-task pointer only after review. Verify Railway auto-deploy disabled before push. Stop after the scoped commit or blocker.

## Parallel users-first work (non-code)
Record early tester feedback and desired assets, talk to 3–5 communities and qualified potential wallet/rail partners, collect maker and audit requirements. Do not promise incentives, integration, capital or production safety. Invite controlled independent testers only once relevant operational and transaction safeguards are verified.
