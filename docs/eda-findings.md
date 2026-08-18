# EDA findings — past-season data

Phase 2 analysis. Reproduce with `python scripts/run_eda.py`; charts land in
`outputs/eda/`.

Data: 2,039 player-season rows from `/element-summary/{id}/history_past`, joined
to the current player snapshot. Analysed 2026-08-18, pre-season.

---

## 1. The dataset is smaller than it looks

The API returned 20 seasons, from 2006/07 to 2025/26. Almost all of it is
unusable.

`history_past` exists only for players **currently in the game**. So sample size
collapses as you go back: 461 rows for 2025/26, 105 for 2019/20, 28 for 2015/16,
1 for 2006/07.

The bias runs opposite to the obvious guess. Mean points *falls* going back
(r = +0.63 between sample size and mean points), because a player still active
in 2026 was a teenager in 2015/16 — barely playing. Mean minutes confirms it:
1,327 in 2025/26 against 800 in 2015/16. These are **early-career seasons, not
elite-survivor seasons**.

> **Working rule:** treat anything before ~2019/20 as unusable. This is a 4–6
> season dataset, not a 20-season one.

## 2. xG data starts in 2022/23

Every expected-goals field is **exactly zero** for all rows before 2022/23 — FPL
did not publish it then. Those zeros are missing data in disguise, and a model
trained across the boundary would learn that "2021 = no xG" rather than anything
about football.

Usable xG rows: **1,338 of 2,039**.

Anything using xG features must filter to 2022/23 onward. Anything not using xG
can go back to ~2019/20.

## 3. The strongest correlations are leakage, not signal

Correlation with season `total_points`, on xG-era rows:

| Feature | r | |
|---|---|---|
| `bps` | 0.957 | ⚠️ leakage |
| `influence` | 0.937 | ⚠️ leakage |
| `ict_index` | 0.922 | ⚠️ leakage |
| `minutes` | 0.904 | real |
| `starts` | 0.902 | real |
| `clean_sheets` | 0.884 | partly leakage |
| `bonus` | 0.856 | ⚠️ leakage |
| `expected_goal_involvements` | 0.773 | real |
| `threat` | 0.744 | real |
| `creativity` | 0.710 | real |
| `goals_scored` | 0.695 | partly leakage |
| `expected_assists` | 0.695 | real |
| `expected_goals` | 0.681 | real |
| `defensive_contribution` | 0.444 | real |
| `tackles` | 0.314 | real |

`bps`, `bonus`, `influence` and `ict_index` are **computed from the same match
events that award FPL points**. Using them to predict points in the same period
is target leakage — it produces a model with a beautiful validation score and no
predictive power.

They are still usable as *lagged* features: last gameweek's bps predicting next
gameweek's points is legitimate. Same-period, it is cheating.

The honest predictors are minutes, starts, and the expected-goals family.

## 4. Positions score differently enough to matter

2025/26, players with more than 900 minutes, points per 90:

| Position | n | mean | median | max |
|---|---|---|---|---|
| GKP | 19 | 3.46 | 3.50 | 4.38 |
| DEF | 99 | 4.01 | 3.83 | 6.84 |
| MID | 129 | 4.39 | 4.30 | 6.90 |
| FWD | 25 | 5.00 | 5.04 | 7.28 |

Forwards score fastest per minute; goalkeepers slowest and with the tightest
spread (4.38 max vs 7.28 for forwards). Different positions also score through
different mechanisms — clean sheets for GKP/DEF, goal involvement for MID/FWD.

**Implication:** either train per-position models, or include position as a
feature and use a model that can express interactions (trees do this naturally;
plain linear regression does not).

## 5. The result that matters most for modelling

Building a lagged dataset — each player's season joined to their own previous
season, keeping only consecutive pairs — gives **1,409 pairs**.

- Correlation, previous season points → this season points: **r = 0.591**
  (~35% of variance)
- Naive baseline, "predict last season's total": **MAE 35.2 points**
- Restricted to players who started regularly last season (>1,800 minutes,
  n = 604): **r = 0.370**

That drop, from 0.59 to 0.37, is the finding.

Most of the apparent season-to-season persistence is just the *did they play at
all* signal — separating bench players and squad filler from genuine starters.
Among players who all started regularly, predicting who scores more is
genuinely hard.

**Two consequences:**

1. **Predict minutes first, points second.** Availability is the dominant term.
   A model that nails expected minutes and applies a modest points-per-90 rate
   will beat one that models points directly.
2. **Evaluate on regular starters only.** A model scored across all 592 players
   looks excellent for a trivial reason: it correctly predicts ~0 for the quarter
   of the league that never plays. That is not skill, and it will flatter every
   model you compare.

## 6. Premium players are not better value per million

2025/26 points against 2026/27 price, players with more than 900 minutes:

| Price bracket | n | mean points | points per £m |
|---|---|---|---|
| ≤£5.0m | 113 | 82.3 | 17.2 |
| £5.0–6.5m | 128 | 100.2 | 17.2 |
| £6.5–8.0m | 21 | 150.3 | 20.0 |
| £8.0–10.0m | 3 | 157.7 | 17.4 |
| >£10.0m | 2 | 237.0 | 17.5 |

Points per million is essentially **flat at ~17** across every bracket. The
market prices past performance efficiently.

So premiums are not bought for value — they are bought because a squad has only
15 slots, and concentrating points into fewer slots frees the rest. Any squad
optimiser should model the **slot constraint**, not maximise points per million,
or it will fill the squad with £4.5m defenders.

Caveat: pre-season the API serves last season's totals against this season's
prices, so this measures how the market priced *past* performance. Re-run once
the season is underway.

---

## What this means for Phase 3

1. Build the **minutes model first**. It is the dominant term and the analysis
   says so directly.
2. Beat **MAE 35.2** (season-level, naive persistence). For the actual
   per-gameweek target the baseline will differ — recompute it once
   `player_gameweeks` fills.
3. **Exclude** `bps`, `bonus`, `influence`, `ict_index` from same-period
   features. Lag them or drop them.
4. **Filter to 2022/23+** for anything using xG.
5. **Report metrics on regular starters separately** from the full player pool.
6. Per-gameweek data starts accumulating from GW1 (2026-08-21). Until then this
   season-level analysis is the only evidence available.
