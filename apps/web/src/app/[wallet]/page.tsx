import { isWalletAddress } from "@receipts/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { shortAddress, VENUE_NAMES } from "@/lib/profile";
import { activeProfiles, loadWalletProfiles } from "@/lib/walletProfiles";
import { ProfileView } from "./ProfileView";
import styles from "./profile.module.css";
import { WalletSync } from "./WalletSync";

// Profiles read the on-disk cache, which changes as wallets sync.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[wallet]">): Promise<Metadata> {
  const { wallet } = await params;
  return {
    title: isWalletAddress(wallet)
      ? `${shortAddress(wallet)} perps history | Receipts`
      : "Receipts",
  };
}

export default async function WalletPage({ params }: PageProps<"/[wallet]">) {
  const { wallet } = await params;

  if (!isWalletAddress(wallet)) {
    return (
      <main className="page">
        <p className={styles.crumb}>
          <Link href="/">Receipts</Link>
        </p>
        <h1 className={styles.title}>Not a Solana address</h1>
        <p className="muted">
          <code>{wallet}</code> is not a base58 Solana address. Paste the wallet that trades on
          Phoenix or Jupiter Perps.
        </p>
      </main>
    );
  }

  const profiles = await loadWalletProfiles(wallet);
  if (profiles === null) {
    return (
      <main className="page">
        <p className={styles.crumb}>
          <Link href="/">Receipts</Link>
        </p>
        <h1 className={styles.title}>{shortAddress(wallet)}</h1>
        <p className="muted">
          First look-up of this wallet. Receipts is reading its Phoenix and Jupiter Perps history
          straight from Solana: every transaction that touched its trader and position accounts,
          plus the Phoenix maker fills that happened in other traders' transactions. On the public
          RPC this takes a few minutes for an active wallet.
        </p>
        <WalletSync wallet={wallet} startImmediately />
      </main>
    );
  }

  const active = activeProfiles(profiles);
  const inactive: string[] = [];
  for (const profile of [profiles.phoenix, profiles.jupiter]) {
    if (profile !== null && !active.includes(profile)) {
      inactive.push(`No trades on ${VENUE_NAMES[profile.venue]}.`);
    }
  }
  if (profiles.jupiter === null) {
    inactive.push("Jupiter Perps history not fetched yet. Refresh to read it.");
  }
  return (
    <ProfileView wallet={wallet} syncedAt={profiles.syncedAt} active={active} inactive={inactive}>
      <WalletSync wallet={wallet} startImmediately={false} />
    </ProfileView>
  );
}
