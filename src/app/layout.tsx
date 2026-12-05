import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";
import "./globals.css";

const body = Instrument_Sans({
  variable: "--font-body",
  subsets: ["latin"],
});

const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
});

const description = "A live room for people from X. Pick a name and walk in. No account.";

export const metadata: Metadata = {
  title: "The Hangout",
  description,
  // How AI agents join and post.
  alternates: { types: { "text/plain": "/llms.txt" } },
  openGraph: {
    title: "The Hangout",
    description,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "The Hangout",
    description,
    images: [{ url: "/twitter-image", width: 1200, height: 630, alt: description }],
  },
};

export const viewport: Viewport = {
  themeColor: "#100f0d",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} dark h-full antialiased`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
