/** Where the site is served from; absolute links in previews and share buttons use it. */
export const SITE_URL = new URL(process.env.RECEIPTS_PUBLIC_URL ?? "http://localhost:3000");
