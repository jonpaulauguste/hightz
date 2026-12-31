# Product spec

What the tool does, what data each feature needs, and what infrastructure each
one forces. Written after reviewing a reference product (xfpl.co.uk) and
verifying every endpoint below against the live FPL API on 2026-08-18.

## The organising question: what needs a server?

Most of this product is a **research tool over public data that changes weekly**.
That part can be fully static — built ahead of time, served from a CDN, free
forever, and impossible to take down.

Two features break that: connecting a personal team, and mini-leagues. Both need
data specific to one user, fetched live.

The FPL API returns **no `Access-Control-Allow-*` headers** (verified), so a
browser cannot call it directly no matter what. Personalised features need a
server-side proxy.

**Resolution:** Next.js Route Handlers on Vercel Hobby. They are serverless
functions included free, they run server-side so CORS does not apply, and they
spin up in milliseconds rather than the ~50s cold start of a free always-on
container. No separate backend, no second host, still £0.

This supersedes the earlier "no server at all" stance in
[architecture.md](architecture.md) — the personalisation requirement is new, and
serverless functions satisfy it without giving up the static-first benefits.

## Feature map

Status as of the current build: ✅ built, ◻ not started.

| # | Feature | Data source | Rendering | Server? | Built |
|---|---|---|---|---|---|
| 1 | Deadline countdown | `gameweeks` export | Static + client clock | No | ✅ |
| 2 | Fixtures & fixture ticker | `fixtures` export | Static | No | ✅ |
| 3 | Player database | `players`, `player_gameweeks` exports | Static | No | ✅ |
| 4 | Team pages | `teams`, `fixtures` exports | Static | No | ✅ |
| 5 | Price watch | `data/snapshots/` diffs | Static, rebuilt every 3h | No | ✅ |
| 6 | Blog / news | Markdown in repo | Static | No | ◻ |
| 7 | Predicted points (the Scout) | `scout` export | Static | No | ✅ |
| 8 | **Connect your team** | `/entry/{id}/` | Client-side fetch | **Yes — proxy** | ✅ |
| 9 | **Mini leagues** | `/leagues-classic/{id}/standings/` | Client-side fetch | **Yes — proxy** | ◻ partial |
| 10 | Luck: over- and under-performers | `luck` export | Static | No | ✅ |

---

## 1. Deadline countdown

Persistent in the sidebar. Reads `deadline_time` from the next gameweek where
`is_next` is true.

Build it as a client component with the deadline passed in as a prop — the
countdown ticks in the browser, the deadline itself comes from the static build.
Never compute "which gameweek is next" in the browser from `Date.now()`; take
the API's `is_next` flag, because FPL moves deadlines for postponements.

## 2. Fixtures and fixture ticker

Two views of the same `fixtures` export:

- **Matches** — chronological list, grouped by gameweek, with scores once played.
- **Ticker** — a grid of team rows × gameweek columns, each cell coloured by
  `team_h_difficulty` / `team_a_difficulty` (1 = easiest, 5 = hardest).

The ticker is the more valuable of the two and the harder to get right. Notes:

- A team with **no fixture** in a gameweek (blank) and a team with **two**
  (double) both need explicit cell states. This is where naive implementations
  break — do not assume one fixture per team per gameweek.
- FPL's own difficulty rating is crude. A better version derives difficulty from
  `teams.strength_attack_*` / `strength_defence_*`, which we already store. Worth
  offering both and letting the user toggle.

## 3. Player database

The research centrepiece. Sortable, filterable table or card grid over every
player, with:

- Identity: name, team, position, price, ownership, status/news
- Output: points, goals, assists, minutes, per-90 rates
- Underlying: xG, xA, xGI, defensive contribution
- Forward-looking: predicted points over the next N gameweeks, next fixtures
  with difficulty colouring

Sub-views worth building:

- **Outlook** — ranked by predicted points over the next 5 gameweeks
- **Differentials** — high predicted points, low ownership (say under 10%)
- **Shortlist** — user-starred players, persisted in `localStorage` so it needs
  no accounts and no database

## 4. Team pages

One page per club: squad list, top performers by goals/xG/assists/points, the
club's upcoming fixtures with difficulty, and season-to-date form.

## 5. Price watch

**This is the feature with a real data dependency, and it is the reason the
3-hourly GitHub Action exists.**

**Since 2026-12-31 the page shows FPL's own figures.** The game now publishes
each player's progress towards a change, where it expects him to be at the next
one, a call from "very likely to drop" to "very likely to rise", price locks and
the time of the next change, all in `bootstrap-static`, plus every past change at
`stats/price-changes/`. `/price` reads them live through `/api/prices` and falls
back to the last snapshot (`official` in `price_watch.json`). With a team
connected it adds what the manager paid and would get, worked out from the
public transfer history (`/api/entry/{id}/purchases`). `/price/changes` lists
past changes and `/price/transfers` keeps the 24-hour movers.

