/**
 * Phoenix tracks a position as two signed integers: base lots and "virtual
 * quote lots", the quote paid or received to build it (negative for a long).
 * A fill moves quote in the opposite direction of base. Reducing a position
 * releases the same fraction of virtual quote, and whatever is left of the
 * fill's quote flow after that is realized PnL.
 */
export interface PositionState {
  baseLots: bigint;
  virtualQuoteLots: bigint;
}

export interface FillTransition {
  after: PositionState;
  realizedPnl: bigint;
}

export const FLAT: PositionState = { baseLots: 0n, virtualQuoteLots: 0n };

function sign(value: bigint): -1n | 0n | 1n {
  return value > 0n ? 1n : value < 0n ? -1n : 0n;
}

/** Integer division rounding toward negative infinity. */
function floorDiv(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder !== 0n && sign(remainder) !== sign(denominator) ? quotient - 1n : quotient;
}

/**
 * Apply one fill to a position. `baseLotsDelta` is positive for a buy;
 * `quoteLots` is the unsigned quote amount the fill traded.
 */
export function applyFill(
  before: PositionState,
  baseLotsDelta: bigint,
  quoteLots: bigint,
): FillTransition {
  if (baseLotsDelta === 0n) {
    throw new RangeError("fill with zero base lots does not change a position");
  }
  const quoteFlow = baseLotsDelta > 0n ? -quoteLots : quoteLots;
  const b0 = before.baseLots;
  const b1 = b0 + baseLotsDelta;

  const opensOrIncreases = b0 === 0n || sign(b0) === sign(baseLotsDelta);
  if (opensOrIncreases) {
    return {
      after: { baseLots: b1, virtualQuoteLots: before.virtualQuoteLots + quoteFlow },
      realizedPnl: 0n,
    };
  }

  const crossesZero = sign(b1) !== 0n && sign(b1) !== sign(b0);
  if (!crossesZero) {
    const v1 = floorDiv(before.virtualQuoteLots * b1, b0);
    return {
      after: { baseLots: b1, virtualQuoteLots: v1 },
      realizedPnl: before.virtualQuoteLots + quoteFlow - v1,
    };
  }

  // Flip: the closing part realizes against the whole old basis and the
  // remainder opens a new position at the fill's price.
  const closingQuote = floorDiv(quoteFlow * -b0, baseLotsDelta);
  const openingQuote = quoteFlow - closingQuote;
  return {
    after: { baseLots: b1, virtualQuoteLots: openingQuote },
    realizedPnl: before.virtualQuoteLots + closingQuote,
  };
}
