import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import type { Metadata } from "next";
import { Hangout } from "@/components/hangout";

const description = "A live room for people from X. Pick a name and walk in. No account.";

export async function generateMetadata(): Promise<Metadata> {
  const headerList = await headers();
  const host = (headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "")
    .split(",")[0]
    .trim();
  const forwarded = headerList.get("x-forwarded-proto") ?? "";
  const proto = forwarded === "http" || forwarded === "https" ? forwarded : "https";
  const safeHost = /^[a-zA-Z0-9.:-]+$/.test(host) ? host : "";
  return {
    metadataBase: safeHost ? new URL(`${proto}://${safeHost}`) : undefined,
    title: "The Hangout",
    description,
    openGraph: {
      title: "The Hangout",
      description,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: "The Hangout",
      description,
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
