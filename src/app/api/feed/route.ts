import { connection } from "next/server";
import { isResponse, json, requireRoom } from "@/lib/http";
import { readEarlier, readFeed } from "@/lib/room";

function idParam(value: string | null) {
  return value && /^\d{1,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

export async function GET(request: Request) {
  await connection();
  const session = await requireRoom();
  if (isResponse(session)) return session;

  const url = new URL(request.url);
  const before = idParam(url.searchParams.get("before"));
  if (before !== null) return json(await readEarlier(session.sessionId, before));

  // Changes since the screen's last answer, or the whole picture when it
  // has none it can use.
  const after = idParam(url.searchParams.get("after"));
  const since = url.searchParams.get("since") ?? "";
  const sinceAt = Date.parse(since);
  const roster = url.searchParams.get("roster") ?? "";
  const usable =
    after !== null &&
    /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(since) &&
    Number.isFinite(sinceAt) &&
    Date.now() - sinceAt < 5 * 60 * 1000 &&
    /^[\w-]{0,32}$/.test(roster);
  return json(
    await readFeed(
      session.sessionId,
      usable ? { snapshot: false, after, since: new Date(sinceAt).toISOString(), roster } : { snapshot: true },
    ),
  );
}
