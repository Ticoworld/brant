# Phase 2 real-wallet acceptance

One session on the hosted site, used the way a customer uses it. Pudge Testnet only.

**Site:** https://brant-phase2-web-production.up.railway.app

Use only this site. Do not use `brant-jqt-web` during the session: it runs the earlier release, which cannot see trades pending elsewhere.

**Status: steps 1 to 18 PASSED on 2027-01-02.** Transactions are in [current state](CURRENT_STATE.md). Step 10 first failed on the order contract defect recorded there, and passed once the corrected contracts were live. Step 16 ran while Brant's server was up. Recovery has since been rebuilt to work without that server and is checked in a browser, but no wallet has signed one with the server stopped. That is step 19.

## Before starting

| | Wallet A, trader, maker and creator | Wallet B, second trader and community host |
| --- | --- | --- |
| Who | The wallet that holds BPT and the open BPT vault | Any other supported wallet: another UTXO Global account, JoyID or MetaMask |
| Needs | About 1,500 CKB free | About 700 CKB free, needed only from step 9 |
| Spends for good | About 1,055 CKB, the new market's on-chain deposit | Trade fees and price differences, under 10 CKB |

Wallet A already holds enough. If wallet B is short, the public Pudge faucet covers it. No other funding, contract publication or setup page is needed.

**Wallet A must not run the community.** It is also the wallet that receives Brant's own trade fees, and every trade with a fee uses one of its two collectors. Brant now refuses a claim that would close them all.

Each row is one wallet approval unless it says otherwise. UTXO Global shows raw transaction data, not amounts, so read the amounts in Brant's review. Check the site address and account in the wallet. Brant refuses a signature on anything other than the reviewed transaction. Every approval is the owner's own decision. Stop at the first mismatch.

## Session

Amounts in the "Expect" column were read from live reviews on 2027-01-02. "≈" values depend on the price at the time.

### Wallet A: trade, then create a market

| # | Do this | Expect |
| --- | --- | --- |
| 1 | ORCH → Buy with 20 CKB, then **decline** in the wallet | "You declined the request in your wallet. Nothing was sent." Balance unchanged. |
| 2 | ORCH → Buy with 20 CKB, approve | ≈1,994 ORCH in Brant. 0.30% fee. |
| 3 | ORCH → Sell half | ≈9.9 CKB back |
| 4 | **Portfolio → Assets** → ORCH → Move to wallet → Max | ORCH moves from "In Brant" to "In wallet" with its CKB storage |
| 5 | JQT → Buy 1 | ≈21 CKB |
| 6 | JQT → Sell 1 | ≈19 CKB back |
| 7 | **Launch** → name `Acceptance`, ticker `ACPT`, supply 1,000,000, price 0.01 | 1,054 CKB held by the market. It stays there permanently. ACPT appears in Markets. |
| 8 | **Portfolio → Orders and vaults** → BPT: Buy 100 at 0.0085, add a price, Sell 100 at 0.009 | One vault with two prices, holding 100 BPT and ≈156 CKB |

### Wallet B: host a community and trade

| # | Do this | Expect |
| --- | --- | --- |
| 9 | **Community** → Small group → Continue | 296 CKB refundable deposit. A link appears once confirmed. Copy it. |
| 10 | BPT → Buy with 1 CKB | Fills step 8's vault at 0.009, then the next price. About 142 CKB is held with the tokens in the wallet and stays yours. |
| 11 | BPT → Sell 50 | Fills step 8's buy price, ≈0.42 CKB |

### Wallet A: trade through the link, then close

| # | Do this | Expect |
| --- | --- | --- |
| 12 | Open wallet B's link, then ACPT → Buy with 10 CKB | ≈997 ACPT. First trade of the launched market. Part of the fee goes to B's community. |
| 13 | **Orders and vaults** → step 8's vault → Edit → change the sell price to 0.0095 | Fill percentages match steps 10 and 11 |
| 14 | Same vault → Close and withdraw | All remaining BPT and CKB return |
| 15 | Place orders → Order options → single order → Buy 10 BPT at 0.008 | ≈156 CKB in the order |
| 16 | **Portfolio → Recovery** → Recover directly through CKB, on step 15's order | The order closes without Brant's server and the CKB returns |
| 17 | **Launch → List existing token** → name `Roveko Genesis`, ticker `RVK`, **0 decimal places** | No approval. This lists an order-book market for wallet-held RVK, beside the existing RVK market. |

### Wallet B: collect

| # | Do this | Expect |
| --- | --- | --- |
| 18 | **Community** → Collect rewards | The reward from step 12 plus the collector deposit. The reward is small: a fifth of the 0.30% fee. |

### Final session

| # | Do this | Expect |
| --- | --- | --- |
| 19 | With the Brant server stopped, **Portfolio → Recovery** → Max → Recover to wallet | The page opens from the browser's own copy. The ACPT held in Brant returns to the wallet, and the page reports the confirmation by itself. |
| 20 | With a JoyID account, then an EVM wallet: buy ORCH for 100 CKB, then move it to the wallet | Both wallets sign, and each trade appears once in Activity. |
| 21 | **Trade → BPT → Limit**: place one sell order, then close it under the chart | The order appears under the chart, and closing returns the tokens and the whole deposit. |

### Both wallets

Reload the page, then open **Activity** and **Portfolio**. Every row above appears once with the right amount, and nothing is left pending.

## What is checked after each step

1. The transaction is committed in the canonical chain and matches the review's hash, inputs, outputs and fee.
2. Brant's market price, order book and chart show the trade.
3. The wallet balance equals the balance before, plus or minus the reviewed amount.
4. The reservation is closed and no cell stays held.

For each row record the transaction hash, the wallet used, the time from click to wallet, the time from approval to "confirmed", and anything confusing.

## Not covered

- Other wallets. Steps 1 to 18 used UTXO Global. JoyID and Omnilock accounts are step 20.
- Independent testers, liquidity and a security audit. Passing this session shows that Brant works with these wallets. It shows nothing about profitability or production readiness.
