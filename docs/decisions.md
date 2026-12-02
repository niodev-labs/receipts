# Decisions

One line per choice, with the reason. Newest at the bottom of each section.

## Tooling

- **pnpm 10.34.9** (via `packageManager` and corepack): workspaces with a strict lockfile. pnpm 12 refuses to run on Node 22, which is what CI and most contributors have.
- **Node 22**: current LTS line; required by Next.js 16 and Vitest 4.
- **TypeScript 5.9.3**, not 7.x: 7.x is the new native compiler, released weeks ago; Next.js and Vitest are tested against 5.x.
- **Biome 2.6.9** for lint and format: one tool and one config instead of ESLint plus Prettier. Markdown is excluded so prose is never rewritten by a formatter.
- **Vitest 4.1.12**: native ESM and TypeScript, `projects` runs every package from the root. 5.x is two weeks old.
- **`@types/node` 22.20.7**: matches the Node major we run on.
- **`noUncheckedIndexedAccess`** on: the verifier indexes into byte buffers everywhere, and every read past the end should be a type error, not `undefined`.

## Dependencies

- **`@scure/base` 2.4.0** (verifier): base58 for signatures and public keys. Audited, no dependencies, and the same library Rise uses.
- **`@noble/hashes` 2.4.0** (verifier): MD5 for Phoenix's UUID v3 fill IDs. Only the `legacy` entry point is imported.
- **`@solana/addresses` 8.6.0** (sdk): PDA derivation needs the ed25519 off-curve check; this is the piece of `@solana/kit` that does it, without the rest of kit.
- **`tsx` 4.23.15** (root, dev): runs the CLI and fixture scripts from TypeScript source without a build step.

## Verifier

- **Event decoding is ported to TypeScript, not called through Rise.** The Rise TypeScript SDK has no event decoder; only the Rust crate `phoenix-rise-events` does. Each ported layout links to the Rust source it mirrors.
- **No runtime dependency on `@ellipsis-labs/rise`.** It is a 0.x package that published three versions in the last two days and pulls in xstate, zustand and zod. The verifier needs four HTTP routes and one PDA formula, so the SDK calls them directly and cites the Rise files they come from.
- **Only length-framed logs are supported.** Phoenix pairs every `Log` with a `LogEventLengths`; the legacy unframed format would require decoding every one of the 78 event variants to find boundaries. A transaction in that format fails loudly instead of being half-read.
- **Decode failures throw.** Rise's forgiving `parse` skips bad events. For accounting, a skipped event can be a dropped fill, so the verifier refuses to report a number rather than report a wrong one.
- **Fills are keyed by Phoenix's own fill ID.** Reproducing the UUID v3 derivation from rise-public `rust/events/src/fill_id.rs` lets on-chain fills and API rows be matched exactly.
- **The API is an index for maker fills, never a source of numbers.** Maker fills happen in the taker's transaction, which does not list the maker's trader account, so RPC signature history cannot find them. Their signatures come from `trades_v2`; their values come from the transaction bytes, and the position chain exposes any fill the API leaves out mid-position.
- **The recomputed numbers are reported, the program's are compared.** When they disagree the report fails and lists both; neither is preferred quietly.
- **Funding counts once, at settlement.** `TraderFundingSettled` and the `PnL` event's `funding_payment` carry the same amount in the same instruction, so only the settlement event is summed.
- **`esbuild` 0.28.2** (verifier, dev): bundles the private `@receipts/sdk` into the CLI so the published package runs on its own. The library entry point is still built with `tsc`.

## Web

- **`next` 16.4.6** (web): App Router with server components, so a profile renders from the verifier's report without shipping it to the browser. Latest release older than two weeks.
- **`react` / `react-dom` 19.1.10** (web): the React line Next 16 is built against.
- **`@types/react` / `@types/react-dom` 19.3.0** (web, dev): types for the same React line.
- **No CSS framework or component library.** One stylesheet and CSS modules cover a table-heavy page; every extra dependency is something a reviewer has to trust.
- **The web app imports the verifier as TypeScript source** (tsconfig `paths` plus `transpilePackages`), so the page runs exactly the code the CLI runs and needs no build step in between.
- **Relative imports use `.ts` extensions, with `rewriteRelativeImportExtensions`.** Next's Turbopack bundler does not map `./x.js` to `x.ts`, so the web app could not import the packages from source. `tsc` rewrites the extensions to `.js` when it emits `dist/`, so the published verifier is unchanged.
