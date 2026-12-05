import { connection } from "next/server";
import { isResponse, isSameSiteWrite, json, readJson, requireRoom, visitorId } from "@/lib/http";
import { claimRateSlot, insertMessage, pruneMessages, recentPostCount } from "@/lib/room";
import { parseBody } from "@/lib/text";

export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireRoom();
  if (isResponse(session)) return session;

  const body = await readJson(request, 2000);
  if (!body.ok) return json({ error: body.error }, 400);
  const text =
    body.value && typeof body.value === "object" && "body" in body.value
      ? (body.value as { body: unknown }).body
      : undefined;
  const replyField =
    body.value && typeof body.value === "object" && "replyTo" in body.value
      ? (body.value as { replyTo: unknown }).replyTo
      : null;
  const replyTo = typeof replyField === "number" && Number.isSafeInteger(replyField) && replyField > 0 ? replyField : null;
  const parsed = parseBody(text);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  if (!(await claimRateSlot("post", await visitorId(), 30))) {
    return json({ error: "Slow down a little." }, 429);
  }
  const pace = await recentPostCount(session.sessionId, session.username);
  if (pace.mine >= 8 || (pace.lastAt && Date.now() - pace.lastAt < 1200)) {
    return json({ error: "Slow down a little." }, 429);
  }

  const message = await insertMessage(session.sessionId, session.username, parsed.value, replyTo);
  await pruneMessages();
  return json({ message }, 201);
}
