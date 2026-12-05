"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MessageText, mentions } from "@/components/message-text";
import { lengthOf } from "@/lib/text";
import { nameColor } from "@/lib/name-color";
import type { FeedPayload, OnlineUser, RoomMessage } from "@/lib/types";

async function errorFrom(response: Response) {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string") return data.error;
  } catch {
    /* ignore */
  }
  return "Something went wrong. Try again.";
}

type Share = { copied: boolean; copy: () => Promise<void> };

// The thread is laid out as a log: time, name, then what was said. The
// composer uses the same columns, so a draft sits where the post will land.
const COLUMNS = "sm:grid sm:grid-cols-[2.75rem_8.5rem_minmax(0,1fr)] sm:gap-x-3";
const TEXT_COLUMN = "sm:pl-[220px]";

const textAction =
  "inline-flex min-h-11 items-center underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none lg:min-h-8";

// Who is here, how to bring more people in, and the way out. The desktop rail
// and the phone sheet both show this.
function RoomRail({
  people,
  share,
  onMention,
  onLeave,
}: {
  people: OnlineUser[];
  share: Share;
  onMention: (username: string) => void;
  onLeave: () => void;
}) {
  return (
    <div className="px-5 text-[15px] leading-5">
      <ul>
        {people.map((person, index) => (
          <li key={`${person.username}-${index}`} className="flex min-h-11 items-center gap-2 lg:min-h-8">
            {person.you ? (
              <>
                <span className="min-w-0 truncate font-semibold" style={{ color: nameColor(person.username) }}>
                  @{person.username}
                </span>
                <span className="text-[13px] text-muted-foreground">you</span>
                <button
                  type="button"
                  onClick={onLeave}
                  className="ml-auto inline-flex min-h-11 shrink-0 items-center text-[13px] text-muted-foreground underline decoration-transparent underline-offset-4 hover:text-destructive hover:decoration-destructive focus-visible:text-destructive focus-visible:decoration-destructive focus-visible:outline-none lg:min-h-8"
                >
                  Leave
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onMention(person.username)}
                title={`Mention @${person.username}`}
                className="inline-flex min-h-11 max-w-full min-w-0 items-center font-semibold underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current focus-visible:outline-none lg:min-h-8"
                style={{ color: nameColor(person.username) }}
              >
                <span className="truncate">@{person.username}</span>
                <span className="sr-only">, mention in your post</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-border pt-4 text-[13px] text-muted-foreground">
        <p>One thread, open to anyone with the link. Your name is yours until you leave.</p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-foreground lg:mt-2">
          <button type="button" onClick={() => void share.copy()} className={textAction}>
            {share.copied ? "Link copied" : "Copy invite link"}
          </button>
          <button
            type="button"
            onClick={() => window.open(xIntentUrl(), "_blank", "noopener,noreferrer")}
            className={textAction}
          >
            Share on X
          </button>
        </p>
      </div>
    </div>
  );
}

const UNDO_MS = 4000;

function snippet(text: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > 40 ? `${chars.slice(0, 40).join("")}…` : flat;
}

function clockTime(iso: string) {
  return new Date(iso)
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    .replace(/\s?[AP]M$/i, "");
}

function useCopyLink() {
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

function xIntentUrl() {
  const params = new URLSearchParams({
    text: "Come hang out. No account, just pick a name.",
    url: window.location.origin,
  });
  return `https://x.com/intent/post?${params}`;
}

const DRAFT_KEY = "hangout-draft";

function readDraft() {
  try {
    return typeof window === "undefined" ? "" : (sessionStorage.getItem(DRAFT_KEY) ?? "");
  } catch {
    return "";
  }
}

function byTime(a: RoomMessage, b: RoomMessage) {
  return a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
}

function LeaveDialog({
  open,
  onOpenChange,
  onLeave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeave: () => void;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/60 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(340px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-popover p-5 text-popover-foreground transition duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
          <AlertDialog.Title className="font-heading text-[22px] leading-7 font-extrabold tracking-[-0.02em]">
            Leave the room?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1 text-[15px] leading-5 text-muted-foreground">
            Your name frees up, and someone else can take it.
          </AlertDialog.Description>
          <div className="mt-6 flex justify-end gap-2">
            <AlertDialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 rounded-md border border-input px-5 text-[15px] font-semibold hover:bg-accent"
                />
              }
            >
              Stay
            </AlertDialog.Close>
            <Button
              type="button"
              onClick={onLeave}
              className="h-11 rounded-md bg-destructive px-5 text-[15px] font-semibold text-primary-foreground hover:bg-destructive/90"
            >
              Leave
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function RoomScreen({
  username,
  onSignedOut,
}: {
  username: string;
  onSignedOut: (message?: string) => void;
}) {
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [draft, setDraft] = useState(readDraft);
  const [postError, setPostError] = useState("");
  const [feedError, setFeedError] = useState("");
  const [live, setLive] = useState(true);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [undo, setUndo] = useState<RoomMessage | null>(null);
  const [unseen, setUnseen] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [unread, setUnread] = useState(0);
  const knownIds = useRef<Set<number> | null>(null);
  const share = useCopyLink();
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const previousCount = useRef(0);
  const leaving = useRef(false);
  const hiddenIds = useRef(new Set<number>());
  const pendingDeletes = useRef(new Map<number, number>());

  useEffect(() => {
    const deletes = pendingDeletes.current;
    // A post deleted just before the tab closes still goes.
    function flush() {
      for (const [id, timer] of deletes) {
        window.clearTimeout(timer);
        void fetch(`/api/messages/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
      }
      deletes.clear();
    }
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer = 0;

    async function tick() {
      if (stopped || leaving.current) return;
      try {
        const response = await fetch("/api/feed?snapshot=1", { cache: "no-store" });
        if (stopped) return;
        if (response.status === 401 || response.status === 409) {
          const data = (await response.json().catch(() => null)) as { error?: string } | null;
          onSignedOut(response.status === 409 ? data?.error : undefined);
          return;
        }
        if (!response.ok) throw new Error("feed");
        const data = (await response.json()) as FeedPayload;
        setLive(true);
        setFeedError("");
        setReady(true);
        setOnline(data.online);
        setMessages((current) => {
          for (const id of hiddenIds.current) {
            if (!data.messages.some((message) => message.id === id)) hiddenIds.current.delete(id);
          }
          const confirmed = data.messages.filter((message) => !hiddenIds.current.has(message.id));
          const seen = new Set(confirmed.map((message) => message.id));
          const newest = confirmed.reduce((max, message) => Math.max(max, message.id), 0);
          const pending = current.filter(
            (message) =>
              message.pending &&
              !confirmed.some(
                (saved) => saved.mine && saved.username === message.username && saved.body === message.body,
              ),
          );
          const justSent = current.filter(
            (message) =>
              !message.pending &&
              message.id > newest &&
              !seen.has(message.id) &&
              !hiddenIds.current.has(message.id),
          );
          const next = [...confirmed, ...justSent, ...pending].sort(
            (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id,
          );
          const same =
            current.length === next.length &&
            current.every(
              (message, index) => message.id === next[index]?.id && message.body === next[index]?.body,
            );
          return same ? current : next;
        });
      } catch {
        if (!stopped) {
          setLive(false);
          setFeedError("Lost the room for a moment.");
          setReady(true);
        }
      } finally {
        if (!stopped) {
          const delay = document.hidden ? 8000 : 1000;
          timer = window.setTimeout(tick, delay);
        }
      }
    }

    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [onSignedOut]);

  useLayoutEffect(() => {
    const element = scroller.current;
    const grew = messages.length > previousCount.current;
    previousCount.current = messages.length;
    if (!element || !grew) return;
    if (stick.current) {
      element.scrollTop = element.scrollHeight;
      setUnseen(0);
    }
  }, [messages]);

  // Tell screen readers about new posts from other people, and count them in
  // the tab title while the tab is in the background.
  useEffect(() => {
    if (!ready) return;
    const known = knownIds.current;
    knownIds.current = new Set(messages.map((message) => message.id));
    if (!known) return;
    const arrived = messages.filter((message) => !message.mine && message.id > 0 && !known.has(message.id));
    if (arrived.length === 0) return;
    const latest = arrived[arrived.length - 1];
    const mentioned = arrived.filter((message) => mentions(message.body, username));
    const scrolledAway = !stick.current;
    const id = window.setTimeout(() => {
      const last = mentioned[mentioned.length - 1];
      setAnnouncement(
        last
          ? `${last.username} mentioned you: ${last.body}`
          : arrived.length === 1
            ? `${latest.username}: ${latest.body}`
            : `${arrived.length} new posts. Latest from ${latest.username}: ${latest.body}`,
      );
      if (document.hidden) setUnread((count) => count + arrived.length);
      if (scrolledAway) setUnseen((count) => count + arrived.length);
    }, 0);
    return () => window.clearTimeout(id);
  }, [messages, ready, username]);

  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(DRAFT_KEY, draft);
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* storage blocked: the draft just won't survive a reload */
    }
  }, [draft]);

  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) The Hangout` : "The Hangout";
  }, [unread]);

  useEffect(() => {
    function seen() {
      if (!document.hidden) setUnread(0);
    }
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
      document.title = "The Hangout";
    };
  }, []);

  function onScroll() {
    const element = scroller.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    stick.current = distance < 80;
    if (stick.current) setUnseen(0);
  }

  function jumpToLatest() {
    const element = scroller.current;
    if (!element) return;
    stick.current = true;
    element.scrollTop = element.scrollHeight;
    setUnseen(0);
  }

  function mention(name: string) {
    setPeopleOpen(false);
    const element = composer.current;
    const start = element?.selectionStart ?? draft.length;
    const end = element?.selectionEnd ?? draft.length;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const tag = `${before && !/\s$/.test(before) ? " " : ""}@${name} `;
    setDraft(before + tag + after);
    const caret = before.length + tag.length;
    window.requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(caret, caret);
    });
  }

  async function post() {
    const body = draft;
    if (sending || lengthOf(body.trim()) === 0 || lengthOf(body.trim()) > 280) return;
    setSending(true);
    setPostError("");
    const tempId = -Date.now();
    const optimistic: RoomMessage = {
      id: tempId,
      username,
      body: body.trim(),
      createdAt: new Date().toISOString(),
      mine: true,
      pending: true,
    };
    stick.current = true;
    setMessages((current) => [...current, optimistic]);
    setDraft("");
    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (response.status === 401 || response.status === 409) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        onSignedOut(response.status === 409 ? data?.error : undefined);
        return;
      }
      if (!response.ok) {
        setMessages((current) => current.filter((message) => message.id !== tempId));
        setDraft(body);
        setPostError(await errorFrom(response));
        return;
      }
      const data = (await response.json()) as { message: RoomMessage };
      setMessages((current) => {
        const without = current.filter((message) => message.id !== tempId && message.id !== data.message.id);
        return [...without, data.message].sort(
          (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id,
        );
      });
    } catch {
      setMessages((current) => current.filter((message) => message.id !== tempId));
      setDraft(body);
      setPostError("Couldn't post that. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function commitDelete(id: number) {
    const timer = pendingDeletes.current.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    pendingDeletes.current.delete(id);
    setUndo((shown) => (shown?.id === id ? null : shown));
    try {
      const response = await fetch(`/api/messages/${id}`, { method: "DELETE" });
      if (response.status === 401 || response.status === 409) {
        onSignedOut();
        return;
      }
      if (!response.ok && response.status !== 404) {
        hiddenIds.current.delete(id);
        setPostError(await errorFrom(response));
      }
    } catch {
      hiddenIds.current.delete(id);
      setPostError("Couldn't delete that.");
    }
  }

  function remove(message: RoomMessage) {
    const { id } = message;
    hiddenIds.current.add(id);
    setMessages((current) => current.filter((item) => item.id !== id));
    setUndo(message);
    pendingDeletes.current.set(
      id,
      window.setTimeout(() => void commitDelete(id), UNDO_MS),
    );
  }

  function undoDelete() {
    const message = undo;
    if (!message) return;
    const timer = pendingDeletes.current.get(message.id);
    if (timer !== undefined) window.clearTimeout(timer);
    pendingDeletes.current.delete(message.id);
    hiddenIds.current.delete(message.id);
    setUndo(null);
    setMessages((current) =>
      current.some((item) => item.id === message.id) ? current : [...current, message].sort(byTime),
    );
  }

  async function leave() {
    leaving.current = true;
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    setLeaveOpen(false);
    setPeopleOpen(false);
    await Promise.all([...pendingDeletes.current.keys()].map((id) => commitDelete(id)));
    try {
      await fetch("/api/session", { method: "DELETE" });
    } catch {
      /* still leave the screen */
    }
    onSignedOut();
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    void post();
  }

  const remaining = 280 - lengthOf(draft);
  const canPost = !sending && draft.trim().length > 0 && remaining >= 0;

  const solid =
    "rounded-md bg-primary font-semibold text-primary-foreground hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100";

  return (
    <div className="mx-auto grid h-dvh w-full max-w-[1000px] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <main className="relative flex h-dvh min-w-0 flex-col border-border sm:border-x">
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
          <div className="flex min-w-0 items-baseline gap-3">
            <h1 className="font-heading text-[22px] leading-none font-extrabold tracking-[-0.02em]">The Hangout</h1>
            <p className="flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
              <span className={`size-1.5 rounded-full ${live ? "bg-signal" : "bg-muted-foreground"}`} />
              {live ? "live" : "reconnecting…"}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setPeopleOpen(true)}
            className="-mr-2 h-11 shrink-0 rounded-md px-3 text-[14px] font-semibold hover:bg-accent lg:hidden"
          >
            {online.length} here
          </Button>
        </header>

        {feedError ? (
          <p role="status" className="border-b border-border px-4 py-2 text-[13px] text-muted-foreground">
            {feedError}
          </p>
        ) : null}

        <div ref={scroller} onScroll={onScroll} className="room-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="relative flex min-h-full flex-col justify-end py-3 sm:before:absolute sm:before:inset-y-0 sm:before:left-[214px] sm:before:w-px sm:before:bg-border">
            {!ready ? (
              <div aria-hidden="true" className={`space-y-3 px-4 ${TEXT_COLUMN}`}>
                {["w-3/5", "w-4/5", "w-2/5"].map((width) => (
                  <div key={width} className={`h-3 animate-pulse rounded-sm bg-secondary ${width}`} />
                ))}
              </div>
            ) : messages.length === 0 ? (
              <p className={`max-w-[640px] px-4 text-[15px] leading-6 text-muted-foreground ${TEXT_COLUMN}`}>
                {online.length > 1 ? (
                  <>{online.length} people are here and nobody has posted yet. Say hello.</>
                ) : (
                  <>
                    You walked in as <span style={{ color: nameColor(username) }}>@{username}</span>. Nobody
                    else is here yet.{" "}
                    <button type="button" onClick={() => void share.copy()} className="text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none">
                      {share.copied ? "Link copied" : "Copy the invite link"}
                    </button>{" "}
                    to bring someone in.
                  </>
                )}
              </p>
            ) : (
              <ol className="list-none">
                {messages.map((message, index) => {
                  const previous = messages[index - 1];
                  const gap = previous
                    ? Date.parse(message.createdAt) - Date.parse(previous.createdAt)
                    : Number.POSITIVE_INFINITY;
                  const forMe = !message.mine && mentions(message.body, username);
                  const continued =
                    previous !== undefined &&
                    previous.username === message.username &&
                    gap >= 0 &&
                    gap < 3 * 60 * 1000;
                  const deleteButton =
                    message.mine && !message.pending ? (
                      <button
                        type="button"
                        onClick={() => remove(message)}
                        aria-label={`Delete your post: ${snippet(message.body)}`}
                        className="shrink-0 self-start text-[13px] text-muted-foreground underline decoration-transparent underline-offset-4 hover:text-destructive hover:decoration-destructive focus-visible:text-destructive focus-visible:outline-none sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      >
                        Delete
                      </button>
                    ) : null;
                  return (
                    <li
                      key={message.id}
                      className={`group px-4 text-[15px] leading-6 transition-colors hover:bg-white/[0.03] sm:items-baseline ${COLUMNS} ${continued ? "" : "pt-3 first:pt-0 sm:pt-2"} ${forMe ? "bg-signal/10 shadow-[inset_2px_0_0_var(--signal)]" : ""}`}
                    >
                      <div className={`${continued ? "hidden" : "flex"} items-baseline gap-2 sm:contents`}>
                        <time
                          dateTime={message.createdAt}
                          title={new Date(message.createdAt).toLocaleString()}
                          className={`order-2 text-[12px] text-muted-foreground tabular-nums sm:order-none sm:text-right ${continued ? "sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100" : ""}`}
                        >
                          {message.pending ? "…" : clockTime(message.createdAt)}
                        </time>
                        {continued ? (
                          <span aria-hidden="true" />
                        ) : message.mine ? (
                          <span
                            className="min-w-0 truncate font-semibold sm:text-right"
                            style={{ color: nameColor(message.username) }}
                          >
                            @{message.username}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => mention(message.username)}
                            title={`Mention @${message.username}`}
                            className="min-w-0 truncate font-semibold underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current focus-visible:outline-none sm:text-right"
                            style={{ color: nameColor(message.username) }}
                          >
                            @{message.username}
                          </button>
                        )}
                      </div>
                      <div className={`flex min-w-0 gap-3 ${message.pending ? "opacity-60" : ""}`}>
                        <div className="min-w-0 flex-1">
                          <MessageText text={message.body} me={username} />
                        </div>
                        {deleteButton}
                      </div>
                    </li>
                  );
                })}
                {unseen > 0 ? (
                  <li className="sticky bottom-0 z-10 flex list-none justify-center pt-2">
                    <Button type="button" onClick={jumpToLatest} className={`h-8 px-3 text-[13px] shadow-lg ${solid}`}>
                      <ArrowDown className="mr-1 size-3.5" />
                      {unseen === 1 ? "1 new post" : `${unseen} new posts`}
                    </Button>
                  </li>
                ) : null}
              </ol>
            )}
          </div>
        </div>

        <div role="status" aria-live="polite" className="relative z-30 h-0">
          {undo ? (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-md bg-primary py-1 pr-1 pl-3 text-[14px] whitespace-nowrap text-primary-foreground shadow-[0_8px_30px_rgba(0,0,0,0.6)] animate-in fade-in slide-in-from-bottom-2">
              <span>Post deleted</span>
              <button
                type="button"
                onClick={undoDelete}
                className="rounded-sm bg-primary-foreground px-2.5 py-1 font-semibold text-primary hover:bg-primary-foreground/85 focus-visible:ring-2 focus-visible:ring-signal focus-visible:outline-none"
              >
                Undo
              </button>
            </div>
          ) : null}
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void post();
          }}
          className={`shrink-0 border-t border-border px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-colors focus-within:border-muted-foreground sm:pb-3 ${COLUMNS}`}
        >
          <span className="hidden sm:block" />
          <span
            aria-hidden="true"
            className="hidden truncate pt-2 text-right text-[15px] leading-6 font-semibold sm:block"
            style={{ color: nameColor(username) }}
          >
            @{username}
          </span>
          <div className="min-w-0">
            <div className="flex items-end gap-3">
              <label htmlFor="composer" className="sr-only">
                Your post
              </label>
              <Textarea
                id="composer"
                ref={composer}
                value={draft}
                onChange={(event) => {
                  const chars = Array.from(event.target.value);
                  setDraft(chars.length > 300 ? chars.slice(0, 300).join("") : event.target.value);
                }}
                onKeyDown={onDraftKeyDown}
                placeholder="Say something"
                rows={1}
                maxLength={2000}
                className="max-h-40 min-h-10 resize-none rounded-none border-0 bg-transparent! px-0 py-2 text-[16px] leading-6 shadow-none placeholder:text-muted-foreground focus-visible:ring-0 sm:text-[15px] md:text-[15px] dark:bg-transparent!"
              />
              <Button type="submit" disabled={!canPost} className={`mb-0.5 h-9 shrink-0 px-4 text-[14px] sm:hidden ${solid}`}>
                Post
              </Button>
            </div>
            {postError ? (
              <p role="alert" className="pt-1 text-[13px] leading-5 text-destructive">
                {postError}
              </p>
            ) : null}
            <div className={`items-center justify-end gap-3 sm:flex ${draft.length > 0 ? "flex" : "hidden"}`}>
              <p className="mr-auto hidden text-[12px] text-muted-foreground md:block">
                Enter to post, Shift+Enter for a new line
              </p>
              {draft.length > 0 ? (
                <span
                  className={`text-[12px] tabular-nums ${remaining < 0 ? "text-destructive" : remaining <= 20 ? "text-signal" : "text-muted-foreground"}`}
                >
                  {remaining}
                </span>
              ) : null}
              <Button type="submit" disabled={!canPost} className={`hidden h-8 px-4 text-[14px] sm:inline-flex ${solid}`}>
                Post
              </Button>
            </div>
          </div>
        </form>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </main>

      <aside className="room-scroll hidden h-dvh overflow-y-auto pb-6 lg:block">
        <h2 className="flex h-14 items-center gap-2 px-5 text-[13px] text-muted-foreground">
          Here now
          <span className="tabular-nums">{online.length}</span>
        </h2>
        <RoomRail people={online} share={share} onMention={mention} onLeave={() => setLeaveOpen(true)} />
      </aside>

      <Sheet open={peopleOpen} onOpenChange={setPeopleOpen}>
        <SheetContent side="right" className="w-full gap-0 border-border bg-background! opacity-100! sm:max-w-xs">
          <SheetHeader className="px-5 pr-12">
            <SheetTitle className="font-heading text-[22px] font-extrabold tracking-[-0.02em]">Here now</SheetTitle>
            <SheetDescription>{online.length} in the room</SheetDescription>
          </SheetHeader>
          <div className="room-scroll min-h-0 flex-1 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <RoomRail people={online} share={share} onMention={mention} onLeave={() => setLeaveOpen(true)} />
          </div>
        </SheetContent>
      </Sheet>

      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} onLeave={() => void leave()} />
    </div>
  );
}
