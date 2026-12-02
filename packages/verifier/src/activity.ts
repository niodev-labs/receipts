import type { HeaderEvent, PnLEvent } from "./events.ts";
import { phoenixFillId } from "./fillId.ts";
import type { DecodedTransaction } from "./transaction.ts";

export interface MarketInfo {
  assetId: number;
  symbol: string;
  baseLotDecimals: number;
  quoteLotDecimals: number;
}

/** One fill of the trader, with the position transition the program recorded for it. */
export interface TraderFill {
  /** Position of this item in the trader's ledger-ordered activity, shared with funding. */
  ordinal: number;
  signature: string;
  slot: number;
  blockTime: number | null;
  phoenixInstructionIndex: number;
  fillId: string;
  assetId: number;
  role: "taker" | "maker";
  liquidation: boolean;
  /** Signed: positive when the trader bought. */
  baseLotsDelta: bigint;
  /** Unsigned quote amount traded, from the fill event, independent of the PnL event. */
  quoteLots: bigint;
  /** Fee paid in quote lots. Negative for a maker rebate. */
  feeQuoteLots: bigint;
  onChain: PnLEvent;
}

export interface FundingSettlement {
  ordinal: number;
  signature: string;
  slot: number;
  blockTime: number | null;
  assetId: number;
  /** Positive when the trader received funding. */
  amountQuoteLots: bigint;
}

export interface TraderActivity {
  trader: string;
  markets: Map<number, MarketInfo>;
  fills: TraderFill[];
  funding: FundingSettlement[];
}

export class ActivityError extends Error {
  override name = "ActivityError";
}

/**
 * Phoenix charges maker fees as quote lots times a rate in millionths, rounded
 * up against the maker. Checked against API `fees` on real maker fills.
 */
export function makerFeeQuoteLots(quoteLots: bigint, feeRateMicro: number): bigint {
  const product = quoteLots * BigInt(feeRateMicro);
  if (product <= 0n) return product / 1_000_000n;
  return (product + 999_999n) / 1_000_000n;
}

function isPositionChange(pnl: PnLEvent): boolean {
  return pnl.baseLotsBefore !== pnl.baseLotsAfter;
}

/**
 * Collect the fills and funding settlements of one trader account from
 * decoded transactions. Transactions must be in ledger order.
 *
 * Each fill is a PnL event for the trader whose base position changed,
 * paired with the fill event that follows it in the same invocation: a
 * TradeSummary naming the trader (taker) or an OrderFilled/SplineFilled
 * naming it as maker.
 */
export function extractTraderActivity(
  transactions: DecodedTransaction[],
  trader: string,
): TraderActivity {
  const markets = new Map<number, MarketInfo>();
  const fills: TraderFill[] = [];
  const funding: FundingSettlement[] = [];
  let ordinal = 0;

  for (const tx of transactions) {
    for (const invocation of tx.invocations) {
      let header: HeaderEvent | null = null;
      let pending: PnLEvent | null = null;
      let makerQuote = 0n;
      let makerBase = 0n;
      let makerFee = 0n;
      const liquidated = invocation.events.some(
        (e) => e.kind === "Liquidation" && e.liquidatedTrader === trader,
      );
      const where = `transaction ${tx.signature} instruction ${invocation.phoenixInstructionIndex}`;
      const fillsBefore = fills.length;

      const flushMaker = () => {
        if (pending === null) return;
        if (makerBase === 0n) {
          throw new ActivityError(`${where}: PnL event for ${trader} has no matching fill event`);
        }
        pushFill(pending, "maker", makerBase, makerQuote, makerFee);
        pending = null;
        makerQuote = 0n;
        makerBase = 0n;
        makerFee = 0n;
      };

      const pushFill = (
        pnl: PnLEvent,
        role: TraderFill["role"],
        baseLotsDelta: bigint,
        quoteLots: bigint,
        feeQuoteLots: bigint,
      ) => {
        const expectedDelta = pnl.baseLotsAfter - pnl.baseLotsBefore;
        if (baseLotsDelta !== expectedDelta) {
          throw new ActivityError(
            `${where}: ${role} fill moves ${baseLotsDelta} base lots but the PnL event moves ${expectedDelta}`,
          );
        }
        fills.push({
          ordinal: ordinal++,
          signature: tx.signature,
          slot: tx.slot,
          blockTime: tx.blockTime,
          phoenixInstructionIndex: invocation.phoenixInstructionIndex,
          fillId: phoenixFillId(tx.signature, invocation.phoenixInstructionIndex, pnl),
          assetId: pnl.assetId,
          role,
          liquidation: liquidated,
          baseLotsDelta,
          quoteLots,
          feeQuoteLots,
          onChain: pnl,
        });
      };

      for (const event of invocation.events) {
        switch (event.kind) {
          case "Header":
            header = event;
            markets.set(event.assetId, {
              assetId: event.assetId,
              symbol: event.assetSymbol,
              baseLotDecimals: event.baseLotDecimals,
              quoteLotDecimals: event.quoteLotDecimals,
            });
            break;
          case "PnL":
            if (event.trader !== trader || !isPositionChange(event)) break;
            flushMaker();
            pending = event;
            break;
          case "OrderFilled":
          case "SplineFilled":
            if (event.maker !== trader || pending === null) break;
            makerBase += event.side === "bid" ? event.baseLotsFilled : -event.baseLotsFilled;
            makerQuote += event.quoteLotsFilled;
            makerFee += makerFeeQuoteLots(event.quoteLotsFilled, event.makerFeeRateMicro);
            break;
          case "TradeSummary":
            if (event.trader !== trader) break;
            if (pending === null) {
              throw new ActivityError(`${where}: TradeSummary for ${trader} without a PnL event`);
            }
            pushFill(
              pending,
              "taker",
              event.side === "bid" ? event.baseLotsFilled : -event.baseLotsFilled,
              event.quoteLotsFilled,
              event.feeInQuoteLots,
            );
            pending = null;
            break;
          case "TraderFundingSettled":
            if (event.trader !== trader || event.fundingPayment === 0n) break;
            funding.push({
              ordinal: ordinal++,
              signature: tx.signature,
              slot: tx.slot,
              blockTime: tx.blockTime,
              assetId: event.assetId,
              amountQuoteLots: event.fundingPayment,
            });
            break;
          default:
            break;
        }
      }
      flushMaker();
      if (header === null && fills.length > fillsBefore) {
        throw new ActivityError(`${where}: fill without a market Header event`);
      }
    }
  }
  return { trader, markets, fills, funding };
}
