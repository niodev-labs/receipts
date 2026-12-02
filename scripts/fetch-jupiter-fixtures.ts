// Saves a wallet's Jupiter Perps transactions and position accounts as golden fixtures.
// Usage: pnpm exec tsx scripts/fetch-jupiter-fixtures.ts <wallet>
import { mkdirSync, writeFileSync } from "node:fs";
import { fetchJupiterHistory, rpcFromEnv } from "../packages/sdk/src/index.ts";

const [wallet] = process.argv.slice(2);
if (!wallet) throw new Error("usage: fetch-jupiter-fixtures.ts <wallet>");
const history = await fetchJupiterHistory(rpcFromEnv(), wallet, console.log);
const dir = `packages/verifier/fixtures/jupiter/${wallet}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/transactions.json`, `${JSON.stringify(history.transactions)}\n`);
writeFileSync(
  `${dir}/position-accounts.json`,
  `${JSON.stringify(history.positionAccounts, null, 1)}\n`,
);
writeFileSync(
  `${dir}/meta.json`,
  `${JSON.stringify({ wallet, accountsSlot: history.accountsSlot, failedSignatures: history.failedSignatures, fetchedAt: new Date().toISOString() }, null, 1)}\n`,
);
console.log(`saved ${history.transactions.length} transactions to ${dir}`);
