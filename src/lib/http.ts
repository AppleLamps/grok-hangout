import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { sql } from "@/lib/db";

export const SESSION_COOKIE = "hangout_session";

const hits = new Map<string, number[]>();

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function newToken() {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function readToken(value: string | undefined) {
  if (!value || !/^[a-f0-9]{64}$/.test(value)) return null;
  return value;
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  };
}

export function isSameSiteWrite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin") return true;
  if (site === "cross-site" || site === "same-site") return false;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  return ip.slice(0, 80);
}

export function allow(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 4000) {
    const oldest = hits.keys().next().value;
    if (oldest) hits.delete(oldest);
  }
  return true;
}

export async function requireSession(): Promise<
  { tokenHash: string; username: string } | Response
> {
  const jar = await cookies();
  const token = readToken(jar.get(SESSION_COOKIE)?.value);
  if (!token) return json({ error: "Pick a name to join the room." }, 401);
  const tokenHash = hashToken(token);
  const rows = await sql<{ username: string }>(
    "update sessions set last_seen = now() where token_hash = $1 returning username",
    [tokenHash],
  );
  const username = rows[0]?.username;
  if (!username) return json({ error: "Pick a name to join the room." }, 401);
  return { tokenHash, username };
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export async function readJson(request: Request, max = 2000) {
  const text = await request.text();
  if (text.length > max) return { ok: false as const, error: "That was too long." };
  try {
    return { ok: true as const, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false as const, error: "That didn't look like a message." };
  }
}
