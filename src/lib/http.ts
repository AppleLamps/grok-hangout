import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { sql } from "@/lib/db";
import { enterRoom } from "@/lib/room";
import { parseUsername } from "@/lib/text";

export const SESSION_COOKIE = "hangout_session";

const hits = new Map<string, number[]>();

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export type Caller = {
  sessionId: string;
  username: string;
};

const localKey = globalThis as unknown as { hangoutKey?: Promise<string> };

async function signingKey() {
  const dedicated = process.env.SESSION_SECRET?.trim();
  if (dedicated) return dedicated;
  if (!localKey.hangoutKey) {
    localKey.hangoutKey = loadSigningKey().catch((error: unknown) => {
      localKey.hangoutKey = undefined;
      throw error;
    });
  }
  return localKey.hangoutKey;
}

async function loadSigningKey() {
  if (!process.env.DATABASE_URL?.trim()) return randomBytes(32).toString("hex");
  const created = randomBytes(32).toString("hex");
  await sql(
    "insert into app_settings (name, value) values ($1, $2) on conflict (name) do nothing",
    ["session_key", created],
  );
  const rows = await sql<{ value: string }>("select value from app_settings where name = $1", [
    "session_key",
  ]);
  const stored = rows[0]?.value;
  if (!stored || stored.length < 32) throw new Error("session key missing");
  return stored;
}

async function sign(payload: string) {
  return createHmac("sha256", await signingKey()).update(payload).digest("base64url");
}

export async function issueSession(username: string) {
  const payload = Buffer.from(
    JSON.stringify({
      id: randomBytes(16).toString("hex"),
      u: username,
      t: Date.now(),
    }),
  ).toString("base64url");
  return `${payload}.${await sign(payload)}`;
}

export async function readCaller(value: string | undefined): Promise<Caller | null> {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = await sign(payload);
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id?: unknown;
      u?: unknown;
      t?: unknown;
    };
    const username = parseUsername(parsed.u);
    if (!username.ok) return null;
    if (typeof parsed.id !== "string" || !/^[a-f0-9]{32}$/.test(parsed.id)) return null;
    if (typeof parsed.t !== "number" || !Number.isFinite(parsed.t)) return null;
    const age = Date.now() - parsed.t;
    if (age < -60_000 || age > 7 * 24 * 60 * 60 * 1000) return null;
    return { sessionId: parsed.id, username: username.value };
  } catch {
    return null;
  }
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
  if (!origin) return false;
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [request.headers.get("host"), request.headers.get("x-forwarded-host")]
    .flatMap((value) => value?.split(",") ?? [])
    .map((value) => value.trim())
    .filter(Boolean);
  return hosts.includes(originHost);
}

export function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  const hops = forwarded?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
  // The nearest proxy appends the address it saw. Earlier hops are whatever the visitor sent.
  const ip = hops.at(-1) || "local";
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

export async function requireCaller(): Promise<Caller | Response> {
  const jar = await cookies();
  const caller = await readCaller(jar.get(SESSION_COOKIE)?.value);
  if (!caller) return json({ error: "Pick a name to join the room." }, 401);
  return caller;
}

export async function requireRoom(): Promise<Caller | Response> {
  const caller = await requireCaller();
  if (caller instanceof Response) return caller;
  const entry = await enterRoom(caller.sessionId, caller.username);
  if (entry === "taken") {
    const jar = await cookies();
    jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    return json({ error: "That name is already in the room.", code: "name_taken" }, 409);
  }
  return caller;
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export async function readJson(request: Request, max = 2000) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    return { ok: false as const, error: "That was too long." };
  }
  if (!request.body) return { ok: false as const, error: "That didn't look like a message." };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = max + 1 - received;
      if (room <= 0) {
        await reader.cancel();
        return { ok: false as const, error: "That was too long." };
      }
      chunks.push(value.subarray(0, room));
      received += value.byteLength;
      if (received > max) {
        await reader.cancel();
        return { ok: false as const, error: "That was too long." };
      }
    }
  } catch {
    return { ok: false as const, error: "That didn't look like a message." };
  }

  try {
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    return { ok: true as const, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false as const, error: "That didn't look like a message." };
  }
}
