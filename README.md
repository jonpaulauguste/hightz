# FPL Predictor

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
| Machine learning | scikit-learn, LightGBM | Free (open source) |
| Scheduled data refresh | GitHub Actions | Free on public repos |
| Frontend | Next.js, TypeScript | Free (open source) |
| Hosting | Vercel Hobby | Free |
| Database (if hosted) | Supabase Postgres | Free tier |
| API (optional) | FastAPI on Render | Free tier |

Railway is deliberately **not** used — it no longer has a free tier.

## Data source

All data comes from the [official FPL API](https://fantasy.premierleague.com/api/bootstrap-static/) — no API key required.

## Project status

Currently in active development. See [docs/roadmap.md](docs/roadmap.md) for the full build plan.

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

### Data refresh commands

```bash
python -m src.ingestion.pull_data              # snapshot: players, teams, fixtures, gameweeks
python -m src.ingestion.pull_data --full       # snapshot + per-gameweek history for every player
python -m src.ingestion.pull_data --full --limit 20   # same, but only 20 players (quick test)
```

### Analysis and export

```bash
python scripts/run_eda.py            # Phase 2 analysis, charts to outputs/eda/
python scripts/export_data.py snapshot   # price/transfer state (committed)
python scripts/export_data.py full       # snapshot + frontend exports
```

### Automation

Three GitHub Actions workflows run this without intervention:

| Workflow | Schedule | Purpose |
|---|---|---|
| `ci.yml` | every push/PR | ruff + pytest |
| `refresh-snapshot.yml` | every 3 hours | price/transfer sampling for Price Watch |
| `refresh-full.yml` | Tuesdays 03:00 UTC | full per-player history refresh |

Budget: roughly 400 min/month of the 2,000 free minutes a private repo gets.

The `--full` pull makes one request per player and is rate limited to 1 req/sec,
so it takes roughly 10 minutes for a full season. Results are stored in
`data/fpl.db` and raw responses are archived in `data/raw/`.

## Docs

- [Architecture](docs/architecture.md) — system design and decision rationale
- [Data dictionary](docs/data-dictionary.md) — every field from the FPL API explained
- [Model log](docs/model-log.md) — ML experiment history and learnings
- [Roadmap](docs/roadmap.md) — phased build plan
