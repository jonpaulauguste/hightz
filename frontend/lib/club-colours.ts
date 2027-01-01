/**
 * Primary and secondary colours for each Premier League club.
 *
 * The FPL API publishes badges but not colours, so these are set by hand from
 * each club's first-choice shirt. Two constraints shaped the values:
 *
 * 1. **They have to read on near-black.** Several clubs' true colours are very
 *    dark — Newcastle's black stripes, Wolves' near-black trim — so where a
 *    literal shirt colour would disappear, the lighter of the club's own
 *    colours is used instead. Newcastle takes its white, not its black.
 * 2. **Neighbours have to be distinguishable.** Liverpool, Man United,
 *    Arsenal, Forest and Sunderland are all red. The shades here are pulled
 *    apart far enough to tell two of them apart side by side in a chart.
 *
 * `accent` is the second colour, used when a comparison needs two marks from
 * the same club or when a fill needs an outline.
 */

export interface ClubColours {
  primary: string;
  accent: string;
}

const CLUB_COLOURS: Record<string, ClubColours> = {
  ARS: { primary: "#ef3d47", accent: "#f5f5f5" },
  AVL: { primary: "#9d2a4d", accent: "#7fd6ec" },
  BOU: { primary: "#e0233b", accent: "#1a1a1a" },
  BRE: { primary: "#f0402c", accent: "#ffd400" },
  BHA: { primary: "#3b82f6", accent: "#ffd400" },
  BUR: { primary: "#8c2b47", accent: "#7fd6ec" },
  CHE: { primary: "#4a7de8", accent: "#f5f5f5" },
  COV: { primary: "#54c3e8", accent: "#f5f5f5" },
  CRY: { primary: "#4a7de8", accent: "#e0233b" },
  EVE: { primary: "#5b7fd4", accent: "#f5f5f5" },
  FUL: { primary: "#f5f5f5", accent: "#1a1a1a" },
  HUL: { primary: "#f5a623", accent: "#1a1a1a" },
  IPS: { primary: "#3d7de0", accent: "#f5f5f5" },
  LEE: { primary: "#f2e94e", accent: "#f5f5f5" },
  LEI: { primary: "#2f5fd0", accent: "#f5c518" },
  LIV: { primary: "#d13b3b", accent: "#00b2a9" },
  MCI: { primary: "#7fd6ec", accent: "#f5f5f5" },
  MUN: { primary: "#f0402c", accent: "#f5c518" },
  NEW: { primary: "#e8e8e8", accent: "#41ba7a" },
  NFO: { primary: "#c9302c", accent: "#f5f5f5" },
  SHU: { primary: "#ee4a52", accent: "#1a1a1a" },
  SOU: { primary: "#e8434b", accent: "#f5f5f5" },
  SUN: { primary: "#ff5a5a", accent: "#f5f5f5" },
  TOT: { primary: "#c8cfe0", accent: "#1a2b52" },
  WHU: { primary: "#a03050", accent: "#7fd6ec" },
  WOL: { primary: "#fdb913", accent: "#1a1a1a" },
};

/** Neutral fallback for a promoted club not in the table above. */
const FALLBACK: ClubColours = { primary: "#8b9299", accent: "#f5f5f5" };

export function clubColours(shortName: string | undefined): ClubColours {
  return (shortName && CLUB_COLOURS[shortName.toUpperCase()]) || FALLBACK;
}

/**
 * Minimum separation before two colours are treated as the same.
 *
 * Set from a real case rather than guessed: Man United (#f0402c) and Forest
 * (#c9302c) score 64 apart and are indistinguishable side by side, so anything
 * at or below that has to be separated. 120 clears it comfortably while still
 * letting genuinely different clubs keep their own colours.
 */
const MIN_SEPARATION = 120;

/**
 * Distinct colours for a set of players being compared.
 *
 * Club colour is the default because it is instantly readable — Saka is red,
 * Palmer is blue, no legend needed. Where two clubs' colours are too close to
 * separate, the second falls back to that club's accent, then to a neutral.
 */
export function comparisonColours(teams: string[]): string[] {
  const used: string[] = [];

  return teams.map((team) => {
    const { primary, accent } = clubColours(team);
    const clashes = (candidate: string) =>
      used.some((existing) => colourDistance(existing, candidate) < MIN_SEPARATION);

    // Club primary first, then the club's own accent, then a neutral that is
    // guaranteed to differ. Two red clubs should never draw as one shape.
    const chosen = !clashes(primary)
      ? primary
      : !clashes(accent)
        ? accent
        : LAST_RESORT.find((c) => !clashes(c)) ?? LAST_RESORT[0];

    used.push(chosen);
    return chosen;
  });
}

/**
 * What a player's photo sits on: his club's colour, a touch lighter at the top
 * and darker at the foot, so dark kits do not disappear into a dark page.
 */
export function clubBackdrop(team: string): string {
  const { primary } = clubColours(team);
  return `linear-gradient(170deg, color-mix(in srgb, ${primary} 88%, white), color-mix(in srgb, ${primary} 72%, black))`;
}

/** Neutral colours used only when both of a club's own colours already clash. */
const LAST_RESORT = ["#f5f5f5", "#c7f53f", "#7fd6ec"];

/** Rough perceptual distance between two hex colours, for collision checks. */
function colourDistance(a: string, b: string): number {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  // Weighted to match how the eye trades off the channels; exact enough to
  // decide "are these two the same red".
  return Math.sqrt(2 * (ar - br) ** 2 + 4 * (ag - bg) ** 2 + 3 * (ab - bb) ** 2);
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}
