import { sha256 } from "@noble/hashes/sha2.js";
import { ByteReader, DecodeError } from "../bytes.ts";
import { flattenExecutedInstructions, type RpcTransaction } from "../transaction.ts";

export const JUPITER_PERPS_PROGRAM_ID = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";

// Anchor's `emit_cpi!` prefixes the event with this tag and the event's
// discriminator. Only the program itself can sign as its event authority, so
// an instruction with this tag executed by the Jupiter program is genuine.
const EVENT_INSTRUCTION_TAG = "e445a52e51cb9a1d";

type FieldType = "pubkey" | "u8" | "u64" | "i64" | "bool" | "option<u64>" | "option<pubkey>";
type Layout = readonly (readonly [name: string, type: FieldType])[];

// Field lists copied from the IDL Jupiter publishes on chain (Anchor IDL
// account 38GK1i4cQPAxqrbfKX4RRMNfXpKRn5PgLFHVJeXm1C8Y), read on 2026-12-02.
// Only the events that change a position's size or realize PnL are decoded.
const INCREASE: Layout = [
  ["positionKey", "pubkey"],
  ["positionSide", "u8"],
  ["positionCustody", "pubkey"],
  ["positionCollateralCustody", "pubkey"],
  ["positionSizeUsd", "u64"],
  ["positionMint", "pubkey"],
  ["positionRequestKey", "pubkey"],
  ["positionRequestMint", "pubkey"],
  ["positionRequestChange", "u8"],
  ["positionRequestType", "u8"],
  ["positionRequestCollateralDelta", "u64"],
  ["owner", "pubkey"],
  ["pool", "pubkey"],
  ["sizeUsdDelta", "u64"],
  ["collateralUsdDelta", "u64"],
  ["collateralTokenDelta", "u64"],
  ["price", "u64"],
  ["priceSlippage", "option<u64>"],
  ["feeToken", "u64"],
  ["feeUsd", "u64"],
  ["openTime", "i64"],
  ["referral", "option<pubkey>"],
  ["positionFeeUsd", "u64"],
  ["fundingFeeUsd", "u64"],
  ["priceImpactFeeUsd", "u64"],
];

const INSTANT_INCREASE: Layout = [
  ["positionKey", "pubkey"],
  ["positionSide", "u8"],
  ["positionCustody", "pubkey"],
  ["positionCollateralCustody", "pubkey"],
  ["positionSizeUsd", "u64"],
  ["positionMint", "pubkey"],
  ["owner", "pubkey"],
  ["pool", "pubkey"],
  ["sizeUsdDelta", "u64"],
  ["collateralUsdDelta", "u64"],
  ["collateralTokenDelta", "u64"],
  ["price", "u64"],
  ["priceSlippage", "u64"],
  ["feeToken", "u64"],
  ["feeUsd", "u64"],
  ["openTime", "i64"],
  ["referral", "option<pubkey>"],
  ["positionFeeUsd", "u64"],
  ["fundingFeeUsd", "u64"],
  ["priceImpactFeeUsd", "u64"],
];

const DECREASE: Layout = [
  ["positionKey", "pubkey"],
  ["positionSide", "u8"],
  ["positionCustody", "pubkey"],
  ["positionCollateralCustody", "pubkey"],
  ["positionSizeUsd", "u64"],
  ["positionMint", "pubkey"],
  ["positionRequestKey", "pubkey"],
  ["positionRequestMint", "pubkey"],
  ["positionRequestChange", "u8"],
  ["positionRequestType", "u8"],
  ["hasProfit", "bool"],
  ["pnlDelta", "u64"],
  ["owner", "pubkey"],
  ["pool", "pubkey"],
  ["sizeUsdDelta", "u64"],
  ["transferAmountUsd", "u64"],
  ["transferToken", "option<u64>"],
  ["price", "u64"],
  ["priceSlippage", "option<u64>"],
  ["feeUsd", "u64"],
  ["openTime", "i64"],
  ["referral", "option<pubkey>"],
  ["positionFeeUsd", "u64"],
  ["fundingFeeUsd", "u64"],
  ["priceImpactFeeUsd", "u64"],
  ["originalPositionCollateralUsd", "u64"],
  ["positionCollateralUsd", "u64"],
  ["positionOpenTime", "i64"],
  ["positionPrice", "u64"],
];

