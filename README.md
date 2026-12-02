# Receipts

**Proof, not screenshots.** Verified PnL for Solana perps traders, recomputed from raw on-chain data.

> Built during the [Solana Perps & Prediction Markets Hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (December 2026).
> **Status: day 0.** This README describes what we are building. The [checklist](#status) is the source of truth for what works today.

<!-- TODO: demo GIF here. The first 5 seconds of this README decide if people stay. -->

---

## The problem

Crypto Twitter runs on PnL screenshots. They are trivial to fake, and nobody posts the losing ones.

Wallet trackers fixed part of this for spot memecoins. Perps are harder. Trading fees, funding payments, partial closes and liquidations all change what a position actually made, and a screenshot of an exchange UI hides all of it.

## What Receipts does

- **Verified profile.** Connect a wallet that trades perps on [Phoenix](https://phoenix.trade). Get your full trade history and PnL, losing trades included. Nothing can be hidden or deleted.
- **Shareable receipts.** Every closed position gets a public link with a preview image. Post it anywhere. Anyone who opens it can check the numbers.
- **Independent verification.** The open-source verifier recomputes PnL from raw Solana transactions. It does not trust our server and it does not trust any API. You can run it yourself.

## Verify it yourself

```bash
# planned for day 3
npx @receipts/verifier <wallet-address>
```

The verifier prints every position it rebuilt, the PnL of each one, and any mismatch against Phoenix's own API. A mismatch is reported, never hidden.

## How verification works

1. **Fetch.** Pull every transaction for the trader's account that touches the Phoenix program.
2. **Decode.** Extract fills, fees and funding from the transaction data.
3. **Rebuild.** Turn the events into positions: open, increase, reduce, close, liquidation.
4. **Compute.** Calculate realized PnL per position (methodology below).
5. **Cross-check.** Compare the result with Phoenix's API trade history. Two independent sources must agree.

```mermaid
flowchart LR
  W[Trader wallet] --> RPC[Solana RPC<br/>raw transactions]
  W --> API[Phoenix API<br/>trade history]
  RPC --> V[verifier<br/>decode, rebuild, compute]
  V --> X{cross-check}
  API --> X
  X --> R[Receipt<br/>public link + preview image]
```

### PnL methodology (v0)

> Subject to change after the day-1 data spike. Any change will be documented here.

- **Average-entry accounting.** Increasing a position updates the average entry price. Reducing it realizes PnL on the reduced size.
- **Realized PnL on a reduce** of size `q` at price `p`:
  - long: `q × (p − avgEntry)`
  - short: `q × (avgEntry − p)`
- **Fees** (exchange and builder fees) are subtracted.
- **Funding** payments received or paid over the position's lifetime are added with their sign.
- **Liquidations** count as a close at the liquidation fill price, including liquidation fees.
- **Exact math.** All amounts are integers at native on-chain scale. No floating point anywhere in the verifier.

## Architecture

```
receipts/
├── packages/
│   ├── verifier/   # open-source core: PnL from raw transactions
│   └── sdk/        # thin helpers over @ellipsis-labs/rise
├── apps/
│   ├── web/        # profiles, receipt pages, preview images
│   └── indexer/    # watches connected wallets, stores receipts
├── programs/       # (stretch) on-chain call registry in Anchor
└── docs/           # spikes, decisions, daily progress log
```

**Stack:** TypeScript (strict), pnpm workspaces, Vitest, Next.js, Phoenix Rise SDK.

## Getting started

```bash
git clone https://github.com/niodev-labs/receipts
cd receipts
pnpm install
cp .env.example .env   # set SOLANA_RPC_URL
pnpm test
pnpm dev
```

| Variable | What it is |
| --- | --- |
| `SOLANA_RPC_URL` | Mainnet RPC endpoint. Public endpoints rate-limit fast; use a dedicated one. |
| `PHOENIX_API_URL` | Defaults to `https://perp-api.phoenix.trade` |

## Status

- [ ] Day 1: monorepo scaffold, data spike, go/no-go on the on-chain verifier
- [ ] Day 2: verifier rebuilds positions for real wallets, golden tests from mainnet fixtures
- [ ] Day 3: verifier CLI published, cross-check against Phoenix API
- [ ] Day 4: web profile with full history, losers included
- [ ] Day 5: public receipt pages with preview images, first real users
- [ ] Day 6: polish, docs, launch thread
- [ ] Day 7: demo video and submission

## Limitations

- **Phoenix only** for now. Other Solana perps venues may come later.
- **Correctness depends on decoding.** If we decode an event wrong, the number is wrong. The cross-check exists to catch that.
- **Availability.** Phoenix is not available in some jurisdictions under its terms of use. Receipts only reads public on-chain data and does not place trades.
- **Not financial advice.** Past PnL says nothing about future results. Do not copy anyone's trades because of a receipt.

## Contributing

Issues and PRs are welcome. If you find a position where our PnL disagrees with yours, open an issue with the wallet address and the position. That is the most valuable bug report this project can get.

## License

MIT. Built by Matheus Rodrigues ([@niodev_](https://x.com/niodev_)).
