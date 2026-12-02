// Saves a wallet's Jupiter Perps transactions and position accounts as golden fixtures.
// Usage: pnpm exec tsx scripts/fetch-jupiter-fixtures.ts <wallet>
import { mkdirSync, writeFileSync } from "node:fs";
import {
  fetchJupiterHistory,
  PUBLIC_MAINNET_RPC_URL,
  rpcFromEnv,
  SolanaRpc,
} from "../packages/sdk/src/index.ts";

const [wallet] = process.argv.slice(2);
if (!wallet) throw new Error("usage: fetch-jupiter-fixtures.ts <wallet>");
// A full history is hundreds of calls; the public endpoint starts refusing
// for minutes at a time when they come faster than about one a second.
const rpc = process.env.SOLANA_RPC_URL ? rpcFromEnv() : new SolanaRpc(PUBLIC_MAINNET_RPC_URL, 1000);
const history = await fetchJupiterHistory(rpc, wallet, console.log);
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
