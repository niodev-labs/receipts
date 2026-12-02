import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ApiFillRecord } from "./crossCheck.js";
import { formatUsd } from "./format.js";
import { summarizeClosedPositions } from "./positions.js";
import type { RpcTransaction } from "./transaction.js";
import { verifyTrader } from "./verify.js";

// Golden fixtures: the complete Phoenix history of two real mainnet wallets,
// saved by scripts/fetch-fixtures.ts. Expected values were checked fill by
// fill against Phoenix's trade-history API (the cross-check below).
function loadFixture(wallet: string) {
  const dir = new URL(`../fixtures/wallets/${wallet}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  const meta = read("meta.json") as { traderAccount: string };
  return {
    traderAccount: meta.traderAccount,
    transactions: read("transactions.json") as RpcTransaction[],
    apiFills: read("api-fills.json") as ApiFillRecord[],
  };
}

function summarize(report: ReturnType<typeof verifyTrader>) {
  return report.positions.map((p) => ({
    market: report.activity.markets.get(p.assetId)?.symbol,
    direction: p.direction,
    closed: p.closed,
    fills: p.fills.length,
    realized: p.realizedPnl,
    fees: p.feesQuoteLots,
    funding: p.fundingQuoteLots,
    net: p.netPnl,
  }));
}

describe("verifyTrader on Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp", () => {
  const report = verifyTrader(loadFixture("Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp"));

  it("agrees with the program and the API on every fill", () => {
    expect(report.discrepancies).toEqual([]);
    expect(report.unattributedFunding).toEqual([]);
    expect(report.crossCheck).toMatchObject({
      matched: 13,
      mismatches: [],
      missingFromApi: [],
      missingOnChain: [],
    });
    expect(report.verified).toBe(true);
  });

  it("includes maker fills that only appear in other traders' transactions", () => {
    const makerFills = report.activity.fills.filter((f) => f.role === "maker");
    expect(makerFills.map((f) => f.fillId)).toEqual(
      expect.arrayContaining([
        "40584c0d-ff99-32f3-86a2-1990221798b2",
        "efd2541b-9f54-342d-9a85-638fd4da0628",
      ]),
    );
  });

  it("rebuilds positions, losers included", () => {
    expect(summarize(report)).toMatchSnapshot();
    const losers = report.positions.filter((p) => p.closed && p.netPnl < 0n);
    expect(losers.length).toBeGreaterThan(0);
  });

  it("sums closed positions into the totals a profile shows", () => {
    const summary = summarizeClosedPositions(report.positions);
    expect(summary).toMatchObject({ closed: 6, winners: 4, losers: 2 });
    expect(formatUsd(summary.netPnl, 6)).toBe("+$10.05");
  });
});

describe("verifyTrader on 96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ", () => {
  const report = verifyTrader(loadFixture("96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ"));

  it("agrees with the program and the API on every fill", () => {
    expect(report.discrepancies).toEqual([]);
    expect(report.crossCheck?.matched).toBe(15);
    expect(report.verified).toBe(true);
  });

  it("handles Phoenix invoked through another program (CPI)", () => {
    const viaCpi = report.activity.fills.find(
      (f) =>
        f.signature ===
        "2TdKzFQqZr8dvogJgJJ1zJxcfUusRayJN5ZhvfDzdmdZFzFGH9uV8A4DHiJsepMd6o37FGQwZ8toECFwPMYKPmqB",
    );
    expect(viaCpi?.onChain.baseLotsAfter).toBe(256n);
  });

  it("rebuilds positions across four markets and leaves the open one open", () => {
    expect(summarize(report)).toMatchSnapshot();
    expect(report.positions.filter((p) => !p.closed)).toHaveLength(1);
  });
});

describe("verifyTrader when a fill is withheld", () => {
  it("reports the broken position chain instead of a quiet number", () => {
    const fixture = loadFixture("Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp");
    const withheld =
      "4GdNZshmwBZgj4HEaFKo64XDTYAAqC7PhPqf9wJ7pBfG2Hd163mLpQVaCJsSDfwbswy1oPu1mEbrZfeGDTTbxNf7";
    const report = verifyTrader({
      ...fixture,
      transactions: fixture.transactions.filter((tx) => tx.transaction.signatures[0] !== withheld),
    });
    expect(report.verified).toBe(false);
    expect(report.discrepancies.some((d) => d.field === "baseLotsBefore")).toBe(true);
    expect(report.crossCheck?.missingOnChain.map((f) => f.signature)).toEqual([withheld]);
  });
});
