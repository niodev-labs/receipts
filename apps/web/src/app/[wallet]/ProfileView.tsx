import Link from "next/link";
import type { ReactNode } from "react";
import type { Profile, ProfilePosition } from "@/lib/profile";
import { receiptPath } from "@/lib/receipt";
import styles from "./profile.module.css";

export const solscan = (kind: "tx" | "account", id: string) => `https://solscan.io/${kind}/${id}`;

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
        <p>
          All {checks.fills} fills were rebuilt from raw Solana transactions. Every position
          transition matches the PnL records Phoenix writes on chain
          {checks.apiMatched !== null &&
            `, and all ${checks.apiMatched} fills match Phoenix's own trade history`}
          .
        </p>
      ) : (
        <>
          <p>
            The rebuilt history does not fully agree with Phoenix. The numbers below are what the
            verifier recomputed; every disagreement is listed.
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
        <dt>Funding</dt>
        <dd className="num">{totals.funding}</dd>
      </div>
    </dl>
  );
}

export function PositionDetails({ position }: { position: ProfilePosition }) {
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
          <dt>Funding</dt>
          <dd className="num">{position.funding}</dd>
        </div>
        <div>
          <dt>Largest size</dt>
          <dd className="num">
            {position.peakSize} {position.market}
          </dd>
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

function PositionRow({ wallet, position }: { wallet: string; position: ProfilePosition }) {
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
        <PositionDetails position={position} />
        <p className={styles.receiptLink}>
          <Link href={receiptPath(wallet, position.id)}>Open the receipt for this position</Link>
        </p>
      </div>
    </details>
  );
}

export function ProfileView({ profile, children }: { profile: Profile; children: ReactNode }) {
  const synced = `${profile.syncedAt.slice(0, 16).replace("T", " ")} UTC`;
  return (
    <main className="page">
      <p className={styles.crumb}>
        <Link href="/">Receipts</Link> / Phoenix perps
      </p>
      <header className={styles.header}>
        <h1 className={`${styles.title} num`}>{profile.wallet}</h1>
        <p className="muted">
          Trader account{" "}
          <a className="num" href={solscan("account", profile.traderAccount)}>
            {profile.traderAccount}
          </a>
        </p>
      </header>

      {profile.checks.fills === 0 && profile.checks.problems.length === 0 ? (
        <section className={styles.panel}>
          <p className={styles.status}>No Phoenix trades</p>
          <p>
            This wallet's default Phoenix trader account has no fills, so there is nothing to
            verify. Isolated subaccounts are not read yet.
          </p>
        </section>
      ) : (
        <>
          <VerificationPanel profile={profile} />
          <Totals profile={profile} />
          <section className={styles.section}>
            <h2>
              Positions <span className="muted">{profile.positions.length}, newest first</span>
            </h2>
            <p className="muted">
              Every position this wallet opened on Phoenix, winners and losers. Open one to see its
              fills and the transactions they came from.
            </p>
            <div className={styles.positions}>
              {profile.positions.map((position) => (
                <PositionRow key={position.id} wallet={profile.wallet} position={position} />
              ))}
            </div>
          </section>
        </>
      )}

      <section className={styles.section}>
        <h2>Check it yourself</h2>
        <p className="muted">
          These numbers come from the open-source verifier. Run it against any Solana RPC and you
          get the same result without trusting this site:
        </p>
        <pre className={styles.command}>
          <code>pnpm --filter @receipts/verifier verify {profile.wallet}</code>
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
