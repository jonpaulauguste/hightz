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

The trade-off is no live queries. Two things would eventually need a server:
1. **Personalised advice** ("enter your FPL team id") — the FPL API sends no CORS
   headers, so the browser cannot fetch a user's team directly. This needs a
   server-side proxy.
2. **Interactive optimisation** over a large search space, if it turns out to be
   too slow to run in the browser.

Neither is needed before Phase 6. When one is, add a FastAPI service on Render's
free tier — the static site keeps working regardless, so a sleeping API degrades
one feature rather than taking the whole site down.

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

This is an open decision for Phase 3. Options:
- **Accumulate:** keep running the pipeline and archiving snapshots, building
  history over time. Free and self-contained, but slow to pay off.
- **Import past seasons** from a public archive of FPL data (several exist on
  GitHub as CSVs going back to 2016/17). Much more training data immediately, at
  the cost of a second data source to validate and keep aligned with the API
  schema, which has changed between seasons.

Recommendation: build and evaluate on the current season first so the pipeline is
proven, then import past seasons in Phase 4 when more data is the actual blocker.

### Train/test split strategy
FPL data is sequential — you can't randomly split because future gameweeks would leak into training. We use a **walk-forward** split: train on GW 1-N, test on GW N+1, then slide the window forward. This mirrors how the model would actually be used (predicting the next gameweek from past data).
