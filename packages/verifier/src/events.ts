import { ByteReader, DecodeError } from "./bytes.js";

// Layouts mirror rise-public rust/events/src/market_events. Variant tags are
// the Borsh enum index of `MarketEvent`, which Phoenix only ever appends to.
// https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/events/src/market_events.rs
export const EVENT_TAG = {
  SlotContext: 0,
  Header: 1,
  OrderFilled: 3,
  SplineFilled: 5,
  TradeSummary: 6,
  TraderFundingSettled: 18,
  Liquidation: 32,
  PnL: 37,
  AdditionalFeeAccrued: 71,
  LiquidationWithFee: 76,
} as const;

export type Side = "bid" | "ask";

export interface SlotContextEvent {
  kind: "SlotContext";
  timestamp: bigint;
  slot: bigint;
}

export interface HeaderEvent {
  kind: "Header";
  sequenceNumber: bigint;
  assetSymbol: string;
  assetId: number;
  tickSize: number;
  baseLotDecimals: number;
  quoteLotDecimals: number;
  signer: string;
  traderAccount: string;
}

/** A fill against a resting limit order. `maker` is the resting order's trader account. */
export interface OrderFilledEvent {
  kind: "OrderFilled";
  orderSequenceNumber: bigint;
  side: Side;
  priceInTicks: bigint;
  baseLotsFilled: bigint;
  quoteLotsFilled: bigint;
  maker: string;
  makerFeeRateMicro: number;
  makerBaseLotPosition: bigint;
  makerVirtualQuoteLotPosition: bigint;
  makerQuoteLotCollateral: bigint;
}

/** A fill against a spline (on-chain market maker curve). */
export interface SplineFilledEvent {
  kind: "SplineFilled";
  splineSequenceNumber: bigint;
  side: Side;
  priceInTicks: bigint;
  baseLotsFilled: bigint;
  quoteLotsFilled: bigint;
  maker: string;
  makerFeeRateMicro: number;
  makerBaseLotPosition: bigint;
  makerVirtualQuoteLotPosition: bigint;
  makerQuoteLotCollateral: bigint;
}

/** Taker-side summary of one order's matching, including the taker fee. */
export interface TradeSummaryEvent {
  kind: "TradeSummary";
  trader: string;
  tradeSequenceNumber: bigint;
  side: Side;
  baseLotsFilled: bigint;
  quoteLotsFilled: bigint;
  feeInQuoteLots: bigint;
  baseLotPosition: bigint;
  virtualQuoteLotPosition: bigint;
  quoteLotCollateral: bigint;
}

export interface TraderFundingSettledEvent {
  kind: "TraderFundingSettled";
  trader: string;
  assetSymbol: string;
  assetId: number;
  fundingPayment: bigint;
  newCollateralBalance: bigint;
}

export interface LiquidationEvent {
  kind: "Liquidation";
  liquidator: string;
  liquidatedTrader: string;
  assetId: number;
  liquidationSize: bigint;
  markPriceInTicks: bigint;
  baseLotsFilled: bigint;
  quoteLotsFilled: bigint;
  positionClosed: boolean;
  liquidationFeeBps: number | null;
}

/** Position transition the program records for every fill, in native lots. */
export interface PnLEvent {
  kind: "PnL";
  trader: string;
  assetId: number;
  assetSymbol: string;
  realizedPnl: bigint;
  fundingPayment: bigint;
  baseLotsBefore: bigint;
  baseLotsAfter: bigint;
  virtualQuoteLotsBefore: bigint;
  virtualQuoteLotsAfter: bigint;
}

export interface AdditionalFeeAccruedEvent {
  kind: "AdditionalFeeAccrued";
  trader: string;
  orderSequenceNumber: bigint | null;
  additionalFeeTenthsBps: number;
  quoteLotsFilled: bigint;
  feeInQuoteLots: bigint;
}

/** An event the verifier does not need. Length framing lets us skip it safely. */
export interface OtherEvent {
  kind: "Other";
  tag: number;
}

export type MarketEvent =
  | SlotContextEvent
  | HeaderEvent
  | OrderFilledEvent
  | SplineFilledEvent
  | TradeSummaryEvent
  | TraderFundingSettledEvent
  | LiquidationEvent
  | PnLEvent
  | AdditionalFeeAccruedEvent
  | OtherEvent;

function readSide(reader: ByteReader): Side {
  const value = reader.u8();
  if (value === 0) return "bid";
  if (value === 1) return "ask";
  throw new DecodeError(`invalid side byte ${value}`);
}

function decodeMakerFill(reader: ByteReader) {
  return {
    side: readSide(reader),
    priceInTicks: reader.u64(),
    baseLotsFilled: reader.u64(),
    quoteLotsFilled: reader.u64(),
  };
}

function decodeMakerState(reader: ByteReader) {
  const maker = reader.pubkey();
  const makerFeeRateMicro = reader.i32();
  const makerBaseLotPosition = reader.i64();
  const makerVirtualQuoteLotPosition = reader.i64();
  const makerQuoteLotCollateral = reader.i64();
  reader.i64(); // maker_cumulative_funding_snapshot
  return {
    maker,
    makerFeeRateMicro,
    makerBaseLotPosition,
    makerVirtualQuoteLotPosition,
    makerQuoteLotCollateral,
  };
}

