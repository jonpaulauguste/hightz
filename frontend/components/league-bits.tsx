/** Small pieces both league views share: progress blocks, movement arrows, ordinals. */

/**
 * Eleven blocks: done, on the pitch, still to come.
 *
 * The number that decides a Sunday-night argument is not the score, it is how
 * many players each of you has left.
 */
export function Progress({ played, live, toPlay }: { played: number; live: number; toPlay: number }) {
  const blocks = [
    ...Array<string>(played).fill("bg-faint"),
    ...Array<string>(live).fill("bg-lime"),
    ...Array<string>(toPlay).fill("bg-line-bright"),
  ];

  return (
    <span
      className="flex items-center gap-px"
      title={`${played} played, ${live} playing, ${toPlay} to come`}
    >
      {blocks.map((tone, index) => (
        <span key={index} className={`h-3 w-1.5 ${tone}`} aria-hidden />
      ))}
      <span className="sr-only">
        {played} played, {live} playing, {toPlay} to come
      </span>
    </span>
  );
}

export function Movement({ places }: { places: number }) {
  if (places === 0) return null;

  return (
    <span
      className={`ml-1.5 text-[0.625rem] ${places > 0 ? "text-rise" : "text-flare"}`}
      title={places > 0 ? `Up ${places}` : `Down ${-places}`}
    >
      {places > 0 ? "▲" : "▼"}
      {Math.abs(places)}
    </span>
  );
}

export function ordinal(n: number): string {
  const suffix = ["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10];
  return `${n}${suffix}`;
}
