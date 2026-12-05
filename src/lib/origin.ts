import { headers } from "next/headers";

// The address people use to reach the room, such as https://chat.example.com,
// or null when this server can't tell.
//
// A host in front of the app (a custom domain that proxies to Vercel, say)
// may hand it the deployment's own address instead of the public one. That
// address can sit behind Vercel's login, so it is never offered to anyone.
// Set PUBLIC_URL to name the public address outright.
export async function publicOrigin(): Promise<string | null> {
  const configured = process.env.PUBLIC_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      /* fall through to the request's own address */
    }
  }

  const list = await headers();
  const host = (list.get("x-forwarded-host") ?? list.get("host") ?? "").split(",")[0].trim().toLowerCase();
  if (!/^[a-z0-9.:[\]-]+$/.test(host)) return null;
  // One deployment's generated addresses: reachable, but not meant for people.
  const deployment = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase());
  if (deployment.includes(host)) return null;

  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);
  const forwarded = list.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded === "http" || forwarded === "https" ? forwarded : local ? "http" : "https";
  return `${proto}://${host}`;
}
