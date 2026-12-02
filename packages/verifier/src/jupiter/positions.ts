import type { JupiterTradeEvent } from "./events.ts";

/** A place where the verifier's own arithmetic disagrees with what the program recorded. */
export interface JupiterDiscrepancy {
  signature: string;
  positionKey: string;
  check:
    | "sizeAfter"
    | "liquidatedSize"
    | "pnlDelta"
    | "profitSide"
    | "collateral"
    | "feeTotal"
    | "accountSize";
  recomputed: bigint;
  /** Null when the position account was not part of the input. */
  onChain: bigint | null;
}

export interface JupiterPosition {
  positionKey: string;
  /** Signature and event index of the trade that opened it; stable across re-syncs. */
  id: string;
  mint: string;
  side: "long" | "short";
  events: JupiterTradeEvent[];
  peakSizeUsd: bigint;
  /** USD size bought and sold, and the token amounts at 12 extra decimals, for average prices. */
  openedUsd: bigint;
  openedTokens: bigint;
  closedUsd: bigint;
  closedTokens: bigint;
  /** Sum of the program's signed `pnlDelta`, checked against our own recomputation. */
  realizedPnl: bigint;
  tradingFeesUsd: bigint;
  borrowFeesUsd: bigint;
  /** realized - trading fees - borrow fees. */
  netPnl: bigint;
  closed: boolean;
  liquidated: boolean;
}

export interface JupiterRebuild {
  positions: JupiterPosition[];
  discrepancies: JupiterDiscrepancy[];
  /** Final replayed size of every position account, for the completeness check. */
  finalSizes: Map<string, bigint>;
}

export const TOKEN_SCALE = 10n ** 12n;

/**
 * Jupiter's rounding for the PnL of a closing trade: the magnitude of
 * size × |exit − entry| / entry, rounded down for a profit and up for a loss.
 * Matched the program on all 197 closes of the spike wallet.
 */
export function recomputePnlDelta(
  sizeUsd: bigint,
  exitPrice: bigint,
  entryPrice: bigint,
  hasProfit: boolean,
): bigint {
  if (entryPrice === 0n) return 0n;
  const move = exitPrice > entryPrice ? exitPrice - entryPrice : entryPrice - exitPrice;
  const numerator = sizeUsd * move;
  return hasProfit ? numerator / entryPrice : (numerator + entryPrice - 1n) / entryPrice;
}

function startPosition(event: JupiterTradeEvent): JupiterPosition {
  return {
    positionKey: event.positionKey,
    id: `${event.signature}-${event.eventIndex}`,
    mint: event.mint,
    side: event.side,
    events: [],
    peakSizeUsd: 0n,
    openedUsd: 0n,
    openedTokens: 0n,
    closedUsd: 0n,
    closedTokens: 0n,
    realizedPnl: 0n,
    tradingFeesUsd: 0n,
    borrowFeesUsd: 0n,
    netPnl: 0n,
    closed: false,
    liquidated: false,
  };
}

/**
 * Replay a wallet's trade events, oldest first, one position account at a
 * time. Jupiter reuses an account for every position in the same market,
 * collateral and side, so a position runs from size zero back to size zero.
 */
export function rebuildJupiterPositions(events: JupiterTradeEvent[]): JupiterRebuild {
  const positions: JupiterPosition[] = [];
  const discrepancies: JupiterDiscrepancy[] = [];
  const sizes = new Map<string, bigint>();
  const current = new Map<string, JupiterPosition>();

  for (const event of events) {
    const flag = (check: JupiterDiscrepancy["check"], recomputed: bigint, onChain: bigint) => {
      if (recomputed !== onChain) {
        discrepancies.push({
          signature: event.signature,
          positionKey: event.positionKey,
          check,
          recomputed,
          onChain,
        });
      }
    };

    const before = sizes.get(event.positionKey) ?? 0n;
    const delta = event.sizeUsdDelta ?? before;
    // A liquidation event carries the size it closed; the position is left empty.
    const after = event.kind === "liquidation" ? 0n : event.positionSizeUsd;
    if (event.kind === "liquidation") flag("liquidatedSize", before, event.positionSizeUsd);
    else flag("sizeAfter", event.kind === "increase" ? before + delta : before - delta, after);
    flag("feeTotal", event.positionFeeUsd + event.fundingFeeUsd, event.feeUsd);

    let position = current.get(event.positionKey);
    if (position === undefined) {
      position = startPosition(event);
      current.set(event.positionKey, position);
      positions.push(position);
    }
    position.events.push(event);
    position.tradingFeesUsd += event.positionFeeUsd + event.liquidationFeeUsd;
    position.borrowFeesUsd += event.fundingFeeUsd;

    if (event.kind === "increase") {
      position.openedUsd += delta;
      if (event.price > 0n) position.openedTokens += (delta * TOKEN_SCALE) / event.price;
    } else if (event.settlement !== null) {
      const s = event.settlement;
      flag(
        "pnlDelta",
        recomputePnlDelta(delta, event.price, s.positionPrice, s.hasProfit),
        s.pnlDelta,
      );
      if (s.pnlDelta > 0n) {
        const priceRose = event.price > s.positionPrice;
        const profitable = event.side === "long" ? priceRose : !priceRose;
        flag("profitSide", profitable ? 1n : 0n, s.hasProfit ? 1n : 0n);
      }
      const pnl = s.hasProfit ? s.pnlDelta : -s.pnlDelta;
      flag(
        "collateral",
        s.originalPositionCollateralUsd + pnl - event.feeUsd - event.liquidationFeeUsd,
        s.positionCollateralUsd + s.transferAmountUsd,
      );
      position.realizedPnl += pnl;
      position.closedUsd += delta;
      if (event.price > 0n) position.closedTokens += (delta * TOKEN_SCALE) / event.price;
      if (event.kind === "liquidation") position.liquidated = true;
    }

    // Continue from the program's size, so one bad event is reported once
    // instead of breaking every later comparison.
    sizes.set(event.positionKey, after);
    if (after > position.peakSizeUsd) position.peakSizeUsd = after;
    position.netPnl = position.realizedPnl - position.tradingFeesUsd - position.borrowFeesUsd;
    if (after === 0n && position.peakSizeUsd > 0n) {
      position.closed = true;
      current.delete(event.positionKey);
    }
  }

  return { positions, discrepancies, finalSizes: sizes };
}

export interface JupiterClosedSummary {
  closed: number;
  winners: number;
  losers: number;
  netPnl: bigint;
  tradingFeesUsd: bigint;
  borrowFeesUsd: bigint;
}

/** Totals over closed positions only; an open position has no final PnL yet. */
export function summarizeJupiterPositions(positions: JupiterPosition[]): JupiterClosedSummary {
  const closed = positions.filter((p) => p.closed);
  const sum = (pick: (p: JupiterPosition) => bigint) =>
    closed.reduce((total, p) => total + pick(p), 0n);
  return {
    closed: closed.length,
    winners: closed.filter((p) => p.netPnl > 0n).length,
    losers: closed.filter((p) => p.netPnl < 0n).length,
    netPnl: sum((p) => p.netPnl),
    tradingFeesUsd: sum((p) => p.tradingFeesUsd),
    borrowFeesUsd: sum((p) => p.borrowFeesUsd),
  };
}
