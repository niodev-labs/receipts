import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { isWalletAddress, type JupiterHistory, type TraderHistory } from "@receipts/sdk";

/**
 * Raw history of a wallet someone looked up, as fetched from the RPC and the
 * Phoenix API. The verified report is not stored: it is recomputed from this
 * on every view, so a verifier fix applies to every stored wallet at once.
 */
export interface StoredWallet {
  syncedAt: string;
  history: TraderHistory;
  /** Absent in wallets stored before Jupiter Perps was supported, until the next sync. */
  jupiter?: JupiterHistory;
}

const DATA_DIR = process.env.RECEIPTS_DATA_DIR ?? path.join(process.cwd(), ".data", "wallets");

function walletPath(wallet: string): string {
  if (!isWalletAddress(wallet)) throw new Error(`not a Solana address: ${wallet}`);
  return path.join(DATA_DIR, `${wallet}.json`);
}

export async function readStoredWallet(wallet: string): Promise<StoredWallet | null> {
  try {
    return JSON.parse(await readFile(walletPath(wallet), "utf8")) as StoredWallet;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeStoredWallet(
  wallet: string,
  history: TraderHistory,
  jupiter: JupiterHistory,
): Promise<void> {
  const target = walletPath(wallet);
  await mkdir(DATA_DIR, { recursive: true });
  const stored: StoredWallet = { syncedAt: new Date().toISOString(), history, jupiter };
  // Write then rename, so a page never reads a half-written file.
  const partial = `${target}.partial`;
  await writeFile(partial, JSON.stringify(stored));
  await rename(partial, target);
}
