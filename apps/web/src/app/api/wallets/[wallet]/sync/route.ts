import { isWalletAddress } from "@receipts/sdk";
import { getSyncJob, startSync } from "@/lib/syncJobs";

type Context = RouteContext<"/api/wallets/[wallet]/sync">;

function invalid(wallet: string): Response {
  return Response.json({ error: `not a Solana address: ${wallet}` }, { status: 400 });
}

/** Start fetching the wallet's Phoenix history, or join a fetch already in progress. */
export async function POST(_request: Request, context: Context): Promise<Response> {
  const { wallet } = await context.params;
  if (!isWalletAddress(wallet)) return invalid(wallet);
  return Response.json(startSync(wallet));
}

/** Status and progress lines of the wallet's latest sync. */
export async function GET(_request: Request, context: Context): Promise<Response> {
  const { wallet } = await context.params;
  if (!isWalletAddress(wallet)) return invalid(wallet);
  return Response.json(getSyncJob(wallet) ?? { wallet, status: "idle", progress: [], error: null });
}
