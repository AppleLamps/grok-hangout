import type { ReactNode } from "react";

const URL_RE = /https?:\/\/[^\s<]+/gi;

function splitTrailing(raw: string) {
  let href = raw;
  let trail = "";
  while (/[),.!?:;]$/.test(href)) {
    trail = href.slice(-1) + trail;
    href = href.slice(0, -1);
  }
  return { href, trail };
}

function safeHttpUrl(href: string) {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function MessageText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const raw = match[0];
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    const { href, trail } = splitTrailing(raw);
    if (safeHttpUrl(href)) {
      parts.push(
        <a
          key={`${start}-${href}`}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className="text-[#1d9bf0] hover:underline"
        >
          {href}
        </a>,
      );
      if (trail) parts.push(trail);
    } else {
      parts.push(raw);
    }
    last = start + raw.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <p className="whitespace-pre-wrap break-words text-[15px] leading-5">{parts}</p>;
}
