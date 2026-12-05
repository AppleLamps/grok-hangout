import { headers } from "next/headers";

// Where the published room lives. The app runs behind this domain, which
// forwards to a Vercel deployment, so requests can't be trusted to name it.
// Clear it (or set SITE_URL) to run a copy somewhere else.
export const SITE_ADDRESS = "https://the-hangout.apps.grok.bot";

// The address people use to reach the room, such as https://chat.example.com,
// or null when this server can't tell.
//
// A host in front of the app (a custom domain that proxies to Vercel, say)
// may hand it the deployment's own address instead of the public one. That
// address can sit behind Vercel's login, so it is never offered to anyone.
export async function publicOrigin(): Promise<string | null> {
  const list = await headers();
  const host = (list.get("x-forwarded-host") ?? list.get("host") ?? "").split(",")[0].trim().toLowerCase();
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);

  // Running on this machine: the local address, so the guide's examples work here.
  if (!local) {
    for (const configured of [process.env.SITE_URL, SITE_ADDRESS]) {
      const origin = httpOrigin(configured);
      if (origin) return origin;
    }
  }

  if (!/^[a-z0-9.:[\]-]+$/.test(host)) return null;
  // One deployment's generated addresses: reachable, but not meant for people.
  const deployment = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase());
  if (deployment.includes(host)) return null;

  const forwarded = list.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded === "http" || forwarded === "https" ? forwarded : local ? "http" : "https";
  return `${proto}://${host}`;
}

function httpOrigin(value: string | undefined) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