function decodeLiquidation(reader: ByteReader, withFee: boolean): LiquidationEvent {
  const event: LiquidationEvent = {
    kind: "Liquidation",
    liquidator: reader.pubkey(),
    liquidatedTrader: reader.pubkey(),
    assetId: reader.u32(),
    liquidationSize: reader.u64(),
    markPriceInTicks: reader.u64(),
    baseLotsFilled: reader.u64(),
    quoteLotsFilled: reader.u64(),
    positionClosed: reader.bool(),
    liquidationFeeBps: null,
  };
  if (withFee) {
    reader.option(() => reader.pubkey()); // liquidator_trader
    event.liquidationFeeBps = reader.u16();
  }
  return event;
}

function decodeKnownEvent(tag: number, reader: ByteReader): MarketEvent {
  switch (tag) {
    case EVENT_TAG.SlotContext:
      return { kind: "SlotContext", timestamp: reader.u64(), slot: reader.u64() };
    case EVENT_TAG.Header: {
      const sequenceNumber = reader.u64();
      reader.u64(); // prev_sequence_number_slot
      return {
        kind: "Header",
        sequenceNumber,
        assetSymbol: reader.symbol(),
        assetId: reader.u32(),
        tickSize: reader.u32(),
        baseLotDecimals: reader.i8(),
        quoteLotDecimals: reader.u8(),
        signer: reader.pubkey(),
        traderAccount: reader.pubkey(),
      };
    }
    case EVENT_TAG.OrderFilled: {
      const orderSequenceNumber = reader.u64();
      const fill = decodeMakerFill(reader);
      reader.u64(); // quantity_remaining
      return { kind: "OrderFilled", orderSequenceNumber, ...fill, ...decodeMakerState(reader) };
    }
    case EVENT_TAG.SplineFilled: {
      const splineSequenceNumber = reader.u64();
      const fill = decodeMakerFill(reader);
      return { kind: "SplineFilled", splineSequenceNumber, ...fill, ...decodeMakerState(reader) };
    }
    case EVENT_TAG.TradeSummary: {
      const trader = reader.pubkey();
      const tradeSequenceNumber = reader.u64();
      reader.u64(); // prev_trade_sequence_number_slot
      const event: TradeSummaryEvent = {
        kind: "TradeSummary",
        trader,
        tradeSequenceNumber,
        side: readSide(reader),
        baseLotsFilled: reader.u64(),
        quoteLotsFilled: reader.u64(),
        feeInQuoteLots: reader.u64(),
        baseLotPosition: reader.i64(),
        virtualQuoteLotPosition: reader.i64(),
        quoteLotCollateral: reader.i64(),
      };
      reader.i64(); // cumulative_funding_snapshot
      return event;
    }
    case EVENT_TAG.TraderFundingSettled: {
      const trader = reader.pubkey();
      const assetSymbol = reader.symbol();
      const assetId = reader.u32();
      const fundingPayment = reader.i64();
      reader.i64(); // cumulative_funding_snapshot
      return {
        kind: "TraderFundingSettled",
        trader,
        assetSymbol,
        assetId,
        fundingPayment,
        newCollateralBalance: reader.i64(),
      };
    }
    case EVENT_TAG.Liquidation:
      return decodeLiquidation(reader, false);
    case EVENT_TAG.LiquidationWithFee:
      return decodeLiquidation(reader, true);
    case EVENT_TAG.PnL:
      return {
        kind: "PnL",
        trader: reader.pubkey(),
        assetId: reader.u32(),
        assetSymbol: reader.symbol(),
        realizedPnl: reader.i64(),
        fundingPayment: reader.i64(),
        baseLotsBefore: reader.i64(),
        baseLotsAfter: reader.i64(),
        virtualQuoteLotsBefore: reader.i64(),
        virtualQuoteLotsAfter: reader.i64(),
      };
    case EVENT_TAG.AdditionalFeeAccrued:
      return {
        kind: "AdditionalFeeAccrued",
        trader: reader.pubkey(),
        orderSequenceNumber: reader.option(() => reader.u64()),
        additionalFeeTenthsBps: reader.u8(),
        quoteLotsFilled: reader.u64(),
        feeInQuoteLots: reader.u64(),
      };
    default:
      return { kind: "Other", tag };
  }
}

/**
 * Decode one length-framed `MarketEvent`. Known variants must consume their
 * frame exactly; a leftover byte means our layout is out of date, and that is
 * an error rather than a silently wrong number.
 */
export function decodeMarketEvent(bytes: Uint8Array): MarketEvent {
  const reader = new ByteReader(bytes);
  const tag = reader.u8();
  const event = decodeKnownEvent(tag, reader);
  if (event.kind !== "Other" && reader.remaining !== 0) {
    throw new DecodeError(
      `event tag ${tag} (${event.kind}) left ${reader.remaining} of ${bytes.length} bytes unread`,
    );
  }
  return event;
}
