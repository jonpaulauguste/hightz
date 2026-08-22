import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Accounts are optional, so the Supabase origin is only added to the policy
// when there is one. An unconfigured deployment keeps the tighter CSP.
const supabaseOrigin = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
})();

/**
 * Content Security Policy.
 *
 * The honest caveat first: `script-src` allows `'unsafe-inline'`. Next injects
 * inline bootstrap scripts into every page, and the strict alternative — a
 * per-request nonce — requires middleware, which forces every page to render
 * dynamically. That would trade the entire static-first architecture for a
 * hardening measure whose main job is containing injected scripts, and this
 * app has no place to inject one: there is no user-generated HTML, no
 * `dangerouslySetInnerHTML`, and no database to poison. Everything else is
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
  // Our own API routes, and Supabase when accounts are switched on. The FPL
  // API is never called from the browser.
  `connect-src 'self'${supabaseOrigin ? ` ${supabaseOrigin}` : ""}${isDev ? " ws: wss:" : ""}`,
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

  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
};

export default nextConfig;
