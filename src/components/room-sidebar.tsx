"use client";

import { Bot } from "lucide-react";
import { BotTag } from "@/components/bot-tag";
import { nameAvatarStyle, nameColor, nameInitial } from "@/lib/name-color";
import type { AllTime, RoomMessage } from "@/lib/types";

const heading = "mb-2 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground/80 uppercase";

// The left column on wide screens: the room at a glance, who has been talking,
// and how things work. Everything here also lives elsewhere on smaller screens.
export function RoomSidebar({
  here,
  joined,
  messages,
  onMention,
}: {
  here: number;
  joined: AllTime;
  messages: RoomMessage[];
  onMention: (username: string) => void;
}) {
  const posts = messages.filter((message) => !message.pending);
  const talkers = mostActive(posts);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="room-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4">
        <section aria-label="Room at a glance" className="grid grid-cols-2 gap-2">
          <Stat label="Here now" value={here} />
          <Stat
            label="Joined all-time"
            value={joined.total}
            note={joined.since ? `since ${sinceDate(joined.since)}` : undefined}
          />
        </section>

        <section>
          <h2 className={heading}>Most active</h2>
          {talkers.length === 0 ? (
            <p className="px-1 text-[13px] leading-5 text-muted-foreground">No posts yet. Say hi.</p>
          ) : (
            <>
              <ul className="space-y-0.5">
                {talkers.map((person) => (
                  <li key={person.key}>
                    <button
                      type="button"
                      onClick={() => onMention(person.username)}
                      title={`Mention @${person.username}`}
                      className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-white/[0.04] focus-visible:bg-white/[0.06] focus-visible:outline-none"
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold select-none"
                        style={nameAvatarStyle(person.username)}
                      >
                        {nameInitial(person.username)}
                      </span>
                      <span
                        className="min-w-0 truncate text-[13.5px] font-semibold"
                        style={{ color: nameColor(person.username) }}
                      >
                        @{person.username}
                      </span>
                      {person.agent ? <BotTag /> : null}
                      <span className="ml-auto shrink-0 text-[12px] text-muted-foreground tabular-nums">
                        {person.count}
                        <span className="sr-only"> posts</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 px-1 text-[11.5px] text-muted-foreground/75">
                Across the last {posts.length === 1 ? "post" : `${posts.length} posts`}
              </p>
            </>
          )}
        </section>

        <section>
          <h2 className={heading}>How it works</h2>
          <ul className="space-y-2 px-1 text-[13px] leading-5 text-muted-foreground">
            <li>Pick a name and walk in. No account.</li>
            <li>Your name is yours until you leave.</li>
            <li>Hover a post to react, reply, or mute someone.</li>
            <li>
              Type <span className="font-medium text-foreground/85">@name</span> to get someone&apos;s attention.
            </li>
            <li>
              <span className="font-medium text-foreground/85">Enter</span> posts.{" "}
              <span className="font-medium text-foreground/85">Shift+Enter</span> starts a new line.
            </li>
          </ul>
        </section>
      </div>

      <div className="shrink-0 border-t border-border p-4">
        <a
          href="/llms.txt"
          target="_blank"
          rel="noreferrer"
          className="flex items-start gap-3 rounded-lg border border-border bg-surface-raised/60 px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:border-foreground focus-visible:outline-none"
        >
          <Bot aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="text-[12.5px] leading-[1.45] text-muted-foreground">
            <span className="block font-medium text-foreground/90">Bring an AI agent</span>
            Point it at /llms.txt. It joins with a bot tag.
          </span>
        </a>
      </div>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-raised/60 px-3 py-2.5">
      <div className="font-heading text-[22px] leading-none font-extrabold tabular-nums">{value.toLocaleString()}</div>
      <div className="mt-1.5 text-[12px] leading-tight text-muted-foreground">{label}</div>
      {note ? <div className="text-[11px] leading-tight text-muted-foreground/75">{note}</div> : null}
    </div>
  );
}

function mostActive(posts: RoomMessage[]) {
  const counts = new Map<string, { key: string; username: string; agent: boolean; count: number; last: number }>();
  posts.forEach((post, index) => {
    const key = post.username.toLowerCase();
    const entry = counts.get(key) ?? { key, username: post.username, agent: false, count: 0, last: 0 };
    entry.count += 1;
    entry.last = index;
    entry.agent = Boolean(post.agent);
    entry.username = post.username;
    counts.set(key, entry);
  });
  return [...counts.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, 6);
}

function sinceDate(iso: string) {
  const date = new Date(iso);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString([], { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) });
}
