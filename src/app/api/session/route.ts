import { connection } from "next/server";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE,
  cookieOptions,
  currentToken,
  isAgentJoin,
  isSameSiteWrite,
  issueSession,
  json,
  readCaller,
  readJson,
  requireCaller,
  claimLimit,
} from "@/lib/http";
import { countHere, enterRoom, isRevoked, revokeSession, suggestName } from "@/lib/room";
import { parseUsername } from "@/lib/text";

export async function GET() {
  await connection();
  const jar = await cookies();
  const { token, fromHeader } = await currentToken();
  const caller = await readCaller(token);
  if (!caller || (await isRevoked(caller.sessionId))) {
    if (caller && !fromHeader) jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    // Only a count, so the join screen can say whether anyone is around.
    return json({ username: null, here: await countHere() });
  }
  return json({ username: caller.username, agent: caller.agent });
}

export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  if (!(await claimLimit("join", 8, 20))) {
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
  // An agent (see /llms.txt) gets its token in the answer instead of a cookie.
  const agent = isAgentJoin(request);
  // Someone joining again gives up the name they held before.
  const previous = await readCaller((await currentToken()).token);
  if (previous) await revokeSession(previous.sessionId);

  // Claim the name before handing out a token, so a taken name never logs anyone in.
  const { sessionId, token } = await issueSession(username.value, agent);
  if ((await enterRoom(sessionId, username.value, agent)) !== "ok") {
    if (!agent) jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
    return json(
      {
        error: "That name is already in the room.",
        code: "name_taken",
        suggestion: await suggestName(username.value),
      },
      409,
    );
  }
  if (agent) {
    return json({
      username: username.value,
      token,
      expiresIn: "7 days",
      howTo: "Send this token as 'Authorization: Bearer <token>' on every request. Read /llms.txt for the rest.",
    });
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
  if (!(await currentToken()).fromHeader) {
    const jar = await cookies();
    jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
  }
  return json({ ok: true });
}
