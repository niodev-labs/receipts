import {
  type Address,
  address,
  getAddressEncoder,
  getProgramDerivedAddress,
  isAddress,
} from "@solana/addresses";

export const PHOENIX_PROGRAM_ID = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";

/**
 * Phoenix keeps each trader's positions in a PDA derived from the wallet, a
 * PDA index and a subaccount index. Seeds: ["trader", authority, pdaIndex,
 * subaccountIndex]. Source: rise-public ts/src/pdas.ts
 * (getPhoenixTraderSubaccountAddress).
 */
export async function deriveTraderAccount(
  wallet: string,
  traderPdaIndex = 0,
  subaccountIndex = 0,
): Promise<Address> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PHOENIX_PROGRAM_ID),
    seeds: [
      "trader",
      getAddressEncoder().encode(address(wallet)),
      new Uint8Array([traderPdaIndex]),
      new Uint8Array([subaccountIndex]),
    ],
  });
  return pda;
}

/** True when `value` is a base58 Solana address (32 bytes). Checked before any lookup. */
export function isWalletAddress(value: string): boolean {
  return isAddress(value);
}
