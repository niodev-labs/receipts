import type { JupiterHistory, TraderHistory } from "@receipts/sdk";
import {
  formatAveragePrice,
  formatScaled,
  formatUsd,
  type JupiterPosition,
  type JupiterVerificationReport,
  jupiterMarketSymbol,
  jupiterPositionPrices,
  type MarketInfo,
  type Position,
  positionPrices,
  type RpcTransaction,
  summarizeClosedPositions,
  summarizeJupiterPositions,
  type VerificationReport,
  verifyJupiterTrader,
  verifyTrader,
} from "@receipts/verifier";

export type Venue = "phoenix" | "jupiter";

export const VENUE_NAMES: Record<Venue, string> = {
  phoenix: "Phoenix",
  jupiter: "Jupiter Perps",
};

export type Tone = "gain" | "loss" | "flat";

export interface ProfileFill {
  time: string;
  side: "buy" | "sell";
  /** How the trade executed: maker or taker on Phoenix, instant or keeper on Jupiter. */
  role: string;
  /** Size with its unit: base units on Phoenix, USD notional on Jupiter. */
  size: string;
  price: string;
  fee: string;
  signature: string;
  liquidation: boolean;
}

export interface ProfilePosition {
  /** Phoenix: fill ID of the opening fill. Jupiter: signature and event index of the opening trade. Stable across re-syncs. */
  id: string;
  market: string;
  direction: "long" | "short";
  closed: boolean;
  liquidated: boolean;
  opened: string;
  lastFill: string;
  entry: string;
  exit: string | null;
  /** Largest size reached, with its unit. */
  peakSize: string;
  realized: string;
  fees: string;
  funding: string;
  net: string;
  tone: Tone;
  fills: ProfileFill[];
}

