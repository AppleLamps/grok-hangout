"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { XMark } from "@/components/x-mark";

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
  onJoined,
}: {
  notice?: string;
  onJoined: (username: string) => void;
}) {
  const [name, setName] = useState("");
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

  const badChars = /[^A-Za-z0-9_]/.test(name);
  const hint = badChars
    ? "Only letters, numbers, and underscores."
    : "Letters, numbers, and underscores. It isn't checked against X.";
  const invalid = Boolean(error) || badChars;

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
    <main className="flex min-h-dvh items-center justify-center px-6 py-10 text-[#e7e9ea]">
      <div className="w-full max-w-[460px] rounded-3xl border border-[#2f3336] bg-[#000000]/80 px-6 py-8 shadow-[0_0_80px_rgba(29,155,240,0.12)] sm:px-8">
        <XMark className="size-11" />
        <p className="mt-8 text-[13px] font-bold tracking-[0.16em] text-[#71767b]">LIVE ROOM</p>
        <h1 className="mt-2 text-[42px] leading-none font-extrabold tracking-[-0.04em]">The Hangout</h1>
        <p className="mt-4 text-[17px] leading-6 text-[#71767b]">
          A room for people from X. No account, no follow list. Pick a name and you&apos;re in.
        </p>
        <form onSubmit={join} className="mt-8">
          <label htmlFor="name" className="text-[15px] font-bold">
            Name
          </label>
          <div
            className={`mt-2 flex h-[58px] items-center rounded-md border bg-black px-3 focus-within:ring-1 ${
              invalid
                ? "border-[#f4212e] focus-within:border-[#f4212e] focus-within:ring-[#f4212e]"
                : "border-[#333639] focus-within:border-[#1d9bf0] focus-within:ring-[#1d9bf0]"
            }`}
          >
            <span className="text-[17px] text-[#71767b]">@</span>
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
              className="h-12 border-0 bg-transparent! px-2 text-[17px] shadow-none ring-0 focus-visible:ring-0 aria-invalid:border-0 aria-invalid:ring-0 md:text-[17px] dark:bg-transparent! dark:aria-invalid:ring-0"
            />
          </div>
          <p
            id="name-hint"
            className={`mt-2 flex justify-between gap-3 text-[13px] leading-5 ${badChars ? "text-[#f4212e]" : "text-[#71767b]"}`}
          >
            <span>{hint}</span>
            {name.length > 0 ? <span className="tabular-nums text-[#71767b]">{name.length}/15</span> : null}
          </p>
          {error ? (
            <p id="name-error" role="alert" className="mt-2 text-[13px] leading-5 text-[#f4212e]">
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
                    className="font-bold text-[#1d9bf0] underline-offset-2 hover:underline"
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
            className="mt-5 h-[52px] w-full rounded-full bg-[#e7e9ea] text-[17px] font-bold text-[#0f1419] hover:bg-[#d7dbdc] disabled:bg-[#2f3336] disabled:text-[#71767b] disabled:opacity-100"
          >
            {pending ? "Joining…" : "Join"}
          </Button>
        </form>
      </div>
    </main>
  );
}
