"use client";

import { Bell, BellOff, Check, Link2, LogOut } from "lucide-react";
import { XMark } from "@/components/x-mark";
import { nameAvatarStyle, nameColor, nameInitial } from "@/lib/name-color";
import { clockTime, xIntentUrl, type Share } from "@/lib/room-client";
import type { JoinedName, OnlineUser } from "@/lib/types";

const muteAction =
  "ml-auto inline-flex h-7 shrink-0 items-center rounded-md px-2 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground focus-visible:outline-none";

// Who is here, how to bring more people in, and the way out. The desktop rail
// and the phone sheet both show this.
export function RoomRail({
  people,
  joined,
  muted,
  share,
  alerts,
  onToggleAlerts,
  onMention,
  onToggleMute,
  onLeave,
}: {
  people: OnlineUser[];
  joined: { total: number; recent: JoinedName[] };
  muted: Set<string>;
  share: Share;
  alerts: boolean;
  onToggleAlerts: () => void;
  onMention: (username: string) => void;
  onToggleMute: (username: string) => void;
  onLeave: () => void;
}) {
  const here = new Set(people.map((person) => person.username.toLowerCase()));
  const mutedAway = [...muted].filter((name) => !here.has(name)).sort();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="room-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <ul className="space-y-0.5">
          {people.map((person, index) => {
            const isMuted = muted.has(person.username.toLowerCase());
            return (
              <li
                key={`${person.username}-${index}`}
                className="group/person flex min-h-10 items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
              >
                <span
                  aria-hidden="true"
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold select-none ${isMuted ? "opacity-40" : ""}`}
                  style={nameAvatarStyle(person.username)}
                >
                  {nameInitial(person.username)}
                </span>
                {person.you ? (
                  <>
                    <span
                      className="min-w-0 truncate text-[14px] font-semibold"
                      style={{ color: nameColor(person.username) }}
                    >
                      @{person.username}
                    </span>
                    <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      you
                    </span>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onMention(person.username)}
                      title={`Mention @${person.username}`}
                      className={`inline-flex min-h-8 min-w-0 flex-1 items-center text-left text-[14px] font-semibold underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current focus-visible:outline-none ${isMuted ? "opacity-40" : ""}`}
                      style={{ color: nameColor(person.username) }}
                    >
                      <span className="truncate">@{person.username}</span>
                      <span className="sr-only">, mention in your post</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleMute(person.username)}
                      aria-label={`${isMuted ? "Unmute" : "Mute"} @${person.username}`}
                      className={`${muteAction} ${isMuted ? "" : "lg:opacity-0 lg:group-hover/person:opacity-100 lg:focus-visible:opacity-100"}`}
                    >
                      {isMuted ? "Unmute" : "Mute"}
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        {joined.total > 0 ? (
          <div className="mt-5 px-2">
            <h3 className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              <span>Joined so far</span>
              <span className="tabular-nums">{joined.total}</span>
            </h3>
            <ul className="space-y-0.5">
              {joined.recent.map((entry) => {
                const inRoom = here.has(entry.username.toLowerCase());
                return (
                  <li key={entry.username.toLowerCase()} className="flex min-h-8 items-center gap-2 py-0.5">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 shrink-0 rounded-full ${inRoom ? "bg-signal" : "bg-border-strong"}`}
                    />
                    <span
                      className={`min-w-0 truncate text-[13.5px] font-medium ${inRoom ? "" : "opacity-60"}`}
                      style={{ color: nameColor(entry.username) }}
                    >
                      @{entry.username}
                    </span>
                    <span className="sr-only">{inRoom ? ", here now" : ", away"}</span>
                    <time
                      dateTime={entry.at}
                      title={new Date(entry.at).toLocaleString()}
                      className="ml-auto shrink-0 text-[12px] text-muted-foreground/75 tabular-nums"
                    >
                      {sameDay(entry.at) ? clockTime(entry.at) : shortDate(entry.at)}
                    </time>
                  </li>
                );
              })}
            </ul>
            {joined.total > joined.recent.length ? (
              <p className="mt-1.5 text-[12px] text-muted-foreground/75">
                and {joined.total - joined.recent.length} more before them
              </p>
            ) : null}
          </div>
        ) : null}

        {mutedAway.length > 0 ? (
          <div className="mt-5 px-2">
            <h3 className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              Muted · away
            </h3>
            <ul className="space-y-0.5">
              {mutedAway.map((name) => (
                <li key={name} className="flex min-h-9 items-center gap-2 rounded-lg px-2 py-1">
                  <span className="min-w-0 truncate text-[13.5px] text-muted-foreground">@{name}</span>
                  <button
                    type="button"
                    onClick={() => onToggleMute(name)}
                    aria-label={`Unmute @${name}`}
                    className={muteAction}
                  >
                    Unmute
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="shrink-0 space-y-3 border-t border-border bg-background/40 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="text-[12.5px] leading-[1.45] text-muted-foreground">
          One thread, open to anyone with the link. Your name is yours until you leave.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void share.copy()}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent focus-visible:border-foreground focus-visible:outline-none"
          >
            {share.copied ? (
              <>
                <Check aria-hidden="true" className="size-3.5 text-signal" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Link2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span>Copy link</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => window.open(xIntentUrl(), "_blank", "noopener,noreferrer")}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 text-[13px] font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent focus-visible:border-foreground focus-visible:outline-none"
          >
            <XMark className="size-3.5 text-muted-foreground" />
            <span>Share on X</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleAlerts}
          aria-pressed={alerts}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-raised/60 px-3 py-2 text-[13px] font-medium text-foreground/90 transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:border-foreground focus-visible:outline-none"
        >
          <span className="flex items-center gap-2">
            {alerts ? (
              <Bell aria-hidden="true" className="size-3.5 text-signal" />
            ) : (
              <BellOff aria-hidden="true" className="size-3.5 text-muted-foreground" />
            )}
            <span>Mention alerts</span>
          </span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-8 shrink-0 items-center rounded-full transition-colors ${
              alerts ? "bg-signal" : "bg-border-strong"
            }`}
          >
            <span
              className={`size-3.5 rounded-full bg-background shadow-sm transition-transform ${
                alerts ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={onLeave}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-transparent text-[13px] font-medium text-muted-foreground transition-colors hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive focus-visible:border-destructive/50 focus-visible:text-destructive focus-visible:outline-none"
        >
          <LogOut aria-hidden="true" className="size-3.5" />
          <span>Leave room</span>
        </button>
      </div>
    </div>
  );
}

function sameDay(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString();
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}
