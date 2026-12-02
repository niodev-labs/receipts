import Link from "next/link";
import type { ReactNode } from "react";
import { type Profile, type ProfilePosition, VENUE_NAMES, type Venue } from "@/lib/profile";
import { receiptPath } from "@/lib/receipt";
import styles from "./profile.module.css";

export // Jupiter charges a borrow fee where Phoenix settles funding; both are signed amounts.
const FUNDING_LABEL: Record<Venue, string> = { phoenix: "Funding", jupiter: "Borrow fees" };

const solscan = (kind: "tx" | "account", id: string) => `https://solscan.io/${kind}/${id}`;

export function VerificationPanel({ profile }: { profile: Profile }) {
  const { checks } = profile;
  return (
    <section
      className={`${styles.panel} ${profile.verified ? styles.verified : styles.unverified}`}
      aria-label="Verification"
    >
      <p className={styles.status}>
        <span className={styles.statusDot} aria-hidden />
        {profile.verified ? "Verified" : "Not verified"}
      </p>
      {profile.verified ? (
        <p>{checks.summary}</p>
      ) : (
        <>
          <p>
            The rebuilt history does not fully agree with {VENUE_NAMES[profile.venue]}'s own
            records. The numbers below are what the verifier recomputed; every disagreement is
            listed.
          </p>
          <ul className={styles.problems}>
            {checks.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Totals({ profile }: { profile: Profile }) {
  const { totals } = profile;
  return (
    <dl className={styles.totals}>
      <div className={styles.totalMain}>
        <dt>Net realized PnL</dt>
        <dd className={`num ${totals.netTone}`}>{totals.net}</dd>
      </div>
      <div>
        <dt>Closed positions</dt>
        <dd className="num">{totals.closed}</dd>
      </div>
      <div>
        <dt>Winners / losers</dt>
        <dd className="num">
          <span className="gain">{totals.winners}</span>
          {" / "}
          <span className="loss">{totals.losers}</span>
        </dd>
      </div>
      <div>
        <dt>Fees paid</dt>
        <dd className="num">{totals.fees}</dd>
      </div>
      <div>
        <dt>{FUNDING_LABEL[profile.venue]}</dt>
        <dd className="num">{totals.funding}</dd>
      </div>
    </dl>
  );
}

export function PositionDetails({ venue, position }: { venue: Venue; position: ProfilePosition }) {
  return (
    <>
      <dl className={styles.breakdown}>
        <div>
          <dt>Realized</dt>
          <dd className="num">{position.realized}</dd>
        </div>
        <div>
          <dt>Fees</dt>
          <dd className="num">{position.fees}</dd>
        </div>
        <div>
          <dt>{FUNDING_LABEL[venue]}</dt>
          <dd className="num">{position.funding}</dd>
        </div>
        <div>
          <dt>Largest size</dt>
          <dd className="num">{position.peakSize}</dd>
        </div>
      </dl>
      <div className={styles.fillsScroll}>
        <table className={styles.fills}>
          <thead>
            <tr>
              <th>Time</th>
              <th>Side</th>
              <th>Size</th>
              <th>Price</th>
              <th>Fee</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {position.fills.map((fill) => (
              <tr key={`${fill.signature}-${fill.side}-${fill.size}`}>
                <td className="muted">{fill.time}</td>
                <td>
                  {fill.side} <span className="muted">{fill.role}</span>
                  {fill.liquidation && <span className={styles.tag}>liquidation</span>}
                </td>
                <td className="num">{fill.size}</td>
                <td className="num">{fill.price}</td>
                <td className="num">{fill.fee}</td>
                <td className="num">
                  <a href={solscan("tx", fill.signature)} target="_blank" rel="noreferrer">
                    {fill.signature.slice(0, 8)}…
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PositionRow({ profile, position }: { profile: Profile; position: ProfilePosition }) {
  return (
    <details className={styles.position}>
      <summary className={styles.positionSummary}>
        <span className={`${styles.cell} muted`}>{position.opened.slice(0, 10)}</span>
        <span className={styles.cell}>
          <strong>{position.market}</strong> <span className="muted">{position.direction}</span>
          {position.liquidated && <span className={styles.tag}>liquidated</span>}
          {!position.closed && <span className={styles.tag}>open</span>}
        </span>
        <span className={`${styles.cell} num`}>
          {position.entry} → {position.exit ?? "open"}
        </span>
        <span className={`${styles.cell} ${styles.net} num ${position.tone}`}>
          {position.closed ? position.net : `${position.net} so far`}
        </span>
      </summary>
      <div className={styles.positionBody}>
        <PositionDetails venue={profile.venue} position={position} />
        <p className={styles.receiptLink}>
          <Link href={receiptPath(profile.wallet, position.id)}>
            Open the receipt for this position
          </Link>
        </p>
      </div>
    </details>
  );
}

function AccountsLine({ profile }: { profile: Profile }) {
  const [first] = profile.accounts;
  if (profile.venue === "phoenix" && first !== undefined) {
    return (
      <p className="muted">
        Trader account{" "}
        <a className="num" href={solscan("account", first)}>
          {first}
        </a>
      </p>
    );
  }
  return (
    <p className="muted">
      {profile.accounts.length} position accounts:{" "}
      {profile.accounts.map((account, i) => (
        <span key={account}>
          {i > 0 && ", "}
          <a className="num" href={solscan("account", account)}>
            {account.slice(0, 6)}…
          </a>
        </span>
      ))}
    </p>
  );
}

export function VenueSection({ profile }: { profile: Profile }) {
  const venue = VENUE_NAMES[profile.venue];
  return (
    <section className={styles.venue} aria-label={venue}>
      <header className={styles.venueHeader}>
        <h2>{venue}</h2>
        <AccountsLine profile={profile} />
      </header>
      <VerificationPanel profile={profile} />
      <Totals profile={profile} />
      <section className={styles.section}>
        <h3>
          Positions <span className="muted">{profile.positions.length}, newest first</span>
        </h3>
        <p className="muted">
          Every position this wallet opened on {venue}, winners and losers. Open one to see its
          trades and the transactions they came from.
        </p>
        <div className={styles.positions}>
          {profile.positions.map((position) => (
            <PositionRow key={position.id} profile={profile} position={position} />
          ))}
        </div>
      </section>
    </section>
  );
}

export function ProfileView({
  wallet,
  syncedAt,
  active,
  inactive,
  children,
}: {
  wallet: string;
  syncedAt: string;
  /** Venues where the wallet traded. */
  active: Profile[];
  /** Venue names with no trades, or not fetched yet, as one-line notes. */
  inactive: string[];
  children: ReactNode;
}) {
  const synced = `${syncedAt.slice(0, 16).replace("T", " ")} UTC`;
  return (
    <main className="page">
      <p className={styles.crumb}>
        <Link href="/">Receipts</Link> / perps history
      </p>
      <header className={styles.header}>
        <h1 className={`${styles.title} num`}>{wallet}</h1>
      </header>

      {active.length === 0 && (
        <section className={styles.panel}>
          <p className={styles.status}>No perps trades found</p>
          <p>
            This wallet has no trades on Phoenix (default trader account) or Jupiter Perps, so there
            is nothing to verify.
          </p>
        </section>
      )}
      {active.map((profile) => (
        <VenueSection key={profile.venue} profile={profile} />
      ))}
      {inactive.length > 0 && active.length > 0 && (
        <ul className={`${styles.inactive} muted`}>
          {inactive.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <section className={styles.section}>
        <h2>Check it yourself</h2>
        <p className="muted">
          These numbers come from the open-source verifier. Run it against any Solana RPC and you
          get the same result without trusting this site:
        </p>
        <pre className={styles.command}>
          <code>pnpm --filter @receipts/verifier verify {wallet}</code>
        </pre>
      </section>

      <footer className={styles.footer}>
        <p>
          History fetched {synced}. {children}
        </p>
        <p className="muted">
          Receipts reads public Solana data and never places trades. Past PnL is not financial
          advice.
        </p>
      </footer>
    </main>
  );
}
