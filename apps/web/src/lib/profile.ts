import type { TraderHistory } from "@receipts/sdk";
import {
  formatAveragePrice,
  formatScaled,
  formatUsd,
  type MarketInfo,
  type Position,
  positionPrices,
  type RpcTransaction,
  summarizeClosedPositions,
  type VerificationReport,
  verifyTrader,
} from "@receipts/verifier";

export type Tone = "gain" | "loss" | "flat";

export interface ProfileFill {
  time: string;
  side: "buy" | "sell";
  role: "maker" | "taker";
  size: string;
  price: string;
  fee: string;
  signature: string;
  liquidation: boolean;
}

export interface ProfilePosition {
  /** Phoenix fill ID of the opening fill; stable across re-syncs. */
  id: string;
  market: string;
  direction: "long" | "short";
  closed: boolean;
  liquidated: boolean;
  opened: string;
  lastFill: string;
  entry: string;
  exit: string | null;
  peakSize: string;
  realized: string;
  fees: string;
  funding: string;
  net: string;
  tone: Tone;
  fills: ProfileFill[];
}

export interface Profile {
  wallet: string;
  traderAccount: string;
  syncedAt: string;
  verified: boolean;
  checks: {
    fills: number;
    discrepancies: number;
    apiMatched: number | null;
    /** One plain sentence per disagreement, empty when everything agrees. */
    problems: string[];
  };
  totals: {
    closed: number;
    open: number;
    winners: number;
    losers: number;
    net: string;
    netTone: Tone;
    fees: string;
    funding: string;
  };
  /** Newest first. */
  positions: ProfilePosition[];
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function tone(value: bigint): Tone {
  return value > 0n ? "gain" : value < 0n ? "loss" : "flat";
}

function formatTime(blockTime: number | null): string {
  if (blockTime === null) return "unknown time";
  return `${new Date(blockTime * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function marketOf(report: VerificationReport, assetId: number): MarketInfo {
  const market = report.activity.markets.get(assetId);
  if (market === undefined) {
    throw new Error(`no market header decoded for asset ${assetId} of ${report.activity.trader}`);
  }
  return market;
}

/** Quote decimals shared by every market the trader touched; totals add across markets. */
function quoteDecimals(report: VerificationReport): number {
  const decimals = new Set([...report.activity.markets.values()].map((m) => m.quoteLotDecimals));
  if (decimals.size > 1) {
    throw new Error(
      `markets of ${report.activity.trader} use different quote decimals: ${[...decimals].join(", ")}`,
    );
  }
  return decimals.values().next().value ?? 6;
}

function describePosition(position: Position, market: MarketInfo): ProfilePosition {
  const usd = (value: bigint) => formatUsd(value, market.quoteLotDecimals);
  const first = position.fills[0];
  const last = position.fills.at(-1);
  if (first === undefined || last === undefined) {
    throw new Error(`position in ${market.symbol} has no fills`);
  }
  const prices = positionPrices(position, market);
  return {
    id: first.fill.fillId,
    market: market.symbol,
    direction: position.direction,
    closed: position.closed,
    liquidated: position.liquidated,
    opened: formatTime(first.fill.blockTime),
    lastFill: formatTime(last.fill.blockTime),
    entry: prices.entry,
    exit: prices.exit,
    peakSize: formatScaled(position.peakBaseLots, market.baseLotDecimals),
    realized: usd(position.realizedPnl),
    fees: usd(-position.feesQuoteLots),
    funding: usd(position.fundingQuoteLots),
    net: usd(position.netPnl),
    tone: tone(position.netPnl),
    fills: position.fills.map((part) => ({
      time: formatTime(part.fill.blockTime),
      side: part.fill.baseLotsDelta > 0n ? "buy" : "sell",
      role: part.fill.role,
      size: formatScaled(part.baseLots, market.baseLotDecimals),
      price: formatAveragePrice(
        part.quoteLots,
        part.baseLots,
        market.baseLotDecimals,
        market.quoteLotDecimals,
      ),
      fee: usd(-part.feeQuoteLots),
      signature: part.fill.signature,
      liquidation: part.fill.liquidation,
    })),
  };
}

function describeProblems(report: VerificationReport): string[] {
  const problems = report.discrepancies.map(
    (d) =>
      `Fill ${d.fillId} (${d.signature}): ${d.field} recomputed as ${d.recomputed}, the program recorded ${d.onChain}.`,
  );
  for (const f of report.unattributedFunding) {
    problems.push(
      `Funding of ${f.amountQuoteLots} quote lots in ${f.signature} settled while no position was open.`,
    );
  }
  const cc = report.crossCheck;
  if (cc !== null) {
    for (const m of cc.mismatches) {
      const fields = m.fields.map((f) => `${f.field} on chain ${f.onChain}, API ${f.api}`);
      problems.push(
        `Fill ${m.fillId} (${m.signature}) differs from the API: ${fields.join("; ")}.`,
      );
    }
    for (const f of cc.missingFromApi) {
      problems.push(`Fill ${f.fillId} (${f.signature}) is on chain but not in the Phoenix API.`);
    }
    for (const f of cc.missingOnChain) {
      problems.push(
        `The Phoenix API lists fill ${f.fillId} (${f.signature}), but no decoded transaction contains it.`,
      );
    }
  }
  return problems;
}

/** Verify a stored history and turn the report into what the profile page prints. */
export function buildProfile(wallet: string, syncedAt: string, history: TraderHistory): Profile {
  const report = verifyTrader({
    traderAccount: history.traderAccount,
    transactions: history.transactions as RpcTransaction[],
    apiFills: history.apiFills,
  });
  const decimals = quoteDecimals(report);
  const summary = summarizeClosedPositions(report.positions);
  return {
    wallet,
    traderAccount: history.traderAccount,
    syncedAt,
    verified: report.verified,
    checks: {
      fills: report.activity.fills.length,
      discrepancies: report.discrepancies.length,
      apiMatched: report.crossCheck?.matched ?? null,
      problems: describeProblems(report),
    },
    totals: {
      closed: summary.closed,
      open: report.positions.length - summary.closed,
      winners: summary.winners,
      losers: summary.losers,
      net: formatUsd(summary.netPnl, decimals),
      netTone: tone(summary.netPnl),
      fees: formatUsd(-summary.feesQuoteLots, decimals),
      funding: formatUsd(summary.fundingQuoteLots, decimals),
    },
    positions: report.positions
      .map((p) => describePosition(p, marketOf(report, p.assetId)))
      .reverse(),
  };
}
