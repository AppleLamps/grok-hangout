"use client";

import { nameColor } from "@/lib/name-color";
import { textAction, xIntentUrl, type Share } from "@/lib/room-client";
import type { OnlineUser } from "@/lib/types";

const quiet =
  "ml-auto inline-flex min-h-11 shrink-0 items-center text-[13px] text-muted-foreground underline decoration-transparent underline-offset-4 hover:text-foreground hover:decoration-current focus-visible:text-foreground focus-visible:decoration-current focus-visible:outline-none lg:min-h-8";

// Who is here, how to bring more people in, and the way out. The desktop rail
// and the phone sheet both show this.
export function RoomRail({
  people,
  muted,
  share,
  alerts,
  onToggleAlerts,
  onMention,
  onToggleMute,
  onLeave,
}: {
  people: OnlineUser[];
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
    <div className="px-5 text-[15px] leading-5">
      <ul>
        {people.map((person, index) => {
          const isMuted = muted.has(person.username.toLowerCase());
          return (
            <li
              key={`${person.username}-${index}`}
              className="group/person flex min-h-11 items-center gap-2 lg:min-h-8"
            >
              {person.you ? (
                <>
                  <span className="min-w-0 truncate font-semibold" style={{ color: nameColor(person.username) }}>
                    @{person.username}
                  </span>
                  <span className="text-[13px] text-muted-foreground">you</span>
                  <button
                    type="button"
                    onClick={onLeave}
                    className={`${quiet} hover:text-destructive focus-visible:text-destructive`}
                  >
                    Leave
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onMention(person.username)}
                    title={`Mention @${person.username}`}
                    className={`inline-flex min-h-11 min-w-0 items-center font-semibold underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current focus-visible:outline-none lg:min-h-8 ${isMuted ? "opacity-40" : ""}`}
                    style={{ color: nameColor(person.username) }}
                  >
                    <span className="truncate">@{person.username}</span>
                    <span className="sr-only">, mention in your post</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleMute(person.username)}
                    aria-label={`${isMuted ? "Unmute" : "Mute"} @${person.username}`}
                    className={`${quiet} ${isMuted ? "" : "lg:opacity-0 lg:group-hover/person:opacity-100 lg:focus-visible:opacity-100"}`}
                  >
                    {isMuted ? "Unmute" : "Mute"}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {mutedAway.length > 0 ? (
        <div className="mt-3">
          <h3 className="text-[13px] text-muted-foreground">Muted, not here</h3>
          <ul>
            {mutedAway.map((name) => (
              <li key={name} className="flex min-h-11 items-center gap-2 lg:min-h-8">
                <span className="min-w-0 truncate text-muted-foreground">@{name}</span>
                <button
                  type="button"
                  onClick={() => onToggleMute(name)}
                  aria-label={`Unmute @${name}`}
                  className={quiet}
                >
                  Unmute
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
        <p className="text-foreground">
          <button type="button" onClick={onToggleAlerts} aria-pressed={alerts} className={`${textAction} gap-2`}>
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${alerts ? "bg-signal" : "border border-muted-foreground"}`}
            />
            {alerts ? "Mention alerts on" : "Alert me on mentions"}
          </button>
        </p>
      </div>
    </div>
  );
}
