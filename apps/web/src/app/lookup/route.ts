import { redirect } from "next/navigation";

/** Target of the home page form, so a look-up works without JavaScript. */
export function GET(request: Request): never {
  const wallet = new URL(request.url).searchParams.get("wallet")?.trim() ?? "";
  redirect(wallet === "" ? "/" : `/${encodeURIComponent(wallet)}`);
}
