import { connection } from "next/server";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE,
  cookieOptions,
  isSameSiteWrite,
  issueSession,
  json,
  readCaller,
  readJson,
  requireCaller,
  visitorId,
} from "@/lib/http";
import { claimRateSlot, enterRoom, isRevoked, revokeSession, suggestName } from "@/lib/room";
import { parseUsername } from "@/lib/text";

export async function GET() {
  await connection();
  const jar = await cookies();
  const caller = await readCaller(jar.get(SESSION_COOKIE)?.value);
  if (!caller || (await isRevoked(caller.sessionId))) {
    if (caller) jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    return json({ username: null });
  }
  return json({ username: caller.username });
}

export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  if (!(await claimRateSlot("join", await visitorId(), 8))) {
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

  const jar = await cookies();
  // Someone joining again from this browser gives up the name they held before.
  const previous = await readCaller(jar.get(SESSION_COOKIE)?.value);
  if (previous) await revokeSession(previous.sessionId);

  // Claim the name before handing out a cookie, so a taken name never logs anyone in.
  const { sessionId, token } = await issueSession(username.value);
  if ((await enterRoom(sessionId, username.value)) !== "ok") {
    jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    return json(
      {
        error: "That name is already in the room.",
        code: "name_taken",
        suggestion: await suggestName(username.value),
      },
      409,
    );
  }
  jar.set(SESSION_COOKIE, token, cookieOptions());
  return json({ username: username.value });
}

export async function DELETE(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const caller = await requireCaller();
  if (!(caller instanceof Response)) await revokeSession(caller.sessionId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
  return json({ ok: true });
}
