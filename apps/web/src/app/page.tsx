import Link from "next/link";
import styles from "./home.module.css";

const EXAMPLES = [
  {
    wallet: "Cop5Rqd1ZJwRsGCHYtkscwVxKZi3PYfRGV3xtpn6xxRp",
    note: "6 positions in SOL and ZEC, 2 of them losers",
  },
  {
    wallet: "96GLv8FHdDH1UbkkqBwwqMi3j5duydiRZLr9WkmTPDEZ",
    note: "SOL, BTC, NEAR and TSLA, one position still open",
  },
];

export default function HomePage() {
  return (
    <main className="page">
      <p className={styles.brand}>Receipts</p>
      <h1 className={styles.headline}>Proof, not screenshots.</h1>
      <p className={styles.lede}>
        PnL screenshots are easy to fake, and nobody posts the losing ones. Receipts rebuilds a
        Phoenix perps trader's full history from raw Solana transactions, losers included, and
        checks every fill against Phoenix's own records.
      </p>

      <form className={styles.lookup} action="/lookup" method="get">
        <label htmlFor="wallet" className={styles.label}>
          Wallet that trades on Phoenix
        </label>
        <div className={styles.row}>
          <input
            id="wallet"
            name="wallet"
            className={`${styles.input} num`}
            placeholder="Solana address"
            autoComplete="off"
            spellCheck={false}
            required
          />
          <button type="submit" className={styles.button}>
            Check wallet
          </button>
        </div>
      </form>

      <section className={styles.examples}>
        <h2>Real wallets to try</h2>
        <ul>
          {EXAMPLES.map((example) => (
            <li key={example.wallet}>
              <Link href={`/${example.wallet}`} className="num">
                {example.wallet}
              </Link>
              <span className="muted">{example.note}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.how}>
        <h2>How a profile is checked</h2>
        <ol>
          <li>
            <strong>Read.</strong> Every transaction that touched the wallet's Phoenix trader
            account, plus the maker fills that happened inside other traders' transactions.
          </li>
          <li>
            <strong>Rebuild.</strong> Phoenix's events are decoded from the raw instruction bytes
            and every fill is replayed with integer math, no floating point.
          </li>
          <li>
            <strong>Cross-check.</strong> Each position change is compared with the PnL record
            Phoenix writes on chain, and each fill with Phoenix's trade history by fill ID. Any
            disagreement is shown on the profile.
          </li>
        </ol>
        <p className="muted">
          The verifier is open source and runs from the command line against any Solana RPC, so
          nobody has to trust this site.
        </p>
      </section>
    </main>
  );
}
