# CLAUDE.md: Receipts

## Context

Receipts makes PnL claims verifiable for Solana perps traders. We read a trader's Phoenix perps activity, rebuild every position, compute realized PnL, and publish shareable receipts that anyone can check. The open-source verifier recomputes PnL from raw Solana transactions without trusting any API.

- **Repo:** `github.com/niodev-labs/receipts`, owned by the `niodev-labs` org.
- **Author:** Matheus Rodrigues (GitHub `MatheusRodriguesST`, X `@niodev_`).
- **Visibility:** private until I say otherwise. Never change visibility yourself.

This is a hackathon project with a hard deadline: **Tuesday, December 8, 2026, 4:00 PM ET (18:00 Brasília)**. Judges ask one question: could this be a real product people actually use? They look for a real user and problem, a working end-to-end demo, a reason it belongs on Solana, and quality of execution.

The repo is also my public portfolio. Engineers and recruiters will read the code, the commit history and the docs. Everything in it should look like the work of a careful engineer.

## Principles

1. **Correct numbers are the product.** A wrong PnL destroys the whole premise. Every number must be reproducible from raw data.
2. **Verify, never assume.** Before writing code against Phoenix, read the Rise SDK source and the docs. Never invent endpoint names, account layouts, instruction formats or response fields. If something is unclear, write a spike and record findings in `docs/`.
3. **Ship vertical slices.** At the end of each day something must work end to end, even if small.
4. **Honesty everywhere.** Losing trades are shown. Mismatches are shown. Limitations are written down. The README only claims what works today.

## Sources of truth

- Rise SDK (TypeScript `@ellipsis-labs/rise`, Rust `phoenix-rise`): https://github.com/Ellipsis-Labs/rise-public
- Phoenix docs: https://docs.phoenix.trade
- Phoenix API: `https://perp-api.phoenix.trade`
- Phoenix WebSocket: `wss://perp-api.phoenix.trade/v1/ws`

When the docs and the SDK source disagree, trust the SDK source and note the disagreement in `docs/decisions.md`.

## Stack and layout

- TypeScript, `strict: true`, no `any`
- pnpm workspaces, Vitest, Next.js for `apps/web`
- One tool for lint and format (Biome unless there is a concrete reason not to)
- Exact dependency versions only (no `^` or `~`). Every new dependency needs a one-line reason in `docs/decisions.md`.

```
packages/verifier   # pure functions: decode → rebuild positions → PnL. No network inside core logic.
packages/sdk        # Phoenix and RPC access, thin wrappers over Rise
apps/web            # profiles, receipt pages, preview images
apps/indexer        # watches connected wallets, stores receipts
programs/           # stretch goal only, do not start without approval
docs/               # spikes, decisions.md, progress.md
```

## Rules for the verifier

- **No floating point.** Use `bigint` at native on-chain scale for every amount and price. Convert to decimals only for display.
- **Pure core.** Fetching happens at the edges. The core takes data in and returns positions and PnL, so it can be tested offline.
- **Golden tests.** Save real mainnet transactions and API responses as JSON fixtures in `packages/verifier/fixtures/`. Every bug fix gets a fixture and a test.
- **Cross-check.** Compare on-chain results with the Phoenix API. Report mismatches with full detail; never silently pick one source.
- **Methodology** lives in the README. If you change how PnL is computed, update the README in the same commit.

## Git and commits

The commit history is part of the product. Someone scrolling it should understand how the project was built.

- **Conventional Commits:** `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`, `ci:`. Add a scope when useful: `feat(verifier): rebuild positions from fills`.
- **Subject line:** imperative mood, lowercase after the prefix, no trailing period, 72 characters max. Describe the change, not the activity ("add funding to realized pnl", never "update files" or "changes").
- **Body:** when the reason is not obvious, add a short body explaining why. Skip it for trivial commits.
- **One logical change per commit.** A commit should build and pass tests on its own. Do not mix a refactor with a feature.
- **Commit when a step works,** not at the end of the day. Push at the end of every session at the latest.
- **No fake activity.** Never split commits artificially, never backdate, never make empty commits to fill the contribution graph. Real, steady progress is what reads well.
- **Branches:** small fixes go straight to `main`. Larger features go on a short-lived branch (`feat/verifier-core`), then a pull request with a clear description, merged with rebase after CI passes.
- **Issues:** each milestone is a GitHub issue. Reference it in commits and PRs (`closes #3`).
- Never rewrite history that has been pushed to `main`.

## Writing style (no AI slop)

This applies to the README, docs, comments, commit messages, PR descriptions, issue text and UI copy.

- Write plainly and specifically. If a sentence would fit in any other project's README, delete it or make it concrete.
- Banned words and patterns: "robust", "seamless", "leverage", "comprehensive", "cutting-edge", "powerful", "blazingly fast", "elevate", "unlock", "dive into", "it's worth noting", "in today's fast-paced world". No marketing tone.
- No emojis in code, commits, docs or UI copy.
- No badge walls. At most: CI status and license.
- Do not create boilerplate files nobody asked for (CODE_OF_CONDUCT, SECURITY, long CONTRIBUTING). Add them only when there is a reason.
- Prefer short paragraphs and real examples over bullet lists of adjectives.

## Code quality

- Read the surrounding code before adding new code. Match existing patterns.
- Comments explain why, never what. No comments that restate the code. No banner comments.
- No commented-out code, no dead code, no placeholder functions. A `TODO` must link to a GitHub issue.
- No premature abstraction: no interfaces, factories or generics with a single implementation.
- Names are specific: `realizedPnlForReduce`, not `processData` or `handleStuff`.
- Errors say what failed and with which input. Never swallow errors.
- Tests check behavior with real fixtures. Do not test mocks of mocks.
- Keep diffs small and reviewable.

## Safety rules (non-negotiable)

- Never ask for, accept, store or log private keys or seed phrases.
- The project is read-only. Do not write code that sends transactions unless I explicitly ask for it in chat. If I do, it stays behind a disabled-by-default flag.
- Never commit `.env` or secrets. Keep `.env.example` up to date.
- Only store data for wallets a user explicitly connects or looks up.
- Ask me before any action on GitHub beyond pushing commits: creating repos, changing settings, creating releases, publishing packages.

## Workflow

- Use plan mode for anything non-trivial and show me the plan before coding.
- After each task: run `pnpm typecheck`, `pnpm lint` and `pnpm test`. Do not report a task as done if any of them fails.
- Append a short entry to `docs/progress.md` at the end of each session: what works, what broke, what we learned. I use it for daily build-in-public posts, so write it plainly and specifically.
- If you are stuck for more than two attempts on the same problem, stop and explain what you tried.

## Milestones

| Day | Goal | Done when |
| --- | --- | --- |
| 1 | Repo, scaffold, CI, data spike | `docs/spike-onchain-data.md` has a clear GO / NO-GO for the on-chain verifier |
| 2 | Verifier core | Positions and PnL rebuilt for 2+ real wallets, golden tests pass |
| 3 | Verifier CLI | `npx @receipts/verifier <wallet>` works, cross-check implemented |
| 4 | Web profile | A wallet's full history renders, losers included |
| 5 | Receipts | Public receipt page + preview image, first real users |
| 6 | Launch polish | README GIF, docs, launch thread draft |
| 7 | Submission | Demo video, submission text, metrics |

## Out of scope until I say otherwise

Copy trading, sending transactions, the on-chain program, other venues, token anything.
