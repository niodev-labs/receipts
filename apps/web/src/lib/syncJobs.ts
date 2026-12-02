import { DEFAULT_PHOENIX_API_URL, fetchTraderHistory, PhoenixApi, rpcFromEnv } from "@receipts/sdk";
import { writeStoredWallet } from "./walletStore";

export interface SyncJob {
  wallet: string;
  status: "queued" | "running" | "done" | "failed";
  progress: string[];
  error: string | null;
}

interface SyncState {
  jobs: Map<string, SyncJob>;
  /** Syncs run one after another: the public RPC rate-limits parallel fetches. */
  queue: Promise<void>;
}

// Kept on globalThis so the dev server's module reloads do not drop running jobs.
const globalSync = globalThis as { receiptsSync?: SyncState };
globalSync.receiptsSync ??= { jobs: new Map(), queue: Promise.resolve() };
const state: SyncState = globalSync.receiptsSync;

async function runSync(job: SyncJob): Promise<void> {
  job.status = "running";
  try {
    const api = new PhoenixApi(process.env.PHOENIX_API_URL ?? DEFAULT_PHOENIX_API_URL);
    const history = await fetchTraderHistory(rpcFromEnv(), api, job.wallet, (message) => {
      job.progress.push(message);
    });
    await writeStoredWallet(job.wallet, history);
    job.status = "done";
  } catch (error) {
    job.status = "failed";
    job.error = error instanceof Error ? error.message : String(error);
  }
}

/** Start fetching a wallet's history, or join the fetch already queued or running. */
export function startSync(wallet: string): SyncJob {
  const existing = state.jobs.get(wallet);
  if (existing && (existing.status === "queued" || existing.status === "running")) return existing;
  const job: SyncJob = { wallet, status: "queued", progress: [], error: null };
  state.jobs.set(wallet, job);
  if ([...state.jobs.values()].some((other) => other !== job && other.status === "running")) {
    job.progress.push("waiting for another wallet's sync to finish");
  }
  state.queue = state.queue.then(() => runSync(job));
  return job;
}

export function getSyncJob(wallet: string): SyncJob | null {
  return state.jobs.get(wallet) ?? null;
}
