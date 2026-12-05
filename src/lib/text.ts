const USERNAME = /^[A-Za-z0-9_]{1,15}$/;
const RESERVED = new Set(["admin", "system", "everyone", "here", "channel"]);

export function lengthOf(value: string) {
  return Array.from(value).length;
}

export function parseUsername(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Pick a name to join." };
  }
  const username = raw.trim().replace(/^@+/, "");
  if (!USERNAME.test(username) || !/[A-Za-z0-9]/.test(username)) {
    return {
      ok: false,
      error: "Letters, numbers, and underscores. 15 characters max.",
    };
  }
  if (RESERVED.has(username.toLowerCase())) {
    return { ok: false, error: "That name is reserved." };
  }
  return { ok: true, value: username };
}

export function parseBody(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Write something first." };
  }
  const body = raw
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!body) return { ok: false, error: "Write something first." };
  if (lengthOf(body) > 280) {
    return { ok: false, error: "Posts stop at 280 characters." };
  }
  if (body.split("\n").length > 12) {
    return { ok: false, error: "Keep it to 12 lines." };
  }
  return { ok: true, value: body };
}

// A link to one post on X, such as https://x.com/name/status/123.
export function xPostFrom(raw: string): { user: string; id: string } | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!/^(www\.|mobile\.)?(x|twitter)\.com$/i.test(url.hostname)) return null;
  const match = /^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})(?:\/|$)/.exec(url.pathname);
  return match ? { user: match[1], id: match[2] } : null;
}
