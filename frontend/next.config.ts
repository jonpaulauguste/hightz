import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Content Security Policy.
 *
 * The honest caveat first: `script-src` allows `'unsafe-inline'`. Next injects
 * inline bootstrap scripts into every page, and the strict alternative — a
 * per-request nonce — requires middleware, which forces every page to render
 * dynamically. That would trade the entire static-first architecture for a
 * hardening measure whose main job is containing injected scripts, and this
 * app has no place to inject one: there is no user-generated HTML, no
 * `dangerouslySetInnerHTML` beyond one constant pre-paint script with no data
 * in it (app/layout.tsx), and no database to poison. Everything else is
 * locked down properly.
 *
 * `img-src` names the Premier League asset host because badges and player
 * photos come from it. Nothing else external loads at all — fonts are
 * self-hosted by `next/font`, and the only network calls are to our own
 * routes, which is what `connect-src 'self'` pins.
 */
const csp = [
  "default-src 'self'",
  // 'unsafe-eval' is dev-only: the hot reloader needs it, production does not.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  // Tailwind and Next both inject style tags at runtime.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://resources.premierleague.com",
  "font-src 'self'",
  // Our own API routes only. The FPL API is never called from the browser.
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Belt and braces with X-Frame-Options below: no clickjacking this into an
  // iframe that overlays a fake "connect your team" prompt.
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Two years, subdomains included. Vercel already redirects to HTTPS; this
  // makes the browser refuse to try HTTP in the first place.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Send the origin to other sites but never the path — a shared referrer
  // should not carry which league or player someone was looking at.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nothing here needs a camera, a microphone or a location.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  // The proxy routes act on a visitor's behalf; no third-party site should be
  // able to read their responses.
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Pin the workspace root. Without this Turbopack walks up past the repo and
  // picks up an unrelated lockfile in the home directory.
  turbopack: { root: __dirname },

  // Hide the framework version from responses. Minor, but there is no reason
  // to advertise which release to look up known issues for.
  poweredByHeader: false,

  // Player pages outside the prerendered few render on first visit, in a
  // function that reads the exported JSON from disk (lib/data.ts). Name the
  // files so the trace always ships them, rather than trusting it to follow
  // a path built at runtime.
  outputFileTracingIncludes: {
    "/players/\\[id\\]": ["./data/**/*.json"],
  },

  // Pages merged into others keep their old addresses working.
  redirects() {
    return Promise.resolve([
      { source: "/squad", destination: "/team", permanent: true },
      { source: "/leagues", destination: "/team", permanent: true },
      { source: "/leaders", destination: "/players/leaders", permanent: true },
      { source: "/explore", destination: "/compare/scatter", permanent: true },
      { source: "/template", destination: "/ownership/template", permanent: true },
    ]);
  },

  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
};

export default nextConfig;
