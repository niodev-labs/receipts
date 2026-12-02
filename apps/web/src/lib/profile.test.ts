import { readFileSync } from "node:fs";
import type { TraderHistory } from "@receipts/sdk";
import { describe, expect, it } from "vitest";
import { buildProfile } from "./profile";

// The verifier's golden fixtures: full Phoenix histories of two mainnet wallets.
function loadHistory(wallet: string): TraderHistory {
  const dir = new URL(`../../../../packages/verifier/fixtures/wallets/${wallet}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  const meta = read("meta.json") as { traderAccount: string };
  return {
    wallet,
    traderAccount: meta.traderAccount,
    transactions: read("transactions.json"),
    failedSignatures: [],
    apiOnlySignatures: [],
    apiFills: read("api-fills.json"),
  };
}

const COP5 = "Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp";
const SYNCED_AT = "2026-12-02T00:00:00.000Z";

describe("buildProfile", () => {
  const profile = buildProfile(COP5, SYNCED_AT, loadHistory(COP5));

  it("shows the same totals as the CLI, losers included", () => {
    expect(profile.verified).toBe(true);
    expect(profile.totals).toMatchObject({
      closed: 6,
      open: 0,
      winners: 4,
      losers: 2,
      net: "+$10.05",
      netTone: "gain",
    });
    expect(profile.positions.filter((p) => p.tone === "loss").map((p) => p.net)).toEqual([
      "-$0.001819",
      "-$12.24",
    ]);
  });

  it("lists positions newest first with their fills", () => {
    const [newest] = profile.positions;
    expect(newest).toMatchObject({
      market: "SOL",
      direction: "long",
      opened: "2026-08-07 17:20 UTC",
      entry: "73.42",
      exit: "120.82",
      net: "+$15.89",
    });
    expect(profile.positions.at(-1)?.market).toBe("ZEC");
    expect(profile.positions.flatMap((p) => p.fills)).toHaveLength(13);
  });

  it("reports agreement counts", () => {
    expect(profile.checks).toEqual({ fills: 13, discrepancies: 0, apiMatched: 13, problems: [] });
  });

  it("keeps an open position open", () => {
    const wallet = "96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ";
    const other = buildProfile(wallet, SYNCED_AT, loadHistory(wallet));
    expect(other.verified).toBe(true);
    expect(other.totals.open).toBe(1);
    const open = other.positions.filter((p) => !p.closed);
    expect(open).toHaveLength(1);
    expect(open[0]?.exit).toBeNull();
  });

  it("says what went wrong when a transaction is missing", () => {
    const withheld =
      "4GdNZshmwBZgj4HEaFKo64XDTYAAqC7PhPqf9wJ7pBfG2Hd163mLpQVaCJsSDfwbswy1oPu1mEbrZfeGDTTbxNf7";
    const history = loadHistory(COP5);
    const broken = buildProfile(COP5, SYNCED_AT, {
      ...history,
      transactions: history.transactions.filter(
        (tx) =>
          (tx as { transaction: { signatures: string[] } }).transaction.signatures[0] !== withheld,
      ),
    });
    expect(broken.verified).toBe(false);
    expect(broken.checks.problems.length).toBeGreaterThan(0);
    expect(broken.checks.problems.join("\n")).toContain(
      `(${withheld}), but no decoded transaction contains it`,
    );
  });
});
