import { isWalletAddress } from "@receipts/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { buildProfile } from "@/lib/profile";
import { readStoredWallet } from "@/lib/walletStore";
import { ProfileView } from "./ProfileView";
import styles from "./profile.module.css";
import { WalletSync } from "./WalletSync";

// Profiles read the on-disk cache, which changes as wallets sync.
export const dynamic = "force-dynamic";

function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export async function generateMetadata({ params }: PageProps<"/[wallet]">): Promise<Metadata> {
  const { wallet } = await params;
  return {
    title: isWalletAddress(wallet)
      ? `${shortAddress(wallet)}: verified Phoenix PnL | Receipts`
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
          Phoenix.
        </p>
      </main>
    );
  }

  const stored = await readStoredWallet(wallet);
  if (stored === null) {
    return (
      <main className="page">
        <p className={styles.crumb}>
          <Link href="/">Receipts</Link>
        </p>
        <h1 className={styles.title}>{shortAddress(wallet)}</h1>
        <p className="muted">
          First look-up of this wallet. Receipts is reading its Phoenix history straight from
          Solana: every transaction that touched its trader account, plus the maker fills that
          happened in other traders' transactions. On the public RPC this takes a minute or two.
        </p>
        <WalletSync wallet={wallet} startImmediately />
      </main>
    );
  }

  return (
    <ProfileView profile={buildProfile(wallet, stored.syncedAt, stored.history)}>
      <WalletSync wallet={wallet} startImmediately={false} />
    </ProfileView>
  );
}
