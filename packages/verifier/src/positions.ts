import { applyFill, FLAT, type PositionState } from "./accounting.js";
import type { FundingSettlement, TraderActivity, TraderFill } from "./activity.js";

/** Where the verifier's own recomputation disagrees with the program's PnL event. */
export interface Discrepancy {
  fillId: string;
  signature: string;
  field:
    | "baseLotsBefore"
    | "virtualQuoteLotsBefore"
    | "baseLotsAfter"
    | "virtualQuoteLotsAfter"
    | "realizedPnl";
  recomputed: bigint;
  onChain: bigint;
}

/** The part of a fill that belongs to one position. A flip splits a fill in two. */
export interface PositionFill {
  fill: TraderFill;
  baseLots: bigint;
  quoteLots: bigint;
  feeQuoteLots: bigint;
  realizedPnl: bigint;
}

export interface Position {
  assetId: number;
  direction: "long" | "short";
  fills: PositionFill[];
  funding: FundingSettlement[];
  /** Largest absolute size reached, in base lots. */
  peakBaseLots: bigint;
  openBaseLots: bigint;
  openQuoteLots: bigint;
  closeBaseLots: bigint;
  closeQuoteLots: bigint;
  realizedPnl: bigint;
  feesQuoteLots: bigint;
  fundingQuoteLots: bigint;
  /** realized - fees + funding. */
  netPnl: bigint;
  closed: boolean;
  liquidated: boolean;
}

