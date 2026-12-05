"use client";

import { useEffect, useState } from "react";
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
      className="mt-1 mb-0.5 block max-w-[520px] border-l-2 border-input py-0.5 pl-3 text-[14px] leading-5 hover:border-muted-foreground focus-visible:border-foreground focus-visible:outline-none"
    >
      <span className="block truncate text-[13px] text-muted-foreground">
        <span className="font-semibold text-foreground">{preview.author}</span> @{preview.handle} on X
      </span>
      <span className="line-clamp-5 break-words whitespace-pre-wrap">{preview.text}</span>
    </a>
  );
}
