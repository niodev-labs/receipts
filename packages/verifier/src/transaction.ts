import { base58 } from "@scure/base";
import { DecodeError } from "./bytes.ts";
import { decodeMarketEvent, type MarketEvent } from "./events.ts";

export const PHOENIX_PROGRAM_ID = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";

// Discriminants of the self-CPI logger instructions, as u64 little-endian.
// https://github.com/Ellipsis-Labs/rise-public/blob/main/rust/events/src/lib.rs
const LOG_INSTRUCTION_TAG = 0xaacfd109f2d6e68dn;
const LOG_EVENT_LENGTHS_INSTRUCTION_TAG = 0x479947b5cb8607f7n;

/** The subset of a `getTransaction` response (encoding "json") the verifier reads. */
export interface RpcCompiledInstruction {
  programIdIndex: number;
  data: string;
  stackHeight?: number | null;
}

export interface RpcTransaction {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
    innerInstructions?: { index: number; instructions: RpcCompiledInstruction[] }[] | null;
  } | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: string[];
      instructions: RpcCompiledInstruction[];
    };
  };
}

/** One non-logger Phoenix instruction and the events its logger CPIs emitted. */
export interface PhoenixInvocation {
  /**
   * Zero-based ordinal among non-logger Phoenix instructions in execution
   * order. Phoenix's API uses it as an input to fill IDs.
   */
  phoenixInstructionIndex: number;
  path: number[];
  events: MarketEvent[];
}

export interface DecodedTransaction {
  signature: string;
  slot: number;
  blockTime: number | null;
  invocations: PhoenixInvocation[];
}

export interface ExecutedInstruction {
  path: number[];
  programId: string;
  data: Uint8Array;
}

interface LoggerCall {
  kind: "log" | "lengths";
  payload: Uint8Array;
}

function resolveAccountKeys(tx: RpcTransaction): string[] {
  const loaded = tx.meta?.loadedAddresses;
  return [
    ...tx.transaction.message.accountKeys,
    ...(loaded?.writable ?? []),
    ...(loaded?.readonly ?? []),
  ];
}

function programIdAt(keys: string[], index: number, signature: string): string {
  const key = keys[index];
  if (key === undefined) {
    throw new DecodeError(
      `transaction ${signature}: programIdIndex ${index} is outside ${keys.length} account keys`,
    );
  }
  return key;
}

/**
 * Rebuild execution order and CPI ancestry from top-level instructions and
 * the inner-instruction groups, using `stackHeight` (1 = top level).
 */
export function flattenExecutedInstructions(tx: RpcTransaction): ExecutedInstruction[] {
  const signature = tx.transaction.signatures[0] ?? "<unsigned>";
  const keys = resolveAccountKeys(tx);
  const innerByIndex = new Map<number, RpcCompiledInstruction[]>();
  for (const group of tx.meta?.innerInstructions ?? []) {
    innerByIndex.set(group.index, group.instructions);
  }

  const executed: ExecutedInstruction[] = [];
  tx.transaction.message.instructions.forEach((instruction, topIndex) => {
    const stack: { path: number[]; children: number }[] = [{ path: [topIndex], children: 0 }];
    executed.push({
      path: [topIndex],
      programId: programIdAt(keys, instruction.programIdIndex, signature),
      data: base58.decode(instruction.data),
    });
    for (const inner of innerByIndex.get(topIndex) ?? []) {
      const height = inner.stackHeight;
      if (height == null || height < 2 || height > stack.length + 1) {
        throw new DecodeError(
          `transaction ${signature}: inner instruction under top-level ${topIndex} has stackHeight ${height}, cannot rebuild call tree`,
        );
      }
      stack.length = height - 1;
      const parent = stack[height - 2];
      if (parent === undefined) {
        throw new DecodeError(`transaction ${signature}: missing parent at stackHeight ${height}`);
      }
      const path = [...parent.path, parent.children];
      parent.children += 1;
      stack.push({ path, children: 0 });
      executed.push({
        path,
        programId: programIdAt(keys, inner.programIdIndex, signature),
        data: base58.decode(inner.data),
      });
    }
  });
  return executed;
}

function loggerKind(data: Uint8Array): LoggerCall["kind"] | null {
  if (data.length < 8) return null;
  const tag = new DataView(data.buffer, data.byteOffset, 8).getBigUint64(0, true);
  if (tag === LOG_INSTRUCTION_TAG) return "log";
  if (tag === LOG_EVENT_LENGTHS_INSTRUCTION_TAG) return "lengths";
  return null;
}

function isAncestor(ancestor: number[], path: number[]): boolean {
  return ancestor.length < path.length && ancestor.every((value, i) => path[i] === value);
}

