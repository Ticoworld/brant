# Brant: Product Direction Lock

The latest founder authorization opens isolated P2.1 development on `codex/brant-phase-2` alongside the hosted P1.4 trial. The [Phase 2 work order](docs/BRANT_P2_1_WORK_ORDER.md) governs that branch, with the release and public transaction gates below still in force.

**Decision:** 2026-12-11. Founder-approved direction.  
**Implementation baseline:** `64f3cc0cc808068a252ccad21d5b9dfe8c9ed141`. This is a preserved checkpoint, not a permanent freeze on the branch ref.  
**Status:** Phase 1 OPEN; no new implementation or qualification implied by this document.

## Authority

This is the sole active product direction, replacing the November 18 lock and all earlier product roadmaps, research work orders and task recommendations. [Milestones](docs/BRANT_MILESTONES.md) governs phase gates; [next task](docs/NEXT_CODEX_TASK.md) authorizes only the immediate scoped work. [Current state](docs/CURRENT_STATE.md) records evidence, not competing strategy. [AGENTS.md](AGENTS.md) remains binding for security and execution. Historical research is preserved for evidence and reuse, never as authorization. Material direction changes require explicit founder approval and evidence.

## Product

Brant is an open, non-custodial **spot DEX on CKB** that generates and aggregates liquidity. Its goal is to bring users, markets and capital into CKB, not merely divide the existing audience. Users first, liquidity alongside users. Four pillars:

| Pillar | Customer outcome |
| --- | --- |
| Trade | Discover desirable assets, get reliable quotes and trade with control of funds. |
| Liquidity | Supply capital under explicit terms, earn from genuine trades, understand risk and recover eligible assets independently. |
| Launch | Create markets using actual buyer capital; develop sustainable secondary trading. |
| Community | Bring existing trading groups, issuers, creators and wallet audiences into markets; reward genuine distribution. |

A unified exchange, not four separate apps. Preserve current trading and launch functionality. No prediction markets, derivatives pivot, fiat P2P, proprietary stablecoin or bridge, or SDK-only pivot. First established-pair target remains accessible CKB/dollar trading with qualified rails and independent counterparties; no native USDC, production dollar rail or committed maker is assumed. Native markets remain usable without external integration. A Base USDC atomic swap leaves USDC on Base; it is not native CKB liquidity.

## Users and liquidity

Bring people into the development cycle from Phase 1, not after building every feature. Recruit independent traders and groups, including outside CKB; learn which assets, execution terms and onboarding paths matter. Seek native/RGB++ asset communities and issuers willing to issue on CKB. External asset listings require verified asset identity, issuance/custody and settlement; do not promise arbitrary ERC-20 or Solana listings. Community leaders need not create a token: they can curate existing markets and earn attributable fees.

No founder-funded trading liquidity. Buyers fund curves, traders fund their own orders, independent makers provide inventory, LPs commit capital voluntarily, and qualified venues supply external depth. None guarantees fills. Resting orders supplement executable immediate quotes; empty markets must be visibly empty. Aggregate only where actual executable depth or price improvement justifies it. Capital providers need accurate risk, returns, available demand, withdrawals and terms, not promotional APY. Concentrate early activity on a few credible markets.

Distribution: community-led campaigns, creator participation, genuine fee-funded referrals, wallet/app integrations and direct acquisition. No upfront cash bribes, fake volume or promised Brant token/airdrop. Reward useful activity, not raw turnover. No dependence on a single rail, bridge, partner, or grant. If funding is unavailable, retain a low-cost testnet and do not undertake unaffordable obligations or use real customer funds. If demand is absent, improve the market offer or acquisition mechanism, not feature count.

## Community scope

1. Community attribution codes and links, tied to auditable realized fees; disclose attribution and eligibility.
2. Lightweight community market pages: curated assets, active traders (clearly defined), genuine volume, earned fees.
3. Time-bounded campaign rankings for trading and referrals; privacy-respecting opt-in metrics, anti-manipulation review; no guaranteed rewards or incentive for artificial turnover.
4. Explicit exclusions: chat feeds, social timelines, profile messaging and governance-token mechanics during testnet.

