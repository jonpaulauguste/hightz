# Hightz

A machine learning-powered Fantasy Premier League prediction app that forecasts player performance, suggests optimal transfers, and helps plan squads across upcoming gameweeks.

## What it does

- **Predicts player points** for upcoming gameweeks using historical performance data, fixture difficulty, and underlying stats (xG, xA)
- **Suggests transfers** based on predicted performance, budget constraints, and fixture swings
- **Plans ahead** with a fixture difficulty ticker showing which teams have favourable or tough runs
- **Optimises squads** within FPL's budget and positional constraints

## Tech stack

Everything here runs on a free tier or is open source. No paid services.

| Layer | Technology | Cost |
|---|---|---|
| Data pipeline | Python, pandas, SQLite | Free (open source) |
| Machine learning | scikit-learn (gradient-boosted trees) | Free (open source) |
| Scheduled data refresh | GitHub Actions | Free on public repos |
| Frontend | Next.js, TypeScript | Free (open source) |
| Hosting | Vercel Hobby | Free |
| Database (if hosted) | Supabase Postgres | Free tier |
| API (optional) | FastAPI on Render | Free tier |

Railway is deliberately **not** used — it no longer has a free tier.

## Data source

All data comes from the [official FPL API](https://fantasy.premierleague.com/api/bootstrap-static/) — no API key required.

## Project status

Live at **https://hightz-rgde-xi.vercel.app**, refreshed automatically through
the season. In active development; see [docs/roadmap.md](docs/roadmap.md) for
the build plan and [docs/model-log.md](docs/model-log.md) for how the models are
doing.

## Getting started

```bash
# Clone the repo
git clone <repo-url>
cd fpl-predictor

# Set up Python environment
python -m venv .venv
source .venv/bin/activate  # or .venv\Scripts\activate on Windows
pip install -r requirements.txt

# Pull FPL data into SQLite
python -m src.ingestion.pull_data --full

# Run the tests
pytest

# Start the frontend
cd frontend && npm install && npm run dev
```

The frontend reads `data/exports/*.json`. `npm run dev` and `npm run build` both
sync those into `frontend/data/` first, so the pipeline must have run at least once.

### Data refresh commands

```bash
python -m src.ingestion.pull_data              # snapshot: players, teams, fixtures, gameweeks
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
python -m scripts.import_history        # past-season history to train on (once)
python -m scripts.export_priors         # freeze last season for the pipeline (once a season)
python -m scripts.evaluate_model --history   # points baselines a model must beat
python -m scripts.train_minutes              # minutes model, walk-forward
python -m scripts.scout backtest             # does the scout pick better players?
python -m scripts.scout export               # write scout.json for the frontend
```

The FPL API only serves per-gameweek history for the season in progress, so
`import_history` pulls four completed seasons (~110,000 player-gameweeks) from
an MIT-licensed community archive into their own table. Downloads are cached
under `data/raw/archive/` and never committed. See
[docs/model-log.md](docs/model-log.md) for results.

### Automation

Three GitHub Actions workflows run this without intervention:

| Workflow | Schedule | Purpose |
|---|---|---|
| `ci.yml` | every push/PR | ruff + pytest + frontend build and tests |
| `refresh-snapshot.yml` | every 3 hours | price/transfer sampling for Price Watch |
| `refresh-exports.yml` | daily 04:30 UTC | rebuild the JSON the frontend is built from |
| `refresh-full.yml` | Tuesdays 03:00 UTC | full per-player history refresh |

Pages that need to be right *now* rather than this morning — live mini-league
tables, your running gameweek score, the leaderboards, the scoreline on the
front page — top themselves up from `/api/now` and `/api/live/{gw}` in the
browser. The exports are the baseline, not the whole story.

Budget: roughly 400 min/month of the 2,000 free minutes a private repo gets.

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
| `/ownership`, `/ownership/template` | Static | Effective ownership by rank band, the top 10k template |
| `/fixtures`, `/lineups/[id]`, `/teams/[short]` | Static | Ticker, predicted elevens, club pages |
| `/price`, `/news` | Static | Ownership pressure, injury and status feed |
| `/track-record` | Static | Every gameweek's picks against what they scored; picks frozen before each deadline |
| `/api/entry/…`, `/api/league/[id]/live/[gw]`, `/api/live/[gw]`, `/api/now`, `/api/picks/…` | Serverless | Proxies for per-user and live FPL data |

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
simply is not there. What remains is six read-only proxy routes and whatever a
reader can put in their own browser storage, both of which are validated and
rate limited. Sharing a link never shares your team.

There are no accounts. Your FPL team ID is kept in your own browser, and
nothing about you is stored anywhere else.

See [docs/security.md](docs/security.md) for the threat model.

## Docs

- [Architecture](docs/architecture.md) — system design and decision rationale
- [Data dictionary](docs/data-dictionary.md) — every field from the FPL API explained
- [Model log](docs/model-log.md) — ML experiment history and learnings
- [Roadmap](docs/roadmap.md) — phased build plan
