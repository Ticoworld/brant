# WO4 qualification in progress — 2026-11-25

No release candidate is qualified yet. No commit, push, Railway change, public transaction or metadata update was performed.

VERIFIED read-only hosted catalog: existing legacy market `0xeb8058b6a1f9a50e67024fd0e4e86210eba80ddea364bab3c567c114868367c0` publishes Brant / BRNT with its original setup, issuance and purchase receipts. Raw catalog response is retained beside this file. This is not atomic creation evidence.

VERIFIED focused checks: exact decimal conversion and economic boundaries; logo accepted sizes 1/128/512, oversized rejection and repeat normalization; existing multi-funding, shared-launch and legacy publication retry tests; additive migration/cancellation test on a copy of native-1795542972167/atomic-browser.sqlite (one atomic record and four legacy tables preserved). TypeScript passed at intermediate revisions. An earlier intermediate production build passed; final build remains required.

Browser attempts retained in native-1795592410933, native-1795592845162, native-1795597190632 and native-1795597690321. These are failures, not acceptance: wallet-transition draft reset, cold navigation timeout, cold preparation timeout, and a diagnostic selector collision respectively. Cold WSL compilation is not warm signer latency. Subsequent attempt is running with explicit route warmup.

UNVERIFIED: complete 17-scenario acceptance, repeat-launch proof, final production build, real warm latency and production compatibility qualification. Application edits remain under development.

VERIFIED subsequent extended browser/native run: native-1795601571760/atomic-browser-acceptance.json completed successfully, including non-default 1234 supply, cancellation/edit/reprepare, interrupted submit/restart recovery, automatic publication, second launch in the same database, saved-market switching, Buy/Sell, seven-unit Portfolio, Activity and fresh-browser discovery. Production build passed afterward. This does not establish all 17 mandatory scenarios. A further run adds explicit wallet rejection and fixture signer timing.
