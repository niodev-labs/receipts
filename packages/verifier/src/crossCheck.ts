import type { MarketInfo, TraderFill } from "./activity.js";

/**
 * A fill as Phoenix's trade-history API reports it. Amounts are decimal
 * strings in UI units: base in asset units, quote in USD.
 */
export interface ApiFillRecord {
  fillId: string | null;
  signature: string | null;
  marketSymbol: string;
  baseLotsBefore: string;
  baseLotsAfter: string;
  virtualQuoteLotsBefore: string;
  virtualQuoteLotsAfter: string;
  realizedPnl: string;
  fees: string;
}

export interface FieldMismatch {
  field:
    | "baseLotsBefore"
    | "baseLotsAfter"
    | "virtualQuoteLotsBefore"
    | "virtualQuoteLotsAfter"
    | "realizedPnl"
    | "fees";
  onChain: bigint;
  api: bigint;
}

export interface CrossCheck {
  matched: number;
  mismatches: { fillId: string; signature: string; fields: FieldMismatch[] }[];
  /** On-chain fills the API does not list. */
  missingFromApi: TraderFill[];
  /** API fills with no on-chain counterpart in the transactions we decoded. */
  missingOnChain: ApiFillRecord[];
}

export class CrossCheckError extends Error {
  override name = "CrossCheckError";
}

/**
 * Parse a decimal string into an integer at `decimals` places. Throws when the
 * string carries more precision than the scale, since rounding would hide a
 * real difference.
 */
export function parseScaled(value: string, decimals: number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) {
    throw new CrossCheckError(`not a decimal number: "${value}"`);
  }
  const [, minus = "", whole = "0", fraction = ""] = match;
  const trimmed = fraction.replace(/0+$/, "");
  if (decimals >= 0 && trimmed.length > decimals) {
    throw new CrossCheckError(`"${value}" has more than ${decimals} decimal places`);
  }
  const scale = 10n ** BigInt(Math.max(decimals, 0));
  const fractionPart = decimals > 0 ? BigInt(trimmed.padEnd(decimals, "0") || "0") : 0n;
  let result = BigInt(whole) * scale + fractionPart;
  if (decimals < 0) {
    const divisor = 10n ** BigInt(-decimals);
    if (result % divisor !== 0n) {
      throw new CrossCheckError(`"${value}" is not a whole number of lots at ${decimals} decimals`);
    }
    result /= divisor;
  }
  return minus === "-" ? -result : result;
}

/**
 * Match every on-chain fill to the API row with the same fill ID and compare
 * position transitions, realized PnL and fees in native lots.
 */
export function crossCheckFills(
  fills: TraderFill[],
  apiFills: ApiFillRecord[],
  markets: Map<number, MarketInfo>,
): CrossCheck {
  const byId = new Map<string, ApiFillRecord>();
  for (const apiFill of apiFills) {
    if (apiFill.fillId !== null) byId.set(apiFill.fillId, apiFill);
  }
  const seen = new Set<string>();
  const result: CrossCheck = { matched: 0, mismatches: [], missingFromApi: [], missingOnChain: [] };

  for (const fill of fills) {
    const apiFill = byId.get(fill.fillId);
    if (apiFill === undefined) {
      result.missingFromApi.push(fill);
      continue;
    }
    seen.add(fill.fillId);
    const market = markets.get(fill.assetId);
    if (market === undefined) {
      throw new CrossCheckError(
        `no market metadata for asset ${fill.assetId} in ${fill.signature}`,
      );
    }
    const base = (v: string) => parseScaled(v, market.baseLotDecimals);
    const quote = (v: string) => parseScaled(v, market.quoteLotDecimals);
    const pairs: [FieldMismatch["field"], bigint, bigint][] = [
      ["baseLotsBefore", fill.onChain.baseLotsBefore, base(apiFill.baseLotsBefore)],
      ["baseLotsAfter", fill.onChain.baseLotsAfter, base(apiFill.baseLotsAfter)],
      [
        "virtualQuoteLotsBefore",
        fill.onChain.virtualQuoteLotsBefore,
        quote(apiFill.virtualQuoteLotsBefore),
      ],
      [
        "virtualQuoteLotsAfter",
        fill.onChain.virtualQuoteLotsAfter,
        quote(apiFill.virtualQuoteLotsAfter),
      ],
      ["realizedPnl", fill.onChain.realizedPnl, quote(apiFill.realizedPnl)],
      ["fees", fill.feeQuoteLots, quote(apiFill.fees)],
    ];
    const fields = pairs
      .filter(([, onChain, api]) => onChain !== api)
      .map(([field, onChain, api]) => ({ field, onChain, api }));
    if (fields.length === 0) result.matched += 1;
    else result.mismatches.push({ fillId: fill.fillId, signature: fill.signature, fields });
  }

  for (const apiFill of apiFills) {
    if (apiFill.fillId === null || !seen.has(apiFill.fillId)) result.missingOnChain.push(apiFill);
  }
  return result;
}
