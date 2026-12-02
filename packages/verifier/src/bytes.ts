import { base58 } from "@scure/base";

export class DecodeError extends Error {
  override name = "DecodeError";
}

/**
 * Little-endian reader over Borsh-encoded bytes. Every integer wider than 32
 * bits comes back as a bigint so no amount ever passes through a float.
 */
export class ByteReader {
  private offset = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get position(): number {
    return this.offset;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private take(length: number): number {
    if (this.offset + length > this.bytes.length) {
      throw new DecodeError(
        `read of ${length} bytes at offset ${this.offset} exceeds buffer of ${this.bytes.length}`,
      );
    }
    const start = this.offset;
    this.offset += length;
    return start;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }

  i8(): number {
    return this.view.getInt8(this.take(1));
  }

  u16(): number {
    return this.view.getUint16(this.take(2), true);
  }

  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }

  i32(): number {
    return this.view.getInt32(this.take(4), true);
  }

  u64(): bigint {
    return this.view.getBigUint64(this.take(8), true);
  }

  i64(): bigint {
    return this.view.getBigInt64(this.take(8), true);
  }

  bool(): boolean {
    const value = this.u8();
    if (value > 1) {
      throw new DecodeError(`invalid bool byte ${value} at offset ${this.offset - 1}`);
    }
    return value === 1;
  }

  raw(length: number): Uint8Array {
    const start = this.take(length);
    return this.bytes.subarray(start, start + length);
  }

  pubkey(): string {
    return base58.encode(this.raw(32));
  }

  /** Phoenix symbols are 16 bytes, NUL padded. */
  symbol(): string {
    const raw = this.raw(16);
    const end = raw.indexOf(0);
    return new TextDecoder().decode(end === -1 ? raw : raw.subarray(0, end));
  }

  option<T>(read: () => T): T | null {
    const tag = this.u8();
    if (tag === 0) return null;
    if (tag === 1) return read();
    throw new DecodeError(`invalid option tag ${tag} at offset ${this.offset - 1}`);
  }
}
