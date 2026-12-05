"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { ArrowDown, CornerDownRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LeaveDialog } from "@/components/leave-dialog";
import { MessageText, firstXPostLink, mentions } from "@/components/message-text";
import { RoomRail } from "@/components/room-rail";
import { XPostPreview } from "@/components/x-post-preview";
import { nameColor } from "@/lib/name-color";
import {
  COLUMNS,
  DRAFT_KEY,
  TEXT_COLUMN,
  byTime,
  clockTime,
  errorFrom,
  playMentionSound,
  readDraft,
  readMuted,
  readNotify,
  saveMuted,
  saveNotify,
  snippet,
  typingLine,
  useCopyLink,
} from "@/lib/room-client";
import { lengthOf } from "@/lib/text";
import { REACTIONS, type FeedPayload, type OnlineUser, type Reaction, type RoomMessage } from "@/lib/types";

const UNDO_MS = 4000;
const TYPING_EVERY_MS = 3000;
const REJOIN_MS = 2 * 60 * 1000;
// Shorter than the time the server keeps announcing a deletion.
const STALE_MS = 5 * 60 * 1000;

// Someone walking in or leaving, as this browser saw it happen.
type RoomEvent = {
  id: string;
  kind: "join" | "leave";
  username: string;
  at: string;
};

type Row = { kind: "post"; message: RoomMessage } | { kind: "event"; event: RoomEvent };

function signature(message: RoomMessage) {
  const reactions = (message.reactions ?? [])
    .map((reaction) => `${reaction.emoji}${reaction.count}${reaction.mine ? "!" : ""}`)
    .join(",");
  return `${message.id}|${message.body}|${message.replyTo?.id ?? 0}|${reactions}`;
}

function toggled(reactions: Reaction[] | undefined, emoji: string) {
  const list = reactions ?? [];
  const existing = list.find((reaction) => reaction.emoji === emoji);
  if (!existing) return [...list, { emoji, count: 1, mine: true }];
  return list
    .map((reaction) =>
      reaction.emoji === emoji
        ? { ...reaction, count: reaction.count + (reaction.mine ? -1 : 1), mine: !reaction.mine }
        : reaction,
    )
    .filter((reaction) => reaction.count > 0);
}

const rowAction =
  "inline-flex h-9 items-center rounded-sm px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground focus-visible:outline-none sm:h-7";

