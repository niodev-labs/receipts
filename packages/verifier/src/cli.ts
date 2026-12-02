#!/usr/bin/env node
import {
  DEFAULT_PHOENIX_API_URL,
  fetchJupiterHistory,
  fetchTraderHistory,
  PhoenixApi,
  rpcFromEnv,
  type SolanaRpc,
} from "@receipts/sdk";
import type { MarketInfo } from "./activity.ts";
import { formatUsd, positionPrices } from "./format.ts";
import { jupiterMarketSymbol, jupiterPositionPrices } from "./jupiter/markets.ts";
import { type JupiterPosition, summarizeJupiterPositions } from "./jupiter/positions.ts";
import { type JupiterVerificationReport, verifyJupiterTrader } from "./jupiter/verify.ts";
import { type Position, summarizeClosedPositions } from "./positions.ts";
import type { RpcTransaction } from "./transaction.ts";
import { type VerificationReport, verifyTrader } from "./verify.ts";

const USAGE = `usage: receipts-verify <wallet> [--venue phoenix|jupiter] [--json] [--no-api]

Rebuilds every perps position of <wallet> on Phoenix and Jupiter Perps from
raw Solana transactions and recomputes realized PnL. Phoenix fills are also
compared with Phoenix's trade history API; Jupiter trades are checked
against the PnL, collateral and position sizes the program records on chain.

  --venue    check one venue only (default: both)
  --json     print the full report as JSON
  --no-api   skip the Phoenix API cross-check

env SOLANA_RPC_URL   RPC endpoint (default: public mainnet, slow)
env PHOENIX_API_URL  Phoenix API (default: ${DEFAULT_PHOENIX_API_URL})`;

const date = (t: number | null | undefined) =>
  t ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") : "?";

function describePosition(position: Position, market: MarketInfo | undefined): string {
  const symbol = market?.symbol ?? `asset ${position.assetId}`;
  const decimals = market?.quoteLotDecimals ?? 6;
  const prices = market ? positionPrices(position, market) : { entry: "?", exit: "?" };
  const first = position.fills[0]?.fill;
  const last = position.fills.at(-1)?.fill;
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

function printPhoenixReport(report: VerificationReport) {
  const { markets } = report.activity;
  console.log(`\nPhoenix positions (${report.positions.length}), oldest first:\n`);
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
      ? "\nPhoenix VERIFIED: every number above was rebuilt from raw transactions and agrees with both sources."
      : "\nPhoenix NOT VERIFIED: see the differences above.",
  );
}

function describeJupiterPosition(position: JupiterPosition): string {
  const prices = jupiterPositionPrices(position);
  const usd = (value: bigint) => formatUsd(value, 6);
  return [
    date(position.events[0]?.blockTime).padEnd(17),
    `${jupiterMarketSymbol(position.mint)} ${position.side}`.padEnd(11),
    `entry ${prices.entry}`.padEnd(22),
    `exit ${prices.exit ?? "open"}`.padEnd(21),
    `pnl ${usd(position.realizedPnl)}`.padEnd(17),
    `fees ${usd(-position.tradingFeesUsd)}`.padEnd(16),
    `borrow ${usd(-position.borrowFeesUsd)}`.padEnd(17),
    `net ${usd(position.netPnl)}`,
    position.liquidated ? "  LIQUIDATED" : "",
    position.closed ? "" : "  (open)",
  ].join(" ");
}

