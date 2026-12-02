// Finds wallets with small, complete Phoenix histories to use as fixtures.
// Usage: pnpm exec tsx scripts/find-traders.ts
// Deposits and withdrawals touch the global vault, and those are mostly made
// by people, while the program's own signature feed is dominated by bots.
import { deriveTraderAccount, rpcFromEnv } from "../packages/sdk/src/index.js";

const GLOBAL_VAULT = "csZXgw2G58hbiWc9ndxaxrQVYVvqdXgQzYLuznEzHJu"; // /v1/view/exchange keys.globalVault
const rpc = rpcFromEnv();
const signatures = (await rpc.getRecentSignatures(GLOBAL_VAULT, 300)).filter((s) => s.err === null);
const wallets = new Set<string>();
for (const { signature } of signatures.slice(0, 120)) {
  const tx = (await rpc.getTransaction(signature)) as {
    transaction: { message: { accountKeys: string[] } };
  } | null;
  const signer = tx?.transaction.message.accountKeys[0];
  if (signer) wallets.add(signer);
}
console.error(`${wallets.size} distinct signers`);
for (const wallet of wallets) {
  const pda = await deriveTraderAccount(wallet);
  const res = await fetch(`https://perp-api.phoenix.trade/v1/traders/${pda}/trades_v2?limit=300`);
  const page = (await res.json()) as {
    data?: { marketSymbol: string; realizedPnl: string }[];
    hasMore?: boolean;
  };
  if (!page.data || page.data.length === 0) continue;
  const markets = new Set(page.data.map((f) => f.marketSymbol));
  const closes = page.data.filter((f) => f.realizedPnl !== "0").length;
  console.log(
    wallet,
    pda,
    page.data.length,
    page.hasMore ? "more" : "complete",
    `closes=${closes}`,
    [...markets].slice(0, 8).join(","),
  );
}
