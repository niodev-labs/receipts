import type { Profile, ProfilePosition } from "./profile";
import { SITE_URL } from "./site";

export interface Receipt {
  profile: Profile;
  position: ProfilePosition;
}

export function findReceipt(profile: Profile, positionId: string): Receipt | null {
  const position = profile.positions.find((p) => p.id === positionId);
  return position === undefined ? null : { profile, position };
}

export function receiptPath(wallet: string, positionId: string): string {
  return `/${wallet}/${positionId}`;
}

/** One line for the headline of the page and the preview image. */
export function receiptHeadline({ position }: Receipt): string {
  return `${position.market} ${position.direction}`;
}

/**
 * Text for the post a trader shares. It always carries the full record next
 * to the single trade, so a receipt cannot be used to hide the losing ones,
 * and it claims verification only when the history verified.
 */
export function receiptShareText({ profile, position }: Receipt): string {
  const trade = position.closed
    ? `${position.market} ${position.direction} on Phoenix: ${position.net} net after fees and funding.`
    : `Open ${position.market} ${position.direction} on Phoenix: ${position.net} realized so far.`;
  const { totals } = profile;
  const record = `Full record: ${totals.closed} closed, ${totals.winners} winners, ${totals.losers} losers, ${totals.net} net.`;
  const proof = profile.verified
    ? "Rebuilt from raw Solana transactions and checked against Phoenix."
    : "";
  return [trade, record, proof].filter((line) => line !== "").join("\n");
}

export function shareOnXUrl(receipt: Receipt): string {
  const url = new URL(receiptPath(receipt.profile.wallet, receipt.position.id), SITE_URL);
  const intent = new URL("https://x.com/intent/post");
  intent.searchParams.set("text", receiptShareText(receipt));
  intent.searchParams.set("url", url.toString());
  return intent.toString();
}
