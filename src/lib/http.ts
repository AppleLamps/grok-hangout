import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { claimRateSlot, enterRoom } from "@/lib/room";
import { parseUsername } from "@/lib/text";

export const SESSION_COOKIE = "hangout_session";
export const VISITOR_COOKIE = "hangout_visitor";

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export type Caller = {
  sessionId: string;
  username: string;
  // Joined through the agent API (see /llms.txt) rather than the page.
  agent: boolean;
};

// The header an agent sends to join, and the one that carries its token after.
export const AGENT_HEADER = "x-hangout-client";

export function bearerToken(request: { headers: Headers }) {
  const value = request.headers.get("authorization") ?? "";
  const match = value.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function isAgentJoin(request: Request) {
  return request.headers.get(AGENT_HEADER)?.trim().toLowerCase() === "agent";
}

const localKey = globalThis as unknown as { hangoutKey?: string };

function signingKey() {
  const dedicated = process.env.SESSION_SECRET?.trim();
  if (dedicated && dedicated.length >= 16) return dedicated;
  localKey.hangoutKey ??= randomBytes(32).toString("hex");
  return localKey.hangoutKey;
}

function sign(payload: string) {
  return createHmac("sha256", signingKey()).update(payload).digest("base64url");
}

export async function issueSession(username: string, agent = false) {
  const sessionId = randomBytes(16).toString("hex");
  const payload = Buffer.from(
    JSON.stringify({
      id: sessionId,
      u: username,
      t: Date.now(),
      ...(agent ? { a: 1 } : {}),
    }),
  ).toString("base64url");
  return { sessionId, token: `${payload}.${sign(payload)}` };
}

export async function readCaller(value: string | undefined): Promise<Caller | null> {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  const expected = sign(payload);
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id?: unknown;
      u?: unknown;
      t?: unknown;
      a?: unknown;
    };
    const username = parseUsername(parsed.u);
    if (!username.ok) return null;
    if (typeof parsed.id !== "string" || !/^[a-f0-9]{32}$/.test(parsed.id)) return null;
    if (typeof parsed.t !== "number" || !Number.isFinite(parsed.t)) return null;
    const age = Date.now() - parsed.t;
    if (age < -60_000 || age > 7 * 24 * 60 * 60 * 1000) return null;
    return { sessionId: parsed.id, username: username.value, agent: parsed.a === 1 };
  } catch {
    return null;
  }
}

export async function visitorId() {
  // An agent keeps no cookies; its token stands in for the browser.
  const token = bearerToken({ headers: await headers() });
  if (token) return `agent:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
  const jar = await cookies();
  const existing = jar.get(VISITOR_COOKIE)?.value;
  if (existing && /^[a-f0-9]{32}$/.test(existing)) return existing;
  const created = randomBytes(16).toString("hex");
  jar.set(VISITOR_COOKIE, created, { ...cookieOptions(), maxAge: 60 * 60 * 24 * 30 });
  return created;
}

// The address the request came from, as the hosting proxy reports it. A client
// can drop its cookies at will but not its address, so limits count both.
// IPv6 addresses are grouped by their /64, which one household usually holds.
export async function networkId() {
  const list = await headers();
  const forwarded = list.get("x-forwarded-for")?.split(",") ?? [];
  const raw =
    list.get("x-vercel-forwarded-for")?.split(",")[0] ??
    list.get("x-real-ip") ??
    // Each proxy appends the address it saw, so the last entry is the one a
    // client cannot write for itself.
    forwarded[forwarded.length - 1] ??
    "";
  return networkPrefix(raw.trim().toLowerCase().slice(0, 64));
}

export function networkPrefix(address: string) {
  const v4 = address.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/);
  if (v4) return v4[1];
  const plain = address.replace(/^\[([^\]]*)\](?::\d+)?$/, "$1");
  if (!/^[0-9a-f:]+$/.test(plain) || !plain.includes(":")) return plain || "unknown";
  const [head, tail] = plain.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const fill = tail === undefined ? [] : Array(Math.max(0, 8 - front.length - back.length)).fill("0");
  return `${[...front, ...fill, ...back]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

type RateKind = Parameters<typeof claimRateSlot>[0];

// One person gets `perVisitor` tries a minute; everyone behind one address
// together gets `perNetwork`, so clearing cookies doesn't reset the count.
export async function claimLimit(kind: RateKind, perVisitor: number, perNetwork: number) {
  if (!(await claimRateSlot(kind, `net:${await networkId()}`, perNetwork))) return false;
  return claimRateSlot(kind, await visitorId(), perVisitor);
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
  // A page on another site can't send these headers without asking first, and
  // this app never says yes, so a request that has one came from a program.
  if (bearerToken(request) || isAgentJoin(request)) return true;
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

// An agent's token, or else the browser's session cookie.
export async function currentToken() {
  const token = bearerToken({ headers: await headers() });
  if (token) return { token, fromHeader: true };
  const jar = await cookies();
  return { token: jar.get(SESSION_COOKIE)?.value, fromHeader: false };
}

export async function requireCaller(): Promise<Caller | Response> {
  const { token, fromHeader } = await currentToken();
  const caller = await readCaller(token);
  if (!caller) {
    return json(
      { error: fromHeader ? "That token isn't valid any more. Join again." : "Pick a name to join the room." },
      401,
    );
  }
  return caller;
}

export async function requireRoom(): Promise<Caller | Response> {
  const caller = await requireCaller();
  if (caller instanceof Response) return caller;
  const entry = await enterRoom(caller.sessionId, caller.username, caller.agent);
  const { fromHeader } = await currentToken();
  if (entry === "revoked") {
    if (!fromHeader) (await cookies()).set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    return json({ error: fromHeader ? "That session has ended. Join again." : "Pick a name to join the room." }, 401);
  }
  if (entry === "taken") {
    if (!fromHeader) (await cookies()).set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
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
