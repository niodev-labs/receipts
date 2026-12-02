import { describe, expect, it } from "vitest";
import { buildPhoenixProfile } from "./profile";
import { findReceipt, receiptShareText, shareOnXUrl } from "./receipt";
import { loadFixtureHistory } from "./testFixtures";

const COP5 = "Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp";
const profile = buildPhoenixProfile(COP5, "2026-12-02T00:00:00.000Z", loadFixtureHistory(COP5));

function receiptFor(net: string) {
  const position = profile.positions.find((p) => p.net === net);
  if (position === undefined) throw new Error(`no position with net ${net} in the fixture`);
  const receipt = findReceipt(profile, position.id);
  if (receipt === null) throw new Error(`no receipt for position ${position.id}`);
  return receipt;
}

describe("receipts", () => {
  it("finds a position by the fill ID that opened it", () => {
    expect(receiptFor("+$15.89").position).toMatchObject({ market: "SOL", direction: "long" });
    expect(findReceipt(profile, "not-a-fill-id")).toBeNull();
  });

  it("shares a loser with the same full record as a winner", () => {
    expect(receiptShareText(receiptFor("-$12.24"))).toBe(
      [
        "ZEC long on Phoenix: -$12.24 net after fees and funding.",
        "Full record: 6 closed, 4 winners, 2 losers, +$10.05 net.",
        "Rebuilt from raw Solana transactions and checked against Phoenix.",
      ].join("\n"),
    );
  });

  it("does not claim verification for a history that did not verify", () => {
    const receipt = receiptFor("+$15.89");
    const text = receiptShareText({ ...receipt, profile: { ...profile, verified: false } });
    expect(text).not.toContain("checked against Phoenix");
  });

  it("links the post to the receipt page", () => {
    const receipt = receiptFor("+$15.89");
    const intent = new URL(shareOnXUrl(receipt));
    expect(intent.searchParams.get("url")).toBe(
      `http://localhost:3000/${COP5}/${receipt.position.id}`,
    );
  });
});
