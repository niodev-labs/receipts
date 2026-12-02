import { describe, expect, it } from "vitest";
import { DecodeError } from "./bytes.ts";
import { decodeMarketEvent, EVENT_TAG } from "./events.ts";

function slotContextBytes(extra = 0): Uint8Array {
  const bytes = new Uint8Array(1 + 16 + extra);
  const view = new DataView(bytes.buffer);
  bytes[0] = EVENT_TAG.SlotContext;
  view.setBigUint64(1, 1_796_171_704n, true);
  view.setBigUint64(9, 476_368_848n, true);
  return bytes;
}

describe("decodeMarketEvent", () => {
  it("decodes a known variant that fills its frame exactly", () => {
    expect(decodeMarketEvent(slotContextBytes())).toEqual({
      kind: "SlotContext",
      timestamp: 1_796_171_704n,
      slot: 476_368_848n,
    });
  });

  it("rejects a known variant with bytes left over, since the layout would be stale", () => {
    expect(() => decodeMarketEvent(slotContextBytes(1))).toThrow(DecodeError);
  });

  it("rejects a known variant that is too short", () => {
    expect(() => decodeMarketEvent(slotContextBytes().subarray(0, 10))).toThrow(DecodeError);
  });

  it("passes over variants the verifier does not read", () => {
    expect(decodeMarketEvent(new Uint8Array([44, 1, 2, 3]))).toEqual({ kind: "Other", tag: 44 });
  });
});
