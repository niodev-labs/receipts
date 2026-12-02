import { buildJupiterProfile, buildPhoenixProfile, type Profile } from "./profile";
import { findReceipt, type Receipt } from "./receipt";
import { readStoredWallet } from "./walletStore";

export interface WalletProfiles {
  syncedAt: string;
  phoenix: Profile;
  /** Null for a wallet stored before Jupiter Perps was supported and not synced since. */
  jupiter: Profile | null;
}

/** Verify a stored wallet's history on every venue, or null if it was never fetched. */
export async function loadWalletProfiles(wallet: string): Promise<WalletProfiles | null> {
  const stored = await readStoredWallet(wallet);
  if (stored === null) return null;
  return {
    syncedAt: stored.syncedAt,
    phoenix: buildPhoenixProfile(wallet, stored.syncedAt, stored.history),
    jupiter:
      stored.jupiter === undefined
        ? null
        : buildJupiterProfile(wallet, stored.syncedAt, stored.jupiter),
  };
}

/** Venues with at least one trade, most active first. */
export function activeProfiles(profiles: WalletProfiles): Profile[] {
  return [profiles.phoenix, profiles.jupiter]
    .filter(
      (p): p is Profile => p !== null && (p.checks.trades > 0 || p.checks.problems.length > 0),
    )
    .sort((a, b) => b.checks.trades - a.checks.trades);
}

export function findWalletReceipt(profiles: WalletProfiles, positionId: string): Receipt | null {
  for (const profile of [profiles.phoenix, profiles.jupiter]) {
    const receipt = profile === null ? null : findReceipt(profile, positionId);
    if (receipt !== null) return receipt;
  }
  return null;
}