// Events emitted before Jupiter appended `positionRequest` (seen until
// December 2025) are 33 bytes shorter and only decode with this layout.
const INSTANT_DECREASE_2025: Layout = [
  ["positionKey", "pubkey"],
  ["positionSide", "u8"],
  ["positionCustody", "pubkey"],
  ["positionCollateralCustody", "pubkey"],
  ["positionSizeUsd", "u64"],
  ["positionMint", "pubkey"],
  ["desiredMint", "pubkey"],
  ["hasProfit", "bool"],
  ["pnlDelta", "u64"],
  ["owner", "pubkey"],
  ["pool", "pubkey"],
  ["sizeUsdDelta", "u64"],
  ["transferAmountUsd", "u64"],
  ["transferToken", "u64"],
  ["price", "u64"],
  ["priceSlippage", "u64"],
  ["feeUsd", "u64"],
  ["openTime", "i64"],
  ["referral", "option<pubkey>"],
  ["positionFeeUsd", "u64"],
  ["fundingFeeUsd", "u64"],
  ["originalPositionCollateralUsd", "u64"],
  ["positionCollateralUsd", "u64"],
  ["priceImpactFeeUsd", "u64"],
  ["positionOpenTime", "i64"],
  ["positionPrice", "u64"],
];

const INSTANT_DECREASE: Layout = [...INSTANT_DECREASE_2025, ["positionRequest", "option<pubkey>"]];

const LIQUIDATE_FULL: Layout = [
  ["positionKey", "pubkey"],
  ["positionSide", "u8"],
  ["positionCustody", "pubkey"],
  ["positionCollateralCustody", "pubkey"],
  ["positionCollateralMint", "pubkey"],
  ["positionMint", "pubkey"],
  ["positionSizeUsd", "u64"],
  ["hasProfit", "bool"],
  ["pnlDelta", "u64"],
  ["owner", "pubkey"],
  ["pool", "pubkey"],
  ["transferAmountUsd", "u64"],
  ["transferToken", "u64"],
  ["price", "u64"],
  ["feeUsd", "u64"],
  ["liquidationFeeUsd", "u64"],
  ["openTime", "i64"],
  ["positionFeeUsd", "u64"],
  ["fundingFeeUsd", "u64"],
  ["priceImpactFeeUsd", "u64"],
  ["originalPositionCollateralUsd", "u64"],
  ["positionCollateralUsd", "u64"],
  ["positionOpenTime", "i64"],
  ["positionPrice", "u64"],
];

type EventName =
  | "IncreasePositionEvent"
  | "InstantIncreasePositionEvent"
  | "DecreasePositionEvent"
  | "InstantDecreasePositionEvent"
  | "LiquidateFullPositionEvent";

const LAYOUTS: Record<EventName, readonly Layout[]> = {
  IncreasePositionEvent: [INCREASE],
  InstantIncreasePositionEvent: [INSTANT_INCREASE],
  DecreasePositionEvent: [DECREASE],
  InstantDecreasePositionEvent: [INSTANT_DECREASE, INSTANT_DECREASE_2025],
  LiquidateFullPositionEvent: [LIQUIDATE_FULL],
};

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function eventDiscriminator(name: string): string {
  return hex(sha256(new TextEncoder().encode(`event:${name}`)).subarray(0, 8));
}

const EVENT_BY_DISCRIMINATOR = new Map(
  (Object.keys(LAYOUTS) as EventName[]).map((name) => [eventDiscriminator(name), name]),
);

type FieldValue = string | number | bigint | boolean | null;

function readField(reader: ByteReader, type: FieldType): FieldValue {
  switch (type) {
    case "pubkey":
      return reader.pubkey();
    case "u8":
      return reader.u8();
    case "u64":
      return reader.u64();
    case "i64":
      return reader.i64();
    case "bool":
      return reader.bool();
    case "option<u64>":
      return reader.option(() => reader.u64());
    case "option<pubkey>":
      return reader.option(() => reader.pubkey());
  }
}

/** Decode with a layout only if it consumes exactly every byte. */
function decodeWithLayout(payload: Uint8Array, layout: Layout): Map<string, FieldValue> | null {
  const reader = new ByteReader(payload);
  const fields = new Map<string, FieldValue>();
  try {
    for (const [name, type] of layout) fields.set(name, readField(reader, type));
  } catch (error) {
    if (error instanceof DecodeError) return null;
    throw error;
  }
  return reader.remaining === 0 ? fields : null;
}

export type JupiterTradeKind = "increase" | "decrease" | "liquidation";

/** What closing part of a position settled: present on decreases and liquidations. */
export interface JupiterSettlement {
  hasProfit: boolean;
  /** Absolute PnL of the closed part in micro-USD. */
  pnlDelta: bigint;
  /** The position's entry price the program used, micro-USD. */
  positionPrice: bigint;
  originalPositionCollateralUsd: bigint;
  positionCollateralUsd: bigint;
  transferAmountUsd: bigint;
}

/** One trade on a Jupiter Perps position. Every USD amount and price has 6 decimals. */
export interface JupiterTradeEvent {
  name: EventName;
  kind: JupiterTradeKind;
  /** Filled at once by the trader's own transaction rather than by a keeper. */
  instant: boolean;
  signature: string;
  slot: number;
  blockTime: number | null;
  /** Ordinal of this event among the Jupiter events of its transaction. */
  eventIndex: number;
  positionKey: string;
  owner: string;
  side: "long" | "short";
  custody: string;
  /** Mint of the market's token: SOL, ETH or BTC. */
  mint: string;
  /** Size change in USD. Null for a liquidation, which closes whatever is left. */
  sizeUsdDelta: bigint | null;
  /** Position size after the event. */
  positionSizeUsd: bigint;
  price: bigint;
  feeUsd: bigint;
  positionFeeUsd: bigint;
  /** Borrow fee charged in this event. */
  fundingFeeUsd: bigint;
  priceImpactFeeUsd: bigint;
  liquidationFeeUsd: bigint;
  settlement: JupiterSettlement | null;
}

