import { md5 } from "@noble/hashes/legacy.js";
import { base58 } from "@scure/base";
import { DecodeError } from "./bytes.ts";
import type { PnLEvent } from "./events.ts";

// UUID v3 namespace Phoenix uses for fill IDs.
// https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/events/src/fill_id.rs
const FILL_ID_NAMESPACE = "6c6f1488-972c-4e3a-a68d-bba0d8f12e87";

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replaceAll("-", "");
  return Uint8Array.from({ length: 16 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function decodeFixed(value: string, length: number, what: string): Uint8Array {
  const bytes = base58.decode(value);
  if (bytes.length !== length) {
    throw new DecodeError(`${what} ${value} decodes to ${bytes.length} bytes, expected ${length}`);
  }
  return bytes;
}

/**
 * Reproduce the fill ID Phoenix's trade-history API assigns to a fill, so an
 * on-chain fill and an API row can be matched exactly instead of by heuristics.
 * Name = signature (64) | phoenix instruction index (i32 LE) | trader (32) |
 * asset id (u32 LE) | base before (i64 LE) | base after (i64 LE) | realized
 * PnL in quote lots (i64 LE).
 */
export function phoenixFillId(
  signature: string,
  phoenixInstructionIndex: number,
  pnl: Pick<PnLEvent, "trader" | "assetId" | "baseLotsBefore" | "baseLotsAfter" | "realizedPnl">,
): string {
  const name = new Uint8Array(64 + 4 + 32 + 4 + 8 * 3);
  const view = new DataView(name.buffer);
  name.set(decodeFixed(signature, 64, "signature"), 0);
  view.setInt32(64, phoenixInstructionIndex, true);
  name.set(decodeFixed(pnl.trader, 32, "trader account"), 68);
  view.setUint32(100, pnl.assetId, true);
  view.setBigInt64(104, pnl.baseLotsBefore, true);
  view.setBigInt64(112, pnl.baseLotsAfter, true);
  view.setBigInt64(120, pnl.realizedPnl, true);

  const hash = md5(new Uint8Array([...uuidToBytes(FILL_ID_NAMESPACE), ...name]));
  const uuid = hash.slice(0, 16);
  uuid[6] = ((uuid[6] ?? 0) & 0x0f) | 0x30;
  uuid[8] = ((uuid[8] ?? 0) & 0x3f) | 0x80;
  return bytesToUuid(uuid);
}
