import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const description = "A live room for people from X. Pick a name and walk in. No account.";

export const metadata: Metadata = {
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
    images: [{ url: "/twitter-image", width: 1200, height: 630, alt: description }],
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} dark h-full antialiased`}>
      <body className="min-h-dvh bg-black text-[#e7e9ea]">{children}</body>
    </html>
  );
}
