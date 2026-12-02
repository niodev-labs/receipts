import {
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
} from "@solana/addresses";
import type { SolanaRpc } from "./rpc.ts";

export const JUPITER_PERPS_PROGRAM_ID = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
/** The JLP pool, the only pool of Jupiter Perps. https://dev.jup.ag/docs/perps */
export const JUPITER_PERPS_POOL = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";

export interface JupiterHistory {
  wallet: string;
  /** The wallet's position accounts that exist, read at `accountsSlot`. */
  positionAccounts: { address: string; data: string }[];
  accountsSlot: number;
  /** Raw `getTransaction` responses of every successful transaction up to `accountsSlot`, oldest first. */
  transactions: unknown[];
  failedSignatures: string[];
}

/** The pool's custodies, in the order the pool account lists them. */
async function poolCustodies(rpc: SolanaRpc): Promise<string[]> {
  const { accounts } = await rpc.getMultipleAccounts([JUPITER_PERPS_POOL]);
  const data = accounts[0];
  if (data == null) throw new Error(`Jupiter Perps pool ${JUPITER_PERPS_POOL} not found`);
  const bytes = Buffer.from(data, "base64");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Pool account: 8-byte discriminator, name (u32 length + bytes), custodies (u32 count + pubkeys).
  let offset = 8;
  offset += 4 + view.getUint32(offset, true);
  const count = view.getUint32(offset, true);
  offset += 4;
  const decoder = getAddressDecoder();
  const custodies: string[] = [];
  for (let i = 0; i < count; i++) {
    custodies.push(decoder.decode(bytes.subarray(offset, offset + 32)));
    offset += 32;
  }
  return custodies;
}

/**
 * Every position account a wallet can have: one per market custody,
 * collateral custody and side. Seeds: ["position", owner, pool, custody,
 * collateralCustody, side], side 1 = long, 2 = short.
 * https://dev.jup.ag/docs/perps/position-account
 */
async function candidatePositionAccounts(wallet: string, custodies: string[]): Promise<string[]> {
  const encoder = getAddressEncoder();
  const candidates: string[] = [];
  for (const custody of custodies) {
    for (const collateral of custodies) {
      for (const side of [1, 2]) {
        const [pda] = await getProgramDerivedAddress({
          programAddress: address(JUPITER_PERPS_PROGRAM_ID),
          seeds: [
            "position",
            encoder.encode(address(wallet)),
            encoder.encode(address(JUPITER_PERPS_POOL)),
            encoder.encode(address(custody)),
            encoder.encode(address(collateral)),
            new Uint8Array([side]),
          ],
        });
        candidates.push(pda);
      }
    }
  }
  return candidates;
}

/**
 * Pull a wallet's full Jupiter Perps history from the RPC alone. Jupiter
 * reuses one account per market, collateral and side and never closes it,
 * and every trade writes to it, keeper-executed ones included. So the
 * accounts' signature histories are complete. The accounts are read first,
 * and later transactions are left out, so the verifier can check that the
 * replay ends exactly at the state each account holds.
 */
export async function fetchJupiterHistory(
  rpc: SolanaRpc,
  wallet: string,
  onProgress: (message: string) => void = () => {},
  maxTransactions = Number.POSITIVE_INFINITY,
): Promise<JupiterHistory> {
  const custodies = await poolCustodies(rpc);
  const candidates = await candidatePositionAccounts(wallet, custodies);
  const positionAccounts: JupiterHistory["positionAccounts"] = [];
  let accountsSlot = 0;
  for (let i = 0; i < candidates.length; i += 100) {
    const batch = candidates.slice(i, i + 100);
    const { slot, accounts } = await rpc.getMultipleAccounts(batch);
    accountsSlot = Math.max(accountsSlot, slot);
    accounts.forEach((data, j) => {
      const account = batch[j];
      if (data != null && account !== undefined) positionAccounts.push({ address: account, data });
    });
  }
  onProgress(`${positionAccounts.length} Jupiter Perps position accounts`);

  const slots = new Map<string, number>();
  const failedSignatures: string[] = [];
  for (const account of positionAccounts) {
    // Newest first; walking it backwards keeps ledger order within a slot.
    for (const s of (await rpc.getAllSignatures(account.address)).reverse()) {
      if (s.slot > accountsSlot) continue;
      if (s.err !== null) failedSignatures.push(s.signature);
      else slots.set(s.signature, s.slot);
    }
  }
  const ordered = [...slots.entries()]
    .map(([signature, slot], insertion) => ({ signature, slot, insertion }))
    .sort((a, b) => a.slot - b.slot || a.insertion - b.insertion)
    .map((entry) => entry.signature);
  onProgress(`${ordered.length} transactions to decode`);
  if (ordered.length > maxTransactions) {
    throw new Error(
      `${wallet} has ${ordered.length} Jupiter Perps transactions, more than the ${maxTransactions} this server fetches; run the verifier CLI with a dedicated RPC instead`,
    );
  }

  const transactions: unknown[] = [];
  for (const [i, signature] of ordered.entries()) {
    const tx = await rpc.getTransaction(signature);
    if (tx === null) throw new Error(`RPC has no record of transaction ${signature}`);
    transactions.push(tx);
    if ((i + 1) % 25 === 0) onProgress(`fetched ${i + 1}/${ordered.length} transactions`);
  }
  return { wallet, positionAccounts, accountsSlot, transactions, failedSignatures };
}
