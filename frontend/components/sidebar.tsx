"use client";

import {
  ArrowLeftRight,
  ChartPie,
  CalendarDays,
  ClipboardList,
  Crown,
  Dices,
  House,
  ListOrdered,
  type LucideIcon,
  Menu,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  Shirt,
  Telescope,
  Repeat,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { SIDEBAR_KEY } from "@/lib/sidebar-key";

import { CountdownChip, type Deadline } from "./countdown";

/**
 * The site's navigation: a sidebar on desktop, a drawer on a phone.
 *
 * On a desktop it can be collapsed to an icon rail for more table width. That
 * state lives on <html> as `data-sidebar`, set before first paint by the
 * script in app/layout.tsx and read by the `collapsed:` variant in
 * globals.css — so a reader who prefers the rail never sees the sidebar spring
 * open and snap shut on each visit, and no React state has to agree with it.
 */

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const GROUPS: Array<{ title?: string; items: NavItem[] }> = [
  {
    items: [
      { href: "/", label: "Home", icon: House },
      { href: "/team", label: "My team", icon: Shirt },
    ],
  },
  {
    title: "Decide",
    items: [
      { href: "/scout", label: "Scout", icon: Telescope },
      { href: "/captain", label: "Captain", icon: Crown },
      { href: "/planner", label: "Planner", icon: ClipboardList },
      { href: "/rotations", label: "Rotations", icon: Repeat },
    ],
  },
  {
    title: "Players",
    items: [
      { href: "/players", label: "Players", icon: Users },
      { href: "/luck", label: "Luck", icon: Dices },
      { href: "/compare", label: "Compare", icon: ArrowLeftRight },
      { href: "/ownership", label: "Ownership", icon: ChartPie },
    ],
  },
  {
    title: "The league",
    items: [
      { href: "/fixtures", label: "Fixtures", icon: CalendarDays },
      { href: "/lineups", label: "Lineups", icon: ListOrdered },
      { href: "/teams", label: "Teams", icon: Shield },
      { href: "/price", label: "Price watch", icon: TrendingUp },
      { href: "/news", label: "News", icon: Newspaper },
    ],
  },
];


/*
 * The attribute on <html> is the single source of truth, read as an external
 * store: React never keeps its own copy, so the two cannot disagree.
 */
function subscribeToSidebar(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-sidebar"] });
  return () => observer.disconnect();
}

const isCollapsed = () => document.documentElement.dataset.sidebar === "collapsed";

/* Below md the sidebar is a drawer, and a closed drawer must be out of the tab
   order and the accessibility tree, not just off-screen. */
const PHONE = "(max-width: 767.98px)";
function subscribeToPhone(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isPhone = () => window.matchMedia(PHONE).matches;

export function Sidebar({ gameweeks }: { gameweeks: Deadline[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // The link just clicked, and the page it was clicked from. The highlight
  // moves to it straight away instead of waiting for the new page to arrive,
  // so the menu answers the click; once the page changes, the real path takes
  // over and this is ignored.
  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const collapsed = useSyncExternalStore(subscribeToSidebar, isCollapsed, () => false);
  const phone = useSyncExternalStore(subscribeToPhone, isPhone, () => false);

  const openDrawer = () => setOpen(true);
  const followLink = (href: string) => (event: React.MouseEvent) => {
    setOpen(false);
    // A modified click opens a new tab; this page is not going anywhere.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    setPending({ href, from: pathname });
  };

  // Escape closes the phone drawer, as any overlay should.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function toggleCollapsed() {
    const next = !collapsed;
    document.documentElement.dataset.sidebar = next ? "collapsed" : "open";
    try {
      window.localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "open");
    } catch {
      // Private browsing can refuse storage; the toggle still works for now.
    }
  }

  const matches = (path: string, href: string) =>
    href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  const isActive = (href: string) => matches(pathname, href);
  const shown = pending && pending.from === pathname ? pending.href : pathname;
  const looksActive = (href: string) => matches(shown, href);

  return (
    <>
      <header className="md:hidden sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b border-line bg-ink px-4">
        <Wordmark onClick={() => setOpen(false)} />
        <div className="flex items-center gap-2">
          {gameweeks.length > 0 && <CountdownChip gameweeks={gameweeks} />}
          <button
            type="button"
            onClick={openDrawer}
            aria-label="Open navigation"
            aria-expanded={open}
            aria-controls="site-nav"
            className="-mr-2 p-2 text-dim hover:text-chalk"
          >
            <Menu size={20} aria-hidden />
          </button>
        </div>
      </header>

      {open && (
        <div aria-hidden className="md:hidden fixed inset-0 z-40 bg-ink/70" onClick={() => setOpen(false)} />
      )}

      <aside
        id="site-nav"
        inert={phone && !open}
        className={`fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col border-r border-line bg-ink transition-transform duration-200 md:sticky md:top-0 md:h-dvh md:translate-x-0 md:transition-[width] md:collapsed:w-16 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-2 border-b border-line px-4 md:collapsed:justify-center md:collapsed:px-0">
          <span className="md:collapsed:hidden">
            <Wordmark onClick={followLink("/")} />
          </span>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden md:block p-1.5 text-faint hover:text-chalk"
          >
            <PanelLeftClose size={18} aria-hidden className="md:collapsed:hidden" />
            <PanelLeftOpen size={18} aria-hidden className="hidden md:collapsed:block" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
            className="md:hidden -mr-2 p-2 text-dim hover:text-chalk"
          >
            <X size={20} aria-hidden />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4 md:collapsed:px-2">
          {GROUPS.map((group, index) => (
            <div key={group.title ?? index} className={index > 0 ? "mt-6" : undefined}>
              {group.title && (
                <div className="kicker mb-2 px-2 md:collapsed:sr-only">{group.title}</div>
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(item.href);
                  const lit = looksActive(item.href);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={followLink(item.href)}
                        aria-current={active ? "page" : undefined}
                        title={item.label}
                        className={`flex items-center gap-3 px-2 py-1.5 text-sm font-medium tracking-tight transition-colors md:collapsed:justify-center md:collapsed:py-2 ${
                          lit
                            ? "bg-ink-raised text-lime"
                            : "text-dim hover:bg-ink-raised hover:text-chalk"
                        }`}
                      >
                        <Icon size={17} strokeWidth={1.75} aria-hidden className="shrink-0" />
                        <span className="md:collapsed:sr-only">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {gameweeks.length > 0 && (
          <div className="hidden md:block border-t border-line p-4 md:collapsed:hidden">
            <CountdownChip gameweeks={gameweeks} />
          </div>
        )}
      </aside>
    </>
  );
}

function Wordmark({ onClick }: { onClick?: (event: React.MouseEvent) => void }) {
  return (
    <Link href="/" onClick={onClick} className="group flex items-baseline gap-2">
      <span className="font-display text-xl font-black tracking-[-0.05em] text-chalk group-hover:text-lime transition-colors">
        HIGHTZ
      </span>
      {/* A single lime square instead of a logo. It reads as a scoreboard
          pixel and costs nothing to render. */}
      <span aria-hidden className="size-1.5 bg-lime" />
    </Link>
  );
}
