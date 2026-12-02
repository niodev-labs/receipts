#!/usr/bin/env node
import { DEFAULT_PHOENIX_API_URL, fetchTraderHistory, PhoenixApi, rpcFromEnv } from "@receipts/sdk";
import type { MarketInfo } from "./activity.ts";
import { formatUsd, positionPrices } from "./format.ts";
import { type Position, summarizeClosedPositions } from "./positions.ts";
import type { RpcTransaction } from "./transaction.ts";
import { type VerificationReport, verifyTrader } from "./verify.ts";

const USAGE = `usage: receipts-verify <wallet> [--json] [--no-api]

Rebuilds every Phoenix perps position of <wallet> from raw Solana
transactions, recomputes realized PnL, and compares each fill with
Phoenix's trade history API.

  --json     print the full report as JSON
  --no-api   skip the API cross-check

env SOLANA_RPC_URL   RPC endpoint (default: public mainnet, slow)
env PHOENIX_API_URL  Phoenix API (default: ${DEFAULT_PHOENIX_API_URL})`;

function describePosition(position: Position, market: MarketInfo | undefined): string {
  const symbol = market?.symbol ?? `asset ${position.assetId}`;
  const decimals = market?.quoteLotDecimals ?? 6;
  const prices = market ? positionPrices(position, market) : { entry: "?", exit: "?" };
  const first = position.fills[0]?.fill;
  const last = position.fills.at(-1)?.fill;
  const date = (t: number | null | undefined) =>
    t ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") : "?";
  return [
    date(first?.blockTime).padEnd(17),
    `${symbol} ${position.direction}`.padEnd(14),
    `entry ${prices.entry}`.padEnd(20),
    `exit ${prices.exit ?? "open"}`.padEnd(19),
    `pnl ${formatUsd(position.realizedPnl, decimals)}`.padEnd(16),
    `fees ${formatUsd(-position.feesQuoteLots, decimals)}`.padEnd(15),
    `funding ${formatUsd(position.fundingQuoteLots, decimals)}`.padEnd(18),
    `net ${formatUsd(position.netPnl, decimals)}`,
    position.liquidated ? "  LIQUIDATED" : "",
    position.closed ? "" : `  (open since ${date(last?.blockTime)})`,
  ].join(" ");
}

function printReport(report: VerificationReport) {
  const { markets } = report.activity;
  console.log(`\nPositions (${report.positions.length}), oldest first:\n`);
  for (const position of report.positions) {
    console.log(describePosition(position, markets.get(position.assetId)));
  }

  const summary = summarizeClosedPositions(report.positions);
  console.log(
    `\nClosed: ${summary.closed}  winners: ${summary.winners}  losers: ${summary.losers}  net realized: ${formatUsd(summary.netPnl, 6)}`,
  );

  console.log(
    `\nRecompute vs on-chain PnL events: ${report.activity.fills.length} fills, ${report.discrepancies.length} discrepancies`,
  );
  for (const d of report.discrepancies) {
    console.log(
      `  ${d.signature} fill ${d.fillId} ${d.field}: recomputed ${d.recomputed}, on-chain ${d.onChain}`,
    );
  }
  if (report.unattributedFunding.length > 0) {
    console.log(`  ${report.unattributedFunding.length} funding settlements with no open position`);
  }

  const cc = report.crossCheck;
  if (cc) {
    console.log(
      `\nOn-chain vs Phoenix API: ${cc.matched} fills match, ${cc.mismatches.length} differ, ${cc.missingFromApi.length} missing from API, ${cc.missingOnChain.length} missing on chain`,
    );
    for (const m of cc.mismatches) {
      const fields = m.fields
        .map((f) => `${f.field} on-chain ${f.onChain} api ${f.api}`)
        .join("; ");
      console.log(`  ${m.signature} fill ${m.fillId}: ${fields}`);
    }
    for (const f of cc.missingFromApi) console.log(`  not in API: ${f.signature} fill ${f.fillId}`);
    for (const f of cc.missingOnChain)
      console.log(`  not on chain: ${f.signature} fill ${f.fillId}`);
  }
  console.log(
    report.verified
      ? "\nVERIFIED: every number above was rebuilt from raw transactions and agrees with both sources."
      : "\nNOT VERIFIED: see the differences above.",
  );
}

function toJson(report: VerificationReport): string {
  return JSON.stringify(
    {
      verified: report.verified,
      trader: report.activity.trader,
      markets: [...report.activity.markets.values()],
      positions: report.positions,
      discrepancies: report.discrepancies,
      unattributedFunding: report.unattributedFunding,
      crossCheck: report.crossCheck,
    },
    (_key, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  );
}

async function main(argv: string[]) {
  const wallet = argv.find((arg) => !arg.startsWith("--"));
  if (!wallet || argv.includes("--help")) {
    console.log(USAGE);
    process.exitCode = wallet ? 0 : 1;
    return;
  }
  const json = argv.includes("--json");
  const log = (message: string) => {
    if (!json) console.error(message);
  };
  const rpc = rpcFromEnv();
  const api = new PhoenixApi(process.env.PHOENIX_API_URL ?? DEFAULT_PHOENIX_API_URL);
  const history = await fetchTraderHistory(rpc, api, wallet, log);
  const report = verifyTrader({
    traderAccount: history.traderAccount,
    transactions: history.transactions as RpcTransaction[],
    ...(argv.includes("--no-api") ? {} : { apiFills: history.apiFills }),
  });
  if (json) console.log(toJson(report));
  else printReport(report);
  if (!report.verified) process.exitCode = 2;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? `error: ${error.message}` : error);
  process.exitCode = 1;
});
