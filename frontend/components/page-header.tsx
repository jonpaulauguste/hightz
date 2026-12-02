import type { Note, PageCopy } from "@/content/copy";
import { fill } from "@/content/copy";

/**
 * The block at the top of every page: kicker, headline, one-line standfirst.
 *
 * Deliberately compact. The data is the page, so on a phone it should start
 * on the first screen; everything that explains the method waits in
 * `PageMethod` at the foot, one tap away.
 *
 * One component rather than a copy per page, so the type scale, spacing and
 * line lengths cannot drift apart — and so rewriting the words in
 * content/copy.ts can never break a layout.
 */
export function PageHeader({
  copy,
  values,
  standfirst,
  showNote = false,
}: {
  copy: PageCopy;
  /** Values for any `{placeholders}` in the standfirst. */
  values?: Record<string, string | number>;
  /** Overrides the standfirst, for a page that varies it by season state. */
  standfirst?: string;
  /**
   * Show the caveat under the header. Only for a caveat that is true right
   * now and changes how the numbers read (early season, say); otherwise the
   * note belongs in `PageMethod`.
   */
  showNote?: boolean;
}) {
  const body = fill(standfirst ?? copy.standfirst, values ?? {});

  return (
    <>
      <header className="max-w-3xl">
        <div className="kicker">{copy.kicker}</div>
        <h1 className="mt-3 font-display text-[clamp(1.875rem,4vw,2.75rem)] font-black tracking-[-0.04em] leading-[0.95]">
          {/* Newlines in the copy are deliberate breaks in the big type. */}
          {copy.headline.split("\n").map((line, index) => (
            <span key={index} className="block">
              {emphasise(line)}
            </span>
          ))}
        </h1>
        <p className="mt-3 text-dim leading-snug">{body}</p>
      </header>

      {copy.note && showNote && <PageNote note={copy.note} />}
    </>
  );
}

/** `*word*` in a headline is set in italics; everything else is plain text. */
function emphasise(line: string): React.ReactNode[] {
  return line
    .split(/(\*[^*]+\*)/)
    .map((part, index) =>
      part.length > 2 && part.startsWith("*") && part.endsWith("*") ? (
        <em key={index} className="pr-[0.12em]">{part.slice(1, -1)}</em>
      ) : (
        part
      ),
    );
}

/** The caveat with the lime rule down its left. */
export function PageNote({ note, className = "mt-6" }: { note: Note; className?: string }) {
  return (
    <p
      className={`${className} border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed`}
    >
      <span className="text-chalk font-semibold">{note.lead}</span> {note.body}
    </p>
  );
}

/**
 * "How this works": method, caveats and small print, collapsed at the foot.
 *
 * For the reader who wants to check the working. Closed by default so it
 * costs everyone else one line.
 */
export function PageMethod({
  note,
  children,
  className = "mt-12",
}: {
  /** A caveat not shown under the header goes first in here. */
  note?: Note;
  children?: React.ReactNode;
  className?: string;
}) {
  if (!note && !children) return null;

  return (
    <details className={`${className} group max-w-3xl rule pt-4`}>
      <summary className="kicker cursor-pointer list-none select-none hover:text-chalk [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="mr-2 inline-block transition-transform group-open:rotate-90">
          ›
        </span>
        How this works
      </summary>
      <div className="mt-4 space-y-3 text-xs text-faint leading-relaxed">
        {note && (
          <p>
            <span className="text-dim font-semibold">{note.lead}</span> {note.body}
          </p>
        )}
        {children && <p>{children}</p>}
      </div>
    </details>
  );
}
