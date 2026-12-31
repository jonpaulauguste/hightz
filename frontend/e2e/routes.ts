/**
 * Every page the smoke and accessibility tests visit.
 *
 * SIDEBAR must match the links in the sidebar exactly: smoke.spec.ts checks
 * it, so a new page cannot ship without being tested. Dynamic routes
 * (/players/[id], /lineups/[id]) are sampled from the page at runtime, since
 * their ids change every season.
 */
export const SIDEBAR = [
  "/",
  "/team",
  "/scout",
  "/captain",
  "/planner",
  "/rotations",
  "/players",
  "/luck",
  "/compare",
  "/ownership",
  "/fixtures",
  "/lineups",
  "/teams",
  "/price",
  "/news",
];

export const VIEWS = ["/players/leaders", "/compare/scatter", "/ownership/template", "/ownership/differentials", "/price/changes", "/price/transfers"];

export const STATIC_DETAIL = ["/teams/ars"];

export const ROUTES = [...SIDEBAR, ...VIEWS, ...STATIC_DETAIL];

export const REDIRECTS: Array<[string, string]> = [
  ["/squad", "/team"],
  ["/leagues", "/team"],
  ["/leaders", "/players/leaders"],
  ["/explore", "/compare/scatter"],
  ["/template", "/ownership/template"],
];