function field<T extends FieldValue>(
  fields: Map<string, FieldValue>,
  name: string,
  check: (value: FieldValue) => value is T,
  context: string,
): T {
  const value = fields.get(name);
  if (value === undefined || !check(value)) {
    throw new DecodeError(`${context}: field ${name} is missing or has the wrong type`);
  }
  return value;
}

const isBigint = (v: FieldValue): v is bigint => typeof v === "bigint";
const isString = (v: FieldValue): v is string => typeof v === "string";
const isNumber = (v: FieldValue): v is number => typeof v === "number";
const isBoolean = (v: FieldValue): v is boolean => typeof v === "boolean";

function toTradeEvent(
  name: EventName,
  fields: Map<string, FieldValue>,
  tx: { signature: string; slot: number; blockTime: number | null; eventIndex: number },
): JupiterTradeEvent {
  const context = `${name} in ${tx.signature}`;
  const u64 = (key: string) => field(fields, key, isBigint, context);
  const sideByte = field(fields, "positionSide", isNumber, context);
  if (sideByte !== 1 && sideByte !== 2) {
    throw new DecodeError(
      `${context}: position side ${sideByte} is neither long (1) nor short (2)`,
    );
  }
  const kind: JupiterTradeKind = name.includes("Increase")
    ? "increase"
    : name.includes("Decrease")
      ? "decrease"
      : "liquidation";
  return {
    name,
    kind,
    instant: name.startsWith("Instant"),
    ...tx,
    positionKey: field(fields, "positionKey", isString, context),
    owner: field(fields, "owner", isString, context),
    side: sideByte === 1 ? "long" : "short",
    custody: field(fields, "positionCustody", isString, context),
    mint: field(fields, "positionMint", isString, context),
    sizeUsdDelta: kind === "liquidation" ? null : u64("sizeUsdDelta"),
    positionSizeUsd: u64("positionSizeUsd"),
    price: u64("price"),
    feeUsd: u64("feeUsd"),
    positionFeeUsd: u64("positionFeeUsd"),
    fundingFeeUsd: u64("fundingFeeUsd"),
    priceImpactFeeUsd: u64("priceImpactFeeUsd"),
    liquidationFeeUsd: kind === "liquidation" ? u64("liquidationFeeUsd") : 0n,
    settlement:
      kind === "increase"
        ? null
        : {
            hasProfit: field(fields, "hasProfit", isBoolean, context),
            pnlDelta: u64("pnlDelta"),
            positionPrice: u64("positionPrice"),
            originalPositionCollateralUsd: u64("originalPositionCollateralUsd"),
            positionCollateralUsd: u64("positionCollateralUsd"),
            transferAmountUsd: u64("transferAmountUsd"),
          },
  };
}

/**
 * Every Jupiter Perps trade event in a transaction, in execution order.
 * Events that do not touch a position's size (swaps, requests, liquidity)
 * are skipped. A trade event that fits no known layout, or more than one,
 * throws: a dropped trade would silently change a position.
 */
export function decodeJupiterTradeEvents(tx: RpcTransaction): JupiterTradeEvent[] {
  const signature = tx.transaction.signatures[0] ?? "<unsigned>";
  if (tx.meta === null || tx.meta.err !== null) return [];
  const events: JupiterTradeEvent[] = [];
  let eventIndex = 0;
  for (const instruction of flattenExecutedInstructions(tx)) {
    if (instruction.programId !== JUPITER_PERPS_PROGRAM_ID) continue;
    if (
      instruction.data.length < 16 ||
      hex(instruction.data.subarray(0, 8)) !== EVENT_INSTRUCTION_TAG
    ) {
      continue;
    }
    const index = eventIndex++;
    const name = EVENT_BY_DISCRIMINATOR.get(hex(instruction.data.subarray(8, 16)));
    if (name === undefined) continue;
    const payload = instruction.data.subarray(16);
    const decoded = LAYOUTS[name]
      .map((layout) => decodeWithLayout(payload, layout))
      .filter((fields) => fields !== null);
    const [fields] = decoded;
    if (decoded.length !== 1 || fields === undefined) {
      throw new DecodeError(
        `${name} in ${signature}: ${decoded.length} known layouts fit its ${payload.length} bytes, expected exactly 1`,
      );
    }
    events.push(
      toTradeEvent(name, fields, {
        signature,
        slot: tx.slot,
        blockTime: tx.blockTime,
        eventIndex: index,
      }),
    );
  }
  return events;
}
