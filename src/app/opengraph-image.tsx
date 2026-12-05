import { ImageResponse } from "next/og";
import { ShareCard } from "@/lib/share-card";

export const alt = "The Hangout, a live room. Pick a name and walk in.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<ShareCard />, { ...size });
}
