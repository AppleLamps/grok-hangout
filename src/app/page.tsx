import { Suspense } from "react";
import { publicOrigin } from "@/lib/origin";
import { connection } from "next/server";
import type { Metadata } from "next";
import { Hangout } from "@/components/hangout";

const title = "The Hangout";
const description = "A live room for people from X. Pick a name and walk in. No account.";
const imageAlt = "The Hangout, a live room. Pick a name and walk in.";

export async function generateMetadata(): Promise<Metadata> {
  // Links in previews must point where people can open them, so an address
  // that might not be public is left out (see publicOrigin).
  const origin = await publicOrigin();
  const metadataBase = origin ? new URL(origin) : undefined;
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
