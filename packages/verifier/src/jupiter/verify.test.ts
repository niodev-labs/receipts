import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RpcTransaction } from "../transaction.ts";
import { decodeJupiterTradeEvents } from "./events.ts";
import { summarizeJupiterPositions } from "./positions.ts";
import { type JupiterPositionAccount, verifyJupiterTrader } from "./verify.ts";

// Golden fixtures: the complete Jupiter Perps history of real mainnet
// wallets and their position accounts, saved by
// scripts/fetch-jupiter-fixtures.ts. The accounts were read first, so the
// replay must end exactly at the size each one holds.
function loadFixture(wallet: string) {
  const dir = new URL(`../../fixtures/jupiter/${wallet}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  return {
    wallet,
    transactions: read("transactions.json") as RpcTransaction[],
    positionAccounts: read("position-accounts.json") as JupiterPositionAccount[],
  };
}

// Totals were recomputed by the verifier and every trade agreed with the
// program's records; the fixtures pin them so a change in the math shows up.
const FIXTURES = [
  {
    // Four liquidations among 15 positions.
    wallet: "Gv5CYhQjpBMLARN7PybEUttBPfkqkuS6K47BpLmM3yoa",
    result: {
      trades: 88,
      positions: 15,
      liquidated: 4,
      closed: 15,
      winners: 6,
      losers: 9,
      netPnl: -4_069_487_938n,
      tradingFeesUsd: 989_453_147n,
      borrowFeesUsd: 22_939_010n,
    },
  },
  {
    // Six position accounts across markets and sides, two positions still open.
    wallet: "77sa5PXW83HmRbo9sYhpxi8sgrYDy47TiZWhPjHfa5iA",
    result: {
      trades: 204,
      positions: 103,
      liquidated: 0,
      closed: 101,
      winners: 41,
      losers: 60,
      netPnl: -193_201_969n,
      tradingFeesUsd: 114_688_151n,
      borrowFeesUsd: 2_081_507n,
    },
  },
  {
    // Thirteen months of history, including events in the layout Jupiter used before December 2025.
    wallet: "J52hz1SSSG7Q7cVDwGLL7UEnN2QZi4coDMh1LDNaQ8W1",
    result: {
      trades: 435,
      positions: 175,
      liquidated: 3,
      closed: 175,
      winners: 51,
      losers: 124,
      netPnl: -23_068_445_413n,
      tradingFeesUsd: 6_568_128_637n,
      borrowFeesUsd: 1_704_982_581n,
    },
  },
];

describe.each(FIXTURES)("verifyJupiterTrader on $wallet", (expected) => {
  const input = loadFixture(expected.wallet);
  const report = verifyJupiterTrader(input);

  it("agrees with the program on every trade and every position account", () => {
    expect(report.discrepancies).toEqual([]);
    expect(report.accountsMatched).toBe(input.positionAccounts.length);
    expect(report.verified).toBe(true);
  });

  it("rebuilds the same positions and totals", () => {
    const summary = summarizeJupiterPositions(report.positions);
    expect({
      trades: report.events.length,
      positions: report.positions.length,
      liquidated: report.positions.filter((p) => p.liquidated).length,
      ...summary,
    }).toEqual(expected.result);
  });

  it("fails when a transaction is left out of the history", () => {
    const traded = input.transactions.filter((tx) => decodeJupiterTradeEvents(tx).length > 0);
    const withheld = traded[Math.floor(traded.length / 2)];
    if (withheld === undefined) throw new Error("fixture has no trades");
    const broken = verifyJupiterTrader({
      ...input,
      transactions: input.transactions.filter((tx) => tx !== withheld),
    });
    expect(broken.verified).toBe(false);
    expect(broken.discrepancies.length).toBeGreaterThan(0);
  });
});
