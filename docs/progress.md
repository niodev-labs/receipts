# Progress

A short entry per session: what works, what broke, what we learned.

## 2026-12-01, session 1

**Works.** Repo, CI and the milestone issues are up. The verifier decodes
Phoenix events straight from transaction bytes, rebuilds every position and
recomputes realized PnL, fees and funding. On the full history of two real
wallets (28 fills across SOL, ZEC, BTC, NEAR and TSLA) every fill agrees
three ways: our recomputation, the program's own `PnL` events and Phoenix's
API, matched by fill ID. `receipts-verify <wallet>` prints the positions,
losers included, and says VERIFIED or shows what differs.

**Broke.** The first full run found 11 of 13 fills. Maker fills happen in
the taker's transaction and never show up in the maker account's signature
history. The position chain broke exactly there, which is the point of
checking it. Fixed by using the API's fill list as an index of signatures.
Also, most Phoenix transactions are now version 1, and the RPC silently
refused them until we asked for `maxSupportedTransactionVersion: 1`.

**Learned.** The public RPC allows a handful of `getTransaction` calls before
it answers 429, so the client now spaces calls 400ms apart. Recent program
activity is three bots trading 100+ markets each; real traders were found
through deposits into the global vault instead. Phoenix's fill IDs are
UUID v3 over the fill's own data, and reproducing them byte for byte is what
makes an exact cross-check possible.

**Next.** Fixtures with a flip, a liquidation and a maker rebate; a
collateral-balance completeness check; then the web profile.