Existing communities can bring traders without launching assets. Owners receive a share only of eligible realized fees. Self-referral, related accounts, wash trading, Sybil activity and collusion require explicit policy and validation; positive round-trip fee cost alone is not proof of economic attack resistance. Future community ownership is a possible separately approved arrangement, not a promise.

## Economics and market lifecycle

Model the following **illustrative**, not locked, fee parameters before freezing scripts:

| Recipient | Launch curve | Established pool |
| --- | ---: | ---: |
| Creator | 0.35% | 0% |
| Community/referrer | 0.25% | 0.05% |
| LP | 0% | 0.15% |
| Brant | 0.40% | 0.10% |
| Total | 1.00% | 0.30% |

Evaluate 0.25–0.30% established-market fees, competitive maker pricing and integrator fees separately. Do not stack hidden fees. Define unattributed fees, eligibility, rounding/dust, conservation, payout timing, fee caps, recipient authentication and capacity costs. Fee revenue on testnet is simulated economics, never real earnings. Real volume must cover actual operating costs; no guaranteed profits or subsidized rewards. Funding for audits, development, distribution and infrastructure is separate from trading liquidity.

Launch reserves must stay fully accounted for. Before a secondary transition, specify reserve/inventory allocation, transition price, existing holders' rights, pool ownership, required occupied capacity and funding source, liveness, failure/refund paths and independent recovery. Do not hardcode automatic AMM graduation as the only route. Funded orders and independent makers may suit some markets better. No transition until native and user acceptance demonstrate conservation and preserved rights.

## Technical and security guardrails

- **Immutable contract warning:** Because Brant pins scripts by `data1` hash, deployed mainnet contracts cannot be patched in place under that hash. Lock the exact fee-split routing (creator, community/referrer, LP, Brant) and secondary-market transition rules on testnet before freezing v2 contract hashes. New hashes or migrations require independent qualification and explicit approval.
- **Strict phase gating:** Preserve `64f3cc0` as the implementation fallback and keep Railway auto-deploy disabled. No Phase 2 through Phase 5 feature code gets authorized until Phase 1 passes live verification: WO2 signed server-down L1 exit on Pudge, TP03 reliable concurrent trading, broad CCC and JoyID wallet support, and real feedback from early testers.
- **Flexible secondary liquidity:** Do not hardcode automatic AMM graduation as the only exit from a launch curve. Preserve room for funded orders and independent makers where an AMM pool makes less economic sense.
- **Real security gate before mainnet:** Testnet fees, leaderboards, and campaigns prove user behavior and retention, never contract safety. Real customer funds stay strictly blocked until independent security review and recovery qualification pass.

Fast quotes and concurrency must retain exact state verification, approved transaction terms and honest pending/confirmed status. A single verified exit is bounded evidence, not universal safety, arbitrary-history recovery or certification of future contracts. General recovery/LO-01, broader wallet qualification, public atomic launch, cross-chain canonical finality and production security remain open. Do not conflate research batches with live throughput. No unsupported security, uniqueness, liquidity or profitability claims.

## Delivery discipline

Read the active milestones and task pointer. Codex Local, authoritative Windows checkout `C:\Users\timot\Desktop\2026\CKB\trade`, on `main`; no new worktree/branch, no force push or discarded local changes. Inspect status, branch, HEAD and fetched remote before changes. Fast-forward only when safe. Verify Railway auto-deploy disabled before pushing. One work order per run, focused tests, honest scope, commit and compare SHAs, stop before the next order. Public Pudge signing/broadcast requires separate explicit owner approval for each transaction. No unattended signing, mainnet, deployment, private key extraction or secrets. Preserve local private evidence and historical code; only the active roadmap is replaced.
