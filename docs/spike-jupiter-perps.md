# Spike: can Jupiter Perps PnL be rebuilt from raw transactions?

**Verdict: GO.** Every trade event carries the size, the fill price, the
position's entry price, the realized PnL and the fees as integers. On the
full one-year history of a real wallet, the PnL recomputed from size and
prices matches the program on all 197 closing trades, the collateral
reconciles on all 197, and replaying the events lands exactly on the state
each position account holds on chain today.

Why look at Jupiter at all: Phoenix perps has few organic traders, and the
hackathon prize is not tied to any venue. Jupiter Perps is where Solana's
retail perps traders are, and where PnL screenshots come from. It also has no
public trade-history API ([docs](https://dev.jup.ag/docs/perps): "The Perps
API is still a work in progress"), so a verified history does not exist
anywhere today.

Sources, read on 2026-12-02:

- The IDL that Jupiter publishes on chain, in the Anchor IDL account
  `38GK1i4cQPAxqrbfKX4RRMNfXpKRn5PgLFHVJeXm1C8Y` of program
  `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`.
- [julianfssen/jupiter-perps-anchor-idl-parsing](https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing)
  at `630cfd7`. Jupiter's docs point to it as the way to read the program;
  its IDL is from September 2025.
- Jupiter's developer docs for the [Position account](https://dev.jup.ag/docs/perps/position-account).
- Mainnet transactions fetched through the public RPC.

## How a trade appears on chain

- **Events are Anchor CPI events.** The program calls itself through the
  event authority `37hJBDnntwqhGbK7L6M1bLyvccj4u55CCUiLPdYkiqBN`. The inner
  instruction data is `e445a52e51cb9a1d` (Anchor's event tag), then the first
  8 bytes of `sha256("event:<Name>")`, then the Borsh fields.
- **The events that matter for PnL:**
  - `IncreasePositionEvent` / `InstantIncreasePositionEvent`: `sizeUsdDelta`
    and the fill `price`, plus `positionSizeUsd` after the trade.
  - `DecreasePositionEvent` / `InstantDecreasePositionEvent`: the same, plus
    `positionPrice` (entry), `pnlDelta` with `hasProfit`, `feeUsd`, and
    `originalPositionCollateralUsd`, `positionCollateralUsd` and
    `transferAmountUsd`.
  - `LiquidateFullPositionEvent`: the same shape, plus `liquidationFeeUsd`.
- **Units.** Every USD amount and price is an integer with 6 decimals.
- **The layout changed over time.** Today's IDL appends
  `positionRequest: Option<Pubkey>` to `InstantDecreasePositionEvent`.
  Events emitted before that upgrade are 355 bytes long and decode only with
  the 2025 layout. The decoder tries every known layout of an event and
  accepts one only if it consumes every byte. Exactly one layout fit every
  event in the sample: 4 events used the old one, all from November and
  December 2025.
- **The docs are behind the chain.** The docs list nine possible positions
  (SOL, ETH and BTC). The pool account on chain lists 6 custodies today.
  Position accounts are therefore derived from the pool's custody list, not
  from the docs.

## Finding one wallet's full history

There is one position account per (wallet, market, collateral, side), at the
PDA `["position", wallet, pool, custody, collateralCustody, side]`. Jupiter
reuses that account for every position the wallet opens in that slot, and
never closes it.

Every trade writes to that account, including trades a keeper executes for
the wallet. So `getSignaturesForAddress` on the wallet's position accounts
returns its complete trading history from the RPC alone.

This removes the gap Phoenix has: there, maker fills live in other traders'
transactions and need an API as an index.

Sample wallet `J52hz1SSSG7Q7cVDwGLL7UEnN2QZi4coDMh1LDNaQ8W1`:

- 72 candidate accounts, of which 6 exist.
- 766 successful transactions, from 2025-11-20 to 2026-12-02.
- 434 trade events, of which 3 are liquidations.

## Can PnL be recomputed?

Yes. Four checks ran on that full history:

| Check | Result |
| --- | --- |
| Realized PnL from `sizeUsdDelta × \|exit − entry\| / entry`, rounded down for a profit and up for a loss | 197 / 197 equal to `pnlDelta` |
| Collateral: before + PnL − fees = left in position + paid out | 197 / 197 |
| Size chain: each event's size before equals the previous event's size after | 434 / 434 |
| Replayed final size equals the `sizeUsd` stored in the account today | 6 / 6 |

The last check is the completeness check. If one trade were missing from
the history, a position would not end at the size the account holds today.

On fees, checked on 12 recent closes:
- `feeUsd` is the position fee plus the borrow fee.
- The price-impact fee is already inside the position fee.
- Borrow fees are charged in the same instruction as the trade that pays
  them. Unlike Phoenix funding, nothing settles later.

## What is not exact yet

1. **Average entry price after adding to a position.** The size-weighted
   harmonic mean, rounded up, matches the program's entry price in 190 of 197
   cases. The other 7 are 1 or 2 millionths of a dollar off, so some
   intermediate rounding is not identified yet. PnL is not affected: the
   recomputation above uses the entry price the program records in each
   closing event, and that price is itself checked against our own to within
   2 millionths.
2. **No third source.** There is no public Jupiter trade-history API to
   cross-check against, as there is for Phoenix. The four on-chain checks
   replace it.
3. **Out of scope.** Positions with a USDC custody showed up with
   `DepositCollateralEvent` and no trades. They look like Jupiter's borrow
   product, not perps trading, and are left out.
4. **Only one full history so far.** The 42 recent transactions decoded
   cleanly too, but golden fixtures need more wallets, including one with a
   partial close and one with a limit order.

## What changes in Receipts

- The verifier gets a second decoder and position model next to Phoenix's.
  The rest stays the same: integer math, a pure core, golden fixtures and
  "every disagreement is shown".
- The fetcher derives position accounts and pages their signatures. It needs
  no API.
- The web profile takes any wallet and shows its Phoenix and Jupiter
  histories, each with its own verification result.

## Next

1. Golden fixtures from 2 or 3 real Jupiter wallets, including the one above.
2. The Jupiter decoder and position replay in `packages/verifier`, with the
   four checks above as the verification result.
3. The profile page shows Jupiter positions next to Phoenix ones.
