"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { ArrowDown, ArrowUp, Check, CornerDownRight, Link2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { BotTag } from "@/components/bot-tag";
import { LeaveDialog } from "@/components/leave-dialog";
import { MessageText, firstXPostLink, mentions } from "@/components/message-text";
import { RoomRail } from "@/components/room-rail";
import { RoomSidebar } from "@/components/room-sidebar";
import { XPostPreview } from "@/components/x-post-preview";
import { nameAvatarStyle, nameColor, nameInitial } from "@/lib/name-color";
import {
  DRAFT_KEY,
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
import { REACTIONS, type FeedPayload, type AllTime, type OnlineUser, type Reaction, type RoomMessage } from "@/lib/types";

const UNDO_MS = 4000;
const TYPING_EVERY_MS = 3000;
const REJOIN_MS = 2 * 60 * 1000;
// Shorter than the time the server keeps announcing a deletion.
const STALE_MS = 5 * 60 * 1000;

// Someone walking in or leaving, as this browser saw it happen. The header
// shows these one at a time; a backlog folds into one notice for many names.
type RoomEvent = {
  id: string;
  kind: "join" | "leave";
  usernames: string[];
  at: string;
};

// How many names a notice spells out before "and N others".
const NAMED_IN_EVENT = 3;
// How long each notice stays in the header, and how many may wait in line
// before the rest of the same kind are folded into one.
const NOTICE_MS = 1800;
const NOTICE_BACKLOG = 3;
// Posts kept in memory while reading at the bottom.
const KEEP_POSTS = 200;

function sameMessages(left: RoomMessage[], right: RoomMessage[]) {
  return left.length === right.length && left.every((message, index) => signature(message) === signature(right[index]));
}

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
  const [here, setHere] = useState(0);
  const [joined, setJoined] = useState<AllTime>({ total: 0, since: null });
  const [typing, setTyping] = useState<string[]>([]);
  const [notice, setNotice] = useState<RoomEvent | null>(null);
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
  // Where the caret sits in the message box, for @ suggestions.
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  // The @ token the suggestions were closed on with Escape.
  const [mentionClosedAt, setMentionClosedAt] = useState<number | null>(null);
  // The first post that came in while this tab was in the background.
  const [firstUnreadId, setFirstUnreadId] = useState<number | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const knownIds = useRef<Set<number> | null>(null);
  const share = useCopyLink();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const previousNewest = useRef("");
  const leaving = useRef(false);
  const hiddenIds = useRef(new Set<number>());
  const pendingDeletes = useRef(new Map<number, number>());
  const roster = useRef<Map<string, string> | null>(null);
  const recentlyLeft = useRef(new Map<string, number>());
  const noticeQueue = useRef<RoomEvent[]>([]);
  const noticeTimer = useRef(0);
  const lastChange = useRef(Date.now());
  const lastTouch = useRef(Date.now());
  const oldestId = useRef<number | null>(null);
  const clockOffset = useRef(0);
  const lastBeat = useRef<number | null>(null);
  const keepFromBottom = useRef<number | null>(null);
  const typingSent = useRef(0);
  const mutedTimer = useRef(0);
  const flashTimer = useRef(0);
  const alertsOn = useRef(alerts);
  // True from the moment the tab is hidden until a post arrives.
  const awayWithoutNews = useRef(false);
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
      window.clearTimeout(noticeTimer.current);
      flush();
    };
  }, []);

  const showNextNotice = useCallback(function showNext() {
    const queue = noticeQueue.current;
    const head = queue.shift();
    if (!head) {
      noticeTimer.current = 0;
      setNotice(null);
      return;
    }
    let shown = head;
    if (queue.length >= NOTICE_BACKLOG) {
      const same = queue.filter((event) => event.kind === head.kind);
      noticeQueue.current = queue.filter((event) => event.kind !== head.kind);
      const names = new Map(
        [head, ...same].flatMap((event) => event.usernames).map((name) => [name.toLowerCase(), name]),
      );
      shown = { ...head, usernames: [...names.values()] };
    }
    setNotice(shown);
    noticeTimer.current = window.setTimeout(showNext, NOTICE_MS);
  }, []);

  const queueNotices = useCallback(
    (fresh: RoomEvent[]) => {
      const wanted = fresh.filter((event) => !mutedNow.current.has(event.usernames[0]?.toLowerCase() ?? ""));
      if (wanted.length === 0) return;
      noticeQueue.current.push(...wanted);
      if (!noticeTimer.current) showNextNotice();
    },
    [showNextNotice],
  );

  useEffect(() => {
    let stopped = false;
    let timer = 0;

    // Compare who is here now with who was here a moment ago, and pass the
    // difference to the header, one name at a time.
    function noteRoster(people: OnlineUser[], at: string) {
      const next = new Map(
        people.filter((person) => !person.you).map((person) => [person.username.toLowerCase(), person.username]),
      );
      const before = roster.current;
      roster.current = next;
      if (!before) return;
      const now = Date.parse(at);
      const left = recentlyLeft.current;
      for (const [key, when] of left) if (now - when > REJOIN_MS) left.delete(key);
      const fresh: RoomEvent[] = [];
      for (const [key, name] of next) {
        // A background tab can drop out for a moment and come back. Say
        // nothing about its return.
        if (before.has(key) || left.has(key)) continue;
        fresh.push({ id: `${at}-join-${key}`, kind: "join", usernames: [name], at });
      }
      for (const [key, name] of before) {
        if (next.has(key)) continue;
        left.set(key, now);
        fresh.push({ id: `${at}-leave-${key}`, kind: "leave", usernames: [name], at });
      }
      queueNotices(fresh);
    }

    // Everything this screen holds came from the room up to this point.
    let cursor: { after: number; since: string; roster: string } | null = null;

    function applySnapshot(data: FeedPayload) {
      const gone = new Set(data.deleted);
      const windowStart = data.messages[0]?.id;
      const beat = Date.now();
      // Deletions are only announced for a few minutes. After a longer gap,
      // earlier pages may hold posts that are gone, so let them go.
      const stale = lastBeat.current !== null && beat - lastBeat.current > STALE_MS;
      if (windowStart !== undefined && (stale || oldestId.current === null || oldestId.current >= windowStart)) {
        setHasEarlier(data.hasEarlier);
      }
      setMessages((current) => {
        for (const id of hiddenIds.current) {
          if (!data.messages.some((message) => message.id === id)) hiddenIds.current.delete(id);
        }
        const confirmed = data.messages.filter((message) => !hiddenIds.current.has(message.id));
        const seen = new Set(confirmed.map((message) => message.id));
        const newest = confirmed.reduce((max, message) => Math.max(max, message.id), 0);
        // Posts older than what the server sends now: earlier pages this
        // person loaded.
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
            !message.pending && message.id > newest && !seen.has(message.id) && !hiddenIds.current.has(message.id),
        );
        const next = [...earlier, ...confirmed, ...justSent, ...pending].sort(byTime);
        return sameMessages(current, next) ? current : next;
      });
    }

    function applyChanges(data: FeedPayload) {
      const gone = new Set(data.deleted);
      for (const id of gone) hiddenIds.current.delete(id);
      const moved = new Map(data.reacted.map((entry) => [entry.id, entry.reactions]));
      setMessages((current) => {
        const incoming = new Map(
          data.messages.filter((message) => !hiddenIds.current.has(message.id)).map((message) => [message.id, message]),
        );
        const kept = current
          .filter((message) => !gone.has(message.id))
          // A post this person just sent comes back from the server; drop
          // the stand-in shown while it was on its way.
          .filter(
            (message) =>
              !message.pending ||
              ![...incoming.values()].some(
                (saved) => saved.mine && saved.username === message.username && saved.body === message.body,
              ),
          )
          .map((message) => {
            const fresh = incoming.get(message.id);
            if (fresh) {
              incoming.delete(message.id);
              return fresh;
            }
            const reactions = moved.get(message.id);
            return reactions ? { ...message, reactions } : message;
          });
        let next = [...kept, ...incoming.values()].sort(byTime);
        // Someone reading at the bottom doesn't need posts from long ago in
        // memory; they come back with "Load earlier posts".
        if (stick.current && next.length > KEEP_POSTS) {
          next = next.slice(-KEEP_POSTS);
          setHasEarlier(true);
        }
        return sameMessages(current, next) ? current : next;
      });
    }

    async function tick() {
      if (stopped || leaving.current) return;
      let changed = false;
      try {
        const beat = Date.now();
        if (cursor && lastBeat.current !== null && beat - lastBeat.current > STALE_MS) cursor = null;
        const query = cursor
          ? `after=${cursor.after}&since=${encodeURIComponent(cursor.since)}&roster=${cursor.roster}`
          : "snapshot=1";
        const response = await fetch(`/api/feed?${query}`, { cache: "no-store" });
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
        if (data.online) {
          const people = data.online;
          setOnline((current) =>
            current.map((person) => person.username).join() === people.map((person) => person.username).join()
              ? current
              : people,
          );
          noteRoster(people, data.now);
        }
        setHere(data.here);
        setTyping((current) => (current.join() === data.typing.join() ? current : data.typing));
        setJoined((current) =>
          current.total === data.joined.total && current.since === data.joined.since ? current : data.joined,
        );
        // Posts sent from here take the room's time, not this device's.
        clockOffset.current = Date.parse(data.now) - Date.now();
        if (data.snapshot) applySnapshot(data);
        else applyChanges(data);
        lastBeat.current = beat;
        changed =
          data.snapshot ||
          Boolean(data.online) ||
          data.typing.length > 0 ||
          data.reacted.length > 0 ||
          data.deleted.length > 0 ||
          data.messages.some((message) => message.id > (cursor?.after ?? 0));
        const newest = data.messages.reduce((max, message) => Math.max(max, message.id), cursor?.after ?? 0);
        cursor = { after: newest, since: data.now, roster: data.roster };
      } catch {
        if (!stopped) {
          setLive(false);
          setFeedError("Lost the room for a moment.");
          setReady(true);
        }
      } finally {
        if (!stopped) {
          if (changed) lastChange.current = Date.now();
          timer = window.setTimeout(tick, pollDelay());
        }
      }
    }

    // Check every second while something is happening, less often once the
    // room and this person have both been quiet for a while, and rarely in a
    // background tab (still well inside the 35 seconds that keep a name here).
    function pollDelay() {
      if (document.hidden) return 15_000;
      const quiet = Date.now() - Math.max(lastChange.current, lastTouch.current);
      return quiet > 60_000 ? 3000 : 1000;
    }

    // Coming back to the tab, or doing something, checks at once.
    function wake() {
      lastTouch.current = Date.now();
      if (document.hidden || stopped) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(tick, 0);
    }
    function touch() {
      const quiet = Date.now() - Math.max(lastChange.current, lastTouch.current) > 60_000;
      lastTouch.current = Date.now();
      if (quiet) wake();
    }
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    window.addEventListener("scroll", touch, true);

    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("scroll", touch, true);
    };
  }, [onSignedOut, queueNotices]);

  const visible = messages.filter((message) => message.mine || !muted.has(message.username.toLowerCase()));

  useLayoutEffect(() => {
    const element = scroller.current;
    oldestId.current = messages.find((message) => message.id > 0)?.id ?? null;
    // The newest post changed. Counting posts would miss this once the room
    // is busy: what is held stays at a fixed size.
    const newest = String(messages[messages.length - 1]?.id ?? "");
    const grew = newest !== previousNewest.current;
    previousNewest.current = newest;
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
  }, [messages]);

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
      if (document.hidden) {
        setUnread((count) => count + arrived.length);
        // The first post of this time away gets the "New" line.
        if (awayWithoutNews.current) {
          awayWithoutNews.current = false;
          setFirstUnreadId(arrived[0].id);
        }
      }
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

  // "/" from anywhere on the page puts the cursor in the message box.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = document.activeElement as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      if (target?.closest("[role='dialog'], [role='alertdialog']")) return;
      if (document.querySelector("[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']")) return;
      event.preventDefault();
      composer.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    function seen() {
      if (!document.hidden) setUnread(0);
    }
    function away() {
      if (document.hidden) {
        awayWithoutNews.current = true;
        return;
      }
      // Back with nothing new since: the old "New" line has done its job.
      if (awayWithoutNews.current) setFirstUnreadId(null);
      awayWithoutNews.current = false;
    }
    document.addEventListener("visibilitychange", seen);
    document.addEventListener("visibilitychange", away);
    window.addEventListener("focus", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      document.removeEventListener("visibilitychange", away);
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
    setScrolledUp(distance > 280);
  }

  function jumpToLatest() {
    const element = scroller.current;
    if (!element) return;
    stick.current = true;
    element.scrollTop = element.scrollHeight;
    setUnseen(0);
    setScrolledUp(false);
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
      if (caret !== undefined) {
        composer.current?.setSelectionRange(caret, caret);
        setCaret(caret);
      }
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
    setFirstUnreadId(null);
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
    if (suggesting && !event.nativeEvent.isComposing) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMentionIndex((pick + step + suggestions.length) % suggestions.length);
        return;
      }
      if ((event.key === "Enter" && !event.shiftKey) || (event.key === "Tab" && !event.shiftKey)) {
        event.preventDefault();
        pickSuggestion(suggestions[pick].username);
        return;
      }
      if (event.key === "Escape") {
        // Closes the list only. A reply in progress stays.
        event.preventDefault();
        setMentionClosedAt(token?.start ?? null);
        return;
      }
    }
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

  // The @ token under the caret, and the people it could name.
  const token = mentionToken(draft, caret);
  const suggestions = token ? suggest(online, token.query) : [];
  const suggesting = token !== null && suggestions.length > 0 && mentionClosedAt !== token.start;
  const pick = Math.min(mentionIndex, Math.max(0, suggestions.length - 1));

  function pickSuggestion(name: string) {
    if (!token) return;
    const before = draft.slice(0, token.start);
    const after = draft.slice(token.end);
    const tag = `@${name}${/^\s/.test(after) ? "" : " "}`;
    setDraft(before + tag + after);
    setMentionIndex(0);
    focusComposer(before.length + tag.length + (/^\s/.test(after) ? 1 : 0));
  }

  const remaining = 280 - lengthOf(draft);
  const canPost = !sending && draft.trim().length > 0 && remaining >= 0;
  const me = username.toLowerCase();
  const typingNow = typingLine(typing.filter((name) => !muted.has(name.toLowerCase())));
  const solid =
    "rounded-lg bg-primary font-semibold text-primary-foreground hover:bg-primary/90 disabled:bg-white/[0.06] disabled:text-muted-foreground/70 disabled:opacity-100";
  const inviteButton = (
    <button
      type="button"
      onClick={() => void share.copy()}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface-raised px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:border-foreground focus-visible:outline-none"
    >
      {share.copied ? (
        <>
          <Check aria-hidden="true" className="size-3.5 text-signal" />
          <span>Link copied</span>
        </>
      ) : (
        <>
          <Link2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
          <span>Copy invite link</span>
        </>
      )}
    </button>
  );
  const rail = (
    <RoomRail
      people={online}
      joined={joined}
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
    <div className="mx-auto grid h-dvh w-full max-w-[1680px] grid-cols-1 overflow-hidden bg-background min-[1680px]:border-x min-[1680px]:border-border lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_19.5rem] 2xl:grid-cols-[17rem_minmax(0,1fr)_19.5rem]">
      <main className="relative flex h-dvh min-w-0 flex-col bg-background">
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-border bg-background/95 px-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <h1
              className={`font-heading text-[20px] leading-none font-extrabold tracking-[-0.025em] whitespace-nowrap ${notice ? "max-sm:hidden" : ""}`}
            >
              The Hangout
            </h1>
            <span aria-hidden="true" className={`h-4 w-px bg-border ${notice ? "max-sm:hidden" : ""}`} />
            <p
              className={`flex items-center gap-1.5 truncate text-[13px] text-muted-foreground ${notice ? "max-sm:hidden" : ""}`}
            >
              <span className={`size-1.5 shrink-0 rounded-full ${live ? "bg-signal" : "bg-muted-foreground"}`} />
              {live ? "live" : "reconnecting…"}
              {joined.total > 0 ? (
                <span className="hidden tabular-nums sm:inline">
                  <span aria-hidden="true" className="mr-1">
                    ·
                  </span>
                  {joined.total.toLocaleString()} all-time
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex min-w-0 flex-1 justify-start lg:justify-center">
            {notice ? (
              <p
                key={`${notice.id}-${notice.usernames.length}`}
                title={
                  notice.usernames.length > NAMED_IN_EVENT
                    ? notice.usernames.map((name) => `@${name}`).join(", ")
                    : undefined
                }
                className="flex min-w-0 animate-in items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 sm:gap-2 sm:px-3 text-[12.5px] leading-5 text-muted-foreground duration-300 fade-in slide-in-from-bottom-1"
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${notice.kind === "join" ? "bg-signal" : "bg-muted-foreground/60"}`}
                />
                <span className="min-w-0 truncate">
                  <EventNames names={notice.usernames} />{" "}
                  {notice.kind === "join" ? (
                    <>
                      <span className="sm:hidden">joined</span>
                      <span className="max-sm:hidden">walked in</span>
                    </>
                  ) : (
                    "left"
                  )}
                </span>
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void share.copy()}
              className="hidden h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-border-strong hover:bg-surface-raised hover:text-foreground focus-visible:border-foreground focus-visible:text-foreground focus-visible:outline-none lg:inline-flex"
            >
              {share.copied ? (
                <>
                  <Check aria-hidden="true" className="size-3.5 text-signal" />
                  <span className="text-foreground">Link copied</span>
                </>
              ) : (
                <>
                  <Link2 aria-hidden="true" className="size-3.5" />
                  <span>Invite</span>
                </>
              )}
            </button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPeopleOpen(true)}
              className="-mr-1 h-9 shrink-0 gap-1.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-semibold hover:border-border-strong hover:bg-surface-raised lg:hidden"
            >
              <Users aria-hidden="true" className="size-3.5 text-muted-foreground" />
              <span className="tabular-nums">{here}</span>
              <span className="sr-only">people here</span>
            </Button>
          </div>
        </header>

        {feedError ? (
          <p role="status" className="border-b border-border bg-surface px-4 py-2 text-[13px] text-muted-foreground sm:px-6">
            {feedError}
          </p>
        ) : null}

        <div ref={scroller} onScroll={onScroll} className="room-scroll min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
          <div
            ref={content}
            className="flex min-h-full w-full flex-col justify-end pt-6 pb-4"
          >
            {!ready ? (
              <div aria-hidden="true" className="space-y-5 py-4">
                {[
                  { name: "w-28", body: "w-3/5" },
                  { name: "w-24", body: "w-4/5" },
                  { name: "w-32", body: "w-2/5" },
                ].map((item) => (
                  <div key={item.body} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5">
                    <div className="size-9 animate-pulse rounded-full bg-surface-raised" />
                    <div className="space-y-2 pt-1">
                      <div className={`h-3 animate-pulse rounded bg-surface-raised ${item.name}`} />
                      <div className={`h-3.5 animate-pulse rounded bg-secondary ${item.body}`} />
                    </div>
                  </div>
                ))}
              </div>
            ) : visible.length === 0 ? (
              <div className="mb-2 rounded-2xl border border-border bg-surface/70 p-6 sm:p-7">
                <h2 className="font-heading text-[22px] leading-tight font-extrabold tracking-[-0.02em] text-foreground">
                  Welcome to The Hangout
                </h2>
                <p className="mt-2 max-w-[520px] text-[15px] leading-6 text-muted-foreground">
                  {here > 1 ? (
                    <>{here} people are here and nobody has posted yet. Break the ice below.</>
                  ) : (
                    <>
                      You walked in as{" "}
                      <span className="font-semibold" style={{ color: nameColor(username) }}>
                        @{username}
                      </span>
                      . Nobody else is here yet — invite someone in or say the first word.
                    </>
                  )}
                </p>
                {here <= 1 ? <div className="mt-4 flex flex-wrap items-center gap-2">{inviteButton}</div> : null}
              </div>
            ) : (
              <ol className="list-none">
                {visible.length > 0 ? (
                  hasEarlier ? (
                    <li className="mb-5 flex justify-center">
                      <button
                        type="button"
                        onClick={() => void loadEarlier()}
                        disabled={loadingEarlier}
                        className="inline-flex h-8 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:border-foreground focus-visible:outline-none disabled:text-muted-foreground"
                      >
                        {loadingEarlier ? "Loading…" : "Load earlier posts"}
                      </button>
                    </li>
                  ) : (
                    <li className="mb-5 border-b border-border/70 pb-5">
                      <h2 className="font-heading text-[22px] leading-tight font-extrabold tracking-[-0.02em] text-foreground">
                        Welcome to The Hangout
                      </h2>
                      <p className="mt-1.5 max-w-[540px] text-[14px] leading-5 text-muted-foreground">
                        Beginning of the thread. Open to anyone with the link — pick a name and talk.
                      </p>
                      {here <= 1 ? <div className="mt-3">{inviteButton}</div> : null}
                    </li>
                  )
                ) : null}
                {visible.map((message, index) => {
                  const before = visible[index - 1];
                  const gap = before
                    ? Date.parse(message.createdAt) - Date.parse(before.createdAt)
                    : Number.POSITIVE_INFINITY;
                  const answered = message.replyTo ?? null;
                  const forMe =
                    !message.mine &&
                    (mentions(message.body, username) || answered?.username.toLowerCase() === me);
                  const newDay = before !== undefined && dayKey(before.createdAt) !== dayKey(message.createdAt);
                  // Above the first post too when there is more above it, or when it
                  // isn't from today: the welcome header doesn't say when it was.
                  const showDay =
                    newDay || (before === undefined && (hasEarlier || dayLabel(message.createdAt) !== "Today"));
                  const showNew = message.id === firstUnreadId && !message.mine;
                  const continued =
                    !answered &&
                    !newDay &&
                    !showNew &&
                    before !== undefined &&
                    before.username === message.username &&
                    gap >= 0 &&
                    gap < 3 * 60 * 1000;
                  const xLink = firstXPostLink(message.body);
                  const reactions = message.reactions ?? [];
                  const active = activeId === message.id;
                  return (
                    <Fragment key={message.id}>
                      {showDay ? (
                        <li className="my-4 flex items-center gap-3 first:mt-0">
                          <span aria-hidden="true" className="h-px flex-1 bg-border/70" />
                          <span className="rounded-full border border-border bg-surface px-3 py-0.5 text-[12px] leading-5 font-medium text-muted-foreground">
                            {dayLabel(message.createdAt)}
                          </span>
                          <span aria-hidden="true" className="h-px flex-1 bg-border/70" />
                        </li>
                      ) : null}
                      {showNew ? (
                        <li className="mt-3 mb-1 flex items-center gap-2">
                          <span aria-hidden="true" className="h-px flex-1 bg-signal/60" />
                          <span className="text-[11px] leading-4 font-semibold tracking-wider text-signal uppercase">
                            New<span className="sr-only"> posts since you were away</span>
                          </span>
                        </li>
                      ) : null}
                      <li
                        id={`post-${message.id}`}
                        onClick={(event) => onRowClick(event, message.id)}
                        className={`group relative -mx-2.5 rounded-lg px-2.5 text-[15px] ${
                          message.mine ? "flex flex-col items-end" : "grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5"
                        } leading-[1.55] transition-colors duration-200 hover:bg-white/[0.03] ${
                          continued ? "py-0.5" : "mt-3 pt-1.5 pb-1 first:mt-0"
                        } ${flashId === message.id || active ? "bg-white/[0.07]" : ""}`}
                      >
                        {message.mine ? null : continued ? (
                          <time
                            dateTime={message.createdAt}
                            title={new Date(message.createdAt).toLocaleString()}
                            className="pt-[9px] text-right text-[11px] leading-4 text-muted-foreground/80 tabular-nums opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                          >
                            {message.pending ? "…" : clockTime(message.createdAt)}
                          </time>
                        ) : (
                          <button
                            type="button"
                            onClick={() => mention(message.username)}
                            title={`Mention @${message.username}`}
                            tabIndex={-1}
                            aria-hidden="true"
                            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold transition-transform hover:scale-105 select-none"
                            style={nameAvatarStyle(message.username)}
                          >
                            {nameInitial(message.username)}
                          </button>
                        )}

                        <div
                          className={`flex min-w-0 max-w-[min(640px,85%)] flex-col ${message.mine ? "items-end" : "items-start"} ${
                            message.pending ? "opacity-60" : ""
                          }`}
                        >
                          {!continued ? (
                            <div className="mb-0.5 flex items-baseline gap-2">
                              {message.mine ? (
                                <span className="sr-only">You</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => mention(message.username)}
                                  title={`Mention @${message.username}`}
                                  className="min-w-0 truncate text-[14.5px] leading-5 font-semibold underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current focus-visible:outline-none"
                                  style={{ color: nameColor(message.username) }}
                                >
                                  @{message.username}
                                </button>
                              )}
                              {message.agent && !message.mine ? <BotTag /> : null}
                              <time
                                dateTime={message.createdAt}
                                title={new Date(message.createdAt).toLocaleString()}
                                className="shrink-0 text-[12px] leading-4 text-muted-foreground/85 tabular-nums"
                              >
                                {message.pending ? "sending…" : clockTime(message.createdAt)}
                              </time>
                            </div>
                          ) : null}

                          {answered ? (
                            <button
                              type="button"
                              onClick={() => jumpToPost(answered.id)}
                              title="Show the post this answers"
                              className="mb-1 inline-flex max-w-full items-center gap-1.5 rounded-md bg-surface-raised/85 px-2 py-0.5 text-left text-[12.5px] leading-5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground focus-visible:outline-none"
                            >
                              <CornerDownRight aria-hidden="true" className="size-3 shrink-0" />
                              <span className="sr-only">Replying to </span>
                              <span className="shrink-0 font-medium" style={{ color: nameColor(answered.username) }}>
                                @{answered.username}
                              </span>
                              <span className="truncate">
                                {muted.has(answered.username.toLowerCase()) ? "muted" : snippet(answered.body, 70)}
                              </span>
                            </button>
                          ) : null}

                          <div
                            title={continued ? new Date(message.createdAt).toLocaleString() : undefined}
                            className={`w-fit max-w-full rounded-2xl px-3.5 py-2 break-words ${
                              message.mine
                                ? `bg-signal/[0.16] text-foreground ${continued ? "" : "rounded-tr-md"}`
                                : `${continued ? "" : "rounded-tl-md"} ${
                                  // A post that mentions you or answers you is marked on its bubble,
                                  // so the mark stays the size of the post on a wide screen.
                                  forMe ? "bg-signal/[0.09] ring-1 ring-signal/55 ring-inset" : "bg-surface-raised"
                                }`
                            }`}
                          >
                            <MessageText text={message.body} me={username} />
                          </div>
                          {xLink ? <XPostPreview url={xLink} /> : null}

                          {reactions.length > 0 ? (
                            <div
                              className={`mt-1.5 mb-0.5 flex flex-wrap gap-1.5 ${message.mine ? "justify-end" : ""}`}
                            >
                              {reactions.map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  onClick={() => void react(message, reaction.emoji)}
                                  aria-pressed={reaction.mine}
                                  aria-label={`${reaction.emoji} ${reaction.count}${reaction.mine ? ", including yours. Take it back" : ". Add yours"}`}
                                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] leading-none font-medium tabular-nums transition-colors hover:border-border-strong focus-visible:border-foreground focus-visible:outline-none sm:h-6 ${
                                    reaction.mine
                                      ? "border-signal/50 bg-signal/15 text-foreground"
                                      : "border-border bg-surface-raised/70 text-foreground/90 hover:bg-surface-raised"
                                  }`}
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
                            className={`absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-border-strong bg-popover/95 p-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-sm transition-opacity ${
                              active
                                ? ""
                                : "pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100"
                            }`}
                          >
                            {REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={(event) => {
                                  event.currentTarget.blur();
                                  setActiveId(null);
                                  void react(message, emoji);
                                }}
                                aria-label={`React with ${emoji} to: ${snippet(message.body)}`}
                                className="inline-flex size-9 items-center justify-center rounded-md text-[15px] leading-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none sm:size-7"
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
                    </Fragment>
                  );
                })}
                {unseen > 0 || scrolledUp ? (
                  <li className="sticky bottom-2 z-10 flex list-none justify-center pt-3">
                    <Button
                      type="button"
                      onClick={jumpToLatest}
                      className={`h-8 rounded-full px-3.5 text-[13px] shadow-[0_6px_20px_rgba(0,0,0,0.45)] ${solid}`}
                    >
                      <ArrowDown aria-hidden="true" className="mr-1 size-3.5" />
                      {unseen === 0 ? "Jump to latest" : unseen === 1 ? "1 new post" : `${unseen} new posts`}
                    </Button>
                  </li>
                ) : null}
              </ol>
            )}
          </div>
        </div>

        <div role="status" aria-live="polite" className="relative z-30 h-0">
          {undo || mutedNote ? (
            <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-primary py-1.5 pr-1.5 pl-3.5 text-[13.5px] whitespace-nowrap text-primary-foreground shadow-[0_10px_30px_rgba(0,0,0,0.6)] animate-in fade-in slide-in-from-bottom-2">
              <span className="font-medium">{undo ? "Post deleted" : `@${mutedNote} muted`}</span>
              <button
                type="button"
                onClick={() => (undo ? undoDelete() : toggleMute(mutedNote))}
                className="rounded-md bg-primary-foreground px-2.5 py-1 text-[13px] font-semibold text-primary hover:bg-primary-foreground/85 focus-visible:ring-2 focus-visible:ring-signal focus-visible:outline-none"
              >
                Undo
              </button>
            </div>
          ) : null}
        </div>

        <div className="shrink-0 bg-background px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5">
          <div className="relative w-full">
            {suggesting ? (
              <ul
                id="mention-list"
                role="listbox"
                aria-label="People to mention"
                className="absolute bottom-full left-0 z-30 mb-2 w-72 max-w-full overflow-hidden rounded-xl border border-border-strong bg-popover/95 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-sm"
              >
                {suggestions.map((person, index) => (
                  <li
                    key={person.username}
                    id={`mention-${index}`}
                    role="option"
                    aria-selected={index === pick}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setMentionIndex(index)}
                    onClick={() => pickSuggestion(person.username)}
                    className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[14px] ${
                      index === pick ? "bg-accent" : ""
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold select-none"
                      style={nameAvatarStyle(person.username)}
                    >
                      {nameInitial(person.username)}
                    </span>
                    <span className="min-w-0 truncate font-semibold" style={{ color: nameColor(person.username) }}>
                      @{person.username}
                    </span>
                    {person.agent ? <BotTag /> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {typingNow && !suggesting ? (
              <p className="pointer-events-none absolute right-1 bottom-full left-1 truncate pb-1.5 text-[12px] leading-4 text-muted-foreground">
                {typingNow}
              </p>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void post();
              }}
              className="overflow-hidden rounded-2xl border border-border bg-surface-raised/90 shadow-[0_4px_24px_rgba(0,0,0,0.28)] transition-colors focus-within:border-border-strong focus-within:bg-surface-raised"
            >
              {replyTo ? (
                <div className="flex items-center gap-2 border-b border-border/80 bg-white/[0.02] px-3.5 py-2 text-[13px] text-muted-foreground">
                  <CornerDownRight aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="shrink-0">Replying to</span>
                  <span className="shrink-0 font-semibold" style={{ color: nameColor(replyTo.username) }}>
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
                    className="-mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              ) : null}

              <div className="flex items-end gap-2 px-3.5 pt-2.5 pb-2 sm:block sm:px-4 sm:pt-3 sm:pb-1.5">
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
                    setCaret(event.target.selectionStart ?? value.length);
                    setMentionIndex(0);
                    noteTyping(value);
                  }}
                  onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
                  onKeyDown={onDraftKeyDown}
                  aria-autocomplete="list"
                  aria-controls={suggesting ? "mention-list" : undefined}
                  aria-activedescendant={suggesting ? `mention-${pick}` : undefined}
                  placeholder={replyTo ? `Reply to @${replyTo.username}…` : "Say something…"}
                  rows={1}
                  maxLength={2000}
                  className="max-h-40 min-h-9 resize-none rounded-none border-0 bg-transparent! px-0 py-1.5 text-[16px] leading-6 shadow-none placeholder:text-muted-foreground/80 focus-visible:ring-0 sm:min-h-10 sm:text-[15px] md:text-[15px] dark:bg-transparent!"
                />
                <Button
                  type="submit"
                  disabled={!canPost}
                  className={`mb-0.5 h-9 shrink-0 px-3.5 text-[14px] sm:hidden ${solid}`}
                >
                  Post
                </Button>
              </div>

              {postError ? (
                <p role="alert" className="px-4 pb-2 text-[13px] leading-5 text-destructive">
                  {postError}
                </p>
              ) : null}

              <div
                className={`items-center justify-between gap-3 px-3.5 pt-0.5 pb-2.5 sm:flex sm:px-4 ${
                  draft.length > 0 ? "flex" : "hidden"
                }`}
              >
                <div className="hidden min-w-0 items-center gap-2 text-[12px] text-muted-foreground sm:flex">
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: nameColor(username) }}
                  />
                  <span className="truncate font-medium" style={{ color: nameColor(username) }}>
                    @{username}
                  </span>
                  <span aria-hidden="true" className="hidden text-border-strong md:inline">
                    ·
                  </span>
                  <span className="hidden truncate md:inline">Enter to post · Shift+Enter for new line</span>
                </div>
                <div className="ml-auto flex items-center gap-3">
                  {draft.length > 0 ? (
                    <span
                      className={`text-[12px] font-medium tabular-nums ${
                        remaining < 0
                          ? "text-destructive"
                          : remaining <= 20
                            ? "text-signal"
                            : "text-muted-foreground"
                      }`}
                    >
                      {remaining}
                    </span>
                  ) : null}
                  <Button
                    type="submit"
                    disabled={!canPost}
                    className={`hidden h-8 gap-1.5 px-3.5 text-[13.5px] sm:inline-flex ${solid}`}
                  >
                    <span>Post</span>
                    <ArrowUp aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>

        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </main>

      <aside className="hidden h-dvh flex-col border-r border-border bg-surface 2xl:order-first 2xl:flex">
        <div className="flex h-14 shrink-0 items-center border-b border-border px-5">
          <h2 className="text-[13px] font-semibold text-foreground/90">The room</h2>
        </div>
        <RoomSidebar here={here} joined={joined} messages={visible} username={username} onMention={mention} />
      </aside>

      <aside className="hidden h-dvh flex-col border-l border-border bg-surface lg:flex">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5">
          <h2 className="text-[13px] font-semibold text-foreground/90">Here now</h2>
          <span className="rounded-full border border-border bg-surface-raised px-2 py-0.5 text-[12px] font-medium text-muted-foreground tabular-nums">
            {here}
          </span>
        </div>
        {rail}
      </aside>

      <Sheet open={peopleOpen} onOpenChange={setPeopleOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 border-border bg-surface! p-0 opacity-100! sm:max-w-xs"
        >
          <SheetHeader className="border-b border-border px-5 py-4 pr-12">
            <SheetTitle className="font-heading text-[20px] font-extrabold tracking-[-0.02em]">Here now</SheetTitle>
            <SheetDescription>
              {here} in the room
              {joined.total > 0 ? ` · ${joined.total.toLocaleString()} all-time` : ""}
            </SheetDescription>
          </SheetHeader>
          {rail}
        </SheetContent>
      </Sheet>

      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} onLeave={() => void leave()} />
    </div>
  );
}

// "@a", "@a and @b", "@a, @b and @c", or "@a, @b, @c and 12 others".
function EventNames({ names }: { names: string[] }) {
  const shown = names.length > NAMED_IN_EVENT + 1 ? names.slice(0, NAMED_IN_EVENT) : names;
  const others = names.length - shown.length;
  return (
    <>
      {shown.map((name, index) => {
        const last = index === shown.length - 1;
        const joiner = last ? "" : !others && index === shown.length - 2 ? " and " : ", ";
        return (
          <span key={name}>
            <span className="font-medium" style={{ color: nameColor(name) }}>
              @{name}
            </span>
            {joiner}
          </span>
        );
      })}
      {others > 0 ? <span className="font-medium text-foreground/80"> and {others} others</span> : null}
    </>
  );
}

// The @name being typed at the caret: an @ that doesn't follow a letter, digit
// or underscore, then up to 15 name characters. `end` takes in the rest of the
// word when the caret sits in the middle of it.
function mentionToken(text: string, caret: number) {
  const head = text.slice(0, caret);
  const match = head.match(/(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{0,15})$/);
  if (!match) return null;
  const query = match[1];
  const start = caret - query.length - 1;
  const rest = text.slice(caret).match(/^[A-Za-z0-9_]*/)?.[0] ?? "";
  if (query.length + rest.length > 15) return null;
  return { start, end: caret + rest.length, query };
}

// People here who fit what was typed: names that start with it first, then
// names that contain it. Never yourself.
function suggest(people: OnlineUser[], query: string) {
  const want = query.toLowerCase();
  const others = people.filter((person) => !person.you);
  const starts = others.filter((person) => person.username.toLowerCase().startsWith(want));
  const contains = want
    ? others.filter((person) => !person.username.toLowerCase().startsWith(want) && person.username.toLowerCase().includes(want))
    : [];
  return [...starts, ...contains].slice(0, 6);
}

function dayKey(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

// "Today", "Yesterday", "Mon, Dec 3", or "Mon, Dec 3, 2025" in another year.
function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return "Today";
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}
