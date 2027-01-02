# Phase 2 real-wallet acceptance

One session on the hosted site, used the way a customer uses it. Pudge Testnet only.

**Site:** https://brant-phase2-web-production.up.railway.app

Use only this site. Do not use `brant-jqt-web` during the session: it runs the earlier release, which cannot see trades pending elsewhere.

**Status: NOT STARTED.** Every row below is UNIMPLEMENTED as real-wallet evidence until a canonical transaction is recorded.

## Before starting

| | Wallet A, maker and creator | Wallet B, trader |
| --- | --- | --- |
| Who | The wallet that holds BPT and the open BPT vault | Any second supported wallet: another UTXO Global account, JoyID or MetaMask |
| Needs | About 1,700 CKB free | About 700 CKB free |
| Spends for good | About 1,055 CKB, the new market's on-chain deposit | Trade fees and price differences, under 10 CKB |

Wallet A already holds enough. If wallet B is short, the public Pudge faucet covers it. No other funding, contract publication or setup page is needed.

Each row is one wallet approval unless it says otherwise. Check that the wallet shows the same CKB change as Brant's review before approving. Every approval is the owner's own decision. Stop at the first mismatch.

## Session

Amounts in the "Expect" column were read from live reviews on 2027-01-02. "≈" values depend on the price at the time.

### Wallet A: set up a market

| # | Do this | Expect |
| --- | --- | --- |
| 1 | **Community** → Small group → Continue | 296 CKB refundable deposit. A link appears once confirmed. Copy it. |
| 2 | **Launch** → name `Acceptance`, ticker `ACPT`, supply 1,000,000, price 0.01 | 1,054 CKB held by the market. It stays there permanently. ACPT appears in Markets. |
| 3 | **Portfolio → Orders and vaults** → BPT: Buy 100 at 0.0085, add a price, Sell 100 at 0.009 | One vault with two prices, holding 100 BPT and ≈156 CKB |

### Wallet B: trade through the link

Open the link from step 1 in the browser profile that has wallet B.

| # | Do this | Expect |
| --- | --- | --- |
| 4 | ORCH → Buy with 20 CKB, then **decline** in the wallet | "You declined the request in your wallet. Nothing was sent." Balance unchanged. |
| 5 | ORCH → Buy with 20 CKB, approve | ≈1,990 ORCH in Brant. 0.30% fee. |
| 6 | ORCH → Sell half | ≈9.9 CKB back |
| 7 | **Portfolio → Assets** → ORCH → Move to wallet → Max | ORCH moves from "In Brant" to "In wallet" with its CKB storage |
| 8 | BPT → Buy with 1 CKB | Fills step 3's vault at 0.009, then the next price. About 142 CKB is held with the tokens in the wallet and stays yours. |
| 9 | BPT → Sell 50 | Fills step 3's buy price, ≈0.42 CKB |
| 10 | ACPT → Buy with 10 CKB | ≈997 ACPT. First trade of the launched market. |
| 11 | JQT → Buy 1 | ≈21 CKB |
| 12 | JQT → Sell 1 | ≈19 CKB back |

### Wallet A: collect and close

| # | Do this | Expect |
| --- | --- | --- |
| 13 | **Orders and vaults** → step 3's vault → Edit → change the sell price to 0.0095 | Fill percentages match steps 8 and 9 |
| 14 | Same vault → Close and withdraw | All remaining BPT and CKB return |
| 15 | Place orders → Order options → single order → Buy 10 BPT at 0.008 | ≈156 CKB in the order |
| 16 | **Portfolio → Recovery** → Recover directly through CKB, on step 15's order | The order closes without Brant's server and the CKB returns |
| 17 | **Community** → Collect rewards and close | Rewards from B's trades plus the deposit. Rewards are small: a fifth of the 0.30% fee. |
| 18 | **Launch → List existing token** → name `Roveko Genesis`, ticker `RVK`, **0 decimal places** | No approval. This lists an order-book market for wallet-held RVK, beside the existing RVK market. |

### Both wallets

Reload the page, then open **Activity** and **Portfolio**. Every row above appears once with the right amount, and nothing is left pending.

## What is checked after each step

1. The transaction is committed in the canonical chain and matches the review's hash, inputs, outputs and fee.
2. Brant's market price, order book and chart show the trade.
3. The wallet balance equals the balance before, plus or minus the reviewed amount.
4. The reservation is closed and no cell stays held.

For each row record the transaction hash, the wallet used, the time from click to wallet, the time from approval to "confirmed", and anything confusing.

## Not covered

- Recovering tokens held in Brant with the separate proof tool. JoyID already completed a withdrawal with the Brant server offline on JQT. [Evidence](BRANT_P1_3_C_ACCEPTANCE.md)
- Independent testers, liquidity and a security audit. Passing this session shows that Brant works with these wallets. It shows nothing about profitability or production readiness.