function printJupiterReport(report: JupiterVerificationReport) {
  console.log(`\nJupiter Perps positions (${report.positions.length}), oldest first:\n`);
  for (const position of report.positions) console.log(describeJupiterPosition(position));
  const summary = summarizeJupiterPositions(report.positions);
  console.log(
    `\nClosed: ${summary.closed}  winners: ${summary.winners}  losers: ${summary.losers}  net realized: ${formatUsd(summary.netPnl, 6)}`,
  );
  const closes = report.events.filter((e) => e.kind !== "increase").length;
  console.log(
    `\nRecompute vs on-chain trade events: ${report.events.length} trades (${closes} closing), ${report.positions.length} positions`,
  );
  console.log(
    `Replay vs position accounts today: ${report.accountsMatched} accounts end at the same size`,
  );
  for (const d of report.discrepancies) {
    console.log(
      `  ${d.signature || d.positionKey} ${d.check}: recomputed ${d.recomputed}, on-chain ${d.onChain ?? "not read"}`,
    );
  }
  console.log(
    report.verified
      ? "\nJupiter Perps VERIFIED: every trade was rebuilt from raw transactions and agrees with the program's records."
      : "\nJupiter Perps NOT VERIFIED: see the differences above.",
  );
}

const asJson = (value: unknown) =>
  JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v), 2);

function phoenixJson(report: VerificationReport) {
  return {
    verified: report.verified,
    trader: report.activity.trader,
    markets: [...report.activity.markets.values()],
    positions: report.positions,
    discrepancies: report.discrepancies,
    unattributedFunding: report.unattributedFunding,
    crossCheck: report.crossCheck,
  };
}

async function verifyPhoenix(
  rpc: SolanaRpc,
  wallet: string,
  useApi: boolean,
  log: (m: string) => void,
) {
  const api = new PhoenixApi(process.env.PHOENIX_API_URL ?? DEFAULT_PHOENIX_API_URL);
  const history = await fetchTraderHistory(rpc, api, wallet, (m) => log(`phoenix: ${m}`));
  return verifyTrader({
    traderAccount: history.traderAccount,
    transactions: history.transactions as RpcTransaction[],
    ...(useApi ? { apiFills: history.apiFills } : {}),
  });
}

async function verifyJupiter(rpc: SolanaRpc, wallet: string, log: (m: string) => void) {
  const history = await fetchJupiterHistory(rpc, wallet, (m) => log(`jupiter: ${m}`));
  return verifyJupiterTrader({
    wallet,
    transactions: history.transactions as RpcTransaction[],
    positionAccounts: history.positionAccounts,
  });
}

async function main(argv: string[]) {
  const wallet = argv.find((arg, i) => !arg.startsWith("--") && argv[i - 1] !== "--venue");
  if (!wallet || argv.includes("--help")) {
    console.log(USAGE);
    process.exitCode = wallet ? 0 : 1;
    return;
  }
  const json = argv.includes("--json");
  const log = (message: string) => {
    if (!json) console.error(message);
  };
  const venueIndex = argv.indexOf("--venue");
  const venue = venueIndex === -1 ? "all" : argv[venueIndex + 1];
  if (venue !== "all" && venue !== "phoenix" && venue !== "jupiter") {
    throw new Error(`--venue must be phoenix or jupiter, got ${venue}`);
  }
  const rpc = rpcFromEnv();
  const phoenix =
    venue === "jupiter" ? null : await verifyPhoenix(rpc, wallet, !argv.includes("--no-api"), log);
  const jupiter = venue === "phoenix" ? null : await verifyJupiter(rpc, wallet, log);
  if (json) {
    console.log(
      asJson({
        ...(phoenix ? { phoenix: phoenixJson(phoenix) } : {}),
        ...(jupiter ? { jupiter } : {}),
      }),
    );
  } else {
    if (phoenix && (phoenix.activity.fills.length > 0 || venue === "phoenix"))
      printPhoenixReport(phoenix);
    if (jupiter && (jupiter.events.length > 0 || venue === "jupiter")) printJupiterReport(jupiter);
    if (phoenix?.activity.fills.length === 0 && jupiter?.events.length === 0) {
      console.log("\nNo perps trades on Phoenix or Jupiter Perps.");
    }
  }
  if (phoenix?.verified === false || jupiter?.verified === false) process.exitCode = 2;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? `error: ${error.message}` : error);
  process.exitCode = 1;
});
