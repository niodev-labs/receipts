import type { ApiFill, PhoenixApi } from "./phoenixApi.js";
import type { SolanaRpc } from "./rpc.js";
import { deriveTraderAccount } from "./traderAccounts.js";

export interface TraderHistory {
  wallet: string;
  traderAccount: string;
  /** Raw `getTransaction` responses for every successful transaction, in ledger order. */
  transactions: unknown[];
  /** Signatures that failed on chain; they change no state and are not decoded. */
  failedSignatures: string[];
  /** Signatures that only the API pointed to; the trader account's own history lacks them. */
  apiOnlySignatures: string[];
  apiFills: ApiFill[];
}

interface Located {
  signature: string;
  slot: number;
  /** Position inside the slot when known (the API reports it for fills). */
  slotIndex: number | null;
}

/**
 * Pull everything the verifier needs for one wallet's default trader account.
 *
 * The trader account's signature history covers transactions the trader
 * signed, but not fills where the trader was the resting maker: those happen
 * in the taker's transaction, which does not list the maker's account. The
 * API's fill list names those transactions, so its signatures are added. The
 * API is only used as an index here; every number still comes from the
 * transaction bytes, and the verifier checks that consecutive fills chain.
 */
export async function fetchTraderHistory(
  rpc: SolanaRpc,
  api: PhoenixApi,
  wallet: string,
  onProgress: (message: string) => void = () => {},
): Promise<TraderHistory> {
  const traderAccount = await deriveTraderAccount(wallet);
  onProgress(`trader account ${traderAccount}`);
  const accountSignatures = await rpc.getAllSignatures(traderAccount);
  const apiFills = await api.getAllFills(traderAccount);
  onProgress(
    `${accountSignatures.length} transactions touch the account, ${apiFills.length} fills in the Phoenix API`,
  );

  const failedSignatures = accountSignatures.filter((s) => s.err !== null).map((s) => s.signature);
  const located = new Map<string, Located>();
  // getSignaturesForAddress is newest first; walking it backwards keeps
  // ledger order for signatures that share a slot.
  for (const s of [...accountSignatures].reverse()) {
    if (s.err === null)
      located.set(s.signature, { signature: s.signature, slot: s.slot, slotIndex: null });
  }
  const apiOnlySignatures: string[] = [];
  for (const fill of apiFills) {
    if (fill.signature === null) continue;
    const known = located.get(fill.signature);
    if (known) {
      known.slotIndex = fill.slotIndex;
      continue;
    }
    located.set(fill.signature, {
      signature: fill.signature,
      slot: fill.slot,
      slotIndex: fill.slotIndex,
    });
    apiOnlySignatures.push(fill.signature);
  }
  const ordered = [...located.values()]
    .map((entry, insertion) => ({ entry, insertion }))
    .sort(
      (a, b) =>
        a.entry.slot - b.entry.slot ||
        (a.entry.slotIndex !== null && b.entry.slotIndex !== null
          ? a.entry.slotIndex - b.entry.slotIndex
          : a.insertion - b.insertion),
    )
    .map(({ entry }) => entry.signature);
  onProgress(
    `${ordered.length} transactions to decode (${apiOnlySignatures.length} found only through the API)`,
  );

  const transactions: unknown[] = [];
  for (const [i, signature] of ordered.entries()) {
    const tx = await rpc.getTransaction(signature);
    if (tx === null) throw new Error(`RPC has no record of transaction ${signature}`);
    transactions.push(tx);
    if ((i + 1) % 25 === 0) onProgress(`fetched ${i + 1}/${ordered.length} transactions`);
  }
  return { wallet, traderAccount, transactions, failedSignatures, apiOnlySignatures, apiFills };
}
