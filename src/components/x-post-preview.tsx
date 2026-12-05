"use client";

import { useEffect, useState } from "react";
import { XMark } from "@/components/x-mark";
import type { XPreview } from "@/lib/types";

const loaded = new Map<string, Promise<XPreview | null>>();

function load(url: string) {
  let request = loaded.get(url);
  if (!request) {
    request = fetch(`/api/preview?url=${encodeURIComponent(url)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        const data = (await response.json()) as { preview?: XPreview | null };
        return data.preview ?? null;
      })
      .catch(() => null);
    loaded.set(url, request);
  }
  return request;
}

// What a linked X post says, so nobody has to leave the room to find out.
export function XPostPreview({ url }: { url: string }) {
  const [preview, setPreview] = useState<XPreview | null>(null);

  useEffect(() => {
    let current = true;
    void load(url).then((result) => {
      if (current) setPreview(result);
    });
    return () => {
      current = false;
    };
  }, [url]);

  if (!preview) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="mt-2 mb-1 block max-w-[500px] rounded-xl border border-border bg-surface px-3.5 py-2.5 text-[14px] leading-5 transition-colors hover:border-border-strong hover:bg-surface-raised/80 focus-visible:border-foreground focus-visible:outline-none"
    >
      <span className="mb-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <XMark className="size-3 shrink-0 text-foreground/70" />
        <span className="truncate font-semibold text-foreground">{preview.author}</span>
        <span className="truncate">@{preview.handle}</span>
      </span>
      <span className="line-clamp-5 break-words whitespace-pre-wrap text-foreground/90">{preview.text}</span>
    </a>
  );
}
