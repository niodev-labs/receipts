import { describe, expect, it } from "vitest";
import { recomputePnlDelta } from "./positions.ts";

describe("recomputePnlDelta", () => {
  it("rounds a profit down and a loss up", () => {
    // $1,000 closed at 101 against an entry of 100, and at 99.
    expect(recomputePnlDelta(1_000_000_000n, 101_000_001n, 100_000_000n, true)).toBe(10_000_010n);
    expect(recomputePnlDelta(1_000_000_000n, 98_999_999n, 100_000_000n, false)).toBe(10_000_010n);
    expect(recomputePnlDelta(3n, 2n, 3n, true)).toBe(1n);
    expect(recomputePnlDelta(3n, 2n, 3n, false)).toBe(1n);
    expect(recomputePnlDelta(1n, 2n, 3n, false)).toBe(1n);
    expect(recomputePnlDelta(1n, 4n, 3n, true)).toBe(0n);
  });
});