function readBatchHeader(payload: Uint8Array): { batchIndex: number; count: number } {
  if (payload.length < 8) {
    throw new DecodeError(`logger payload of ${payload.length} bytes is shorter than its header`);
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return { batchIndex: view.getUint32(0, true), count: view.getUint32(4, true) };
}

/**
 * Pair each `Log` batch with the `LogEventLengths` batch of the same index in
 * the same invocation, then cut the payload into events. Mirrors
 * `parse_with_lengths` in rise-public rust/events/src/lib.rs.
 */
function decodeLoggerCalls(calls: LoggerCall[], context: string): MarketEvent[] {
  const lengthsByBatch = new Map<number, number[][]>();
  const events: MarketEvent[] = [];
  const hasLengths = calls.some((call) => call.kind === "lengths");
  if (calls.length > 0 && !hasLengths) {
    throw new DecodeError(
      `${context}: Log without LogEventLengths (legacy unframed format) is not supported`,
    );
  }

  for (const call of calls) {
    const { batchIndex, count } = readBatchHeader(call.payload);
    if (call.kind === "lengths") {
      const expected = 8 + count * 2;
      if (call.payload.length !== expected) {
        throw new DecodeError(
          `${context}: LogEventLengths batch ${batchIndex} has ${call.payload.length} bytes, expected ${expected}`,
        );
      }
      const view = new DataView(call.payload.buffer, call.payload.byteOffset);
      const lengths = Array.from({ length: count }, (_, i) => view.getUint16(8 + i * 2, true));
      const queue = lengthsByBatch.get(batchIndex) ?? [];
      queue.push(lengths);
      lengthsByBatch.set(batchIndex, queue);
      continue;
    }

    const lengths = lengthsByBatch.get(batchIndex)?.shift();
    if (lengths === undefined) {
      throw new DecodeError(`${context}: Log batch ${batchIndex} has no matching LogEventLengths`);
    }
    if (lengths.length < count) {
      throw new DecodeError(
        `${context}: Log batch ${batchIndex} announces ${count} events but only ${lengths.length} lengths`,
      );
    }
    let offset = 8;
    for (let i = 0; i < count; i++) {
      const length = lengths[i] ?? 0;
      const end = offset + length;
      if (end > call.payload.length) {
        throw new DecodeError(
          `${context}: event ${i} in batch ${batchIndex} ends at ${end}, past payload of ${call.payload.length}`,
        );
      }
      try {
        events.push(decodeMarketEvent(call.payload.subarray(offset, end)));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new DecodeError(`${context}: event ${i} in batch ${batchIndex}: ${reason}`);
      }
      offset = end;
    }
  }
  return events;
}

/**
 * Decode every Phoenix event in a transaction, grouped by the Phoenix
 * instruction that emitted it. Throws on anything it cannot decode in full:
 * a partially decoded transaction could drop a fill, and a dropped fill is a
 * wrong PnL.
 */
export function decodePhoenixTransaction(
  tx: RpcTransaction,
  programId: string = PHOENIX_PROGRAM_ID,
): DecodedTransaction {
  const signature = tx.transaction.signatures[0];
  if (signature === undefined) {
    throw new DecodeError("transaction has no signatures");
  }
  if (tx.meta === null) {
    throw new DecodeError(`transaction ${signature} has no execution metadata`);
  }
  if (tx.meta.err !== null && tx.meta.err !== undefined) {
    throw new DecodeError(`transaction ${signature} failed on chain; it changed no positions`);
  }

  const invocations: (PhoenixInvocation & { calls: LoggerCall[] })[] = [];
  for (const instruction of flattenExecutedInstructions(tx)) {
    if (instruction.programId !== programId) continue;
    const kind = loggerKind(instruction.data);
    if (kind === null) {
      invocations.push({
        phoenixInstructionIndex: invocations.length,
        path: instruction.path,
        events: [],
        calls: [],
      });
      continue;
    }
    const owner = invocations.findLast((candidate) => isAncestor(candidate.path, instruction.path));
    if (owner === undefined) {
      throw new DecodeError(
        `transaction ${signature}: logger at path [${instruction.path.join(",")}] has no emitting Phoenix instruction`,
      );
    }
    owner.calls.push({ kind, payload: instruction.data.subarray(8) });
  }

  return {
    signature,
    slot: tx.slot,
    blockTime: tx.blockTime,
    invocations: invocations.map(({ calls, ...invocation }) => ({
      ...invocation,
      events: decodeLoggerCalls(
        calls,
        `transaction ${signature} instruction [${invocation.path.join(",")}]`,
      ),
    })),
  };
}
