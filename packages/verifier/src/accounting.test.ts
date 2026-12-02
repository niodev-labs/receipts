import { describe, expect, it } from "vitest";
import { applyFill, FLAT } from "./accounting.js";

// Expected values are copied from PnL events in mainnet transaction
// 4bDVU1uMsh5YkPdKuHKkknpaexMvNxQFEbgTvxKu7qaco2rXLb9EfPCnXVTbV1PCJzLk9fS5moTCwDgxVmQD3MbT (MEGA).
describe("applyFill", () => {
  it("reduces a long and realizes the released basis (maker sells 55 of 295)", () => {
    const result = applyFill({ baseLots: 295n, virtualQuoteLots: -11_301_691n }, -55n, 2_108_700n);
    expect(result.after).toEqual({ baseLots: 240n, virtualQuoteLots: -9_194_597n });
    expect(result.realizedPnl).toBe(1_606n);
  });

  it("reduces a short and realizes a loss (taker buys 55 of -100)", () => {
    const result = applyFill({ baseLots: -100n, virtualQuoteLots: 3_823_000n }, 55n, 2_108_700n);
    expect(result.after).toEqual({ baseLots: -45n, virtualQuoteLots: 1_720_350n });
    expect(result.realizedPnl).toBe(-6_050n);
  });

  it("opens a position with no realized PnL", () => {
    const result = applyFill(FLAT, 10n, 1_000n);
    expect(result).toEqual({
      after: { baseLots: 10n, virtualQuoteLots: -1_000n },
      realizedPnl: 0n,
    });
  });

  it("closes fully and leaves no basis behind", () => {
    const result = applyFill({ baseLots: 10n, virtualQuoteLots: -1_000n }, -10n, 1_250n);
    expect(result).toEqual({ after: FLAT, realizedPnl: 250n });
  });

  it("flips from long to short, realizing only the closed part", () => {
    const result = applyFill({ baseLots: 10n, virtualQuoteLots: -1_000n }, -15n, 1_800n);
    expect(result.realizedPnl).toBe(200n);
    expect(result.after).toEqual({ baseLots: -5n, virtualQuoteLots: 600n });
  });

  it("rejects an empty fill", () => {
    expect(() => applyFill(FLAT, 0n, 0n)).toThrow(RangeError);
  });
});
