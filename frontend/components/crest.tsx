"use client";

/**
 * Club badges and player photographs, served from the Premier League CDN.
 *
 * Plain <img> rather than next/image on purpose. These are third-party assets
 * we do not host, there are ~600 of them, and Vercel's Hobby plan meters image
 * transformations. Optimising them would burn that quota for no benefit — the
 * source files are already small and correctly sized.
 *
 * Client components only because of the onError fallback — a failed asset has
 * to hide itself, and the browser's broken-image icon would be far worse than
 * a gap. The pages that use them still prerender statically; only these leaves
 * hydrate, and they carry almost no JavaScript.
 *
 * URL patterns verified against the live CDN on 2026-12-23:
 *   badges  /premierleague/badges/{70,100}/t{team.code}.png (100 checked 2026-09-24)
 *   photos  /premierleague25/photos/players/110x140/{player.code}.png
 *           (no "p" prefix; the older /premierleague/ path lacks newer signings
 *           and shows some players in a former club's kit)
 * Note both key off `code`, not `id`. Using `id` returns 403.
 */

const CDN = "https://resources.premierleague.com";

export function Badge({
  teamCode,
  team,
  size = 20,
  className = "",
}: {
  teamCode: number | null | undefined;
  team: string;
  size?: number;
  className?: string;
}) {
  if (!teamCode) {
    return <span className={`inline-block ${className}`} style={{ width: size, height: size }} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // 70px covers every small badge on a 2x screen; bigger ones take 100px.
      src={`${CDN}/premierleague/badges/${size > 35 ? 100 : 70}/t${teamCode}.png`}
      alt=""
      aria-hidden
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={`inline-block shrink-0 object-contain ${className}`}
      style={{ width: size, height: size }}
      // A missing badge should leave a gap, not a broken-image icon.
      onError={(e) => {
        e.currentTarget.style.visibility = "hidden";
      }}
      title={team}
    />
  );
}

export function PlayerPhoto({
  playerCode,
  name,
  size = 40,
  fill = false,
  className = "",
}: {
  playerCode: number | null | undefined;
  name: string;
  size?: number;
  /** Take the parent's full width at the file's own 110:140 shape, ignoring `size`. */
  fill?: boolean;
  className?: string;
}) {
  const initials = name
    .split(/[\s.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");
  const box = fill ? { width: "100%", aspectRatio: "110 / 140" } : { width: size, height: size * 1.27 };

  return (
    <span
      className={`relative inline-grid place-items-center shrink-0 overflow-hidden bg-ink-raised ${className}`}
      style={box}
    >
      {/* Initials sit underneath as the fallback, so a missing photo degrades
          to something readable rather than an empty box. */}
      <span className={`absolute font-mono ${fill ? "text-lg text-chalk/70" : "text-2xs text-faint"}`}>{initials}</span>
      {playerCode ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`${CDN}/premierleague25/photos/players/110x140/${playerCode}.png`}
          alt=""
          aria-hidden
          loading="lazy"
          decoding="async"
          className="relative object-cover"
          style={box}
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : null}
    </span>
  );
}
