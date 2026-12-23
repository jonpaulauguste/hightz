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
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { SIDEBAR_KEY } from "@/lib/sidebar-key";

import { CountdownChip, type Deadline } from "./countdown";

/**
 * The site's navigation: a sidebar on desktop; on a phone, a bar along the
 * bottom with the pages used before a deadline, and a drawer with the rest.
 *
 * On a desktop it is open by default. The button at its top collapses it to an
 * icon rail that opens over the page on hover, like the Claude app's.
 * The pinned/rail state lives on <html> as `data-sidebar`, set before first
 * paint by the script in app/layout.tsx and read by the `collapsed:` and
 * `railed:` variants in globals.css, so the rail never springs open and snaps
 * shut on each visit, and no React state has to agree with it.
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
    title: "Planning",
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

/** The phone's bottom bar: what a manager opens in the last hour, then Menu. */
const TAB_HREFS = ["/", "/team", "/scout", "/planner"];
const TABS = TAB_HREFS.map((href) => GROUPS.flatMap((g) => g.items).find((item) => item.href === href)!);

/* Hover timing. Opening waits just long enough that a pointer sweeping
   across the rail on its way elsewhere doesn't flash it open; closing waits a
   little longer, so a wobble past the edge doesn't snap it shut. */
const PEEK_OPEN_MS = 40;
const PEEK_CLOSE_MS = 150;

/** One cell of the phone's bottom bar. */
const TAB = "flex flex-col items-center justify-center gap-1 text-2xs font-medium transition-colors";

