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

## 2026-12-02, session 2

**Works.** The web profile. Paste a wallet on the home page and you get every
Phoenix position it ever held, newest first, losers in red next to the
winners, each one expandable into its fills with Solscan links. A box at the
top says Verified or Not verified, and when it is the second, it lists every
fill and field that disagrees. The page runs the same verifier code as the
CLI, imported as source, and the two fixture wallets show the same totals in
both (+$10.05, 4 winners, 2 losers on the first).

**Broke.** Turbopack could not resolve `./x.js` imports that point at `.ts`
files, so the web app could not import the verifier at all. The packages now
import `./x.ts` and `tsc` rewrites the extensions when it emits. The first
look-up of a wallet that never traded on Phoenix failed: the API answers 404
"Trader not found", which now means an empty history. That same wallet then
showed "Verified: all 0 fills", which is a claim about nothing; it now says
there is nothing to verify.

**Learned.** A first look-up on the public RPC takes a minute or two, so the
web app stores the raw transactions per wallet and recomputes the report on
every view in a few milliseconds. Storing inputs instead of results means a
verifier fix reaches every stored profile without refetching. The second
fixture wallet kept trading after we saved it; the live profile already shows
its fills from today.

**Next.** A public receipt page per position with a preview image for X.
