import { isWalletAddress } from "@receipts/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { shortAddress, VENUE_NAMES } from "@/lib/profile";
import { type Receipt, receiptHeadline, receiptShareText, shareOnXUrl } from "@/lib/receipt";
import { findWalletReceipt, loadWalletProfiles } from "@/lib/walletProfiles";
import { PositionDetails, VerificationPanel } from "../ProfileView";
import profileStyles from "../profile.module.css";
import styles from "./receipt.module.css";

export const dynamic = "force-dynamic";

async function loadReceipt(wallet: string, position: string): Promise<Receipt | null> {
  if (!isWalletAddress(wallet)) return null;
  const profiles = await loadWalletProfiles(wallet);
  return profiles === null ? null : findWalletReceipt(profiles, position);
}

export async function generateMetadata({
  params,
}: PageProps<"/[wallet]/[position]">): Promise<Metadata> {
  const { wallet, position } = await params;
  const receipt = await loadReceipt(wallet, position);
  if (receipt === null) return { title: "Receipts" };
  const title = `${receiptHeadline(receipt)} ${receipt.position.net} by ${shortAddress(wallet)} | Receipts`;
  const description = receiptShareText(receipt);
  return {
    title,
    description,
    openGraph: { title, description },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function ReceiptPage({ params }: PageProps<"/[wallet]/[position]">) {
  const { wallet, position: positionId } = await params;
  if (!isWalletAddress(wallet)) notFound();
  // A receipt link to a wallet this server has not fetched yet: the profile
  // page fetches it, and the receipt resolves on the next visit.
  const profiles = await loadWalletProfiles(wallet);
  if (profiles === null) redirect(`/${wallet}`);
  const receipt = findWalletReceipt(profiles, positionId);
  if (receipt === null) notFound();

  const { profile, position } = receipt;
  const { totals } = profile;
  return (
    <main className="page">
      <p className={profileStyles.crumb}>
        <Link href="/">Receipts</Link> / <Link href={`/${wallet}`}>{shortAddress(wallet)}</Link> /
        receipt
      </p>

      <article className={styles.receipt}>
        <p className={styles.kicker}>
          {VENUE_NAMES[profile.venue]}, {position.closed ? "closed position" : "open position"}
          {position.liquidated && <span className={profileStyles.tag}>liquidated</span>}
        </p>
        <h1 className={styles.headline}>{receiptHeadline(receipt)}</h1>
        <p className={`${styles.net} num ${position.tone}`}>{position.net}</p>
        <p className="muted">
          {position.closed
            ? `Net PnL after fees and ${profile.venue === "jupiter" ? "borrow fees" : "funding"}.`
            : "Realized so far, after fees. The open part is not counted."}
        </p>
        <dl className={styles.facts}>
          <div>
            <dt>Entry</dt>
            <dd className="num">{position.entry}</dd>
          </div>
          <div>
            <dt>Exit</dt>
            <dd className="num">{position.exit ?? "still open"}</dd>
          </div>
          <div>
            <dt>Opened</dt>
            <dd className="num">{position.opened}</dd>
          </div>
          <div>
            <dt>{position.closed ? "Closed" : "Last fill"}</dt>
            <dd className="num">{position.lastFill}</dd>
          </div>
        </dl>
        <div className={styles.details}>
          <PositionDetails venue={profile.venue} position={position} />
        </div>
      </article>

      <section className={styles.section}>
        <VerificationPanel profile={profile} />
      </section>

      <section className={styles.section}>
        <h2>The rest of the record</h2>
        <p>
          A receipt is one trade. This wallet closed {totals.closed} positions on{" "}
          {VENUE_NAMES[profile.venue]}: <span className="gain">{totals.winners} winners</span> and{" "}
          <span className="loss">{totals.losers} losers</span>, for{" "}
          <span className={`num ${totals.netTone}`}>{totals.net}</span> net.{" "}
          <Link href={`/${wallet}`}>See every position</Link>.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Share</h2>
        <p className="muted">
          The post carries the full record next to this trade, and the link opens this page.
        </p>
        <a
          className={styles.shareButton}
          href={shareOnXUrl(receipt)}
          target="_blank"
          rel="noreferrer"
        >
          Post on X
        </a>
      </section>

      <section className={styles.section}>
        <h2>Check it yourself</h2>
        <p className="muted">
          Run the open-source verifier against any Solana RPC and you get the same numbers without
          trusting this site:
        </p>
        <pre className={profileStyles.command}>
          <code>pnpm --filter @receipts/verifier verify {wallet}</code>
        </pre>
      </section>

      <footer className={profileStyles.footer}>
        <p className="muted">
          Receipts reads public Solana data and never places trades. Past PnL is not financial
          advice.
        </p>
      </footer>
    </main>
  );
}
