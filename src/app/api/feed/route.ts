import { connection } from "next/server";
import { isResponse, json, requireRoom } from "@/lib/http";
import { readEarlier, readFeed } from "@/lib/room";

export async function GET(request: Request) {
  await connection();
  const session = await requireRoom();
  if (isResponse(session)) return session;

  const url = new URL(request.url);
  const snapshot = url.searchParams.get("snapshot") === "1";
  const afterParam = url.searchParams.get("after");
  const after =
    afterParam && /^\d{1,15}$/.test(afterParam) && Number.isSafeInteger(Number(afterParam))
      ? Number(afterParam)
      : 0;

  const beforeParam = url.searchParams.get("before");
  if (beforeParam && /^\d{1,15}$/.test(beforeParam) && Number.isSafeInteger(Number(beforeParam))) {
    return json(await readEarlier(session.sessionId, Number(beforeParam)));
  }

  const feed = await readFeed(session.sessionId, after, snapshot);
  return json(feed);
}
