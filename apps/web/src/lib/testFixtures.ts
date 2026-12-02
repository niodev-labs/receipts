import { readFileSync } from "node:fs";
import type { JupiterHistory, TraderHistory } from "@receipts/sdk";

/** Full Phoenix history of a mainnet wallet, from the verifier's golden fixtures. */
export function loadFixtureHistory(wallet: string): TraderHistory {
  const dir = new URL(`../../../../packages/verifier/fixtures/wallets/${wallet}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  const meta = read("meta.json") as { traderAccount: string };
  return {
    wallet,
    traderAccount: meta.traderAccount,
    transactions: read("transactions.json"),
    failedSignatures: [],
    apiOnlySignatures: [],
    apiFills: read("api-fills.json"),
  };
}

/** Full Jupiter Perps history of a mainnet wallet, from the verifier's golden fixtures. */
export function loadJupiterFixtureHistory(wallet: string): JupiterHistory {
  const dir = new URL(`../../../../packages/verifier/fixtures/jupiter/${wallet}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  const meta = read("meta.json") as { accountsSlot: number; failedSignatures: string[] };
  return {
    wallet,
    positionAccounts: read("position-accounts.json"),
    accountsSlot: meta.accountsSlot,
    transactions: read("transactions.json"),
    failedSignatures: meta.failedSignatures,
  };
}
