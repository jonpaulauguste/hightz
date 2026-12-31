# Hightz

Projections and planning for Fantasy Premier League: who will play, what they
are likely to score, and which moves gain rank on the managers above you.

**Live at https://hightz-rgde-xi.vercel.app** · [How it was built](docs/write-up.md) · [Model log](docs/model-log.md)

## What it does

- **Scout:** expected points for every player over the coming gameweeks, built
  from the scoring rules, expected goals and a trained model of who will play
  an hour.
- **Captain:** the best armband options, with simulated haul and blank chances.
- **Planner:** transfers, chips, bank and hits across fifteen gameweeks. One
  button picks the best eleven, captain, vice-captain and bench order.
- **My team:** connect an FPL team ID for live points and mini-leagues, plus
  suggested transfers: one, two or three moves within your budget, and whether
  to roll the transfer instead.
- **Differentials:** good picks the managers in the rank band above you mostly
  don't own. Set how much ownership you'll accept, and compare replacements
  with the player you're selling.
- **Ownership:** effective ownership by rank band, sampled every gameweek.
- **Price watch:** tonight's likely rises and falls, with how often calls like
  them have been right.
- **Also:** predicted lineups and match odds, a fixture ticker and rotation
  pairs, finishing luck, player comparison, injury news.

## Tech stack

Everything here runs on a free tier or is open source. No paid services.

| Layer | Technology | Cost |
|---|---|---|
| Data pipeline | Python, pandas, SQLite | Free (open source) |
| Machine learning | scikit-learn (gradient-boosted trees) | Free (open source) |
| Scheduled data refresh | GitHub Actions | Free on public repos |
| Frontend | Next.js, TypeScript | Free (open source) |
| Hosting | Vercel Hobby | Free |

There is no API server and no hosted database: predictions ship as JSON
committed to this repo. [Architecture](docs/architecture.md) explains why.

## Data source

