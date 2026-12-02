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
  private nextCallAt = 0;

  /**
   * `minIntervalMs` spaces out calls; the public mainnet endpoint needs a few
   * hundred milliseconds between `getTransaction` calls or it starts refusing.
   * The URL is never included in errors because hosted RPC URLs carry API keys.
   */
  constructor(
    private readonly url: string,
    private readonly minIntervalMs = 0,
    private readonly maxAttempts = 8,
  ) {}

  private async throttle(): Promise<void> {
    const wait = this.nextCallAt - Date.now();
    this.nextCallAt = Math.max(Date.now(), this.nextCallAt) + this.minIntervalMs;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    let delayMs = 1000;
    for (let attempt = 1; ; attempt++) {
      await this.throttle();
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
        throw new RpcError(
          `${method} failed with HTTP ${response.status} after ${attempt} attempts`,
        );
      }
      const body = (await response.json()) as JsonRpcResponse<T>;
      if (body.error?.code === 429 && attempt < this.maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2;
        continue;
      }
      if (body.error) {
        throw new RpcError(`${method} failed: ${body.error.code} ${body.error.message}`);
      }
      if (body.result === undefined) {
        throw new RpcError(`${method} returned no result`);
      }
      return body.result;
    }
  }

  /** One page of the most recent signatures that touched `address`, newest first. */
  async getRecentSignatures(address: string, limit: number): Promise<SignatureInfo[]> {
    return this.call<SignatureInfo[]>("getSignaturesForAddress", [
      address,
      { limit, commitment: "finalized" },
    ]);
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

  /**
   * Account data, base64, of up to 100 accounts (null for one that does not
   * exist), and the slot the node read them at.
   */
  async getMultipleAccounts(
    addresses: string[],
  ): Promise<{ slot: number; accounts: (string | null)[] }> {
    const result = await this.call<{
      context: { slot: number };
      value: ({ data: [string, string] } | null)[];
    }>("getMultipleAccounts", [addresses, { encoding: "base64", commitment: "finalized" }]);
    return { slot: result.context.slot, accounts: result.value.map((a) => a?.data[0] ?? null) };
  }

  /** Raw `getTransaction` response, or null when the node has no record of it. */
  async getTransaction(signature: string): Promise<unknown> {
    return this.call<unknown>("getTransaction", [
      signature,
      { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "finalized" },
    ]);
  }
}

export const PUBLIC_MAINNET_RPC_URL = "https://api.mainnet-beta.solana.com";

/** RPC from `SOLANA_RPC_URL`, or the public endpoint with call spacing it tolerates. */
export function rpcFromEnv(env: Record<string, string | undefined> = process.env): SolanaRpc {
  const url = env.SOLANA_RPC_URL;
  return url ? new SolanaRpc(url) : new SolanaRpc(PUBLIC_MAINNET_RPC_URL, 400);
}
