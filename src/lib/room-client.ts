"use client";

import { useEffect, useRef, useState } from "react";
import type { RoomMessage } from "@/lib/types";

// The thread is laid out as a log: time, name, then what was said. The
// composer uses the same columns, so a draft sits where the post will land.
export const COLUMNS = "sm:grid sm:grid-cols-[2.75rem_8.5rem_minmax(0,1fr)] sm:gap-x-3";
export const TEXT_COLUMN = "sm:pl-[220px]";

export const textAction =
  "inline-flex min-h-11 items-center underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none lg:min-h-8";

export type Share = { copied: boolean; copy: () => Promise<void> };

export async function errorFrom(response: Response) {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string") return data.error;
  } catch {
    /* ignore */
  }
  return "Something went wrong. Try again.";
}

export function snippet(text: string, max = 40) {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : flat;
}

export function clockTime(iso: string) {
  return new Date(iso)
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    .replace(/\s?[AP]M$/i, "");
}

export function byTime(a: RoomMessage, b: RoomMessage) {
  return a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
}

export function useCopyLink(): Share {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    const url = window.location.origin;
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "The Hangout", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the person closed the share sheet, or the clipboard is blocked */
    }
  }
  return { copied, copy };
}

export function xIntentUrl() {
  const params = new URLSearchParams({
    text: "Come hang out. No account, just pick a name.",
    url: window.location.origin,
  });
  return `https://x.com/intent/post?${params}`;
}

export const DRAFT_KEY = "hangout-draft";
const MUTED_KEY = "hangout-muted";
const NOTIFY_KEY = "hangout-notify";

function stored(area: "local" | "session", key: string) {
  try {
    if (typeof window === "undefined") return null;
    return (area === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

export function readDraft() {
  return stored("session", DRAFT_KEY) ?? "";
}

// Muted names live in this browser only. Nobody else can tell.
export function readMuted() {
  try {
    const list = JSON.parse(stored("local", MUTED_KEY) ?? "[]") as unknown;
    if (Array.isArray(list)) return new Set(list.filter((name): name is string => typeof name === "string"));
  } catch {
    /* fall through */
  }
  return new Set<string>();
}

export function saveMuted(muted: Set<string>) {
  try {
    localStorage.setItem(MUTED_KEY, JSON.stringify([...muted]));
  } catch {
    /* storage blocked: the mute lasts until the page reloads */
  }
}

export function readNotify() {
  return stored("local", NOTIFY_KEY) === "1";
}

export function saveNotify(on: boolean) {
  try {
    if (on) localStorage.setItem(NOTIFY_KEY, "1");
    else localStorage.removeItem(NOTIFY_KEY);
  } catch {
    /* ignore */
  }
}

let audio: AudioContext | null = null;

// Two short notes. Quiet enough to leave on.
export function playMentionSound() {
  try {
    audio ??= new AudioContext();
    const context = audio;
    void context.resume();
    const start = context.currentTime;
    [660, 880].forEach((frequency, index) => {
      const tone = context.createOscillator();
      const level = context.createGain();
      const at = start + index * 0.12;
      tone.type = "sine";
      tone.frequency.value = frequency;
      level.gain.setValueAtTime(0.0001, at);
      level.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      tone.connect(level).connect(context.destination);
      tone.start(at);
      tone.stop(at + 0.24);
    });
  } catch {
    /* no sound on this device */
  }
}

export function typingLine(names: string[]) {
  if (names.length === 0) return "";
  if (names.length === 1) return `@${names[0]} is typing…`;
  if (names.length === 2) return `@${names[0]} and @${names[1]} are typing…`;
  return `${names.length} people are typing…`;
}
