import { isWalletAddress } from "@receipts/sdk";
import { ImageResponse } from "next/og";
import { buildProfile, shortAddress, type Tone } from "@/lib/profile";
import { findReceipt, receiptHeadline } from "@/lib/receipt";
import { readStoredWallet } from "@/lib/walletStore";

export const alt = "A verified Phoenix perps position";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Same palette as globals.css; the image renderer does not read CSS variables.
const COLORS = {
  bg: "#0c0d0f",
  border: "#262a30",
  text: "#e8eaed",
  muted: "#8b929c",
  gain: "#3ccf8e",
  loss: "#ff5d5d",
};

const toneColor = (tone: Tone) =>
  tone === "gain" ? COLORS.gain : tone === "loss" ? COLORS.loss : COLORS.text;

export default async function ReceiptImage({
  params,
}: {
  params: Promise<{ wallet: string; position: string }>;
}) {
  const { wallet, position: positionId } = await params;
  const stored = isWalletAddress(wallet) ? await readStoredWallet(wallet) : null;
  const receipt =
    stored === null
      ? null
      : findReceipt(buildProfile(wallet, stored.syncedAt, stored.history), positionId);
  if (receipt === null) {
    return new Response(`no stored position ${positionId} for ${wallet}`, { status: 404 });
  }

  const { profile, position } = receipt;
  const { totals } = profile;
  const verdict = profile.verified ? "VERIFIED ON CHAIN" : "NOT VERIFIED";
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 64,
        background: COLORS.bg,
        color: COLORS.text,
        fontSize: 32,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>Receipts</div>
        <div
          style={{
            display: "flex",
            padding: "8px 20px",
            border: `2px solid ${profile.verified ? COLORS.gain : COLORS.loss}`,
            borderRadius: 999,
            color: profile.verified ? COLORS.gain : COLORS.loss,
            fontSize: 24,
            fontWeight: 700,
          }}
        >
          {verdict}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", color: COLORS.muted }}>
          {`Phoenix perps, ${position.closed ? "closed" : "open"}${position.liquidated ? ", liquidated" : ""}`}
        </div>
        <div style={{ display: "flex", fontSize: 56, fontWeight: 700 }}>
          {receiptHeadline(receipt)}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 150,
            fontWeight: 700,
            lineHeight: 1.05,
            color: toneColor(position.tone),
          }}
        >
          {position.net}
        </div>
        <div style={{ display: "flex", color: COLORS.muted }}>
          {`entry ${position.entry}  →  exit ${position.exit ?? "open"}   ·   net of fees and funding`}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          paddingTop: 24,
          borderTop: `2px solid ${COLORS.border}`,
          fontSize: 28,
        }}
      >
        <div style={{ display: "flex", color: COLORS.muted }}>{shortAddress(wallet)}</div>
        <div style={{ display: "flex", gap: 12 }}>
          <span style={{ color: COLORS.muted }}>Full record:</span>
          <span style={{ color: COLORS.gain }}>{`${totals.winners}W`}</span>
          <span style={{ color: COLORS.loss }}>{`${totals.losers}L`}</span>
          <span style={{ color: toneColor(totals.netTone) }}>{totals.net}</span>
        </div>
      </div>
    </div>,
    size,
  );
}
