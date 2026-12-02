export const DEFAULT_PHOENIX_API_URL = "https://perp-api.phoenix.trade";

/**
 * One fill from `GET /v1/traders/{traderPda}/trades_v2`. Amounts are decimal
 * strings already converted to UI units by the API.
 * Shape: rise-public ts/src/api/trades/types.ts (TradeHistoryV2Item).
 */
export interface ApiFill {
  marketSymbol: string;
  signature: string | null;
  fillId: string | null;
  timestamp: string | number;
  slot: number;
  slotIndex: number;
  instructionIndex: number;
  instructionType: string;
  baseLotsBefore: string;
  baseLotsAfter: string;
  virtualQuoteLotsBefore: string;
  virtualQuoteLotsAfter: string;
  price: string;
  realizedPnl: string;
  fees: string;
  liquidity: "maker" | "taker";
  tradeType: "limit" | "market" | "liquidation" | "adl";
}

interface TradeHistoryPage {
  data: ApiFill[];
  nextCursor: string | null;
  hasMore: boolean;
}

export class PhoenixApiError extends Error {
  override name = "PhoenixApiError";
}

export class PhoenixApi {
  constructor(private readonly baseUrl: string = DEFAULT_PHOENIX_API_URL) {}

  /** Returns null on 404, which Phoenix uses for an account it has never seen. */
  private async getJson<T>(path: string, query: Record<string, string>): Promise<T | null> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    let delayMs = 500;
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(url);
      if (response.status === 429 && attempt < 6) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2;
        continue;
      }
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new PhoenixApiError(
          `GET ${url.pathname} returned HTTP ${response.status}: ${await response.text()}`,
        );
      }
      return (await response.json()) as T;
    }
  }

  /**
   * Full trade history of one trader account (PDA), oldest first. A trader
   * Phoenix does not know ("Trader not found") has no fills.
   */
  async getAllFills(traderPda: string): Promise<ApiFill[]> {
    const fills: ApiFill[] = [];
    let cursor: string | null = null;
    do {
      const page: TradeHistoryPage | null = await this.getJson(
        `/v1/traders/${encodeURIComponent(traderPda)}/trades_v2`,
        { limit: "1000", ...(cursor ? { cursor } : {}) },
      );
      if (page === null) {
        if (cursor !== null) {
          throw new PhoenixApiError(`trader ${traderPda} disappeared while paging its fills`);
        }
        return [];
      }
      fills.push(...page.data);
      cursor = page.hasMore ? page.nextCursor : null;
    } while (cursor);
    return fills.reverse();
  }
}
