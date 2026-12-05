import { connection } from "next/server";
import { isResponse, isSameSiteWrite, json, requireRoom, visitorId } from "@/lib/http";
import { claimRateSlot, setTyping } from "@/lib/room";

// The client calls this every few seconds while someone is writing.
export async function POST(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireRoom();
  if (isResponse(session)) return session;
  if (!(await claimRateSlot("typing", await visitorId(), 40))) return json({ ok: true });
  await setTyping(session.sessionId, true);
  return json({ ok: true });
}

export async function DELETE(request: Request) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireRoom();
  if (isResponse(session)) return session;
  await setTyping(session.sessionId, false);
  return json({ ok: true });
}
