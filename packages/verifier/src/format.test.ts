import { describe, expect, it } from "vitest";
import { formatAveragePrice, formatScaled, formatUsd } from "./format.ts";

describe("formatScaled", () => {
  it("places the decimal point without floats", () => {
    expect(formatScaled(-11_301_691n, 6)).toBe("-11.301691");
    expect(formatScaled(1_606n, 6)).toBe("0.001606");
    expect(formatScaled(152n, 1)).toBe("15.2");
    expect(formatScaled(295n, 0)).toBe("295");
  });

  it("handles negative decimals as a multiplier", () => {
    expect(formatScaled(3n, -2)).toBe("300");
  });
});

describe("formatUsd", () => {
  it("shows sign, thousands separators and truncated cents", () => {
    expect(formatUsd(1_234_567_891n, 6)).toBe("+$1,234.56");
    expect(formatUsd(-12_190_000n, 6)).toBe("-$12.19");
    expect(formatUsd(0n, 6)).toBe("$0.00");
  });

  it("keeps sub-cent amounts readable so a small loss is not shown as zero", () => {
    expect(formatUsd(-6_050n, 6)).toBe("-$0.00605");
    expect(formatUsd(1_606n, 6)).toBe("+$0.001606");
  });
});

describe("formatAveragePrice", () => {
  it("recovers the fill price of a real MEGA fill", () => {
    // 55 lots (0 base decimals) for 2,108,700 quote lots (6 decimals) = 0.03834
    expect(formatAveragePrice(2_108_700n, 55n, 0, 6)).toBe("0.03834");
  });
});
