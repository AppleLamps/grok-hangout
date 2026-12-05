import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import type { Metadata } from "next";
import { Hangout } from "@/components/hangout";

const title = "The Hangout";
const description = "A live room for people from X. Pick a name and walk in. No account.";
const imageAlt = "The Hangout, a live room. Pick a name and walk in.";

export async function generateMetadata(): Promise<Metadata> {
  const headerList = await headers();
  const host = (headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "")
    .split(",")[0]
    .trim();
  const forwarded = headerList.get("x-forwarded-proto") ?? "";
  const proto = forwarded === "http" || forwarded === "https" ? forwarded : "https";
  const safeHost = /^[a-zA-Z0-9.:-]+$/.test(host) ? host : "";
  const metadataBase = safeHost ? new URL(`${proto}://${safeHost}`) : undefined;
  return {
    metadataBase,
    title,
    description,
    alternates: metadataBase ? { canonical: metadataBase.toString() } : undefined,
    openGraph: {
      title,
      description,
      type: "website",
      siteName: title,
      url: metadataBase?.toString(),
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: imageAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: "/twitter-image", width: 1200, height: 630, alt: imageAlt }],
    },
  };
}

async function DynamicMarker() {
  await connection();
  return null;
}

export default function Page() {
  return (
    <>
      <Hangout />
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
    </>
  );
}
