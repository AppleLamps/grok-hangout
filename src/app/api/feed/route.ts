import { connection } from "next/server";
import { allow, isResponse, json, requireRoom } from "@/lib/http";
import { readFeed } from "@/lib/room";

export async function GET(request: Request) {
  await connection();
  const session = await requireRoom();
  if (isResponse(session)) return session;
  if (!allow(`feed:${session.sessionId}`, 240, 60_000)) {
    return json({ error: "Slow down a little." }, 429);
  }

  const url = new URL(request.url);
  const snapshot = url.searchParams.get("snapshot") === "1";
  const afterParam = url.searchParams.get("after");
  const after =
    afterParam && /^\d{1,15}$/.test(afterParam) && Number.isSafeInteger(Number(afterParam))
      ? Number(afterParam)
      : 0;

  const feed = await readFeed(session.sessionId, after, snapshot);
  return json(feed);
}
