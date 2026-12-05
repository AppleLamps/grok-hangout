import { connection } from "next/server";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE,
  allow,
  clientKey,
  cookieOptions,
  hashToken,
  isSameSiteWrite,
  json,
  newToken,
  readJson,
  readToken,
} from "@/lib/http";
import { createSession, deleteSession, pruneSessions, renameSession } from "@/lib/room";
import { sql } from "@/lib/db";
import { parseUsername } from "@/lib/text";

export async function GET() {
  await connection();
  const jar = await cookies();
  const token = readToken(jar.get(SESSION_COOKIE)?.value);
  if (!token) return json({ username: null });
  const tokenHash = hashToken(token);
  const rows = await sql<{ username: string }>(
    "update sessions set last_seen = now() where token_hash = $1 returning username",
    [tokenHash],
  );
  return json({ username: rows[0]?.username ?? null });
}

export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  if (!allow(`join:${clientKey(request)}`, 8, 60_000)) {
    return json({ error: "Too many tries. Wait a minute." }, 429);
  }

  const body = await readJson(request, 400);
  if (!body.ok) return json({ error: body.error }, 400);
  const usernameField =
    body.value && typeof body.value === "object" && "username" in body.value
      ? (body.value as { username: unknown }).username
      : undefined;
  const username = parseUsername(usernameField);
  if (!username.ok) return json({ error: username.error }, 400);

  await pruneSessions();

  const jar = await cookies();
  const existing = readToken(jar.get(SESSION_COOKIE)?.value);
  if (existing) {
    const result = await renameSession(hashToken(existing), username.value);
    if (result === "ok") return json({ username: username.value });
    if (result === "taken") {
      return json({ error: "That name is already in the room." }, 409);
    }
  }

  const token = newToken();
  const created = await createSession(hashToken(token), username.value);
  if (!created) return json({ error: "That name is already in the room." }, 409);
  jar.set(SESSION_COOKIE, token, cookieOptions());
  return json({ username: username.value });
}

export async function DELETE(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const jar = await cookies();
  const token = readToken(jar.get(SESSION_COOKIE)?.value);
  if (token) await deleteSession(hashToken(token));
  jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
  return json({ ok: true });
}