const moved = (event: React.PointerEvent) => event.movementX !== 0 || event.movementY !== 0;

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

  // Desktop rail: hovering it opens the full sidebar over the page ("peek"),
  // leaving closes it. Short delays on both sides, so a pointer passing on its
  // way somewhere else doesn't flash it open, and a wobble past the edge
  // doesn't snap it shut. Mouse only: a tap on a tablet is a click on the
  // icon, not a hover. Keyboard focus opens it too, so tabbing through the
  // rail shows the labels; Escape closes it.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hovering = useRef(false);
  // `peek` is recorded whatever the sidebar's state, and only acted on when it
  // is a rail. The handlers must not check that themselves: while the page
  // loads, React replays an early hover or focus before `collapsed` has its
  // real value, and a check there ignored the pointer until it left and came
  // back.
  const canPeek = collapsed && !phone;
  const peeking = peek && canPeek;
  const schedulePeek = (next: boolean, delay: number) => {
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(next), delay);
  };
  useEffect(() => () => clearTimeout(peekTimer.current), []);

  const menuButton = useRef<HTMLButtonElement>(null);
  // Closing makes the drawer inert, which would drop keyboard focus on the
  // floor; hand it back to the button that opened it.
  const closeDrawer = () => {
    setOpen(false);
    menuButton.current?.focus();
  };
  const followLink = (href: string) => (event: React.MouseEvent) => {
    setOpen(false);
    // A modified click opens a new tab; this page is not going anywhere.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    setPending({ href, from: pathname });
  };

  // Escape closes the phone drawer, as any overlay should.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function toggleCollapsed() {
    const next = !collapsed;
    clearTimeout(peekTimer.current);
    setPeek(false);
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
        {gameweeks.length > 0 && <CountdownChip gameweeks={gameweeks} />}
      </header>

      <nav
        aria-label="Quick links"
        className="md:hidden fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t border-line bg-ink"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={followLink(item.href)}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`${TAB} ${looksActive(item.href) ? "text-lime" : "text-dim"}`}
            >
              <Icon size={20} strokeWidth={1.75} aria-hidden />
              {item.label}
            </Link>
          );
        })}
        <button
          ref={menuButton}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="site-nav"
          className={`${TAB} ${TABS.some((item) => looksActive(item.href)) ? "text-dim" : "text-lime"}`}
        >
          <Menu size={20} strokeWidth={1.75} aria-hidden />
          Menu
        </button>
      </nav>

      {open && (
        <div aria-hidden className="md:hidden fixed inset-0 z-40 bg-ink/70" onClick={() => setOpen(false)} />
      )}

      <aside
        id="site-nav"
        inert={phone && !open}
        data-peek={peeking || undefined}
        // Only a pointer that actually moved counts. The browser sends a
        // motionless "move" when a page loads under a resting pointer; acting
        // on it opened the rail over whatever was clicked next. Ignoring it
        // is what lets the open delay be this short.
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse" || !moved(event)) return;
          hovering.current = true;
          schedulePeek(true, PEEK_OPEN_MS);
        }}
        // A pointer already resting on the rail when the page loads never
        // "enters" it, so the first real movement inside counts as the entry.
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse" || hovering.current || !moved(event)) return;
          hovering.current = true;
          schedulePeek(true, PEEK_OPEN_MS);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "mouse") return;
          hovering.current = false;
          schedulePeek(false, PEEK_CLOSE_MS);
        }}
        onFocus={() => {
          clearTimeout(peekTimer.current);
          setPeek(true);
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          if (!hovering.current) schedulePeek(false, 0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && peeking) {
            setPeek(false);
            (document.activeElement as HTMLElement | null)?.blur();
          }
        }}
        className={`fixed inset-y-0 right-0 z-50 flex w-64 shrink-0 flex-col overflow-hidden whitespace-nowrap border-l border-line bg-ink transition-[translate,box-shadow] duration-100 ease-out md:left-0 md:right-auto md:h-dvh md:w-52 md:border-l-0 md:border-r md:translate-x-0 md:transition-[width,box-shadow] md:duration-100 md:collapsed:w-[57px] md:data-[peek]:shadow-[12px_0_32px_-8px_rgb(0_0_0/0.7)] ${
          open ? "translate-x-0 shadow-[-12px_0_32px_-8px_rgb(0_0_0/0.7)]" : "translate-x-full"
        }`}
      >
        {/* The pin button sits at the top left in every state, centred over
            the rail's icons, so it is where the pointer already is when the
            sidebar opens under it; the wordmark appears beside it. */}
        <div className="flex h-14 items-center gap-2.5 border-b border-line px-4 md:pl-[13px] md:pr-3">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Keep sidebar open" : "Collapse sidebar"}
            aria-pressed={!collapsed}
            title={collapsed ? "Keep sidebar open" : "Collapse sidebar to icons"}
            className="hidden md:block shrink-0 p-1.5 text-faint hover:text-chalk"
          >
            <PanelLeftClose size={18} aria-hidden className="md:railed:hidden" />
            <PanelLeftOpen size={18} aria-hidden className="hidden md:railed:block" />
          </button>
          <span className="md:collapsed:hidden">
            <Wordmark onClick={followLink("/")} />
          </span>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close navigation"
            className="md:hidden ml-auto -mr-2 grid size-11 place-items-center text-dim hover:text-chalk"
          >
            <X size={20} aria-hidden />
          </button>
        </div>

        {/* Rail and open sidebar share one layout: same padding, group titles
            keep their height (invisible in the rail), and the rail is exactly
            wide enough to centre the icons. So opening it only reveals the
            labels; no icon moves. */}
        <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4">
          {GROUPS.map((group, index) => (
            <div key={group.title ?? index} className={index > 0 ? "mt-4 md:mt-6" : undefined}>
              {group.title && (
                <div className="kicker mb-2 px-2 md:collapsed:invisible">{group.title}</div>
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
                        className={`flex min-h-8 items-center gap-3 pointer-coarse:min-h-11 rounded-md px-2 py-1.5 text-sm font-medium tracking-tight transition-colors ${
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

      {/* Holds the sidebar's place in the layout: the rail's width when it is
          a rail, even while it peeks open over the page, so the content never
          reflows on hover. Only pinning it open changes this width. */}
      <div aria-hidden className="hidden md:block w-52 shrink-0 transition-[width] duration-100 ease-out md:railed:w-[57px]" />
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