export interface Rebuild {
  positions: Position[];
  discrepancies: Discrepancy[];
  /** Funding settled while no position was open in that market. Should stay empty. */
  unattributedFunding: FundingSettlement[];
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function openPosition(assetId: number, baseLotsDelta: bigint): Position {
  return {
    assetId,
    direction: baseLotsDelta > 0n ? "long" : "short",
    fills: [],
    funding: [],
    peakBaseLots: 0n,
    openBaseLots: 0n,
    openQuoteLots: 0n,
    closeBaseLots: 0n,
    closeQuoteLots: 0n,
    realizedPnl: 0n,
    feesQuoteLots: 0n,
    fundingQuoteLots: 0n,
    netPnl: 0n,
    closed: false,
    liquidated: false,
  };
}

function addFill(position: Position, part: PositionFill, opening: boolean, sizeAfter: bigint) {
  position.fills.push(part);
  if (opening) {
    position.openBaseLots += part.baseLots;
    position.openQuoteLots += part.quoteLots;
  } else {
    position.closeBaseLots += part.baseLots;
    position.closeQuoteLots += part.quoteLots;
  }
  position.realizedPnl += part.realizedPnl;
  position.feesQuoteLots += part.feeQuoteLots;
  position.liquidated ||= part.fill.liquidation;
  if (abs(sizeAfter) > position.peakBaseLots) position.peakBaseLots = abs(sizeAfter);
}

function compare(
  discrepancies: Discrepancy[],
  fill: TraderFill,
  field: Discrepancy["field"],
  recomputed: bigint,
  onChain: bigint,
) {
  if (recomputed !== onChain) {
    discrepancies.push({
      fillId: fill.fillId,
      signature: fill.signature,
      field,
      recomputed,
      onChain,
    });
  }
}

/**
 * Replay a trader's fills market by market, recompute every position
 * transition from the fill's own base and quote amounts, and group fills into
 * positions that run from flat to flat. The recomputed numbers are the ones
 * reported; every disagreement with the program's PnL event is returned, not
 * resolved.
 */
export function rebuildPositions(activity: TraderActivity): Rebuild {
  const states = new Map<number, PositionState>();
  const open = new Map<number, Position>();
  const positions: Position[] = [];
  const discrepancies: Discrepancy[] = [];
  const unattributedFunding: FundingSettlement[] = [];

  const items = [
    ...activity.fills.map((fill) => ({ kind: "fill" as const, ordinal: fill.ordinal, fill })),
    ...activity.funding.map((funding) => ({
      kind: "funding" as const,
      ordinal: funding.ordinal,
      funding,
    })),
  ].sort((a, b) => a.ordinal - b.ordinal);

  for (const item of items) {
    if (item.kind === "funding") {
      const position = open.get(item.funding.assetId);
      if (position === undefined) {
        unattributedFunding.push(item.funding);
        continue;
      }
      position.funding.push(item.funding);
      position.fundingQuoteLots += item.funding.amountQuoteLots;
      continue;
    }

    const { fill } = item;
    const before = states.get(fill.assetId) ?? FLAT;
    compare(discrepancies, fill, "baseLotsBefore", before.baseLots, fill.onChain.baseLotsBefore);
    compare(
      discrepancies,
      fill,
      "virtualQuoteLotsBefore",
      before.virtualQuoteLots,
      fill.onChain.virtualQuoteLotsBefore,
    );

    const { after, realizedPnl } = applyFill(before, fill.baseLotsDelta, fill.quoteLots);
    compare(discrepancies, fill, "baseLotsAfter", after.baseLots, fill.onChain.baseLotsAfter);
    compare(
      discrepancies,
      fill,
      "virtualQuoteLotsAfter",
      after.virtualQuoteLots,
      fill.onChain.virtualQuoteLotsAfter,
    );
    compare(discrepancies, fill, "realizedPnl", realizedPnl, fill.onChain.realizedPnl);
    states.set(fill.assetId, after);

    const crosses =
      before.baseLots !== 0n &&
      after.baseLots !== 0n &&
      before.baseLots > 0n !== after.baseLots > 0n;
    const size = abs(fill.baseLotsDelta);

    let current = open.get(fill.assetId);
    if (current === undefined) {
      current = openPosition(fill.assetId, fill.baseLotsDelta);
      open.set(fill.assetId, current);
      positions.push(current);
    }

    if (!crosses) {
      const opening = before.baseLots === 0n || before.baseLots > 0n === fill.baseLotsDelta > 0n;
      addFill(
        current,
        {
          fill,
          baseLots: size,
          quoteLots: fill.quoteLots,
          feeQuoteLots: fill.feeQuoteLots,
          realizedPnl,
        },
        opening,
        after.baseLots,
      );
    } else {
      // Split the flip by base size: the closing share goes to the old
      // position, the rest opens a new one. Quote and fee split the same way.
      const closingBase = abs(before.baseLots);
      const closingQuote = (fill.quoteLots * closingBase) / size;
      const closingFee = (fill.feeQuoteLots * closingBase) / size;
      addFill(
        current,
        {
          fill,
          baseLots: closingBase,
          quoteLots: closingQuote,
          feeQuoteLots: closingFee,
          realizedPnl,
        },
        false,
        0n,
      );
      current.closed = true;
      const next = openPosition(fill.assetId, fill.baseLotsDelta);
      addFill(
        next,
        {
          fill,
          baseLots: size - closingBase,
          quoteLots: fill.quoteLots - closingQuote,
          feeQuoteLots: fill.feeQuoteLots - closingFee,
          realizedPnl: 0n,
        },
        true,
        after.baseLots,
      );
      open.set(fill.assetId, next);
      positions.push(next);
      current = next;
    }

    if (after.baseLots === 0n) {
      current.closed = true;
      open.delete(fill.assetId);
    }
  }

  for (const position of positions) {
    position.netPnl = position.realizedPnl - position.feesQuoteLots + position.fundingQuoteLots;
  }
  return { positions, discrepancies, unattributedFunding };
}

export interface ClosedPositionsSummary {
  closed: number;
  winners: number;
  losers: number;
  netPnl: bigint;
  feesQuoteLots: bigint;
  fundingQuoteLots: bigint;
}

/**
 * Totals over closed positions only: an open position has no final PnL yet.
 * A position that nets exactly zero counts as neither a winner nor a loser.
 */
export function summarizeClosedPositions(positions: Position[]): ClosedPositionsSummary {
  const closed = positions.filter((p) => p.closed);
  const sum = (pick: (p: Position) => bigint) => closed.reduce((total, p) => total + pick(p), 0n);
  return {
    closed: closed.length,
    winners: closed.filter((p) => p.netPnl > 0n).length,
    losers: closed.filter((p) => p.netPnl < 0n).length,
    netPnl: sum((p) => p.netPnl),
    feesQuoteLots: sum((p) => p.feesQuoteLots),
    fundingQuoteLots: sum((p) => p.fundingQuoteLots),
  };
}
