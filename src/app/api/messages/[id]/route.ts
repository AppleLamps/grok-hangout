import { connection } from "next/server";
import { isResponse, isSameSiteWrite, json, requireSession } from "@/lib/http";
import { deleteOwnMessage } from "@/lib/room";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await connection();
  if (!isSameSiteWrite(request)) {
    return json({ error: "That request came from somewhere else." }, 403);
  }
  const session = await requireSession();
  if (isResponse(session)) return session;

  const { id: raw } = await params;
  if (!/^\d{1,15}$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    return json({ error: "That post is already gone." }, 404);
  }
  const removed = await deleteOwnMessage(session.tokenHash, Number(raw));
  if (!removed) return json({ error: "That post is already gone." }, 404);
  return json({ ok: true });
}
