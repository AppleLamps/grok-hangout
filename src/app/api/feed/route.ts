import { connection } from "next/server";
import { isResponse, json, requireSession } from "@/lib/http";
import { readFeed } from "@/lib/room";

export async function GET(request: Request) {
  await connection();
  const session = await requireSession();
  if (isResponse(session)) return session;

  const url = new URL(request.url);
  const snapshot = url.searchParams.get("snapshot") === "1";
  const afterParam = url.searchParams.get("after");
  const after =
    afterParam && /^\d{1,15}$/.test(afterParam) && Number.isSafeInteger(Number(afterParam))
      ? Number(afterParam)
      : 0;

  const feed = await readFeed(session.tokenHash, after, snapshot);
  return json(feed);
}
