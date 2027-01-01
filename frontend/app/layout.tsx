import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono } from "next/font/google";

import { Colophon } from "@/components/colophon";
import { PageTransition } from "@/components/page-transition";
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
  // The image in app/opengraph-image.png must be linked by a whole address.
  metadataBase: new URL("https://hightz-rgde-xi.vercel.app"),
  // No titles or descriptions here: each page's own are carried into these.
  openGraph: { type: "website", siteName: "Hightz", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
  title: "Hightz",
  description:
    "Fixture difficulty, player numbers, expected points and price movement for Fantasy Premier League — with the working shown, so you can make your own call.",
};

export const viewport: Viewport = {
  themeColor: "#08090a",
};

/**
 * Applies the reader's sidebar preference before first paint.
 *
 * The desktop sidebar is open, with its labels, unless the reader collapsed it
 * to an icon rail. Under 1024px, where it would take a quarter of the screen,
 * the rail is the default instead. Runs inline in <head>, ahead of any
 * rendering, so a rail is a rail from the first frame instead of springing
 * open and snapping shut.
 * A constant string: nothing from a request, a URL or storage is ever written
 * into it, so it is not an injection point (see docs/security.md).
 */
const SIDEBAR_SCRIPT = `(function(){var s=null;try{s=localStorage.getItem(${JSON.stringify(SIDEBAR_KEY)})}catch(e){}if(s==="collapsed"||(s!=="open"&&matchMedia("(max-width: 1023.98px)").matches))document.documentElement.dataset.sidebar="collapsed"})()`;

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
        {/* The page and its footer fade in together (components/page-transition).
            The bottom padding clears the phone's tab bar. */}
        <PageTransition className="flex min-h-dvh min-w-0 flex-1 flex-col pb-16 md:pb-0">
          <main className="flex-1">{children}</main>
          <Colophon generatedAt={manifest.generated_at} />
        </PageTransition>
      </body>
    </html>
  );
}
