import { describe, expect, it } from "vitest";
import { buildJupiterProfile } from "./profile";
import { findReceipt, receiptShareText } from "./receipt";
import { loadJupiterFixtureHistory } from "./testFixtures";

const GV5C = "Gv5CYhQjpBMLARN7PybEUttBPfkqkuS6K47BpLmM3yoa";

describe("buildJupiterProfile", () => {
  const profile = buildJupiterProfile(
    GV5C,
    "2026-12-02T00:00:00.000Z",
    loadJupiterFixtureHistory(GV5C),
  );

  it("shows a verified record with the losses and liquidations", () => {
    expect(profile.verified).toBe(true);
    expect(profile.checks.problems).toEqual([]);
    expect(profile.totals).toMatchObject({
      closed: 15,
      open: 0,
      winners: 6,
      losers: 9,
      net: "-$4,069.48",
      netTone: "loss",
    });
    expect(profile.positions.filter((p) => p.liquidated)).toHaveLength(4);
  });

  it("shares a Jupiter receipt with the full record", () => {
    const [newest] = profile.positions;
    if (newest === undefined) throw new Error("fixture has no positions");
    const receipt = findReceipt(profile, newest.id);
    if (receipt === null) throw new Error(`no receipt for ${newest.id}`);
    const text = receiptShareText(receipt);
    expect(text).toContain(`on Jupiter Perps: ${newest.net} net`);
    expect(text).toContain("Full record: 15 closed, 6 winners, 9 losers, -$4,069.48 net.");
  });
});
