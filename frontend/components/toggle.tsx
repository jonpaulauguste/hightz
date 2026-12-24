import { fill, TRANSFERS } from "@/content/copy";

/** A labelled row of buttons, one of them on. */
export function Toggle({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ key: number; text: string }>;
  value: number;
  onChange: (key: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="kicker mr-1">{label}</span>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={`px-2.5 py-1 font-mono text-xs border transition-colors ${
            value === option.key
              ? "border-lime text-lime"
              : "border-line-bright text-dim hover:text-chalk"
          }`}
        >
          {option.text}
        </button>
      ))}
    </div>
  );
}

/** How many transfers to make together. */
export const SIZE_OPTIONS = [1, 2, 3].map((n) => ({
  key: n,
  text: n === 1 ? TRANSFERS.oneMove : fill(TRANSFERS.manyMoves, { size: n }),
}));

/** How many gameweeks to judge a transfer over: the usual runs that are shorter than `total`, then all of it. */
export function spanOptions(total: number) {
  return [...[1, 3, 5].filter((n) => n < total), total].map((n) => ({
    key: n,
    text:
      n === 1
        ? TRANSFERS.nextGameweek
        : fill(n === total && n > 5 ? TRANSFERS.allGameweeks : TRANSFERS.someGameweeks, { weeks: n }),
  }));
}
