import { formatAveragePrice } from "../format.ts";
import { type JupiterPosition, TOKEN_SCALE } from "./positions.ts";

// Mints of the JLP pool's traded custodies, as the trade events name them.
// https://dev.jup.ag/docs/perps
const SYMBOL_BY_MINT: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": "ETH",
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": "BTC",
};

/** Market name for a custody mint; an unknown mint is shown by its address. */
export function jupiterMarketSymbol(mint: string): string {
  return SYMBOL_BY_MINT[mint] ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

const TOKEN_DECIMALS = TOKEN_SCALE.toString().length - 1;
const USD_DECIMALS = 6;

/** Size-weighted average price of what was bought and, once closed, of what was sold. */
export function jupiterPositionPrices(position: JupiterPosition): {
  entry: string;
  exit: string | null;
} {
  const price = (usd: bigint, tokens: bigint) =>
    formatAveragePrice(usd, tokens, TOKEN_DECIMALS, USD_DECIMALS, 4);
  return {
    entry: price(position.openedUsd, position.openedTokens),
    exit: position.closed ? price(position.closedUsd, position.closedTokens) : null,
  };
}
