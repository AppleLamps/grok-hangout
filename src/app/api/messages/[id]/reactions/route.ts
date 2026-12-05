import { connection } from "next/server";
import { isResponse, isSameSiteWrite, json, readJson, requireRoom, visitorId } from "@/lib/http";
import { claimRateSlot, toggleReaction } from "@/lib/room";
import { REACTIONS } from "@/lib/types";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireRoom();
  if (isResponse(session)) return session;

  const { id: raw } = await params;
  if (!/^\d{1,15}$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    return json({ error: "That post is gone." }, 404);
  }
  const body = await readJson(request, 200);
  if (!body.ok) return json({ error: body.error }, 400);
  const emoji =
    body.value && typeof body.value === "object" && "emoji" in body.value
      ? (body.value as { emoji: unknown }).emoji
      : undefined;
  if (typeof emoji !== "string" || !(REACTIONS as readonly string[]).includes(emoji)) {
    return json({ error: "That reaction isn't available." }, 400);
  }
  if (!(await claimRateSlot("react", await visitorId(), 60))) {
    return json({ error: "Slow down a little." }, 429);
  }
  const reactions = await toggleReaction(session.sessionId, Number(raw), emoji);
  if (!reactions) return json({ error: "That post is gone." }, 404);
  return json({ reactions });
}
