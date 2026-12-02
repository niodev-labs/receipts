// Saves a wallet's raw transactions and API fills as golden fixtures.
// Usage: pnpm exec tsx scripts/fetch-fixtures.ts <wallet>
import { mkdirSync, writeFileSync } from "node:fs";
import { fetchTraderHistory, PhoenixApi, rpcFromEnv } from "../packages/sdk/src/index.js";

const [wallet] = process.argv.slice(2);
if (!wallet) throw new Error("usage: fetch-fixtures.ts <wallet>");
const rpc = rpcFromEnv();
const history = await fetchTraderHistory(
  rpc,
  new PhoenixApi(process.env.PHOENIX_API_URL),
  wallet,
  console.log,
);
const dir = `packages/verifier/fixtures/wallets/${wallet}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/transactions.json`, `${JSON.stringify(history.transactions)}\n`);
writeFileSync(`${dir}/api-fills.json`, `${JSON.stringify(history.apiFills, null, 1)}\n`);
writeFileSync(
  `${dir}/meta.json`,
  `${JSON.stringify({ wallet, traderAccount: history.traderAccount, failedSignatures: history.failedSignatures, apiOnlySignatures: history.apiOnlySignatures, fetchedAt: new Date().toISOString() }, null, 1)}\n`,
);
console.log(`saved ${history.transactions.length} transactions to ${dir}`);
