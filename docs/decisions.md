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
