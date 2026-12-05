"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { LogOut, MessagesSquare } from "lucide-react";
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
import { MessageText } from "@/components/message-text";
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

function PeopleList({ people }: { people: OnlineUser[] }) {
  if (people.length === 0) {
    return <p className="px-4 py-3 text-[15px] text-[#71767b]">Just you right now.</p>;
  }
  return (
    <ul>
      {people.map((person, index) => (
        <li key={`${person.username}-${index}`} className="flex items-center gap-3 px-4 py-3">
          <Avatar name={person.username} size={40} />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold">@{person.username}</p>
            {person.you ? <p className="text-[13px] text-[#71767b]">You</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function RoomNotes() {
  return (
    <section className="mt-4 rounded-2xl bg-[#16181c] p-4">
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

export function RoomScreen({
  username,
  onSignedOut,
}: {
  username: string;
  onSignedOut: () => void;
}) {
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [draft, setDraft] = useState("");
  const [postError, setPostError] = useState("");
  const [feedError, setFeedError] = useState("");
  const [live, setLive] = useState(true);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const previousCount = useRef(0);
  const leaving = useRef(false);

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
        if (response.status === 401) {
          onSignedOut();
          return;
        }
        if (!response.ok) throw new Error("feed");
        const data = (await response.json()) as FeedPayload;
        setLive(true);
        setFeedError("");
        setReady(true);
        setOnline(data.online);
        setMessages((current) => {
          const pending = current.filter((message) => message.pending);
          const stillPending = pending.filter(
            (message) =>
              !data.messages.some(
                (saved) => saved.mine && saved.username === message.username && saved.body === message.body,
              ),
          );
          const next = [...data.messages, ...stillPending];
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
      setUnseen(false);
    } else {
      setUnseen(true);
    }
  }, [messages]);

  function onScroll() {
    const element = scroller.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    stick.current = distance < 80;
    if (stick.current) setUnseen(false);
  }

  function jumpToLatest() {
    const element = scroller.current;
    if (!element) return;
    stick.current = true;
    element.scrollTop = element.scrollHeight;
    setUnseen(false);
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
      if (response.status === 401) {
        onSignedOut();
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

  async function remove(id: number) {
    const previous = messages;
    setMessages((current) => current.filter((message) => message.id !== id));
    try {
      const response = await fetch(`/api/messages/${id}`, { method: "DELETE" });
      if (response.status === 401) {
        onSignedOut();
        return;
      }
      if (!response.ok) {
        setMessages(previous);
        setPostError(await errorFrom(response));
      }
    } catch {
      setMessages(previous);
      setPostError("Couldn't delete that.");
    }
  }

  async function leave() {
    leaving.current = true;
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
    <div className="mx-auto flex h-dvh max-w-[1265px] justify-center bg-black text-[#e7e9ea]">
      <nav className="hidden h-dvh w-[68px] shrink-0 flex-col items-end px-1 py-1 sm:flex xl:w-[260px] xl:items-stretch xl:px-3">
        <div className="flex h-[53px] items-center justify-center xl:justify-start xl:px-3">
          <XMark className="size-8" />
        </div>
        <div
          aria-current="page"
          className="flex w-fit items-center gap-5 rounded-full px-3 py-3 text-xl font-bold"
        >
          <MessagesSquare className="size-6" />
          <span className="hidden xl:inline">Room</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          onClick={() => void leave()}
          className="mt-auto mb-3 h-12 rounded-full px-3 text-[15px] font-bold text-[#e7e9ea] hover:bg-[#181818] xl:w-fit xl:px-4"
        >
          <LogOut className="size-5 xl:hidden" />
          <span className="hidden xl:inline">Leave</span>
        </Button>
      </nav>

      <main className="relative flex h-dvh min-w-0 flex-1 flex-col sm:max-w-[600px] sm:border-x sm:border-[#2f3336]">
        <header className="z-20 flex h-[53px] shrink-0 items-center justify-between border-b border-[#2f3336] bg-black/80 px-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <XMark className="size-6 sm:hidden" />
            <div>
              <h1 className="text-[17px] leading-5 font-bold">The Hangout</h1>
              <p className="text-[13px] leading-4 text-[#71767b]">{live ? "Live" : "Reconnecting…"}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPeopleOpen(true)}
              className="h-9 rounded-full px-3 text-[14px] font-bold text-[#e7e9ea] hover:bg-[#181818] xl:hidden"
            >
              <span className="mr-2 inline-block size-2 rounded-full bg-[#1d9bf0]" />
              {online.length} here
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void leave()}
              className="h-9 rounded-full px-3 text-[14px] font-bold sm:hidden"
            >
              Leave
            </Button>
          </div>
        </header>

        {feedError ? (
          <p role="status" className="border-b border-[#2f3336] px-4 py-2 text-[13px] text-[#71767b]">
            {feedError}
          </p>
        ) : null}

        <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
          {!ready ? (
            <div aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex gap-3 border-b border-[#2f3336] px-4 py-3">
                  <div className="size-10 animate-pulse rounded-full bg-[#16181c]" />
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-3 w-28 animate-pulse rounded-full bg-[#16181c]" />
                    <div className="h-3 w-full animate-pulse rounded-full bg-[#16181c]" />
                    <div className="h-3 w-2/3 animate-pulse rounded-full bg-[#16181c]" />
                  </div>
                </div>
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="px-8 py-16 text-center">
              <h2 className="text-[22px] font-extrabold tracking-tight">The room is quiet</h2>
              <p className="mt-2 text-[15px] leading-5 text-[#71767b]">
                Say something. The first post sets the tone.
              </p>
            </div>
          ) : (
            <ol>
              {messages.map((message) => (
                <li
                  key={message.id}
                  className="group border-b border-[#2f3336] px-4 py-3 transition-colors hover:bg-white/[0.03]"
                >
                  <div className="flex gap-3">
                    <Avatar name={message.username} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1">
                        <span className="truncate text-[15px] font-bold">@{message.username}</span>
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
                            onClick={() => void remove(message.id)}
                            className="ml-auto text-[13px] text-[#71767b] opacity-100 hover:text-[#f4212e] sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                          >
                            Delete
                          </button>
                        ) : null}
                      </div>
                      <div className={message.pending ? "opacity-60" : undefined}>
                        <MessageText text={message.body} />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {unseen ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-[108px] flex justify-center">
            <Button
              type="button"
              onClick={jumpToLatest}
              className="pointer-events-auto h-8 rounded-full bg-[#1d9bf0] px-4 text-[14px] font-bold text-white hover:bg-[#1a8cd8]"
            >
              New posts
            </Button>
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void post();
          }}
          className="shrink-0 border-t border-[#2f3336] bg-black px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex gap-3">
            <Avatar name={username} />
            <label htmlFor="composer" className="sr-only">
              What&apos;s happening?
            </label>
            <Textarea
              id="composer"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onDraftKeyDown}
              placeholder="What's happening?"
              rows={1}
              maxLength={2000}
              className="max-h-40 min-h-[52px] resize-none rounded-none border-0 bg-transparent! px-0 py-2 text-[20px] leading-6 shadow-none placeholder:text-[#71767b] focus-visible:ring-0 md:text-[20px] dark:bg-transparent!"
            />
          </div>
          <div className="mt-1 flex items-center justify-end gap-3 border-t border-[#2f3336] pt-3">
            <p className="mr-auto hidden text-[13px] text-[#71767b] sm:block">
              Enter to post · Shift+Enter for a new line
            </p>
            {draft.length > 0 ? (
              <span className="text-[13px] tabular-nums" style={{ color: countColor }}>
                {remaining}
              </span>
            ) : null}
            {postError ? (
              <p role="alert" className="max-w-[180px] truncate text-[13px] text-[#f4212e]">
                {postError}
              </p>
            ) : null}
            <Button
              type="submit"
              disabled={!canPost}
              className="h-9 rounded-full bg-[#e7e9ea] px-4 text-[15px] font-bold text-[#0f1419] hover:bg-[#d7dbdc]"
            >
              Post
            </Button>
          </div>
        </form>
      </main>

      <aside className="hidden h-dvh w-[350px] shrink-0 overflow-y-auto px-6 xl:block">
        <section className="mt-3 rounded-2xl bg-[#16181c]">
          <h2 className="px-4 py-3 text-[20px] font-extrabold tracking-tight">Here now</h2>
          <PeopleList people={online} />
        </section>
        <RoomNotes />
      </aside>

      <Sheet open={peopleOpen} onOpenChange={setPeopleOpen}>
        <SheetContent
          side="right"
          className="w-full border-[#2f3336] bg-[#000000]! text-[#e7e9ea] opacity-100! sm:max-w-sm"
        >
          <SheetHeader>
            <SheetTitle className="text-[20px] font-extrabold">Here now</SheetTitle>
            <SheetDescription>{online.length} in the room</SheetDescription>
          </SheetHeader>
          <PeopleList people={online} />
          <div className="px-4 pb-6">
            <RoomNotes />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
