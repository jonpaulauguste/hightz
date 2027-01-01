/** A labelled number in a team summary; a dash until there is one. */
export function Figure({
  label,
  value,
  format,
}: {
  label: string;
  value: number | null;
  format?: (v: number) => string;
}) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
        {value === null ? (
          <span className="text-faint">—</span>
        ) : format ? (
          format(value)
        ) : (
          value.toLocaleString("en-GB")
        )}
      </div>
    </div>
  );
}
