import { extractTraderActivity, type TraderActivity } from "./activity.js";
import { type ApiFillRecord, type CrossCheck, crossCheckFills } from "./crossCheck.js";
import { type Rebuild, rebuildPositions } from "./positions.js";
import {
  type DecodedTransaction,
  decodePhoenixTransaction,
  type RpcTransaction,
} from "./transaction.js";

export interface VerificationInput {
  traderAccount: string;
  /** Raw `getTransaction` responses, oldest first. */
  transactions: RpcTransaction[];
  /** Phoenix API trade history for the same account. Omit to skip the cross-check. */
  apiFills?: ApiFillRecord[];
}

export interface VerificationReport extends Rebuild {
  activity: TraderActivity;
  crossCheck: CrossCheck | null;
  /** True only when recomputation and the program agree on every fill and the API agrees too. */
  verified: boolean;
}

/** Everything the verifier does, without any network access. */
export function verifyTrader(input: VerificationInput): VerificationReport {
  const decoded: DecodedTransaction[] = input.transactions.map((tx) =>
    decodePhoenixTransaction(tx),
  );
  const activity = extractTraderActivity(decoded, input.traderAccount);
  const rebuild = rebuildPositions(activity);
  const crossCheck =
    input.apiFills === undefined
      ? null
      : crossCheckFills(activity.fills, input.apiFills, activity.markets);
  const apiAgrees =
    crossCheck === null ||
    (crossCheck.mismatches.length === 0 &&
      crossCheck.missingFromApi.length === 0 &&
      crossCheck.missingOnChain.length === 0);
  return {
    ...rebuild,
    activity,
    crossCheck,
    verified:
      rebuild.discrepancies.length === 0 && rebuild.unattributedFunding.length === 0 && apiAgrees,
  };
}
