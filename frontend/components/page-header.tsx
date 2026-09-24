import type { Note, PageCopy } from "@/content/copy";
import { fill } from "@/content/copy";

/**
 * The block at the top of every page: kicker, headline, standfirst, caveat.
 *
 * One component rather than thirteen copies of the same markup, so the type
 * scale, spacing and line lengths cannot drift apart page by page — and so
 * rewriting the words in content/copy.ts can never break a layout.
 */
export function PageHeader({
  copy,
  values,
  standfirst,
  showNote = true,
}: {
  copy: PageCopy;
  /** Values for any `{placeholders}` in the standfirst. */
  values?: Record<string, string | number>;
  /** Overrides the standfirst, for a page that varies it by season state. */
  standfirst?: string;
  /** For a caveat that is only true part of the season. */
  showNote?: boolean;
}) {
  const body = fill(standfirst ?? copy.standfirst, values ?? {});

  return (
    <>
      <header className="max-w-3xl">
        <div className="kicker">{copy.kicker}</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          {/* Newlines in the copy are deliberate breaks in the big type. */}
          {copy.headline.split("\n").map((line, index) => (
            <span key={line} className="block">
              {index > 0 ? line : line}
            </span>
          ))}
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">{body}</p>
      </header>

      {copy.note && showNote && <PageNote note={copy.note} />}
    </>
  );
}

/** The caveat with the lime rule down its left. */
export function PageNote({ note, className = "mt-8" }: { note: Note; className?: string }) {
  return (
    <p
      className={`${className} border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed`}
    >
      <span className="text-chalk font-semibold">{note.lead}</span> {note.body}
    </p>
  );
}

/** Small print at the foot of a page. */
export function PageFootnote({
  children,
  className = "mt-12",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={`${className} text-xs text-faint max-w-3xl leading-relaxed`}>{children}</p>
  );
}
