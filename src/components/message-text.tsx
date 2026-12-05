import type { ReactNode } from "react";
import { nameColor } from "@/lib/name-color";
import { xPostFrom } from "@/lib/text";

const URL_RE = /https?:\/\/[^\s<]+/gi;
// Same characters as a room name. Must not follow a letter, digit or
// underscore, so emails like me@example.com aren't mentions.
const MENTION_RE = /(?<![A-Za-z0-9_])@([A-Za-z0-9_]{1,15})(?![A-Za-z0-9_])/g;

export function mentions(text: string, username: string) {
  const target = username.toLowerCase();
  for (const match of text.matchAll(MENTION_RE)) {
    if (match[1].toLowerCase() === target) return true;
  }
  return false;
}

function withMentions(text: string, me: string | undefined, keyBase: number) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION_RE)) {
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    const isMe = me !== undefined && match[1].toLowerCase() === me.toLowerCase();
    parts.push(
      <span
        key={`m-${keyBase}-${start}`}
        className={isMe ? "font-semibold underline decoration-signal decoration-2 underline-offset-4" : undefined}
        style={{ color: nameColor(match[1]) }}
      >
        {match[0]}
      </span>,
    );
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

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

// The first link in a post that points at a post on X.
export function firstXPostLink(text: string) {
  for (const match of text.matchAll(URL_RE)) {
    const { href } = splitTrailing(match[0]);
    if (xPostFrom(href)) return href;
  }
  return null;
}

export function MessageText({ text, me }: { text: string; me?: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const raw = match[0];
    const start = match.index ?? 0;
    if (start > last) parts.push(...withMentions(text.slice(last, start), me, last));
    const { href, trail } = splitTrailing(raw);
    if (safeHttpUrl(href)) {
      parts.push(
        <a
          key={`${start}-${href}`}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className="break-all underline decoration-muted-foreground underline-offset-2 hover:decoration-foreground"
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
  if (last < text.length) parts.push(...withMentions(text.slice(last), me, last));
  return <p className="break-words whitespace-pre-wrap">{parts}</p>;
}
