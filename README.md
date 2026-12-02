# Receipts

**Proof, not screenshots.** Verified PnL for Solana perps traders, recomputed from raw on-chain data.

> Built during the [Solana Perps & Prediction Markets Hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (December 2026).
> **Status:** the verifier, its CLI, the web profile and per-position receipt pages work on real mainnet wallets. The site is not deployed yet. The [checklist](#status) is the source of truth for what works today.

---

## The problem

Crypto Twitter runs on PnL screenshots. They are trivial to fake, and nobody posts the losing ones.

Wallet trackers fixed part of this for spot memecoins. Perps are harder. Trading fees, funding payments, partial closes and liquidations all change what a position actually made, and a screenshot of an exchange UI hides all of it.

## What Receipts does

- **Verified profile.** Connect a wallet that trades perps on [Phoenix](https://phoenix.trade). Get your full trade history and PnL, losing trades included. Nothing can be hidden or deleted.
- **Shareable receipts.** Every position gets its own page and a preview image for X. The receipt always shows the wallet's full record next to the trade (winners, losers, net), so it cannot be used to post only the good ones. Anyone who opens it can check the numbers.
- **Independent verification.** The open-source verifier recomputes PnL from raw Solana transactions. It does not trust our server and it does not trust any API. You can run it yourself.

## Verify it yourself

From a clone of this repo (the npm package is not published yet):

```bash
pnpm install
pnpm --filter @receipts/verifier verify Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp
```

```
Positions (6), oldest first:

2026-05-24 20:27  ZEC long    entry 675.31  exit 431.35  pnl -$12.19  fees -$0.01  funding -$0.03  net -$12.24
2026-06-10 22:29  SOL long    entry 62.63   exit 67      pnl +$1.74   fees -$0.01  funding -$0.00324  net +$1.72
...
2026-08-07 17:20  SOL long    entry 73.42   exit 120.82  pnl +$17.06  fees -$0.02  funding -$1.14  net +$15.89

Closed: 6  winners: 4  losers: 2  net realized: +$10.05

Recompute vs on-chain PnL events: 13 fills, 0 discrepancies
On-chain vs Phoenix API: 13 fills match, 0 differ, 0 missing from API, 0 missing on chain

VERIFIED: every number above was rebuilt from raw transactions and agrees with both sources.
```

The verifier prints every position it rebuilt, the PnL of each one, and any mismatch against Phoenix's own API. A mismatch is reported, never hidden, and the command exits with code 2. Add `--json` for the full report. With the public RPC a small wallet takes a minute or two; set `SOLANA_RPC_URL` to a dedicated endpoint for anything larger.

## How verification works

1. **Fetch.** Pull every transaction that touched the trader's Phoenix account, plus the transactions where it was filled as a maker. Those happen in someone else's transaction and do not list the maker's account, so their signatures come from the API's fill list. The API is used as an index only.
2. **Decode.** Phoenix writes events as instruction data of `Log` / `LogEventLengths` self-calls, not as log text. The verifier decodes them from the raw bytes and fails on anything it cannot decode in full.
3. **Rebuild.** Replay every fill from its own base and quote amounts and compare the result with the position Phoenix recorded in its `PnL` event, field by field.
4. **Compute.** Group fills into positions that run from flat to flat and sum realized PnL, fees and funding (methodology below).
5. **Cross-check.** Match each fill to Phoenix's trade-history API by its fill ID and compare in native units. A fill missing from either side is a failure.

```mermaid
flowchart LR
  W[Trader wallet] --> RPC[Solana RPC<br/>raw transactions]
  W --> API[Phoenix API<br/>trade history]
  RPC --> V[verifier<br/>decode, rebuild, compute]
  V --> X{cross-check}
  API --> X
  X --> R[Receipt<br/>public link + preview image]
```

### PnL methodology (v1)

This is how Phoenix itself accounts for a position, confirmed fill by fill against its on-chain `PnL` events and its API on two real wallets ([spike notes](docs/spike-onchain-data.md)).

- **Position state** is two signed integers: base lots `b` and virtual quote lots `v`, the quote paid or received to build the position (negative for a long). This is average-entry accounting: the entry price is `−v / b`.
- **A fill** of signed size `d` with quote amount `q` moves quote by `f = −q` for a buy and `+q` for a sell.
- **Opening or increasing:** `v′ = v + f`, nothing realized.
- **Reducing** to `b′`: `v′ = floor(v × b′ / b)`, and realized PnL is `v + f − v′`. Closing fully leaves `v′ = 0`.
- **Flipping** (crossing zero in one fill): the closing part realizes against the whole old basis, the rest opens a new position. Fee and quote are split by base size. No flip appears in the fixtures yet, so this rule is not yet confirmed against Phoenix.
- **Fees** are subtracted. Taker fees come from the `TradeSummary` event; maker fees are `ceil(q × rate / 10^6)` from the maker's fee rate.
- **Funding** is added with its sign when it settles on chain (`TraderFundingSettled`), to the position open in that market at that moment. Funding still accruing on an open position is not counted until it settles.
- **Net PnL** of a position = realized − fees + funding.
- **Liquidations** are flagged on the position. Their exact event shape is not covered by a fixture yet; an unexpected shape stops the verifier instead of producing a number.
- **Exact math.** All amounts are `bigint` at native on-chain scale (USD has 6 decimals). Decimals appear only when printing.

## Architecture

```
receipts/
├── packages/
│   ├── verifier/   # decode, rebuild positions, compute PnL, cross-check; no network in the core
│   └── sdk/        # Solana RPC and Phoenix API access, history fetching
├── apps/
│   └── web/        # Next.js: wallet look-up, profile and receipt pages, preview images
├── scripts/        # find real Phoenix traders, save their history as test fixtures
└── docs/           # research notes, decisions, progress log
```

The web app stores each looked-up wallet's raw history (transactions and API rows) on disk and runs the verifier on it for every page view. It never stores computed PnL, so a fix to the verifier changes every profile at once.

**Stack:** TypeScript (strict), pnpm workspaces, Next.js 16, Vitest, Biome. Amounts are `bigint` end to end.

## Getting started

```bash
git clone https://github.com/niodev-labs/receipts
cd receipts
pnpm install
export SOLANA_RPC_URL=<your-rpc-url>   # optional; the public endpoint works, slowly
pnpm test
```

Run the web app and open http://localhost:3000:

```bash
pnpm --filter @receipts/web dev
```

The first look-up of a wallet fetches its history live, with progress on the page; later views read the stored copy and render instantly.

| Variable | What it is |
| --- | --- |
| `SOLANA_RPC_URL` | Mainnet RPC endpoint. Public endpoints rate-limit fast; use a dedicated one. |
| `PHOENIX_API_URL` | Defaults to `https://perp-api.phoenix.trade` |
| `RECEIPTS_PUBLIC_URL` | Public address of the site. Preview images and share links are absolute and point here. Defaults to `http://localhost:3000`. |
| `RECEIPTS_DATA_DIR` | Where the web app stores looked-up wallets. Defaults to `apps/web/.data/wallets`. |

## Status

Working today:

- [x] Event decoder for Phoenix `Log` / `LogEventLengths` instruction data, version 0 and 1 transactions, Phoenix called directly or through another program
- [x] Position rebuild and realized PnL with fees and funding, checked against the program's own `PnL` events
- [x] Cross-check against Phoenix's trade-history API, matched by fill ID
- [x] `receipts-verify` CLI with a table, `--json` output and a non-zero exit code on any mismatch
- [x] Golden tests on the full history of two mainnet wallets (28 fills, five markets)
- [x] Web profile: look up any wallet, see every position with its fills and transaction links, losers included, and whether the history verified
- [x] Receipt page per position at `/<wallet>/<position>`, with a 1200x630 preview image, the wallet's full record and a "Post on X" button

Next:

- [ ] Public deployment of the web app
- [ ] Jupiter Perps positions, rebuilt from on-chain events ([spike](docs/spike-jupiter-perps.md): GO)
- [ ] Verifier published on npm, so `npx` works without cloning
- [ ] Collateral-balance check, fixtures for flips, liquidations and maker rebates

## Limitations

- **Phoenix only** for now. Other Solana perps venues may come later.
- **Correctness depends on decoding.** If we decode an event wrong, the number is wrong. The cross-check exists to catch that.
- **Maker fills are found through the API.** A position opened and closed only by maker fills, and left out of the API entirely, would not be detected yet. A collateral-balance check that closes this gap is planned.
- **Default account only.** Trader PDA index 0, subaccount 0. Isolated subaccounts are not read.
- **The web app needs a long-running server.** Wallet histories are fetched in the background and stored on local disk, so it runs with `next start` on a normal host, not on serverless functions. A refresh refetches the whole history.
- **Open positions show realized PnL only.** Unrealized PnL needs a mark price, which is not on chain in a form the verifier can check yet.
- **Not covered by fixtures yet:** flips, liquidations and maker rebates. The verifier fails loudly on shapes it has not seen rather than guess.
- **Availability.** Phoenix is not available in some jurisdictions under its terms of use. Receipts only reads public on-chain data and does not place trades.
- **Not financial advice.** Past PnL says nothing about future results. Do not copy anyone's trades because of a receipt.

## Contributing

Issues and PRs are welcome. If you find a position where our PnL disagrees with yours, open an issue with the wallet address and the position. That is the most valuable bug report this project can get.

## License

MIT. Built by Matheus Rodrigues ([@niodev_](https://x.com/niodev_)).
