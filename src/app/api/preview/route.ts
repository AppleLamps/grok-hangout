import { connection } from "next/server";
import { isResponse, json, requireRoom, visitorId } from "@/lib/http";
import { claimRateSlot } from "@/lib/room";
import { xPostFrom } from "@/lib/text";
import type { XPreview } from "@/lib/types";

const cache = new Map<string, { at: number; preview: XPreview | null }>();
const KEEP_MS = 60 * 60 * 1000;
// A lookup that failed may work in a minute, so a miss is kept only briefly.
const KEEP_MISS_MS = 60 * 1000;
const MAX_ENTRIES = 500;

function decode(text: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "-" };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return named[code.toLowerCase()] ?? whole;
    const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

async function load(user: string, id: string): Promise<XPreview | null> {
  // Only X's own embed endpoint is ever called, with a URL rebuilt from the
  // parts we checked, so a pasted link can't steer this request elsewhere.
  const target = new URL("https://publish.x.com/oembed");
  target.searchParams.set("url", `https://x.com/${user}/status/${id}`);
  target.searchParams.set("omit_script", "1");
  target.searchParams.set("dnt", "1");
  const response = await fetch(target, { redirect: "error", signal: AbortSignal.timeout(4000) });
  if (!response.ok) return null;
  const data = (await response.json()) as { html?: unknown; author_name?: unknown; author_url?: unknown };
  if (typeof data.html !== "string") return null;
  const paragraph = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(data.html)?.[1];
  if (!paragraph) return null;
  const text = decode(paragraph.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .trim()
    .slice(0, 600);
  if (!text) return null;
  const handle = typeof data.author_url === "string" ? /\/([A-Za-z0-9_]{1,15})\/?$/.exec(data.author_url)?.[1] : null;
  return {
    text,
    author: typeof data.author_name === "string" ? data.author_name.slice(0, 60) : (handle ?? user),
    handle: handle ?? user,
  };
}

export async function GET(request: Request) {
  await connection();
  const session = await requireRoom();
  if (isResponse(session)) return session;

  const post = xPostFrom(new URL(request.url).searchParams.get("url") ?? "");
  if (!post) return json({ preview: null }, 400);
  const key = post.id;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.preview ? KEEP_MS : KEEP_MISS_MS)) return json({ preview: hit.preview });

  if (!(await claimRateSlot("preview", await visitorId(), 30))) return json({ preview: null }, 429);
  let preview: XPreview | null = null;
  try {
    preview = await load(post.user, post.id);
  } catch {
    preview = null;
  }
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), preview });
  return json({ preview });
}
