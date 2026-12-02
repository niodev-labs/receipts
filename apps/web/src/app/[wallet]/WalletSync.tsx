"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import styles from "./profile.module.css";

interface SyncStatus {
  status: "idle" | "queued" | "running" | "done" | "failed";
  progress: string[];
  error: string | null;
}

const POLL_MS = 1500;

/**
 * Starts or joins the server-side fetch of a wallet's history and shows its
 * progress lines. When the fetch finishes, the server page re-renders from
 * the stored history.
 */
export function WalletSync({
  wallet,
  startImmediately,
}: {
  wallet: string;
  startImmediately: boolean;
}) {
  const router = useRouter();
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const endpoint = `/api/wallets/${wallet}/sync`;

  const start = useCallback(async () => {
    const response = await fetch(endpoint, { method: "POST" });
    setSync((await response.json()) as SyncStatus);
  }, [endpoint]);

  useEffect(() => {
    if (startImmediately) void start();
  }, [startImmediately, start]);

  const active = sync?.status === "queued" || sync?.status === "running";
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      const response = await fetch(endpoint);
      const next = (await response.json()) as SyncStatus;
      setSync(next);
      if (next.status === "done") router.refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, endpoint, router]);

  if (sync === null || sync.status === "idle" || sync.status === "done") {
    if (startImmediately) return <p className={styles.syncLine}>Starting…</p>;
    return (
      <button type="button" className={styles.syncButton} onClick={() => void start()}>
        Fetch new transactions
      </button>
    );
  }

  return (
    <div className={styles.syncBox} aria-live="polite">
      <ol className={styles.syncLog}>
        {sync.progress.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {active && <li className={styles.syncPending}>working…</li>}
      </ol>
      {sync.status === "failed" && (
        <>
          <p className="loss">The fetch failed: {sync.error}</p>
          <button type="button" className={styles.syncButton} onClick={() => void start()}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}
