# Model log

Running record of ML experiments. For each experiment, document what you tried, why, what the results were, and what you learned. This is interview gold — it shows you think like a data scientist, not just someone who calls `.fit()`.

## Template

```
### Experiment N — [Short description]
**Date:** YYYY-MM-DD
**Hypothesis:** What you expected to happen and why
**What changed:** Features added/removed, model type, hyperparameters
**Results:** MAE, RMSE, comparison to baseline
**What I learned:** The takeaway — why it worked or didn't
**Next step:** What to try based on this result
```

## Experiments

### Experiment 1 — Minutes as a three-class problem
**Date:** 2026-08-20
**Hypothesis:** Predicting minutes should come before predicting points, because
the EDA found season-over-season points correlation falls from 0.59 across all
players to 0.37 among regular starters. Most apparent predictability in FPL is
really the answer to "did they play". Further, minutes should be modelled as a
*distribution*, not a number: the observed distribution is trimodal (61% zero,
12% a cameo, 26% a full match), so a regressor fitting the conditional mean
would output around 40 minutes for a rotation risk — a value that essentially
never occurs and that says nothing about the 60-minute scoring threshold.

**What changed:**
- Imported four completed seasons of per-gameweek history (2022-23 to 2025-26,
  ~110,000 rows) from the MIT-licensed community archive. Before this there was
  literally nothing to train on: the season had not started.
- `HistGradientBoostingClassifier` over three classes — out (0), cameo (1-59),
  full (60+) — on 42 backward-looking features plus position.
- Expected minutes recovered as a probability-weighted average, with the
  conditional means (cameo 22.3, full 85.3) learned per fold rather than assumed.
- Walk-forward across the last 12 gameweeks, training on everything before each.

**Results** (9,837 scored rows):

| | MAE | RMSE | MAE(starters) |
|---|---|---|---|
| minutes model | 12.17 | **21.34** | 23.00 |
| own last 3 | 11.42 | 23.93 | 20.97 |
| last match | **10.07** | 24.65 | 18.14 |
| positional mean | 33.12 | 36.83 | 58.58 |

Probabilities: log loss 0.429, Brier(60+) **0.078** against a naive baseline of
0.104 (the share of a player's last three games they started), accuracy 82.9%.

Calibration of P(60+) — predicted against observed:

| predicted | 0.15 | 0.25 | 0.35 | 0.45 | 0.55 | 0.65 | 0.75 | 0.85 | 0.95 |
|---|---|---|---|---|---|---|---|---|---|
| observed | 0.14 | 0.29 | 0.36 | 0.52 | 0.51 | 0.62 | 0.73 | 0.84 | 0.91 |

**What I learned:** The result that matters is that **the model loses on MAE and
wins on RMSE**, and that this is a property of the metric rather than a defect
in the model. MAE is minimised by the conditional median, so "he played 90 last
week, he'll play 90" wins it by refusing to hedge — and is maximally wrong in
exactly the weeks that decide a gameweek, when a nailed starter is rested. RMSE
punishes those misses; the model is 13% better there.

The Brier comparison is the honest one for what comes next, because expected
points multiplies through these probabilities. 0.078 against a naive 0.104 is a
25% improvement, and the calibration table is close to the diagonal through the
middle of the range, which is what makes an expected-points sum worth adding up.

Two data-quality findings that would have quietly corrupted the training set:
- FPL reassigns element ids every summer, so grouping history by `element`
  splices unrelated players' careers together. Keyed on (season, element) instead.
- The 2024-25 Assistant Manager chip made *managers* pickable, with position
  "AM" and 322 rows in the archive. They are not footballers and are excluded.

**Next step:** Expected points, built on top of P(60+) rather than predicting
points directly. The points baselines to beat, over the same four seasons and
144 folds: own last 3 at MAE 1.052 / RMSE 2.161 / MAE(starters) 2.639, and
positional mean, which is worse overall but better among starters at 2.538.
After that, an opponent-strength feature — the archive carries no fixture
difficulty, so the model currently knows nothing about who a player is facing.