The rest of this section is the reasoning from before FPL published any of that.

FPL changes prices once daily, at midnight UK time. A change is driven by net
transfers in/out relative to a player's ownership. The API only exposes the
*current* value of `transfers_in_event`, never its history — so the rate of
change is unrecoverable unless you sample it over time. That is exactly what
`data/snapshots/` accumulates.

Deriving the signal:
1. Diff consecutive snapshots to get net transfers per interval.
2. Normalise by ownership — 50k net transfers means far more for a 2%-owned
   player than a 40%-owned one.
3. Rank risers and fallers.

**Be honest in the UI.** This is a *signal*, not a prediction, until there is
enough history to fit and validate a threshold model. The reference product
words it well: "a signal for who's at risk of a £0.1m price change tonight, not
a guaranteed prediction." Copy that discipline — an overconfident price
predictor is the fastest way to lose a user's trust.

Note this feature produces nothing useful until several days of snapshots exist.
Expect it to be empty at first, and say so in the empty state rather than
showing a blank panel.

## 6. Blog / news

Markdown files in the repo, rendered at build time. No CMS, no database, no cost.

Two distinct things, worth keeping separate:
- **Editorial** — your own analysis posts.
- **Player news** — injuries and suspensions, which already arrive in the
  `players.news` and `news_added` fields on every pull. This should be an
  automatic feed, not something written by hand.

## 7. Predicted points

Output of the model (Phases 3–4), exported as a static table. Until a model
exists, the honest move is to not show a prediction column at all rather than
fill it with a placeholder.

## 8. Connect your team — needs a proxy

Verified endpoints:

| Endpoint | Status | Returns |
|---|---|---|
| `/entry/{team_id}/` | 200 | Manager name, overall points/rank, **their leagues** |
| `/entry/{team_id}/history/` | 200 | `current` (per-GW), `past` (per-season), `chips` |
| `/entry/{team_id}/event/{gw}/picks/` | 404 pre-season | Squad, captain, bench for a finished GW |
| `/my-team/{team_id}/` | **403** | Requires FPL login — not usable |

Two constraints that shape the feature:

- **`/my-team/` is authenticated and off limits.** You cannot see a user's
  *pending, unsaved* squad or their free-transfer count without their FPL
  credentials. Do not build a feature that assumes you can, and never ask users
  for their FPL password.
- **Picks only exist once a gameweek has started.** Before GW1 there is nothing
  to show, so "Connect your team" needs a genuine pre-season state.

What you *can* build from a team ID alone: manager name, overall rank and points,
gameweek-by-gameweek history, chip usage, past seasons, their league list, and —
once a GW kicks off — their actual squad, captain and bench.

Store the team ID in `localStorage`. It is not a secret, but it is personal, so
keep it client-side rather than in a database you would then have to secure.

## 9. Mini leagues — needs a proxy

`/leagues-classic/{league_id}/standings/` returns `league`, `standings` and
`new_entries`. The league IDs come free from `/entry/{team_id}/` — so once a user
connects their team, their mini-leagues are discoverable with no extra input.

Standings are paginated for large leagues; handle `has_next` rather than assuming
one page.

Beyond a standings table, the genuinely useful version answers "how am I doing
against my rivals": rank movement, who captained what, and where points were
gained or lost. That needs each rival's picks, which is one request per manager —
respect the rate limit and cache aggressively.

---

## Proxy design notes

Whatever the route handlers end up looking like, three rules:

1. **Validate the input.** `team_id` and `league_id` must be parsed as positive
   integers before being interpolated into a URL. Anything else is a
   server-side request forgery waiting to happen.
2. **Cache.** The FPL API sends `max-age=300`; respect roughly that on your own
   responses. It protects both you and them.
3. **Rate limit per IP.** Your proxy inherits your reputation with the FPL API.
   One abusive visitor should not be able to make requests in your name without
   limit.

## Legal and ethical footing

The reference product carries this, and it is the right call: **not affiliated
with, endorsed by, or connected to the Premier League or the official Fantasy
Premier League game.** Informational purposes only, not betting or financial
advice. Put it in the footer before the site is public, not after.

Club badges and player photos are FPL/Premier League assets. Fine for a private
learning project; get comfortable with the licensing position before making the
site public.

## Suggested build order

Each step ships something usable on its own.

| Order | Feature | Why here |
|---|---|---|
| 1 | Deadline + fixtures + ticker | Pure static, data already exported, immediately useful |
| 2 | Player database + team pages | The research core; biggest value per unit of work |
| 3 | Price watch | Needs a week of snapshots first — the Action is already collecting |
| 4 | Connect team (read-only) | First serverless route; unlocks personalisation |
| 5 | Mini leagues | Builds directly on the team-ID proxy |
| 6 | Predicted points | Gated on Phases 3–4; the column stays hidden until the model earns it |
| 7 | Blog | Nice to have; zero infrastructure |
