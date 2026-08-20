# Architecture

## System overview

```
FPL API  →  Ingestion scripts  →  SQLite DB  →  Feature engineering  →  ML model
                                                                           ↓
                                                                predictions.json
                                                                           ↓
                                                                    Next.js UI
```

The whole pipeline runs on a schedule (GitHub Actions), not on request. Nothing
is always-on.

## Data flow

1. **Ingestion:** Python scripts pull JSON from the FPL API and store raw responses
2. **Processing:** pandas transforms raw JSON into clean, typed DataFrames stored in SQLite
3. **Feature engineering:** rolling averages, fixture difficulty ratings, form metrics built from processed data
4. **Model training:** scikit-learn models trained on historical gameweek data to predict next-GW points
5. **Export:** predictions are written to a static JSON file committed to the repo
6. **Frontend:** Next.js reads that JSON at build time and renders player tables,
   squad planner, and fixture ticker

## Key design decisions

### Why static-first instead of an always-on API
FPL data changes roughly once a week — after each gameweek finishes and before
the next deadline. That is a **build-time** cadence, not a request-time one.

Running the pipeline on a schedule and committing the resulting JSON means:
- No server to host, so no cost and no free-tier cold starts (Render's free tier
  sleeps after 15 minutes and takes ~50s to wake — a bad first impression when
  someone opens the live link)
- The site is static, so it is fast and cannot fall over
- The data pipeline and the website are decoupled and independently debuggable

The trade-off is no live queries — and as of the product spec, two planned
features do need them: connecting a personal team by id, and mini-leagues. Both
are per-user and cannot be pre-rendered.

**Revised position:** static-first for everything public, plus **Next.js Route
Handlers on Vercel Hobby** for the two personalised features. Verified on
2026-08-18: the FPL API returns no `Access-Control-Allow-*` headers at all, so a
browser cannot call it directly and a server-side hop is unavoidable.

Route handlers are the right shape for that hop:
- Included free on Vercel Hobby — no second host, no separate deployment
- Serverless, so they cost nothing when idle and start in milliseconds, unlike
  the ~50s cold start of a free always-on container
- Server-side, so CORS does not apply

This replaces the earlier plan to add FastAPI on Render. FastAPI stays a
reasonable option later if the Python model needs to run per-request, but nothing
in the current spec requires it — predictions are precomputed.

The static site keeps working regardless, so a proxy failure degrades two
features rather than taking the site down.

### Why data is committed to the repo rather than stored in a database
GitHub Actions runners are ephemeral, so the SQLite file does not survive a run,
and committing a binary `.db` would bloat git history.

Instead the pipeline commits two kinds of small text files:

- `data/exports/` — derived CSVs the frontend reads at build time. Rebuildable
  from the API at any time, so these are a convenience.
- `data/snapshots/` — price and transfer state, sampled every 3 hours. **This one
  is irreplaceable.** The API exposes only the *current* value of
  `transfers_in_event`; the rate of change that drives price rises cannot be
  recovered after the fact. If the sampling stops, that data is gone.

Together these are under 150KB and diff cleanly as text. A hosted Postgres
(Supabase free tier) only becomes worth the complexity if the volume outgrows
what git should hold — realistically a season or two away.

### Why SQLite first, Postgres later
SQLite needs zero setup — no server, no credentials, just a file. For learning data
pipelines, removing infrastructure friction matters. It is also enough on its own
for a static-first build, since the database never has to serve web traffic.

Postgres (Supabase free tier) becomes worthwhile only if a hosted API is added.

### Why scikit-learn before LightGBM
sklearn teaches the ML workflow (fit/predict/evaluate, cross-validation, pipelines) with a consistent API. Once the workflow is solid, swapping in LightGBM is a one-line change to the estimator — the surrounding code stays the same.

### Why FastAPI over Flask/Django
FastAPI is Python-native, async-ready, auto-generates OpenAPI docs, and has excellent type validation with Pydantic. It pairs naturally with a data science backend because your Pydantic models can mirror your pandas DataFrame schemas.

### Why Next.js for the frontend
Server-side rendering for SEO (if you ever want to share predictions publicly), built-in API routes as a fallback, and the React ecosystem is the most resume-relevant frontend skill. TypeScript adds type safety that matters when you're passing prediction data through multiple layers.

### Where historical training data comes from
The FPL API only exposes the **current** season. `/element-summary/{id}/` gives a
player's gameweek-by-gameweek history for this season and nothing before it. A
model trained on one season of ~380 matches will be thin.

**Decided (Phase 3): import past seasons.** The plan had been to prove the
pipeline on the current season and import history later, when more data became
the blocker. It became the blocker immediately: the season had not started, so
there were zero training rows and no model could be evaluated at all.

`src/ingestion/archive.py` imports per-gameweek history for 2022-23 to 2025-26
from an MIT-licensed community archive of the same endpoints
(https://github.com/vaastav/Fantasy-Premier-League) — about 110,000
player-gameweeks. Three decisions worth recording:

- **Its own table.** `player_gameweek_history` is separate from
  `player_gameweeks`. The rows are second-hand and should be able to say so, and
  FPL reassigns element ids every summer, so the archive's `element` cannot be
  joined to `players(id)` the way the live table can.
- **2022-23 is the cut-off.** Earlier files exist, but the EDA found expected
  goals are exactly zero before 2022-23. Rows whose most valuable features are
  all null are worse than no rows.
- **Completed seasons only.** The season in progress comes from the API. Loading
  it from both sources would give every current gameweek two versions of the
  truth.

The alternative — accumulating snapshots week by week — still happens, and stays
the long-run plan for data the archive does not carry.

### Train/test split strategy
FPL data is sequential — you can't randomly split because future gameweeks would leak into training. We use a **walk-forward** split: train on GW 1-N, test on GW N+1, then slide the window forward. This mirrors how the model would actually be used (predicting the next gameweek from past data).
