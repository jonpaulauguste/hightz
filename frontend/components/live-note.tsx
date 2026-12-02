/** The one caveat every live score needs, said once and the same everywhere. */
export function LiveNote() {
  return (
    <p className="mt-6 text-xs text-faint max-w-2xl leading-relaxed">
      <span className="text-lime">~3</span> is provisional bonus from the live BPS. Auto-subs
      are made as soon as they are certain: the starter&apos;s matches are over and the sub has played.
    </p>
  );
}
