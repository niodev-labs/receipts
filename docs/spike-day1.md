# Spike, day 1: can PnL be rebuilt from raw Phoenix transactions?

**Verdict: GO.** Every number a receipt needs is in the transaction itself, in
native integer units, and it can be matched one-to-one with Phoenix's own API
records. Details and evidence below.

Sources read: [rise-public](https://github.com/Ellipsis-Labs/rise-public) at
commit `930d600` (TypeScript SDK `@ellipsis-labs/rise` 0.11.1 and the Rust
crates), plus live calls to `https://perp-api.phoenix.trade` and Solana
mainnet on 2026-12-01.

## a. API endpoints

All routes below are read-only and need no auth. They come from the SDK's
route files: Rust [`rust/api/src/routes/`](https://github.com/Ellipsis-Labs/rise-public/tree/main/rust/api/src/routes)
and TypeScript [`ts/src/api/`](https://github.com/Ellipsis-Labs/rise-public/tree/main/ts/src/api).

| What | Route | Source |
| --- | --- | --- |
| Fills of one trader account | `GET /v1/traders/{traderPda}/trades_v2?limit&cursor&market_symbol` | `rust/api/src/routes/trades.rs` |
| Fills of a wallet | `GET /v1/users/{wallet}/trades_v2?trader_pda_index=0` (index is required) | same |
| Liquidations | `GET /v1/users/{wallet}/liquidation-history` | same |
| Funding payments | `GET /v1/trader/{wallet}/funding-history` | `rust/api/src/routes/funding.rs` |
| Collateral deposits and withdrawals | `GET /v1/trader/{wallet}/collateral-history-v2` | `rust/api/src/routes/collateral.rs` |
| Hourly PnL series | `GET /v1/users/{wallet}/pnl`, `GET /v1/traders/{traderPda}/pnl` | `rust/api/src/routes/traders.rs` |
| Market metadata (tick size, lot decimals, fees) | `GET /v1/view/exchange` | `rust/api/src/routes/exchange.rs` |

`trades_v2` returns `{ data, prevCursor, nextCursor, hasMore }`, newest first.
One row, abridged, from a real fill (types in
[`ts/src/api/trades/types.ts`](https://github.com/Ellipsis-Labs/rise-public/blob/main/ts/src/api/trades/types.ts), `TradeHistoryV2Item`):

```json
{
  "marketSymbol": "MEGA",
  "signature": "4bDVU1uMsh5YkPdKuHKkknpaexMvNxQFEbgTvxKu7qaco2rXLb9EfPCnXVTbV1PCJzLk9fS5moTCwDgxVmQD3MbT",
  "fillId": "28d9fe96-7bac-39e6-b9a1-e0180f101940",
  "instructionIndex": 0,
  "baseLotsBefore": "295", "baseLotsAfter": "240",
  "virtualQuoteLotsBefore": "-11.301691", "virtualQuoteLotsAfter": "-9.194597",
  "price": "0.03834", "realizedPnl": "0.001606", "fees": "0.000106",
  "liquidity": "maker", "tradeType": "limit"
}
```

Despite the field names, amounts are decimal strings in UI units (asset units
and USD), not lots. The verifier converts them back to lots with the market's
decimals and refuses any value with more precision than a lot.

The wallet itself is not the trading account. Positions live in a trader PDA
with seeds `["trader", wallet, pdaIndex, subaccountIndex]`
([`ts/src/pdas.ts`](https://github.com/Ellipsis-Labs/rise-public/blob/main/ts/src/pdas.ts),
`getPhoenixTraderSubaccountAddress`). Receipts uses index 0, subaccount 0.

## b. How a fill appears on chain

- Program: `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`
  ([`ts/src/core/constants.ts`](https://github.com/Ellipsis-Labs/rise-public/blob/main/ts/src/core/constants.ts)).
- Events are **not** in program logs. Phoenix makes self-CPIs named `Log` and
  `LogEventLengths` and the events are their **instruction data**
  ([`rust/docs/event-indexing.md`](https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/docs/event-indexing.md)).
  `LogEventLengths` carries the byte length of each event, so unknown events
  can be skipped safely.
- Events are a Borsh enum `MarketEvent` with 78 variants
  ([`rust/events/src/market_events.rs`](https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/events/src/market_events.rs)).
  The ones that matter for PnL:
  - `PnL` (tag 37): per fill and per trader, base lots and virtual quote lots
    before and after, realized PnL and funding, all signed integers.
  - `TradeSummary` (6): taker side, with `fee_in_quote_lots`.
  - `OrderFilled` (3) / `SplineFilled` (5): maker side, with the maker's fee
    rate in millionths.
  - `TraderFundingSettled` (18), `Liquidation` (32), `LiquidationWithFee` (76).
  - `Header` (1): market symbol, asset id, tick size and lot decimals.
- **Decoders:** only in Rust (`phoenix-rise-events`). The TypeScript SDK has
  none. We ported the framing and the ten variants above to TypeScript
  (`packages/verifier/src/events.ts`, `transaction.ts`).
- **Fill IDs** are UUID v3 over the signature, the Phoenix instruction
  ordinal, the trader PDA, the asset id, base before/after and realized PnL
  ([`rust/events/src/fill_id.rs`](https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/events/src/fill_id.rs)).
  Our port reproduces the API's `fillId` byte for byte, so each on-chain fill
  matches exactly one API row.
- **Transaction version 1.** Most Phoenix transactions are now v1. The RPC
  rejects them unless `maxSupportedTransactionVersion` is 1. Their JSON shape
  is the same as v0 for our purposes, and `stackHeight` is present on every
  inner instruction, which the decoder needs to rebuild the call tree.

## c. Can realized PnL be recomputed from chain data alone?

Yes, including fees and funding. For the MEGA fill above:

| | on chain (lots) | API |
| --- | --- | --- |
| base before / after | 295 / 240 | "295" / "240" |
| virtual quote before / after | -11,301,691 / -9,194,597 | "-11.301691" / "-9.194597" |
| realized PnL | 1,606 | "0.001606" |
| fee | 2,108,700 × 50 / 10^6, rounded up = 106 | "0.000106" |

The verifier does not just copy the `PnL` event. It recomputes each
transition from the fill's own base and quote amounts:

- Increasing a position adds the fill's quote flow to virtual quote.
- Reducing scales virtual quote by `after / before`, rounded toward negative
  infinity, and realized PnL is `virtualQuoteBefore + quoteFlow − virtualQuoteAfter`.
- Both cases above match the program exactly on a long reduced at a profit
  and a short reduced at a loss.

Then it compares its result with the program's `PnL` event and with the API.
Any difference is reported per fill and field.

Run on the full history of two real wallets (28 fills, five markets), the
recomputation, the program and the API agree on every field of every fill,
fees included. Details in [Fixtures](#fixtures).

What the data settled:

- **Funding.** `TraderFundingSettled` and the `PnL` event's `funding_payment`
  are the same money: Phoenix emits both together, with no position change.
  The verifier counts the settlement once. Funding settles on chain only when
  the account is touched, while `/funding-history` reports hourly accrual, so
  an open position can carry accrued funding that is not on chain yet.
- **Maker fees** are `ceil(quoteLots × rate / 10^6)` for positive rates; this
  matched the API on every maker fill.

Still open, because none of the fixtures contain one yet:

1. The exact rounding on a flip (long to short in one fill). The verifier
   would report a mismatch per field if its rule is wrong.
2. Maker fees at a negative rate (rebates).
3. Which events a liquidation emits for the liquidated trader. Today an
   unexpected shape throws instead of producing a number.

## d. Precision and scale

- Quote (USD) is in quote lots, `quote_lot_decimals` = 6 on every market seen:
  1 quote lot = 0.000001 USD.
- Base is in base lots with a per-market `base_lot_decimals` (BTC 4, MEGA 0;
  it can be negative for very cheap assets).
- Prices on chain are in ticks; a fill's price is also derivable as quote lots
  over base lots, which is what the verifier uses.
- Fees are `SignedFeeRateMicro` (i32, millionths); lots and ticks are 64-bit
  integers ([`rust/math/src/quantities/types.rs`](https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/math/src/quantities/types.rs)).
  The verifier reads all of them as `bigint`.

## Maker fills are not in the trader account's history

The biggest surprise. A fill where the trader was the resting maker happens
inside the taker's transaction, and that transaction does not list the
maker's trader account. `getSignaturesForAddress(traderPda)` therefore misses
every maker fill. On the first wallet it found 11 of 13 fills, and the
position chain broke exactly where the two maker fills were missing.

Fix: the fetcher also takes the signatures the API lists for the account's
fills, then decodes those transactions like any other. The API is used as an
index, never as a source of numbers. If the API left out a maker fill, the
`PnL` events of the next fill would show a position that does not chain from
the previous one, and the report fails.

The remaining gap: a whole maker-only round trip (opened and closed by maker
fills, both left out by the API) would chain cleanly. Closing it needs a
second completeness check, for example on the collateral balance that
`TradeSummary`, `OrderFilled`, deposits and funding events all carry.

## Fixtures

Found through deposits into the global vault (`scripts/find-traders.ts`) and
saved with `scripts/fetch-fixtures.ts` under
`packages/verifier/fixtures/wallets/<wallet>/`: raw `getTransaction`
responses, the raw `trades_v2` rows and the signature lists.

| Wallet | Fills | Markets | Positions | Result |
| --- | --- | --- | --- | --- |
| `Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp` | 13 (2 maker) | SOL, ZEC | 6 closed, 2 losers | all fields match |
| `96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ` | 15 | SOL, BTC, NEAR, TSLA | 7 closed, 1 open | all fields match |

The second wallet includes a fill where Phoenix was called through another
program (CPI path `8,0`), which the call-tree rebuild handles.

## Risks

- **Public RPC.** `api.mainnet-beta.solana.com` answers HTTP 429 after a
  handful of `getTransaction` calls. A wallet with a few hundred transactions
  takes minutes. A dedicated RPC fixes it; the CLI reads `SOLANA_RPC_URL`.
- **Layout drift.** Phoenix appends event variants. A known variant with a
  changed layout fails loudly (bytes left unread), it never decodes wrong.
- **Bots dominate the program's activity.** Most recent transactions come from
  three market-making accounts trading 100+ markets. Finding organic traders
  for demos needs another route (deposits into the global vault).
- **Subaccounts.** Only PDA index 0, subaccount 0 is covered. Isolated
  subaccounts are a separate trader PDA and are out of scope for now.

## Next

The day-2 and day-3 goals were reached in the same session: the verifier
core and the CLI exist and pass on both wallets. Next:

1. Fixtures with a flip, a liquidation and a maker rebate.
2. The collateral-balance completeness check.
3. The web profile (day 4).
