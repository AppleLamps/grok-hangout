"use client";

import { useCallback, useEffect, useState } from "react";
import { JoinScreen } from "@/components/join-screen";
import { RoomScreen } from "@/components/room-screen";
import { XMark } from "@/components/x-mark";

type Phase = "checking" | "join" | "room";

export function Hangout() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [username, setUsername] = useState("");
  const [notice, setNotice] = useState("");
  const [here, setHere] = useState<number | null>(null);

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const response = await fetch("/api/session", { cache: "no-store" });
        if (cancel) return;
        if (!response.ok) {
          setPhase("join");
          return;
        }
        const data = (await response.json()) as { username?: string; error?: string; here?: number };
        if (!data.username) {
          if (data.error) setNotice(data.error);
          if (typeof data.here === "number") setHere(data.here);
          setPhase("join");
          return;
        }
        setUsername(data.username);
        setPhase("room");
      } catch {
        if (!cancel) {
          setNotice("Can't reach the room. Check the connection and try again.");
          setPhase("join");
        }
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  const signedOut = useCallback((message?: string) => {
    setUsername("");
    if (message) setNotice(message);
    setPhase("join");
  }, []);

  if (phase === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center ">
        <XMark className="size-10 animate-pulse" />
        <span className="sr-only">Opening the room</span>
      </div>
    );
  }

  if (phase === "join") {
    return (
      <JoinScreen
        notice={notice}
        here={here}
        onJoined={(name) => {
          setNotice("");
          setUsername(name);
          setPhase("room");
        }}
      />
    );
  }

  return <RoomScreen username={username} onSignedOut={signedOut} />;
}
