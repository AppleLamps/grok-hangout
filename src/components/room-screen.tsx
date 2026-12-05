"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { ArrowDown, Check, Link2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Avatar } from "@/components/avatar";
import { MessageText, mentions } from "@/components/message-text";
import { XMark } from "@/components/x-mark";
import { lengthOf } from "@/lib/text";
import { formatAge } from "@/lib/time";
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

function PeopleList({
  people,
  onMention,
}: {
  people: OnlineUser[];
  onMention: (username: string) => void;
}) {
  if (people.length === 0) {
    return <p className="px-4 py-3 text-[15px] text-[#71767b]">Just you right now.</p>;
  }
  return (
    <ul>
      {people.map((person, index) => (
        <li key={`${person.username}-${index}`}>
          {person.you ? (
            <div className="flex items-center gap-3 px-4 py-3">
              <Avatar name={person.username} size={40} />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold">@{person.username}</p>
                <p className="text-[13px] text-[#71767b]">You</p>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onMention(person.username)}
              title={`Mention @${person.username}`}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.06] focus-visible:outline-none"
            >
              <Avatar name={person.username} size={40} />
              <span className="min-w-0 truncate text-[15px] font-bold">@{person.username}</span>
              <span className="sr-only">, mention in your post</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function RoomNotes() {
  return (
    <section className="mt-4 rounded-2xl border border-[#2f3336] bg-[#16181c] p-4">
      <h2 className="text-[20px] font-extrabold tracking-tight">The room</h2>
      <p className="mt-2 text-[15px] leading-5">
        One thread, shared by everyone with the link. Your name stays while you&apos;re here.
      </p>
      <p className="mt-3 text-[13px] leading-5 text-[#71767b]">
        Posts are visible to anyone in the room. Don&apos;t share anything you wouldn&apos;t post.
      </p>
    </section>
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
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-[#5b7083]/40 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(320px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-black p-6 text-[#e7e9ea] shadow-[0_0_0_1px_#2f3336] transition duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
          <AlertDialog.Title className="text-[20px] leading-6 font-extrabold tracking-tight">
            Leave the room?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-[15px] leading-5 text-[#71767b]">
            Your name frees up, and someone else can take it.
          </AlertDialog.Description>
          <div className="mt-6 flex flex-col gap-3">
            <Button
              type="button"
              onClick={onLeave}
              className="h-11 rounded-full bg-[#f4212e] text-[15px] font-bold text-white hover:bg-[#dc1e29]"
            >
              Leave
            </Button>
            <AlertDialog.Close
              render={
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 rounded-full border border-[#536471] text-[15px] font-bold text-[#e7e9ea] hover:bg-[#181818]"
                />
              }
            >
              Stay
            </AlertDialog.Close>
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
  const [now, setNow] = useState(() => Date.now());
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
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(clock);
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
  const countColor = remaining < 0 ? "#f4212e" : remaining <= 20 ? "#1d9bf0" : "#71767b";
  const canPost = !sending && draft.trim().length > 0 && remaining >= 0;

  return (
    <div className="mx-auto grid h-dvh w-full max-w-[1260px] grid-cols-1 bg-black text-[#e7e9ea] sm:grid-cols-[72px_minmax(0,1fr)] lg:grid-cols-[72px_minmax(0,600px)_minmax(260px,1fr)] xl:grid-cols-[240px_600px_350px]">
      <nav className="hidden h-dvh flex-col px-2 py-1 sm:flex xl:px-3">
        <div className="flex h-[53px] items-center justify-center xl:justify-start xl:px-3">
          <XMark className="size-7" />
        </div>
        <button
          type="button"
          onClick={() => void share.copy()}
          title="Copy the room link"
          className="flex w-fit items-center gap-4 self-center rounded-full px-3 py-3 text-xl transition-colors hover:bg-[#181818] focus-visible:ring-2 focus-visible:ring-[#1d9bf0] focus-visible:outline-none xl:self-start xl:pr-6"
        >
          {share.copied ? <Check className="size-6 text-[#00ba7c]" /> : <Link2 className="size-6" />}
          <span className="hidden xl:inline">{share.copied ? "Copied" : "Invite people"}</span>
          <span className="sr-only xl:hidden">{share.copied ? "Link copied" : "Copy the room link"}</span>
        </button>
        <button
          type="button"
          onClick={() => window.open(xIntentUrl(), "_blank", "noopener,noreferrer")}
          title="Post the room link on X"
          className="flex w-fit items-center gap-4 self-center rounded-full px-3 py-3 text-xl transition-colors hover:bg-[#181818] focus-visible:ring-2 focus-visible:ring-[#1d9bf0] focus-visible:outline-none xl:self-start xl:pr-6"
        >
          <XMark className="size-6" />
          <span className="hidden xl:inline">Post to X</span>
          <span className="sr-only xl:hidden">Post the room link on X</span>
        </button>
        <div className="mt-auto mb-3 flex flex-col items-center gap-1 xl:items-stretch">
          <div className="flex items-center gap-3 rounded-full p-1.5 xl:px-3 xl:py-2" title={`You are @${username}`}>
            <Avatar name={username} />
            <div className="hidden min-w-0 xl:block">
              <p className="truncate text-[15px] leading-5 font-bold">@{username}</p>
              <p className="text-[13px] leading-4 text-[#71767b]">That&apos;s you</p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setLeaveOpen(true)}
            className="h-11 rounded-full px-3 text-[15px] font-bold text-[#71767b] hover:bg-[#f4212e]/10 hover:text-[#f4212e] xl:justify-start xl:px-4"
          >
            <LogOut className="size-5 xl:mr-1" />
            <span className="hidden xl:inline">Leave</span>
            <span className="sr-only xl:hidden">Leave</span>
          </Button>
        </div>
      </nav>

      <main className="relative flex h-dvh min-w-0 flex-col sm:border-x sm:border-[#2f3336]">
        <header className="z-20 flex h-16 shrink-0 items-center justify-between border-b border-[#2f3336] bg-black/75 px-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <XMark className="size-6 sm:hidden" />
            <div>
              <h1 className="text-[20px] leading-6 font-extrabold tracking-tight">The Hangout</h1>
              <p className="flex items-center gap-1.5 text-[13px] leading-4 text-[#71767b]">
                <span
                  className={`size-1.5 rounded-full ${live ? "bg-[#1d9bf0] shadow-[0_0_10px_#1d9bf0]" : "bg-[#71767b]"}`}
                />
                {live ? "Live" : "Reconnecting"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPeopleOpen(true)}
              className="h-9 rounded-full px-3 text-[14px] font-bold text-[#e7e9ea] hover:bg-[#181818] lg:hidden"
            >
              <span className="mr-2 inline-block size-2 rounded-full bg-[#1d9bf0]" />
              {online.length} here
            </Button>
          </div>
        </header>

        {feedError ? (
          <p role="status" className="border-b border-[#2f3336] px-4 py-2 text-[13px] text-[#71767b]">
            {feedError}
          </p>
        ) : null}

        <div ref={scroller} onScroll={onScroll} className="room-scroll min-h-0 flex-1 overflow-y-auto">
          {!ready ? (
            <div aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex gap-3 px-4 py-3">
                  <div className="size-10 animate-pulse rounded-full bg-[#16181c]" />
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-3 w-28 animate-pulse rounded-full bg-[#16181c]" />
                    <div className="h-3 w-full animate-pulse rounded-full bg-[#16181c]" />
                    <div className="h-3 w-2/3 animate-pulse rounded-full bg-[#16181c]" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex min-h-full flex-col">
              {messages.length > 0 ? (
                <p className="flex items-center gap-2 border-b border-[#2f3336] px-4 py-2.5 text-[13px] text-[#71767b]">
                  <span className="size-1.5 shrink-0 rounded-full bg-[#1d9bf0]" />
                  <span>
                    <span className="font-bold tracking-[0.12em] text-[#1d9bf0]">OPEN THREAD</span>
                    {" · "}Everyone with the link can read this.
                  </span>
                </p>
              ) : (
              <div className="px-4 pt-5">
                <div className="overflow-hidden rounded-2xl border border-[#2f3336] bg-[linear-gradient(165deg,rgba(29,155,240,0.28),#16181c_58%)] px-5 py-5">
                  <p className="flex items-center gap-2 text-[13px] font-bold tracking-[0.16em] text-[#1d9bf0]">
                    <span className="size-2 rounded-full bg-[#1d9bf0] shadow-[0_0_12px_#1d9bf0]" />
                    OPEN THREAD
                  </p>
                  <h2 className="mt-3 max-w-[18rem] text-[30px] leading-[1.1] font-extrabold tracking-[-0.04em]">
                    The room is quiet.
                  </h2>
                  <p className="mt-2 text-[15px] leading-5 text-[#c4c8cb]">
                    {online.length === 1 ? "Just you so far." : `${online.length} people in here.`}{" "}
                    The first post sets the tone.
                  </p>
                </div>
              </div>
              )}
              {messages.length === 0 ? <div className="flex-1" /> : null}
            <ol className="mt-2 list-none pb-2">
              {messages.map((message, index) => {
                const previous = messages[index - 1];
                const gap = previous ? Date.parse(message.createdAt) - Date.parse(previous.createdAt) : Number.POSITIVE_INFINITY;
                const forMe = !message.mine && mentions(message.body, username);
                const continued =
                  previous !== undefined &&
                  previous.username === message.username &&
                  gap >= 0 &&
                  gap < 3 * 60 * 1000;
                return (
                  <li
                    key={message.id}
                    className={`group mx-2 rounded-xl px-2 transition-colors hover:bg-white/[0.04] ${continued ? "pb-1.5" : "py-2.5"} ${message.mine ? "bg-[#1d9bf0]/[0.06]" : ""} ${forMe ? "bg-[#ffd400]/[0.07] shadow-[inset_3px_0_0_#ffd400]" : ""}`}
                  >
                    <div className="flex gap-3">
                      {continued ? (
                        <time
                          dateTime={message.createdAt}
                          title={new Date(message.createdAt).toLocaleString()}
                          className="w-10 shrink-0 pt-0.5 text-right text-[11px] leading-4 text-[#71767b] tabular-nums opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                        >
                          {message.pending ? "" : clockTime(message.createdAt)}
                        </time>
                      ) : (
                        <Avatar name={message.username} />
                      )}
                      <div className="min-w-0 flex-1">
                        {continued ? null : (
                          <div className="flex items-baseline gap-1">
                            {message.mine ? (
                              <span className="truncate text-[15px] font-bold">@{message.username}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => mention(message.username)}
                                title={`Mention @${message.username}`}
                                className="truncate text-[15px] font-bold hover:underline focus-visible:underline focus-visible:outline-none"
                              >
                                @{message.username}
                              </button>
                            )}
                            <time
                              dateTime={message.createdAt}
                              title={new Date(message.createdAt).toLocaleString()}
                              className="shrink-0 text-[15px] text-[#71767b]"
                            >
                              · {message.pending ? "sending" : formatAge(message.createdAt, now)}
                            </time>
                            {message.mine && !message.pending ? (
                              <button
                                type="button"
                                onClick={() => remove(message)}
                                aria-label={`Delete your post: ${snippet(message.body)}`}
                                className="ml-auto text-[13px] text-[#71767b] opacity-100 hover:text-[#f4212e] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                              >
                                Delete
                              </button>
                            ) : null}
                          </div>
                        )}
                        <div className={`flex gap-3 ${message.pending ? "opacity-60" : ""}`}>
                          <div className="min-w-0 flex-1">
                            <MessageText text={message.body} me={username} />
                          </div>
                          {continued && message.mine && !message.pending ? (
                            <button
                              type="button"
                              onClick={() => remove(message)}
                              aria-label={`Delete your post: ${snippet(message.body)}`}
                              className="shrink-0 self-center text-[13px] text-[#71767b] opacity-100 hover:text-[#f4212e] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                            >
                              Delete
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
              {unseen > 0 ? (
                <li className="sticky bottom-3 z-10 flex list-none justify-center">
                  <Button
                    type="button"
                    onClick={jumpToLatest}
                    className="h-8 rounded-full bg-[#1d9bf0] px-4 text-[14px] font-bold text-white shadow-lg hover:bg-[#1a8cd8]"
                  >
                    <ArrowDown className="mr-1 size-4" />
                    {unseen === 1 ? "1 new post" : `${unseen} new posts`}
                  </Button>
                </li>
              ) : null}
            </ol>
            </div>
          )}
        </div>

        <div role="status" aria-live="polite" className="relative z-30 h-0">
          {undo ? (
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-full bg-[#1d9bf0] py-1.5 pr-1.5 pl-4 text-[15px] whitespace-nowrap text-white shadow-[0_8px_30px_rgba(0,0,0,0.6)] animate-in fade-in slide-in-from-bottom-2">
              <span>Post deleted</span>
              <button
                type="button"
                onClick={undoDelete}
                className="rounded-full bg-white/15 px-3 py-1 font-bold hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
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
          className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 rounded-2xl border border-[#2f3336] bg-[#16181c] px-3 py-2 sm:px-4 sm:pt-3 sm:pb-3 shadow-[0_-20px_60px_rgba(0,0,0,0.45)] focus-within:border-[#1d9bf0]"
        >
          <div className="flex items-end gap-3 sm:items-start">
            <span className="hidden sm:contents">
              <Avatar name={username} />
            </span>
            <label htmlFor="composer" className="sr-only">
              What&apos;s happening?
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
              placeholder="What's happening?"
              rows={1}
              maxLength={2000}
              className="max-h-40 min-h-10 resize-none rounded-none border-0 bg-transparent! px-0 py-2 text-[17px] leading-6 shadow-none placeholder:text-[#71767b] focus-visible:ring-0 sm:min-h-[52px] sm:text-[20px] md:text-[20px] dark:bg-transparent!"
            />
            <Button
              type="submit"
              disabled={!canPost}
              className="mb-0.5 h-9 min-w-[64px] shrink-0 rounded-full bg-[#e7e9ea] px-4 text-[15px] font-bold text-[#0f1419] hover:bg-[#d7dbdc] disabled:bg-[#2f3336] disabled:text-[#71767b] disabled:opacity-100 sm:hidden"
            >
              Post
            </Button>
          </div>
          {postError ? (
            <p role="alert" className="px-1 pt-1 text-[13px] leading-5 text-[#f4212e]">
              {postError}
            </p>
          ) : null}
          <div className={`mt-1 items-center justify-end gap-3 sm:flex ${draft.length > 0 ? "flex" : "hidden"}`}>
            <p className="mr-auto hidden text-[13px] text-[#71767b] md:block">
              Enter to post · Shift+Enter for a new line
            </p>
            {draft.length > 0 ? (
              <span className="text-[13px] tabular-nums" style={{ color: countColor }}>
                {remaining}
              </span>
            ) : null}
            <Button
              type="submit"
              disabled={!canPost}
              className="hidden h-9 min-w-[72px] rounded-full bg-[#e7e9ea] px-4 text-[15px] font-bold text-[#0f1419] hover:bg-[#d7dbdc] disabled:bg-[#2f3336] disabled:text-[#71767b] disabled:opacity-100 sm:inline-flex"
            >
              Post
            </Button>
          </div>
        </form>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </main>

      <aside className="room-scroll hidden h-dvh overflow-y-auto px-4 lg:block xl:px-6">
        <section className="mt-3 rounded-2xl border border-[#2f3336] bg-[#16181c]">
          <h2 className="flex items-center justify-between px-4 py-3 text-[20px] font-extrabold tracking-tight">
            Here now
            <span className="rounded-full bg-[#1d9bf0]/15 px-2 py-0.5 text-[13px] font-bold text-[#1d9bf0]">
              {online.length}
            </span>
          </h2>
          <PeopleList people={online} onMention={mention} />
        </section>
        <RoomNotes />
      </aside>

      <Sheet open={peopleOpen} onOpenChange={setPeopleOpen}>
        <SheetContent
          side="right"
          className="w-full border-[#2f3336] bg-[#000000]! text-[#e7e9ea] opacity-100! sm:max-w-sm"
        >
          <SheetHeader className="pr-10">
            <SheetTitle className="text-[20px] font-extrabold">Here now</SheetTitle>
            <SheetDescription>{online.length} in the room</SheetDescription>
          </SheetHeader>
          <PeopleList people={online} onMention={mention} />
          <div className="px-4">
            <RoomNotes />
          </div>
          <div className="mt-auto flex flex-col gap-3 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <Button
              type="button"
              onClick={() => void share.copy()}
              className="h-11 w-full rounded-full bg-[#e7e9ea] text-[15px] font-bold text-[#0f1419] hover:bg-[#d7dbdc]"
            >
              {share.copied ? <Check className="mr-1 size-4" /> : <Link2 className="mr-1 size-4" />}
              {share.copied ? "Link copied" : "Invite people"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => window.open(xIntentUrl(), "_blank", "noopener,noreferrer")}
              className="h-11 w-full rounded-full border border-[#536471] text-[15px] font-bold text-[#e7e9ea] hover:bg-[#181818]"
            >
              <XMark className="mr-1 size-4" />
              Post to X
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setLeaveOpen(true)}
              className="h-11 w-full rounded-full border border-[#536471] text-[15px] font-bold text-[#f4212e] hover:bg-[#f4212e]/10 hover:text-[#f4212e]"
            >
              <LogOut className="mr-1 size-4" />
              Leave the room
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} onLeave={() => void leave()} />
    </div>
  );
}