export function RoomScreen({
  username,
  onSignedOut,
}: {
  username: string;
  onSignedOut: (message?: string) => void;
}) {
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  const [events, setEvents] = useState<RoomEvent[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [draft, setDraft] = useState(readDraft);
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const [muted, setMuted] = useState(readMuted);
  const [alerts, setAlerts] = useState(readNotify);
  const [postError, setPostError] = useState("");
  const [feedError, setFeedError] = useState("");
  const [live, setLive] = useState(true);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [undo, setUndo] = useState<RoomMessage | null>(null);
  const [mutedNote, setMutedNote] = useState("");
  const [unseen, setUnseen] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [unread, setUnread] = useState(0);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [flashId, setFlashId] = useState<number | null>(null);
  const knownIds = useRef<Set<number> | null>(null);
  const share = useCopyLink();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const previousCount = useRef(0);
  const leaving = useRef(false);
  const hiddenIds = useRef(new Set<number>());
  const pendingDeletes = useRef(new Map<number, number>());
  const roster = useRef<Map<string, string> | null>(null);
  const oldestId = useRef<number | null>(null);
  const clockOffset = useRef(0);
  const lastBeat = useRef<number | null>(null);
  const keepFromBottom = useRef<number | null>(null);
  const typingSent = useRef(0);
  const mutedTimer = useRef(0);
  const flashTimer = useRef(0);
  const alertsOn = useRef(alerts);
  const mutedNow = useRef(muted);

  useEffect(() => {
    alertsOn.current = alerts;
    mutedNow.current = muted;
  }, [alerts, muted]);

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
      window.clearTimeout(mutedTimer.current);
      window.clearTimeout(flashTimer.current);
      flush();
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer = 0;

    // Compare who is here now with who was here a moment ago, and write the
    // difference into the log.
    function noteRoster(people: OnlineUser[], at: string) {
      const next = new Map(
        people.filter((person) => !person.you).map((person) => [person.username.toLowerCase(), person.username]),
      );
      const before = roster.current;
      roster.current = next;
      if (!before) return;
      const fresh: RoomEvent[] = [];
      const back = new Set<string>();
      for (const [key, name] of next) {
        if (!before.has(key)) {
          back.add(key);
          fresh.push({ id: `${at}-join-${key}`, kind: "join", username: name, at });
        }
      }
      for (const [key, name] of before) {
        if (!next.has(key)) fresh.push({ id: `${at}-leave-${key}`, kind: "leave", username: name, at });
      }
      if (fresh.length === 0) return;
      setEvents((current) => {
        // A background tab can drop out for a moment and come back. Take the
        // "left" line away instead of logging a leave and a join each time.
        const recent = Date.parse(at) - REJOIN_MS;
        const returned = new Set(
          current
            .filter(
              (event) =>
                event.kind === "leave" && back.has(event.username.toLowerCase()) && Date.parse(event.at) > recent,
            )
            .map((event) => event.username.toLowerCase()),
        );
        return [
          ...current.filter((event) => !(event.kind === "leave" && returned.has(event.username.toLowerCase()))),
          ...fresh.filter((event) => !(event.kind === "join" && returned.has(event.username.toLowerCase()))),
        ].slice(-60);
      });
    }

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
        setOnline((current) =>
          current.map((person) => person.username).join() === data.online.map((person) => person.username).join()
            ? current
            : data.online,
        );
        setTyping((current) => (current.join() === data.typing.join() ? current : data.typing));
        // Join and leave lines take the room's time, not this device's.
        clockOffset.current = Date.parse(data.now) - Date.now();
        noteRoster(data.online, data.now);
        // Deletions are only announced for a few minutes. After a longer gap,
        // earlier pages may hold posts that are gone, so let them go.
        const beat = Date.now();
        const stale = lastBeat.current !== null && beat - lastBeat.current > STALE_MS;
        lastBeat.current = beat;
        const gone = new Set(data.deleted);
        const windowStart = data.messages[0]?.id;
        if (
          windowStart !== undefined &&
          (stale || oldestId.current === null || oldestId.current >= windowStart)
        ) {
          setHasEarlier(data.hasEarlier);
        }
        setMessages((current) => {
          for (const id of hiddenIds.current) {
            if (!data.messages.some((message) => message.id === id)) hiddenIds.current.delete(id);
          }
          const confirmed = data.messages.filter((message) => !hiddenIds.current.has(message.id));
          const seen = new Set(confirmed.map((message) => message.id));
          const newest = confirmed.reduce((max, message) => Math.max(max, message.id), 0);
          // Posts older than what the server sends now: ones that scrolled out
          // of its window, and earlier pages this person loaded.
          const earlier =
            windowStart === undefined || stale
              ? []
              : current.filter(
                  (message) =>
                    !message.pending &&
                    message.id > 0 &&
                    message.id < windowStart &&
                    !gone.has(message.id) &&
                    !hiddenIds.current.has(message.id),
                );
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
          const next = [...earlier, ...confirmed, ...justSent, ...pending].sort(byTime);
          const same =
            current.length === next.length &&
            current.every((message, index) => signature(message) === signature(next[index]));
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

  const visible = messages.filter((message) => message.mine || !muted.has(message.username.toLowerCase()));
  const rows: Row[] = [
    ...visible.map((message): Row => ({ kind: "post", message })),
    ...events
      .filter((event) => !muted.has(event.username.toLowerCase()))
      .map((event): Row => ({ kind: "event", event })),
  ].sort((a, b) => {
    const left = a.kind === "post" ? a.message.createdAt : a.event.at;
    const right = b.kind === "post" ? b.message.createdAt : b.event.at;
    return left.localeCompare(right);
  });

  useLayoutEffect(() => {
    const element = scroller.current;
    oldestId.current = messages.find((message) => message.id > 0)?.id ?? null;
    const count = messages.length + events.length;
    const grew = count > previousCount.current;
    previousCount.current = count;
    if (!element) return;
    if (keepFromBottom.current !== null) {
      // Earlier posts were added above: hold the reader's place.
      element.scrollTop = element.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
      return;
    }
    if (grew && stick.current) {
      element.scrollTop = element.scrollHeight;
      setUnseen(0);
    }
  }, [messages, events]);

  // A link preview or a reaction can make the log taller after it rendered.
  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Tell screen readers about new posts from other people, count them in the
  // tab title while the tab is in the background, and alert on a mention.
  useEffect(() => {
    if (!ready) return;
    const known = knownIds.current;
    knownIds.current = new Set(messages.map((message) => message.id));
    if (!known) return;
    const newestKnown = [...known].reduce((max, id) => Math.max(max, id), 0);
    const arrived = messages.filter(
      (message) =>
        !message.mine &&
        message.id > newestKnown &&
        !known.has(message.id) &&
        !mutedNow.current.has(message.username.toLowerCase()),
    );
    if (arrived.length === 0) return;
    const latest = arrived[arrived.length - 1];
    const me = username.toLowerCase();
    const mentioned = arrived.filter(
      (message) => mentions(message.body, username) || message.replyTo?.username.toLowerCase() === me,
    );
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
      if (last && alertsOn.current && (document.hidden || !document.hasFocus())) {
        playMentionSound();
        try {
          if ("Notification" in window && Notification.permission === "granted") {
            const note = new Notification(`@${last.username} mentioned you`, {
              body: last.body,
              tag: "hangout-mention",
            });
            note.onclick = () => {
              window.focus();
              note.close();
            };
          }
        } catch {
          /* the sound still played */
        }
      }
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

  function jumpToPost(id: number) {
    const target = document.getElementById(`post-${id}`);
    if (!target) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    setFlashId(id);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashId(null), 1600);
  }

  async function loadEarlier() {
    const before = oldestId.current;
    if (loadingEarlier || before === null) return;
    setLoadingEarlier(true);
    try {
      const response = await fetch(`/api/feed?before=${before}`, { cache: "no-store" });
      if (!response.ok) throw new Error("earlier");
      const data = (await response.json()) as { messages: RoomMessage[]; hasEarlier: boolean };
      const element = scroller.current;
      if (element) keepFromBottom.current = element.scrollHeight - element.scrollTop;
      stick.current = false;
      setHasEarlier(data.hasEarlier);
      setMessages((current) => {
        const have = new Set(current.map((message) => message.id));
        return [...data.messages.filter((message) => !have.has(message.id)), ...current].sort(byTime);
      });
    } catch {
      setFeedError("Couldn't load earlier posts. Try again.");
    } finally {
      setLoadingEarlier(false);
    }
  }

  function noteTyping(value: string) {
    if (value.trim() === "") {
      if (typingSent.current) {
        typingSent.current = 0;
        void fetch("/api/typing", { method: "DELETE" }).catch(() => {});
      }
      return;
    }
    if (Date.now() - typingSent.current > TYPING_EVERY_MS) {
      typingSent.current = Date.now();
      void fetch("/api/typing", { method: "POST" }).catch(() => {});
    }
  }

  function focusComposer(caret?: number) {
    window.requestAnimationFrame(() => {
      composer.current?.focus();
      if (caret !== undefined) composer.current?.setSelectionRange(caret, caret);
    });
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
    focusComposer(before.length + tag.length);
  }

  function startReply(message: RoomMessage) {
    setReplyTo(message);
    setActiveId(null);
    focusComposer();
  }

  async function post() {
    const body = draft;
    const answering = replyTo;
    if (sending || lengthOf(body.trim()) === 0 || lengthOf(body.trim()) > 280) return;
    setSending(true);
    setPostError("");
    const tempId = -Date.now();
    const optimistic: RoomMessage = {
      id: tempId,
      username,
      body: body.trim(),
      createdAt: new Date(Date.now() + clockOffset.current).toISOString(),
      mine: true,
      pending: true,
      replyTo: answering ? { id: answering.id, username: answering.username, body: answering.body } : null,
    };
    stick.current = true;
    setMessages((current) => [...current, optimistic]);
    setDraft("");
    setReplyTo(null);
    typingSent.current = 0;
    function putBack(problem: string) {
      setMessages((current) => current.filter((message) => message.id !== tempId));
      setDraft(body);
      setReplyTo(answering);
      setPostError(problem);
    }
    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, replyTo: answering?.id ?? null }),
      });
      if (response.status === 401 || response.status === 409) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        onSignedOut(response.status === 409 ? data?.error : undefined);
        return;
      }
      if (!response.ok) {
        putBack(await errorFrom(response));
        return;
      }
      const data = (await response.json()) as { message: RoomMessage };
      setMessages((current) => {
        const without = current.filter((message) => message.id !== tempId && message.id !== data.message.id);
        return [...without, data.message].sort(byTime);
      });
    } catch {
      putBack("Couldn't post that. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function react(message: RoomMessage, emoji: string) {
    const flip = (current: RoomMessage[]) =>
      current.map((item) => (item.id === message.id ? { ...item, reactions: toggled(item.reactions, emoji) } : item));
    setMessages(flip);
    try {
      const response = await fetch(`/api/messages/${message.id}/reactions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ emoji }),
      });
      if (response.status === 401 || response.status === 409) {
        onSignedOut();
        return;
      }
      if (!response.ok) {
        setMessages(flip);
        setPostError(await errorFrom(response));
        return;
      }
      const data = (await response.json()) as { reactions: Reaction[] };
      setMessages((current) =>
        current.map((item) => (item.id === message.id ? { ...item, reactions: data.reactions } : item)),
      );
    } catch {
      setMessages(flip);
      setPostError("Couldn't add that reaction.");
    }
  }

  function toggleMute(name: string) {
    const key = name.toLowerCase();
    const next = new Set(muted);
    const muting = !next.has(key);
    if (muting) next.add(key);
    else next.delete(key);
    setMuted(next);
    saveMuted(next);
    setActiveId(null);
    window.clearTimeout(mutedTimer.current);
    setMutedNote(muting ? name : "");
    if (muting) mutedTimer.current = window.setTimeout(() => setMutedNote(""), UNDO_MS);
  }

  async function toggleAlerts() {
    if (alerts) {
      setAlerts(false);
      saveNotify(false);
      return;
    }
    setAlerts(true);
    saveNotify(true);
    // The sound works without permission; the desktop note needs it.
    playMentionSound();
    try {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
    } catch {
      /* sound only */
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
    setMutedNote("");
    if (replyTo?.id === id) setReplyTo(null);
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
    if (event.key === "Escape" && replyTo) {
      event.preventDefault();
      setReplyTo(null);
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    void post();
  }

  // On a touch screen there is no hover, so a tap on a post shows its actions.
  function onRowClick(event: MouseEvent<HTMLLIElement>, id: number) {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    if ((event.target as HTMLElement).closest("a, button")) return;
    setActiveId((current) => (current === id ? null : id));
  }

  const remaining = 280 - lengthOf(draft);
  const canPost = !sending && draft.trim().length > 0 && remaining >= 0;
  const me = username.toLowerCase();
  const typingNow = typingLine(typing.filter((name) => !muted.has(name.toLowerCase())));
  const solid =
    "rounded-md bg-primary font-semibold text-primary-foreground hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100";
  const rail = (
    <RoomRail
      people={online}
      muted={muted}
      share={share}
      alerts={alerts}
      onToggleAlerts={() => void toggleAlerts()}
      onMention={mention}
      onToggleMute={toggleMute}
      onLeave={() => setLeaveOpen(true)}
    />
  );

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
          <div
            ref={content}
            className="relative flex min-h-full flex-col justify-end pt-3 pb-6 sm:before:absolute sm:before:inset-y-0 sm:before:left-[214px] sm:before:w-px sm:before:bg-border"
          >
            {!ready ? (
              <div aria-hidden="true" className={`space-y-3 px-4 ${TEXT_COLUMN}`}>
                {["w-3/5", "w-4/5", "w-2/5"].map((width) => (
                  <div key={width} className={`h-3 animate-pulse rounded-sm bg-secondary ${width}`} />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <p className={`max-w-[640px] px-4 text-[15px] leading-6 text-muted-foreground ${TEXT_COLUMN}`}>
                {online.length > 1 ? (
                  <>{online.length} people are here and nobody has posted yet. Say hello.</>
                ) : (
                  <>
                    You walked in as <span style={{ color: nameColor(username) }}>@{username}</span>. Nobody
                    else is here yet.{" "}
                    <button
                      type="button"
                      onClick={() => void share.copy()}
                      className="text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none"
                    >
                      {share.copied ? "Link copied" : "Copy the invite link"}
                    </button>{" "}
                    to bring someone in.
                  </>
                )}
              </p>
            ) : (
              <ol className="list-none">
                {visible.length > 0 ? (
                  <li className={`px-4 pb-2 text-[13px] leading-6 text-muted-foreground ${TEXT_COLUMN}`}>
                    {hasEarlier ? (
                      <button
                        type="button"
                        onClick={() => void loadEarlier()}
                        disabled={loadingEarlier}
                        className="inline-flex min-h-11 items-center text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground focus-visible:decoration-foreground focus-visible:outline-none disabled:text-muted-foreground sm:min-h-6"
                      >
                        {loadingEarlier ? "Loading…" : "Load earlier posts"}
                      </button>
                    ) : (
                      "The log starts here."
                    )}
                  </li>
                ) : null}
                {rows.map((row, index) => {
                  const previous = rows[index - 1];
                  if (row.kind === "event") {
                    const { event } = row;
                    return (
                      <li
                        key={event.id}
                        className={`px-4 pt-1 text-[13px] leading-6 text-muted-foreground sm:items-baseline ${COLUMNS}`}
                      >
                        <time dateTime={event.at} className="hidden text-right text-[12px] tabular-nums sm:block">
                          {clockTime(event.at)}
                        </time>
                        <span aria-hidden="true" className="hidden sm:block" />
                        <p>
                          <span style={{ color: nameColor(event.username) }}>@{event.username}</span>{" "}
                          {event.kind === "join" ? "walked in" : "left"}
                        </p>
                      </li>
                    );
                  }
                  const { message } = row;
                  const before = previous?.kind === "post" ? previous.message : undefined;
                  const gap = before
                    ? Date.parse(message.createdAt) - Date.parse(before.createdAt)
                    : Number.POSITIVE_INFINITY;
                  const answered = message.replyTo ?? null;
                  const forMe =
                    !message.mine &&
                    (mentions(message.body, username) || answered?.username.toLowerCase() === me);
                  const continued =
                    before !== undefined && before.username === message.username && gap >= 0 && gap < 3 * 60 * 1000;
                  const xLink = firstXPostLink(message.body);
                  const reactions = message.reactions ?? [];
                  const active = activeId === message.id;
                  return (
                    <li
                      key={message.id}
                      id={`post-${message.id}`}
                      onClick={(event) => onRowClick(event, message.id)}
                      className={`group relative px-4 text-[15px] leading-6 transition-colors duration-300 hover:bg-white/[0.03] sm:items-baseline ${COLUMNS} ${continued ? "" : "pt-3 sm:pt-2"} ${forMe ? "bg-signal/10 shadow-[inset_2px_0_0_var(--signal)]" : ""} ${flashId === message.id || active ? "bg-white/[0.07]" : ""}`}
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
                      <div className={`min-w-0 ${message.pending ? "opacity-60" : ""}`}>
                        {answered ? (
                          <button
                            type="button"
                            onClick={() => jumpToPost(answered.id)}
                            title="Show the post this answers"
                            className="flex max-w-full items-center gap-1 text-left text-[13px] leading-5 text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
                          >
                            <CornerDownRight aria-hidden="true" className="size-3 shrink-0" />
                            <span className="sr-only">Replying to </span>
                            <span className="shrink-0" style={{ color: nameColor(answered.username) }}>
                              @{answered.username}
                            </span>
                            <span className="truncate">
                              {muted.has(answered.username.toLowerCase()) ? "muted" : snippet(answered.body, 70)}
                            </span>
                          </button>
                        ) : null}
                        <MessageText text={message.body} me={username} />
                        {xLink ? <XPostPreview url={xLink} /> : null}
                        {reactions.length > 0 ? (
                          <div className="mt-1 mb-0.5 flex flex-wrap gap-1">
                            {reactions.map((reaction) => (
                              <button
                                key={reaction.emoji}
                                type="button"
                                onClick={() => void react(message, reaction.emoji)}
                                aria-pressed={reaction.mine}
                                aria-label={`${reaction.emoji} ${reaction.count}${reaction.mine ? ", including yours. Take it back" : ". Add yours"}`}
                                className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[12px] leading-none tabular-nums hover:border-muted-foreground focus-visible:border-foreground focus-visible:outline-none sm:h-6 ${reaction.mine ? "border-muted-foreground bg-accent" : "border-border"}`}
                              >
                                <span aria-hidden="true">{reaction.emoji}</span>
                                {reaction.count}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      {message.pending ? null : (
                        <div
                          className={`absolute top-0 right-3 z-10 flex -translate-y-1/2 items-center rounded-md border border-border bg-popover p-0.5 shadow-[0_4px_16px_rgba(0,0,0,0.5)] ${active ? "" : "pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100"}`}
                        >
                          {REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                setActiveId(null);
                                void react(message, emoji);
                              }}
                              aria-label={`React with ${emoji} to: ${snippet(message.body)}`}
                              className="inline-flex size-9 items-center justify-center rounded-sm text-[15px] leading-none hover:bg-accent focus-visible:bg-accent focus-visible:outline-none sm:size-7"
                            >
                              {emoji}
                            </button>
                          ))}
                          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
                          <button
                            type="button"
                            onClick={() => startReply(message)}
                            aria-label={`Reply to @${message.username}: ${snippet(message.body)}`}
                            className={rowAction}
                          >
                            Reply
                          </button>
                          {message.mine ? (
                            <button
                              type="button"
                              onClick={() => remove(message)}
                              aria-label={`Delete your post: ${snippet(message.body)}`}
                              className={`${rowAction} hover:text-destructive focus-visible:text-destructive`}
                            >
                              Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggleMute(message.username)}
                              aria-label={`Mute @${message.username}`}
                              className={rowAction}
                            >
                              Mute
                            </button>
                          )}
                        </div>
                      )}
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
          {undo || mutedNote ? (
            <div className="absolute bottom-8 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-md bg-primary py-1 pr-1 pl-3 text-[14px] whitespace-nowrap text-primary-foreground shadow-[0_8px_30px_rgba(0,0,0,0.6)] animate-in fade-in slide-in-from-bottom-2">
              <span>{undo ? "Post deleted" : `@${mutedNote} muted`}</span>
              <button
                type="button"
                onClick={() => (undo ? undoDelete() : toggleMute(mutedNote))}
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
          className={`relative shrink-0 border-t border-border px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-colors focus-within:border-muted-foreground sm:pb-3 ${COLUMNS}`}
        >
          {typingNow ? (
            <p
              className={`pointer-events-none absolute inset-x-0 bottom-full truncate bg-background px-4 pb-1 text-[12px] leading-5 text-muted-foreground ${TEXT_COLUMN}`}
            >
              {typingNow}
            </p>
          ) : null}
          <span className="hidden sm:block" />
          <span
            aria-hidden="true"
            className={`hidden truncate text-right text-[15px] leading-6 font-semibold sm:block ${replyTo ? "pt-8" : "pt-2"}`}
            style={{ color: nameColor(username) }}
          >
            @{username}
          </span>
          <div className="min-w-0">
            {replyTo ? (
              <p className="flex h-6 items-center gap-1 text-[13px] text-muted-foreground">
                <CornerDownRight aria-hidden="true" className="size-3 shrink-0" />
                <span className="shrink-0">Replying to</span>
                <span className="shrink-0" style={{ color: nameColor(replyTo.username) }}>
                  @{replyTo.username}
                </span>
                <span className="min-w-0 flex-1 truncate">{snippet(replyTo.body, 70)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    focusComposer();
                  }}
                  aria-label="Stop replying"
                  className="-mr-2 inline-flex size-9 shrink-0 items-center justify-center rounded-sm hover:text-foreground focus-visible:text-foreground focus-visible:outline-none sm:size-6"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </p>
            ) : null}
            <div className="flex items-end gap-3">
              <label htmlFor="composer" className="sr-only">
                {replyTo ? `Your reply to @${replyTo.username}` : "Your post"}
              </label>
              <Textarea
                id="composer"
                ref={composer}
                value={draft}
                onChange={(event) => {
                  const chars = Array.from(event.target.value);
                  const value = chars.length > 300 ? chars.slice(0, 300).join("") : event.target.value;
                  setDraft(value);
                  noteTyping(value);
                }}
                onKeyDown={onDraftKeyDown}
                placeholder={replyTo ? "Write a reply" : "Say something"}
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
        {rail}
      </aside>

      <Sheet open={peopleOpen} onOpenChange={setPeopleOpen}>
        <SheetContent side="right" className="w-full gap-0 border-border bg-background! opacity-100! sm:max-w-xs">
          <SheetHeader className="px-5 pr-12">
            <SheetTitle className="font-heading text-[22px] font-extrabold tracking-[-0.02em]">Here now</SheetTitle>
            <SheetDescription>{online.length} in the room</SheetDescription>
          </SheetHeader>
          <div className="room-scroll min-h-0 flex-1 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {rail}
          </div>
        </SheetContent>
      </Sheet>

      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} onLeave={() => void leave()} />
    </div>
  );
}
