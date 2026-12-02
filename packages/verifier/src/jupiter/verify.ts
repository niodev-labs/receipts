import { sha256 } from "@noble/hashes/sha2.js";
import { base64 } from "@scure/base";
import { ByteReader } from "../bytes.ts";
import type { RpcTransaction } from "../transaction.ts";
import { decodeJupiterTradeEvents, type JupiterTradeEvent } from "./events.ts";
import {
  type JupiterDiscrepancy,
  type JupiterPosition,
  rebuildJupiterPositions,
} from "./positions.ts";

/** A position account as `getMultipleAccounts` returned it (encoding "base64"). */
export interface JupiterPositionAccount {
  address: string;
  /** Account data, base64. */
  data: string;
}

export interface JupiterVerificationInput {
  wallet: string;
  /** Raw `getTransaction` responses of every transaction that touched the wallet's position accounts, oldest first. */
  transactions: RpcTransaction[];
  /**
   * The wallet's position accounts, read before their signature history so
   * that no trade in the history is newer than the account state.
   */
  positionAccounts: JupiterPositionAccount[];
}

export interface JupiterVerificationReport {
  wallet: string;
  events: JupiterTradeEvent[];
  positions: JupiterPosition[];
  discrepancies: JupiterDiscrepancy[];
  /** Position accounts whose current size the replay reached exactly. */
  accountsMatched: number;
  verified: boolean;
}

const POSITION_DISCRIMINATOR = sha256(new TextEncoder().encode("account:Position")).subarray(0, 8);

interface PositionAccountState {
  owner: string;
  sizeUsd: bigint;
}

// Layout of the `Position` account in the on-chain IDL: discriminator, owner,
// pool, custody, collateralCustody, openTime, updateTime, side, price, sizeUsd, ...
function decodePositionAccount(account: JupiterPositionAccount): PositionAccountState {
  const reader = new ByteReader(base64.decode(account.data));
  const discriminator = reader.raw(8);
  if (!discriminator.every((byte, i) => byte === POSITION_DISCRIMINATOR[i])) {
    throw new Error(`account ${account.address} is not a Jupiter Perps Position account`);
  }
  const owner = reader.pubkey();
  reader.raw(32 * 3 + 8 * 2 + 1 + 8);
  return { owner, sizeUsd: reader.u64() };
}

/** Everything the Jupiter Perps verifier does, without any network access. */
export function verifyJupiterTrader(input: JupiterVerificationInput): JupiterVerificationReport {
  const events = input.transactions
    .flatMap((tx) => decodeJupiterTradeEvents(tx))
    .filter((event) => event.owner === input.wallet);
  const rebuild = rebuildJupiterPositions(events);
  const discrepancies = [...rebuild.discrepancies];

  let accountsMatched = 0;
  const accounts = new Set<string>();
  for (const account of input.positionAccounts) {
    accounts.add(account.address);
    const state = decodePositionAccount(account);
    if (state.owner !== input.wallet) {
      throw new Error(
        `position account ${account.address} belongs to ${state.owner}, not ${input.wallet}`,
      );
    }
    const replayed = rebuild.finalSizes.get(account.address) ?? 0n;
    if (replayed === state.sizeUsd) accountsMatched += 1;
    else {
      discrepancies.push({
        signature: "",
        positionKey: account.address,
        check: "accountSize",
        recomputed: replayed,
        onChain: state.sizeUsd,
      });
    }
  }
  // A traded position account that was not read cannot be checked for completeness.
  for (const [positionKey, size] of rebuild.finalSizes) {
    if (!accounts.has(positionKey)) {
      discrepancies.push({
        signature: "",
        positionKey,
        check: "accountSize",
        recomputed: size,
        onChain: null,
      });
    }
  }

  return {
    wallet: input.wallet,
    events,
    positions: rebuild.positions,
    discrepancies,
    accountsMatched,
    verified: discrepancies.length === 0,
  };
}
