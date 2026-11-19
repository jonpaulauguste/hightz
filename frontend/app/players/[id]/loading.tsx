/**
 * Shown the moment a player link is clicked, while a page that was not
 * prerendered renders on the server. Hairlines only, in the page's shape, so
 * the real page lands in the same place instead of jumping.
 */
export default function PlayerLoading() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14" aria-busy="true" aria-label="Loading player">
      <div className="h-4 w-24 bg-ink-raised" />
      <div className="mt-8 flex items-end gap-6">
        <div className="size-24 bg-ink-raised" />
        <div className="space-y-3">
          <div className="h-3 w-40 bg-ink-raised" />
          <div className="h-12 w-64 bg-ink-raised" />
        </div>
      </div>
      <div className="mt-12 rule pt-4 grid grid-cols-5 sm:grid-cols-10 gap-1">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="h-14 bg-ink-raised" />
        ))}
      </div>
      <div className="mt-12 space-y-px">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-9 border-b border-line" />
        ))}
      </div>
    </div>
  );
}
