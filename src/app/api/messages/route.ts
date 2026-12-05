import { connection } from "next/server";
import { allow, clientKey, isResponse, isSameSiteWrite, json, readJson, requireSession } from "@/lib/http";
import { insertMessage, pruneMessages, recentPostCount } from "@/lib/room";
import { parseBody } from "@/lib/text";

export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireSession();
  if (isResponse(session)) return session;
  if (!allow(`post:${clientKey(request)}`, 30, 60_000)) {
    return json({ error: "Slow down a little." }, 429);
  }

  const body = await readJson(request, 2000);
  if (!body.ok) return json({ error: body.error }, 400);
  const text =
    body.value && typeof body.value === "object" && "body" in body.value
      ? (body.value as { body: unknown }).body
      : undefined;
  const parsed = parseBody(text);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  const pace = await recentPostCount(session.tokenHash);
  if (pace.room >= 80) {
    return json({ error: "The room is moving too fast. Try again in a moment." }, 429);
  }
  if (pace.mine >= 8 || (pace.lastAt && Date.now() - pace.lastAt < 1200)) {
    return json({ error: "Slow down a little." }, 429);
  }

  const message = await insertMessage(session.tokenHash, session.username, parsed.value);
  await pruneMessages();
  return json({ message }, 201);
}
