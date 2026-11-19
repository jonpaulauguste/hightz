import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono } from "next/font/google";

import { Colophon } from "@/components/colophon";
import { PageTransition } from "@/components/page-transition";
import { SegmentGlide } from "@/components/segment-glide";
import { Sidebar } from "@/components/sidebar";
import { SIDEBAR_KEY } from "@/lib/sidebar-key";
import { getGameweeks, getManifest } from "@/lib/data";

import "./globals.css";

// Both are variable fonts: leaving out `weight` loads one file per family
// that covers every weight, instead of one file per weight (nine before).
const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hightz — Fantasy Premier League, arranged so you can read it",
  description:
    "Fixture difficulty, player numbers, expected points and price movement for Fantasy Premier League — with the working shown, so you can make your own call.",
};

export const viewport: Viewport = {
  themeColor: "#08090a",
};

/**
 * Applies the reader's collapsed-sidebar preference before first paint.
 *
 * Runs inline in <head>, ahead of any rendering, so a collapsed sidebar is
 * collapsed from the first frame instead of springing open and snapping shut.
 * A constant string: nothing from a request, a URL or storage is ever written
 * into it, so it is not an injection point (see docs/security.md).
 */
const SIDEBAR_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(SIDEBAR_KEY)})==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const manifest = getManifest();

  return (
    // suppressHydrationWarning: the pre-paint script may add data-sidebar to
    // <html> before React hydrates, which is intended, not a mismatch.
    <html
      lang="en-GB"
      className={`${archivo.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased md:flex">
        <Sidebar gameweeks={getGameweeks()} />
        <SegmentGlide />
        <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
          <main className="flex-1">
            <PageTransition>{children}</PageTransition>
          </main>
          <Colophon generatedAt={manifest.generated_at} />
        </div>
      </body>
    </html>
  );
}
