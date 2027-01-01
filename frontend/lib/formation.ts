import type { Role } from "@/lib/types";

/**
 * Where eleven players stand on the lineups pitch.
 *
 * The export gives each side's lines, keeper first, each from the team's own
 * right to its left. Everything else a reader recognises as a formation (a
 * narrow double pivot, full-backs wide and a step higher) is decided here, on
 * the server, as plain percentages. The browser never measures anything.
 *
 * Work is done in the team's own terms first: `across` runs from its right
 * touchline (0) to its left (1), `depth` from its goal line towards halfway.
 * Only the last step turns that into the screen, so the away side is the same
 * team seen from the other end.
 */

/** "tall": a phone, home at the top. "wide": on its side, home on the left. */
export type View = "tall" | "wide";

/** A marker's centre, as percentages of the whole pitch. */
export interface Spot {
  id: number;
  x: number;
  y: number;
}

/**
 * The smallest pitch each view is drawn at, and the box a marker needs there:
 * the longest single-word names, or a double-barrelled one on two lines, in
 * px. Positions that fit here fit anything bigger. The sizes themselves are
 * set in `.match-pitch` (globals.css); change them together.
 */
export const SMALLEST: Record<View, Smallest> = {
  tall: { width: 360, height: 744, marker: { width: 72, height: 70 }, margin: 6 },
  wide: { width: 608, height: 544, marker: { width: 68, height: 70 }, margin: 0 },
};

interface Smallest {
  width: number;
  height: number;
  marker: { width: number; height: number };
  /** Clear grass behind the keeper and short of halfway. Sideways, names are rarely full width, so there is some already. */
  margin: number;
}

/** Depth between lines where nobody stands in front of anybody, in markers. Half, so two such gaps clear one. */
const MIN_GAP = 0.5;

/** Ways to stand, roomiest first: how wide the free gaps are, and how much of each man's step to keep. */
const FITS = [
  ...[1, 0.9, 0.8, 0.7, 0.6, MIN_GAP].map((gap) => ({ gap, step: 1 })),
  { gap: MIN_GAP, step: 0.5 },
  { gap: MIN_GAP, step: 0 },
];

/** How far across each man in a line stands. */
function acrossOf(lines: number[][], index: number): number[] {
  const count = lines[index].length;
  const last = index === lines.length - 1;
  // The line in front of the defence holds the middle; later ones use the width.
  const holding = index <= 2;

  switch (count) {
    case 1: {
      // A ten and his striker, say: a step apart, or one would hide the other.
      if (index > 1 && lines[index - 1].length === 1) return [0.59];
      if (index > 0 && lines[index + 1]?.length === 1) return [0.41];
      return [0.5];
    }
    case 2:
      return either(last || holding ? 0.135 : 0.28);
    case 3: {
      const [right, left] = either(holding && !last ? 0.25 : 0.34);
      return [right, 0.5, left];
    }
    case 4: {
      const [right, left] = either(0.135);
      return [0.1, right, left, 0.9];
    }
    default:
      return Array.from({ length: count }, (_, i) => 0.1 + (0.8 * i) / (count - 1));
  }
}

const either = (spread: number): [number, number] => [0.5 - spread, 0.5 + spread];

/** How far each man stands ahead of his line (or behind it, if negative), in markers. */
function stepsOf(lines: number[][], index: number, roles?: ReadonlyMap<number, Role>): number[] {
  const line = lines[index];
  const back = index === 1;
  const last = index === lines.length - 1;

  return line.map((id, i) => {
    const wide = i === 0 || i === line.length - 1;
    const centre = line.length % 2 === 1 && i === (line.length - 1) / 2;
    const role = roles?.get(id);
    let step = 0;
    if (line.length >= 3) {
      if (back) step = wide ? (line.length === 5 ? 0.35 : line.length === 4 ? 0.2 : 0) : centre ? -0.1 : 0;
      else if (last) step = wide ? -0.2 : 0;
      else step = wide ? 0.1 : centre ? -0.1 : 0;
    }
    if (!wide || line.length === 2) step += role === "DM" ? -0.15 : role === "AM" ? 0.15 : 0;
    return step;
  });
}

/**
 * Each player's depth in markers, with `gap` between lines free to interleave.
 *
 * Lines interleave where they can: the pivot steps into the gap between the
 * centre-backs and the wingers. A line only moves a full marker clear of an
 * earlier one when somebody in it would otherwise stand on somebody.
 */
function stack(across: number[][], steps: number[][], markerAcross: number, gap: number): number[][] {
  const depths: number[][] = [];
  let previous = -gap;

  across.forEach((line, index) => {
    let base = previous + gap;
    line.forEach((a, i) => {
      for (let j = 0; j < index; j++) {
        across[j].forEach((b, k) => {
          // The epsilon keeps a pair exactly one marker apart from counting as a clash.
          if (Math.abs(a - b) < markerAcross - 1e-9) base = Math.max(base, depths[j][k] + 1 - steps[index][i]);
        });
      }
    });
    depths.push(steps[index].map((step) => base + step));
    previous = base;
  });
  return depths;
}

/**
 * Place one side.
 *
 * Input: the side's lines (player ids), which end it defends, the view, and
 * optionally each player's role, which drops a holding midfielder behind the
 * man beside him. Output: one spot per player, in the order given.
 */
export function placeSide(
  lines: number[][],
  side: "home" | "away",
  view: View,
  roles?: ReadonlyMap<number, Role>,
): Spot[] {
  const filled = lines.filter((line) => line.length > 0);
  if (filled.length === 0) return [];

  const { width, height, marker, margin } = SMALLEST[view];
  const [half, markerDepth, markerAcross] =
    view === "wide" ? [width / 2, marker.width, marker.height / height] : [height / 2, marker.height, marker.width / width];
  // Centres stop half a marker short of the goal line, and of halfway, where the other side's striker waits.
  const start = (margin + markerDepth / 2) / half;
  const room = (half - 2 * margin) / markerDepth - 1;

  const across = filled.map((_, index) => acrossOf(filled, index));
  const range = (depths: number[][]) => {
    const all = depths.flat();
    return [Math.min(...all), Math.max(...all)];
  };

  let depths: number[][] = [];
  for (const fit of FITS) {
    const steps = filled.map((_, index) => stepsOf(filled, index, roles).map((step) => step * fit.step));
    depths = stack(across, steps, markerAcross, fit.gap);
    const [from, to] = range(depths);
    if (to - from <= room) break;
  }

  const [from, to] = range(depths);
  const toDepth = (d: number) => start + (to > from ? (d - from) / (to - from) : 0) * (1 - 2 * start);

  return filled.flatMap((line, index) =>
    line.map((id, i) => {
      const a = across[index][i];
      const d = toDepth(depths[index][i]) / 2;
      const along = (side === "home" ? d : 1 - d) * 100;
      if (view === "wide") return { id, x: along, y: (side === "home" ? 1 - a : a) * 100 };
      return { id, x: (side === "home" ? a : 1 - a) * 100, y: along };
    }),
  );
}

/** What to call a line, for a screen reader reading the eleven back to front. */
export function lineName(index: number, count: number): string {
  if (index === 0) return "Goalkeeper";
  if (index === 1) return "Defence";
  if (index === count - 1) return "Attack";
  if (count === 4) return "Midfield";
  if (index === 2) return "Deep midfield";
  return index === count - 2 ? "Attacking midfield" : "Midfield";
}
