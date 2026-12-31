import Link from "next/link";

/**
 * Two or three views of one page, as links: each view is its own static
 * route, so it prerenders, has a URL worth sharing, and the back button works.
 */
export function ViewTabs({
  tabs,
  active,
  className = "mt-6",
}: {
  tabs: Array<{ href: string; label: string }>;
  active: string;
  className?: string;
}) {
  return (
    <nav aria-label="Views" className={`${className} flex`}>
      {tabs.map((tab) => {
        const on = tab.href === active;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={on ? "page" : undefined}
            className={`-ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md pointer-coarse:min-h-11 inline-flex items-center border px-3 py-1.5 font-mono text-xs transition-colors ${
              on ? "border-lime bg-lime text-ink" : "border-line-bright text-dim hover:text-chalk"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const PLAYER_VIEWS = [
  { href: "/players", label: "Table" },
  { href: "/players/leaders", label: "Leaders" },
];

export const PRICE_VIEWS = [
  { href: "/price", label: "Predictions" },
  { href: "/price/changes", label: "Recent changes" },
  { href: "/price/transfers", label: "Last 24 hours" },
];

export const COMPARE_VIEWS = [
  { href: "/compare", label: "Head to head" },
  { href: "/compare/scatter", label: "Scatter" },
];

export const OWNERSHIP_VIEWS = [
  { href: "/ownership", label: "By rank" },
  { href: "/ownership/template", label: "Top 10k template" },
  { href: "/ownership/differentials", label: "Differentials" },
];
