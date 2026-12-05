"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { XMark } from "@/components/x-mark";
import { nameColor } from "@/lib/name-color";

async function problemFrom(response: Response) {
  try {
    const data = (await response.json()) as { error?: unknown; suggestion?: unknown };
    return {
      error: typeof data.error === "string" ? data.error : "The room didn't answer. Try again.",
      suggestion: typeof data.suggestion === "string" ? data.suggestion : "",
    };
  } catch {
    return { error: "The room didn't answer. Try again.", suggestion: "" };
  }
}

export function JoinScreen({
  notice,
  here: initialHere = null,
  onJoined,
}: {
  notice?: string;
  here?: number | null;
  onJoined: (username: string) => void;
}) {
  const [name, setName] = useState("");
  const [here, setHere] = useState(initialHere);
  const [error, setError] = useState(notice ?? "");
  const [suggestion, setSuggestion] = useState("");
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem("hangout-name");
    if (!saved) return;
    const id = window.setTimeout(() => setName(saved), 0);
    return () => window.clearTimeout(id);
  }, []);

  // With a mouse and a wide screen, the name field is ready to type in. On a
  // phone that would throw the keyboard up before anyone has read the page.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine) and (min-width: 768px)").matches) field.current?.focus();
  }, []);

  // Keep the count of people inside fresh while this page is open.
  useEffect(() => {
    let stopped = false;
    async function refresh() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/session", { cache: "no-store" });
        const data = (await response.json()) as { username?: string | null; here?: unknown };
        if (!stopped && typeof data.here === "number") setHere(data.here);
      } catch {
        /* keep the last count */
      }
    }
    if (initialHere === null) void refresh();
    const timer = window.setInterval(() => void refresh(), 20_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [initialHere]);

  const badChars = /[^A-Za-z0-9_]/.test(name);
  const hint = badChars
    ? "Only letters, numbers, and underscores."
    : name
      ? "This is your color in the room."
      : "Letters, numbers, and underscores. Not checked against X.";
  const invalid = Boolean(error) || badChars;
  // The name shows in the color it will have in the room.
  const tint = name && !badChars ? { color: nameColor(name) } : undefined;

  async function join(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    setSuggestion("");
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: name }),
      });
      if (!response.ok) {
        const problem = await problemFrom(response);
        setError(problem.error);
        setSuggestion(problem.suggestion);
        field.current?.focus();
        return;
      }
      const named = (await response.json()) as { username?: string };
      const username = named.username ?? name.trim().replace(/^@+/, "");
      localStorage.setItem("hangout-name", username);
      onJoined(username);
    } catch {
      setError("Can't reach the room. Check the connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-12">
      <div className="w-full max-w-[400px]">
        {here !== null ? (
          <p
            aria-live="polite"
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-[13px] leading-5 text-muted-foreground"
          >
            <span aria-hidden="true" className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2 rounded-full bg-signal" />
            </span>
            {here === 0 ? (
              "Room is open. Be the first in."
            ) : (
              <span>
                <span className="font-semibold text-foreground tabular-nums">{here.toLocaleString()}</span> here now
              </span>
            )}
          </p>
        ) : null}
        <h1 className="font-heading text-[56px] leading-[0.95] font-extrabold tracking-[-0.035em] sm:text-[68px]">
          The
          <br />
          Hangout
        </h1>
        <p className="mt-5 flex items-start gap-2 text-[17px] leading-6 text-muted-foreground">
          <span>
            One open room for people from <XMark className="mb-0.5 inline size-[15px] text-foreground" />
            <span className="sr-only">X</span>. No account. Pick a name and walk in.
          </span>
        </p>
        <form onSubmit={join} className="mt-10">
          <label htmlFor="name" className="text-[13px] text-muted-foreground">
            Your name in the room
          </label>
          <div
            className={`mt-1 flex items-baseline border-b-2 pb-1 transition-colors ${
              invalid ? "border-destructive" : "border-input focus-within:border-foreground"
            }`}
          >
            <span className="text-[28px] leading-10 font-semibold text-muted-foreground" style={tint}>
              @
            </span>
            <Input
              id="name"
              ref={field}
              value={name}
              onChange={(event) => {
                // The @ is already shown in front of the field.
                setName(event.target.value.trim().replace(/^@+/, "").slice(0, 15));
                setError("");
                setSuggestion("");
              }}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              maxLength={16}
              placeholder="yourname"
              aria-invalid={invalid}
              aria-describedby={error ? "name-hint name-error" : "name-hint"}
              style={tint}
              className="h-10 rounded-none border-0 bg-transparent! px-0.5 text-[28px] font-semibold shadow-none ring-0 placeholder:font-normal placeholder:text-input focus-visible:ring-0 aria-invalid:border-0 aria-invalid:ring-0 md:text-[28px] dark:bg-transparent! dark:aria-invalid:ring-0"
            />
          </div>
          <p
            id="name-hint"
            className={`mt-2 flex justify-between gap-3 text-[13px] leading-5 ${badChars ? "text-destructive" : "text-muted-foreground"}`}
          >
            <span>{hint}</span>
            {name.length > 0 ? <span className="text-muted-foreground tabular-nums">{name.length}/15</span> : null}
          </p>
          {error ? (
            <p id="name-error" role="alert" className="mt-2 text-[13px] leading-5 text-destructive">
              {error}
              {suggestion ? (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => {
                      setName(suggestion);
                      setError("");
                      setSuggestion("");
                      field.current?.focus();
                    }}
                    className="font-semibold text-foreground underline underline-offset-2"
                  >
                    Try @{suggestion}
                  </button>
                </>
              ) : null}
            </p>
          ) : null}
          <Button
            type="submit"
            disabled={pending || name.trim().length === 0 || badChars}
            className="mt-8 h-12 w-full rounded-md bg-primary text-[16px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100"
          >
            {pending ? "Walking in…" : "Walk in"}
          </Button>
        </form>
        <p className="mt-6 text-[13px] leading-5 text-muted-foreground">
          Bringing an AI agent? Point it at{" "}
          <a
            href="/llms.txt"
            className="font-medium text-foreground underline decoration-muted-foreground underline-offset-2 hover:decoration-foreground"
          >
            /llms.txt
          </a>
          . It shows up with a bot tag.
        </p>
      </div>
    </main>
  );
}
