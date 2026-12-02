export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
}

export class RpcError extends Error {
  override name = "RpcError";
}

interface JsonRpcResponse<T> {
  result?: T;
  error?: { code: number; message: string };
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/**
 * Minimal Solana JSON-RPC client. Only the two read calls the verifier needs,
 * with backoff on rate limits because public endpoints throttle quickly.
 */
export class SolanaRpc {
  constructor(
    private readonly url: string,
    private readonly maxAttempts = 6,
  ) {}

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    let delayMs = 500;
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (RETRYABLE_STATUS.has(response.status) && attempt < this.maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2;
        continue;
      }
      if (!response.ok) {
        throw new RpcError(`${method} failed with HTTP ${response.status} from ${this.url}`);
      }
      const body = (await response.json()) as JsonRpcResponse<T>;
      if (body.error) {
        throw new RpcError(`${method} failed: ${body.error.code} ${body.error.message}`);
      }
      if (body.result === undefined) {
        throw new RpcError(`${method} returned no result`);
      }
      return body.result;
    }
  }

  /** Every signature that touched `address`, newest first, following pagination to the end. */
  async getAllSignatures(address: string): Promise<SignatureInfo[]> {
    const all: SignatureInfo[] = [];
    let before: string | undefined;
    for (;;) {
      const page = await this.call<SignatureInfo[]>("getSignaturesForAddress", [
        address,
        { limit: 1000, commitment: "finalized", ...(before ? { before } : {}) },
      ]);
      all.push(...page);
      const last = page.at(-1);
      if (page.length < 1000 || last === undefined) return all;
      before = last.signature;
    }
  }

  /** Raw `getTransaction` response, or null when the node has no record of it. */
  async getTransaction(signature: string): Promise<unknown> {
    return this.call<unknown>("getTransaction", [
      signature,
      { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "finalized" },
    ]);
  }
}
