import type { MarketInfo } from "./activity.ts";
import type { Position } from "./positions.ts";

/** Render an integer amount at `decimals` places without going through a float. */
export function formatScaled(
  value: bigint,
  decimals: number,
  maxFractionDigits = decimals,
): string {
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  if (decimals <= 0) {
    return `${negative ? "-" : ""}${(magnitude * 10n ** BigInt(-decimals)).toString()}`;
  }
  const digits = magnitude.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, -decimals);
  const fraction = digits
    .slice(-decimals, digits.length - decimals + maxFractionDigits)
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/**
 * USD amount from quote lots, two decimals, rounded toward zero. Amounts under
 * a cent keep their full precision: "-$0.00" would hide which way a position
 * went, and a loss has to read as a loss.
 */
export function formatUsd(quoteLots: bigint, quoteLotDecimals: number): string {
  const sign = quoteLots < 0n ? "-" : quoteLots > 0n ? "+" : "";
  const magnitude = quoteLots < 0n ? -quoteLots : quoteLots;
  const oneCent = quoteLotDecimals >= 2 ? 10n ** BigInt(quoteLotDecimals - 2) : 0n;
  if (magnitude > 0n && magnitude < oneCent) {
    return `${sign}$${formatScaled(magnitude, quoteLotDecimals)}`;
  }
  const text = formatScaled(magnitude, quoteLotDecimals, 2);
  const [whole = "0", cents = ""] = text.split(".");
  return `${sign}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents.padEnd(2, "0")}`;
}

/**
 * Average price per base unit, from total quote lots over total base lots.
 * price = (quote * 10^-quoteDecimals) / (base * 10^-baseDecimals)
 */
export function formatAveragePrice(
  quoteLots: bigint,
  baseLots: bigint,
  baseLotDecimals: number,
  quoteLotDecimals: number,
  significantDecimals = 6,
): string {
  if (baseLots === 0n) return "-";
  const exponent = quoteLotDecimals - baseLotDecimals;
  const scaled = quoteLots * 10n ** BigInt(significantDecimals);
  const raw =
    exponent >= 0
      ? scaled / (baseLots * 10n ** BigInt(exponent))
      : (scaled * 10n ** BigInt(-exponent)) / baseLots;
  return formatScaled(raw, significantDecimals);
}

/** Average entry price of a position and, once it is closed, its average exit price. */
export function positionPrices(
  position: Position,
  market: MarketInfo,
): { entry: string; exit: string | null } {
  const price = (quoteLots: bigint, baseLots: bigint) =>
    formatAveragePrice(quoteLots, baseLots, market.baseLotDecimals, market.quoteLotDecimals);
  return {
    entry: price(position.openQuoteLots, position.openBaseLots),
    exit: position.closed ? price(position.closeQuoteLots, position.closeBaseLots) : null,
  };
}
