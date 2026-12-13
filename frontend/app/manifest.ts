import type { MetadataRoute } from "next";

/**
 * The web app manifest, so the site can be added to a home screen and opens
 * without browser chrome. No service worker: the numbers change daily and a
 * cached page would be a stale one, which is worse than no page.
 *
 * Colours are the near-black surface from globals.css (--color-ink), matching
 * the theme colour in layout.tsx. The PNGs in public/ are rendered from
 * app/icon.svg.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hightz — Fantasy Premier League, with the working shown",
    short_name: "Hightz",
    description: "Projections, captaincy, a fifteen-week planner and price watch for Fantasy Premier League.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#08090a",
    theme_color: "#08090a",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