All data comes from the [official FPL API](https://fantasy.premierleague.com/api/bootstrap-static/) — no API key required.
Past seasons come from an MIT-licensed [community archive](https://github.com/vaastav/Fantasy-Premier-League).

## Project status

Live and refreshed automatically through the season. See the
[roadmap](docs/roadmap.md) for what has been built and what is left.

## Getting started

The exports the site is built from are committed, so the frontend runs from a
fresh clone (Node 22):

```bash
git clone https://github.com/jonpaulauguste/hightz.git
cd hightz/frontend
npm ci
npm run dev
```

The pipeline needs Python 3.12. From the repo root:

```bash
python -m venv .venv
source .venv/bin/activate  # or .venv\Scripts\activate on Windows
pip install -r requirements.txt
pytest

python -m src.ingestion.pull_data --no-archive   # players, teams, fixtures
python -m src.ingestion.pull_data --gameweeks    # every finished gameweek
python -m scripts.import_history                 # past seasons, for training
```

`npm run dev` and `npm run build` copy `data/exports/` into `frontend/data/`
first, so re-exported data shows up on the next start.

### Data refresh commands

```bash
python -m src.ingestion.pull_data              # snapshot: players, teams, fixtures, gameweeks
python -m src.ingestion.pull_data --gameweeks  # finished gameweeks, one request each
python -m src.ingestion.pull_data --full       # snapshot + per-gameweek history for every player
python -m src.ingestion.pull_data --full --limit 20   # same, but only 20 players (quick test)
```

### Analysis and export

```bash
python scripts/run_eda.py            # Phase 2 analysis, charts to outputs/eda/
python -m scripts.export_data snapshot   # price/transfer state (committed)
python -m scripts.export_data full       # snapshot + frontend exports
```

### Modelling

```bash
# Rebuild what the site shows
python -m scripts.scout export          # projections
python -m scripts.captain export        # armband options
python -m scripts.lineups export        # predicted elevens and match odds
python -m scripts.luck export           # finishing luck
python -m scripts.eo run                # ownership by rank band (over an hour)
python -m scripts.track_record freeze   # save this week's picks until the deadline
python -m scripts.track_record export   # score past picks

# Test the models (these need the archive)
python -m scripts.evaluate_model --history   # points baselines a model must beat
python -m scripts.train_minutes              # minutes model, walk-forward
python -m scripts.scout backtest             # does the Scout pick better players?
python -m scripts.scout live                 # the same, replayed over this season
python -m scripts.minutes_experiment11       # context features and tuning

# Once a season
python -m scripts.export_priors         # freeze last season for the pipeline
```

The FPL API only serves per-gameweek history for the season in progress, so
`import_history` pulls four completed seasons (~110,000 player-gameweeks) from
an MIT-licensed community archive into their own table. Downloads are cached
under `data/raw/archive/` and never committed. See
[docs/model-log.md](docs/model-log.md) for results.

### Automation

Five GitHub Actions workflows run this without intervention:

| Workflow | Schedule | Purpose |
|---|---|---|
| `ci.yml` | every push/PR | lint, unit tests, dependency audits, build, page-size budget, browser tests |
| `refresh-snapshot.yml` | every 3 hours | price/transfer sampling for Price Watch |
| `refresh-exports.yml` | daily 04:30 UTC, and once FPL moves on after a deadline | rebuild the JSON the frontend is built from; freeze this week's picks in `data/predictions/` and score past ones |
| `refresh-full.yml` | Tuesdays 03:00 UTC | full per-player history refresh |
| `refresh-eo.yml` | every 6 hours | sample managers' picks by rank band, once per gameweek after its deadline (about 70 minutes when there is a new one) |

Pages that need to be right *now* rather than this morning — live mini-league
tables, your running gameweek score, the leaderboards, the scoreline on the
front page — top themselves up from `/api/now` and `/api/live/{gw}` in the
browser. The exports are the baseline, not the whole story.

Actions minutes are free on a public repo. By each workflow's own estimate the
refreshes use roughly 800 a month, so they would also fit the 2,000 a private
repo gets.

The `--full` pull makes one request per player and is rate limited to 1 req/sec,
so it takes roughly 10 minutes for a full season. Results are stored in
`data/fpl.db` and raw responses are archived in `data/raw/`.

## Frontend

Next.js App Router, TypeScript, Tailwind v4. Design concept: **"Floodlit"** — a
dark, typographic, data-dense layout modelled on a classified results page and a
stadium scoreboard rather than a dashboard. No gradients, no cards, no
illustration; structure comes from hairline rules and alignment, and colour only
appears where it encodes something.

| Route | Rendering | Notes |
|---|---|---|
| `/` | Static | Deadline countdown, then a brief: captain, top buys, injury flags, your team live |
| `/team` | Static shell | Connect an FPL team ID (localStorage only): your gameweek and mini-leagues, live |
| `/scout`, `/captain`, `/planner`, `/rotations` | Static | Projections, captaincy, a fifteen-week planner, fixture rotations |
| `/players`, `/players/leaders`, `/players/[id]` | Static / on demand | Sortable table, top-five boards, player pages |
| `/luck`, `/compare`, `/compare/scatter` | Static | Finishing luck, radar comparison, two-metric scatter |
| `/ownership`, `/ownership/template`, `/ownership/differentials` | Static | Effective ownership by rank band, the top 10k template, differentials |
| `/fixtures`, `/lineups`, `/lineups/[id]`, `/teams`, `/teams/[short]` | Static | Ticker, predicted elevens, club pages |
| `/price`, `/price/changes` | Static, live figures | FPL's price-change progress and countdown, and past changes |
| `/price/transfers`, `/news` | Static | Ownership pressure, injury and status feed |
| `/api/entry/…`, `/api/league/[id]/live/[gw]`, `/api/h2h/[id]/live/[gw]`, `/api/live/[gw]`, `/api/now`, `/api/picks/…`, `/api/prices` | Serverless | Proxies for per-user and live FPL data |

The site can be installed to a phone's home screen. There is no service worker,
because a cached page would be a stale one.

The API routes exist because the FPL API sends no CORS headers, so a browser
cannot call it directly. They validate ids strictly, cache (5 minutes, or 20 seconds for live data), and
rate limit per IP.

## Testing

| What | Command (in `frontend/`) | Covers |
|---|---|---|
| Unit tests | `npm test` | Scoring, bonus, projections, planner rules, blending, proxy hardening |
| Browser smoke + accessibility | `npm run build && npm run e2e` | Every page renders without errors, redirects land, drawer and tabs work, no WCAG 2.1 AA violations (axe). Offline: `/api` is mocked. |
| Page-size budget | `npm run check:size` (after a build) | No page's HTML over 500KB |
| Python | `ruff check src tests scripts && pytest` (repo root) | Ingestion, features, models |

All of it runs in CI on every push. Locally, if Playwright's own browser isn't downloaded, point it at an installed Chromium with `PW_CHROMIUM_PATH`.

## Security

No accounts, no database, no cookies, no API keys — most of the attack surface
simply is not there. What remains is seven read-only proxy routes and whatever a
reader can put in their own browser storage, both of which are validated and
rate limited. Sharing a link never shares your team.

There are no accounts. Your FPL team ID is kept in your own browser, and
nothing about you is stored anywhere else.

See [docs/security.md](docs/security.md) for the threat model.

## Docs

- [Write-up](docs/write-up.md): the project in one read
- [Architecture](docs/architecture.md): system design and decision rationale
- [Model log](docs/model-log.md): every experiment, including what didn't work
- [Data dictionary](docs/data-dictionary.md): every field from the FPL API explained
- [EDA findings](docs/eda-findings.md): what the data showed before any modelling
- [Product spec](docs/product-spec.md): features and what data each one needs
- [Security](docs/security.md): threat model
- [Site copy](docs/copy.md): every word on the site, generated from `frontend/content/copy.ts`
- [Roadmap](docs/roadmap.md): phased build plan