export interface Profile {
  venue: Venue;
  wallet: string;
  /** Accounts the history was read from: the trader account on Phoenix, position accounts on Jupiter. */
  accounts: string[];
  syncedAt: string;
  verified: boolean;
  checks: {
    trades: number;
    /** What was checked, in one or two sentences, when everything agreed. */
    summary: string;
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
    peakSize: `${formatScaled(position.peakBaseLots, market.baseLotDecimals)} ${market.symbol}`,
    realized: usd(position.realizedPnl),
    fees: usd(-position.feesQuoteLots),
    funding: usd(position.fundingQuoteLots),
    net: usd(position.netPnl),
    tone: tone(position.netPnl),
    fills: position.fills.map((part) => ({
      time: formatTime(part.fill.blockTime),
      side: part.fill.baseLotsDelta > 0n ? "buy" : "sell",
      role: part.fill.role,
      size: `${formatScaled(part.baseLots, market.baseLotDecimals)} ${market.symbol}`,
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

/** Verify a stored Phoenix history and turn the report into what the profile page prints. */
export function buildPhoenixProfile(
  wallet: string,
  syncedAt: string,
  history: TraderHistory,
): Profile {
  const report = verifyTrader({
    traderAccount: history.traderAccount,
    transactions: history.transactions as RpcTransaction[],
    apiFills: history.apiFills,
  });
  const decimals = quoteDecimals(report);
  const summary = summarizeClosedPositions(report.positions);
  const fills = report.activity.fills.length;
  const apiMatched = report.crossCheck?.matched;
  return {
    venue: "phoenix",
    wallet,
    accounts: [history.traderAccount],
    syncedAt,
    verified: report.verified,
    checks: {
      trades: fills,
      summary:
        `All ${fills} fills were rebuilt from raw Solana transactions. Every position transition matches the PnL records Phoenix writes on chain` +
        (apiMatched === undefined
          ? "."
          : `, and all ${apiMatched} fills match Phoenix's own trade history.`),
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

const JUPITER_CHECK_NAMES: Record<
  JupiterVerificationReport["discrepancies"][number]["check"],
  string
> = {
  sizeAfter: "position size after the trade",
  liquidatedSize: "size closed by the liquidation",
  pnlDelta: "realized PnL",
  profitSide: "whether the trade was a profit",
  collateral: "collateral left after fees and PnL",
  feeTotal: "fee total",
  accountSize: "final position size",
};

function describeJupiterProblems(report: JupiterVerificationReport): string[] {
  return report.discrepancies.map((d) => {
    const what = JUPITER_CHECK_NAMES[d.check];
    if (d.check === "accountSize") {
      return d.onChain === null
        ? `Position account ${d.positionKey} was traded but not read, so its history cannot be checked for gaps.`
        : `Position account ${d.positionKey} holds a size of ${d.onChain} micro-USD, but replaying its history ends at ${d.recomputed}. A trade is missing or extra.`;
    }
    return `Trade in ${d.signature}: ${what} recomputed as ${d.recomputed}, the program recorded ${d.onChain}.`;
  });
}

const usd = (value: bigint) => formatUsd(value, 6);
const notional = (value: bigint) => usd(value).replace(/^\+/, "");

function describeJupiterPosition(position: JupiterPosition): ProfilePosition {
  const first = position.events[0];
  const last = position.events.at(-1);
  if (first === undefined || last === undefined) {
    throw new Error(`Jupiter position ${position.id} has no trades`);
  }
  const prices = jupiterPositionPrices(position);
  return {
    id: position.id,
    market: jupiterMarketSymbol(position.mint),
    direction: position.side,
    closed: position.closed,
    liquidated: position.liquidated,
    opened: formatTime(first.blockTime),
    lastFill: formatTime(last.blockTime),
    entry: prices.entry,
    exit: prices.exit,
    peakSize: `${notional(position.peakSizeUsd)} notional`,
    realized: usd(position.realizedPnl),
    fees: usd(-position.tradingFeesUsd),
    funding: usd(-position.borrowFeesUsd),
    net: usd(position.netPnl),
    tone: tone(position.netPnl),
    fills: position.events.map((event) => {
      const delta = event.sizeUsdDelta ?? 0n;
      const collateralOnly = event.kind !== "liquidation" && delta === 0n;
      return {
        time: formatTime(event.blockTime),
        side: (event.kind === "increase") === (position.side === "long") ? "buy" : "sell",
        role: collateralOnly ? "collateral" : event.instant ? "instant" : "keeper",
        size: event.kind === "liquidation" ? notional(event.positionSizeUsd) : notional(delta),
        price: formatScaled(event.price, 6, 4),
        fee: usd(-(event.feeUsd + event.liquidationFeeUsd)),
        signature: event.signature,
        liquidation: event.kind === "liquidation",
      };
    }),
  };
}

/** Verify a stored Jupiter Perps history and turn the report into what the profile page prints. */
export function buildJupiterProfile(
  wallet: string,
  syncedAt: string,
  history: JupiterHistory,
): Profile {
  const report = verifyJupiterTrader({
    wallet,
    transactions: history.transactions as RpcTransaction[],
    positionAccounts: history.positionAccounts,
  });
  const summary = summarizeJupiterPositions(report.positions);
  const closes = report.events.filter((e) => e.kind !== "increase").length;
  return {
    venue: "jupiter",
    wallet,
    accounts: history.positionAccounts.map((a) => a.address),
    syncedAt,
    verified: report.verified,
    checks: {
      trades: report.events.length,
      summary: `All ${report.events.length} trades were rebuilt from raw Solana transactions. The PnL of all ${closes} closing trades was recomputed from size and prices and matches what Jupiter recorded, the collateral reconciles on each, and replaying every position account ends exactly at the size it holds on chain today.`,
      problems: describeJupiterProblems(report),
    },
    totals: {
      closed: summary.closed,
      open: report.positions.length - summary.closed,
      winners: summary.winners,
      losers: summary.losers,
      net: usd(summary.netPnl),
      netTone: tone(summary.netPnl),
      fees: usd(-summary.tradingFeesUsd),
      funding: usd(-summary.borrowFeesUsd),
    },
    positions: report.positions.map(describeJupiterPosition).reverse(),
  };
}
