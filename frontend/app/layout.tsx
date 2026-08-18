import type { Metadata, Viewport } from "next";
import { Archivo, JetBrains_Mono } from "next/font/google";

import { Masthead } from "@/components/masthead";
import { Colophon } from "@/components/colophon";
import { getManifest, getNextGameweek } from "@/lib/data";

import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  weight: ["400", "500", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hightz — Fantasy Premier League, arranged so you can read it",
  description:
    "Fixture difficulty, player numbers and price movement for Fantasy Premier League. No tips, no noise — the data, arranged so you can make your own call.",
};

export const viewport: Viewport = {
  themeColor: "#08090a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const nextGameweek = getNextGameweek();
  const manifest = getManifest();

  return (
    <html lang="en-GB" className={`${archivo.variable} ${jetbrains.variable}`}>
      <body className="min-h-dvh flex flex-col antialiased">
        <Masthead deadline={nextGameweek?.deadline_time ?? null} gameweek={nextGameweek?.name ?? null} />
        <main className="flex-1">{children}</main>
        <Colophon generatedAt={manifest.generated_at} />
      </body>
    </html>
  );
}
