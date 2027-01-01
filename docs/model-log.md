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


### Experiment 2 — The Scout: expected points from the rulebook
**Date:** 2026-08-22
**Hypothesis:** With one gameweek played, a model that learns its own weights
has nothing to learn from — but most of the structure of FPL scoring is not
something that needs learning. A goal is worth six points to a defender and
four to a forward; a clean sheet is four, one or nothing; an hour on the pitch
is two. Encoding the rules and estimating only the rates should beat both of
the things a manager would otherwise do.

**What changed:**
- Team quality from expected goals rather than fixture difficulty colours.
  A team's xG is the sum of its players'; its xGC is the *opposition's* xG in
  that fixture, because FPL reports expected goals conceded per player for the
  time they were on the pitch, so summing it across a team counts the same
  chances eleven times.
- Player rates shrunk toward a prior with weight `minutes / (minutes + 500)`,
  so a player's own numbers overtake last season's after roughly six starts.
- Expected points assembled per scoring rule: appearance, goals, assists,
  clean sheet (Poisson on opponent-adjusted xGC), goals conceded, saves,
  defensive contributions (a *threshold*, so the value is the probability of
  clearing it rather than the expected count), and bonus.
- Current-season per-gameweek history now loads from `/event/{gw}/live/`:
  one request per gameweek instead of 592 per season.

**Results** — mean points scored by a 20-player shortlist, per gameweek:

| Season | Scout | By total points | By ownership | League |
|---|---|---|---|---|
| 2022-23 | **4.95** | 4.69 | 4.32 | 1.27 |
| 2023-24 | **4.69** | 4.47 | 4.14 | 1.08 |
| 2024-25 | **4.56** | 4.27 | 4.18 | 1.16 |
| 2025-26 | **4.50** | 4.18 | 3.88 | 1.16 |
| **mean** | **4.67** | 4.40 | 4.13 | 1.16 |

Ahead of both baselines in all four seasons. Rank correlation with actual
points is 0.41.

**What I learned:** Two bugs, both found by the backtest rather than by
reading the code, and both of the kind that produce a plausible-looking page.

The first: playing time was measured against the *league's* matches rather
than each club's. In gameweek two one club has played and nineteen have not,
so every player at those nineteen clubs scored as a two per cent chance of
starting, and the entire shortlist came from the one team that kicked off on
the Friday. The page looked fine. It was recommending eleven Arsenal players.

The second: the live endpoint lists a fixture block for every scheduled match
from the moment a gameweek opens, so loading it before kick-off wrote 569 rows
of zeros — blanks that never happened, which a rolling form feature cannot
distinguish from being dropped.

Also worth recording: rank correlation *fell* from 0.62 to 0.41 when the
playing-time bug was fixed, while shortlist quality rose. Correlation across
the whole player pool is not the objective; what the top twenty actually score
is.

**Next step:** Wire in the trained minutes model from Experiment 1 in place of
the shrinkage estimate, once enough of the season exists for its rolling
features to be computable for most of the league — around gameweek four. It is
validated at Brier 0.078 against a naive 0.104, and playing time is the term
the whole projection is most sensitive to.


### Experiment 3 — First out-of-sample check on 2026-27
**Date:** 2026-09-23
**Hypothesis:** Both models were built before a ball was kicked this season, so
five gameweeks of 2026-27 are the first data neither has seen in any form. If
the backtests were honest, the live numbers should land near them.

**What changed:**
- `python -m scripts.scout live` — replays the *shipped* scout before every
  finished gameweek, using only the matches before it plus last season's
  priors, and scores its 20-player shortlist against two naive pickers. The
  pure core of `project()` was split into `build_projection()` so the replay
  runs the same code as the export; the refactor was checked to produce
  identical projections (3,335 rows, max difference 0.0).
- Minutes model: trained once on all four archive seasons, scored on every
  2026-27 row with a full set of lagged features.

**Results — minutes model** (2,549 rows, GW2-5):

| | Brier(60+) | naive | improvement |
|---|---|---|---|
| backtest (Exp. 1) | 0.078 | 0.104 | 25% |
| **2026-27, live** | **0.081** | 0.111 | **27%** |

Calibration stayed close to the diagonal: predicted 0.15 → observed 0.12,
0.55 → 0.56, 0.85 → 0.88, 0.95 → 0.93.

**Results — the scout**, mean points of the shortlist:

| GW | before fix | after fix | points so far | last season | league |
|---|---|---|---|---|---|
| 1 | 2.45 | 2.45 | — | 3.90 | 1.42 |
| 2 | 3.70 | 5.05 | 4.15 | 5.90 | 1.34 |
| 3 | 3.60 | 4.30 | 3.10 | 3.10 | 1.37 |
| 4 | 5.40 | 5.85 | 5.40 | 5.35 | 1.38 |
| 5 | 2.95 | 3.00 | 4.35 | 3.50 | 1.45 |
| **mean** | 3.62 | **4.13** | 4.25 | 4.35 | 1.39 |
| **GW2-5** | 3.91 | **4.55** | 4.25 | 4.46 | |

Rank correlation 0.47 → 0.58. Zero-minute picks on the shortlist 15 → 5.

**What I learned:** The minutes model generalised: it was as good on unseen
data as the walk-forward said it would be, which is the whole point of
walk-forward. The scout did not, and the replay found out why in one table:
15 of its 100 picks played **zero minutes**, and one keeper was picked all
five weeks at P(60+) = 0.92 while never leaving the bench.

The cause was statistical, not footballing. Playing time was shrunk toward
last season with a weight based on minutes *played*. A starting probability
is a proportion, and the sample size of a proportion is the number of
*opportunities* — the club's matches — not the number of successes. Weighting
by minutes played meant a benched player never accumulated evidence, and kept
last season's standing forever. Now weighted by minutes available.

The threshold (180) was deliberately **not** re-tuned, even though 540 scored
best on the live replay. The historical backtest was flat across every value
tried (4.66-4.68 for 90 to 900), and the live differences (4.01-4.30) are
within the noise of 100 picks — at a points SD around 3, the standard error of
a 100-pick mean is about 0.3. Tuning to that is fitting noise.

The shortlist is well calibrated when its picks play (xP 4.66 vs 4.57 among
60-minute picks) and overconfident overall (4.62 vs 4.13), so the remaining
error is still almost entirely playing time. Gameweek one cannot be helped by
evidence — there isn't any — and is where most of the remaining gap sits.

**Next step:** Replace the shrinkage estimate of P(60+) with the minutes model
(Experiment 1), which has now proved itself out of sample and is exactly the
term the scout's error is concentrated in. Note the replay is harsher than the
live page: the page already hides any player not flagged available, and the
replay cannot, because historical injury flags are not stored — some of the
zero-minute picks would never have been shown.


### Experiment 4 — Does luck run out?
**Date:** 2026-09-23
**Hypothesis:** A player scoring far more attacking points than his chances
were worth (goals against xG, assists against xA, priced with the real
scoring rules) is mostly lucky, and the gap will not persist. If that is true,
his *expected* points should predict his next stretch better than his actual
points, and the gap itself should predict nothing. The luck page makes this
claim, so it has to survive a test first.

**What changed:**
- `src/features/luck.py`: per-player attacking gap, an exact tail probability
  for "this many points from these chances" (goals ~ Poisson(xG), assists ~
  Poisson(xA) independently, convolved on the points grid), and team clean
  sheets against Σ e^−xGC per match, with the Poisson-binomial tail.
- `src/models/luck_evidence.py`: consecutive six-gameweek windows within each
  archive season, each player's first window beside his next (360+ minutes in
  both), plus the same for teams.
- Assists are rescaled before comparison. FPL gives **1.387 assists per 1.0 xA**
  (1.36-1.42 in every season), against a goals-to-xG ratio of about 1.0, so raw
  xA makes nearly every player look lucky.

**Results** (1,952 player window pairs, 340 team pairs, 2022-23 to 2025-26):

| | correlation with next window's points/90 |
|---|---|
| actual points/90 | 0.353 |
| **expected points/90** | **0.393** |
| gap/90 → next gap/90 | **0.029** |

Least squares, next points/90 on xPoints/90 and gap/90: xPoints 0.475, gap
**+0.001 ± 0.047**. The gap carries over at 0% of the weight of genuine
chances, with a 95% interval of about ±19%.

By tenth of luck: the luckiest scored 6.31/90 with chances worth 4.79, then
scored 4.23. The unluckiest scored 3.25 with chances worth 4.47, then scored
4.18. Both ends land back on their expected points — and slightly below, which
is ordinary regression to the mean acting on everything.

Teams: expected clean sheets predict the next window's clean-sheet rate better
than actual ones (0.293 against 0.221); the clean-sheet gap persists weakly
(0.124).

**What I learned:** The first run of this test said about 60% of the gap fades
and 40% persists. That was wrong, and the reason is worth remembering: the
first 14 gameweeks of 2022-23 have **no xG or xA at all** — the columns exist
and hold zero. Every goal in those weeks read as a goal from nothing, the
luckiest finishing in history, and because the same players scored in
consecutive windows it looked like persistent luck. Measured the same way
(attacking returns only), dropping gameweeks where the whole league's xG sums
to zero takes the persistence from 0.194 to 0.029 — the first run's 0.285 also
counted clean sheets, which are now measured per team. A zero that means
"missing" is the most dangerous value in a dataset.

Also: at five gameweeks into 2026-27, 9 of 175 qualifying players are at 1 in
20 or rarer on the lucky side — almost exactly the 9 that chance alone would
produce. The page says so rather than presenting nine proven finishers.

And one piece of applied maths that shows up in the data: Ipswich rank 20th
for expected goals conceded per match but were still "owed" 1.7 clean sheets,
because one 5.15-xGC thrashing inflates the average while their other four
matches were each close to a coin flip. e^−x is convex, so the average of the
probabilities is not the probability of the average (Jensen's inequality) —
which is why expected clean sheets are summed match by match.

**Next step:** The tail probability treats each player's run of matches as
one Poisson; per-shot data would make it a Poisson-binomial and slightly
narrower. And the same window-pair design would test whether *team* attacking
luck (goals against xG) regresses — likely, and it would feed the scout's team
strength directly.


### Experiment 5 — Captaincy, and three bugs it found in the Scout
**Date:** 2026-09-24
**Hypothesis:** A captain should be chosen by expected points (doubling the
highest mean maximises the expected return), but the page should also show
each option's *shape* — how often he hauls, how often he blanks — which needs
a points distribution, not a mean. Simulating each gameweek from the Scout's
own ingredients should give one, and its average should reproduce the Scout.

**What changed:**
- `src/models/captain.py`: 20,000 simulated gameweeks per option. Clean sheet
  and goals conceded share one draw of opposition goals; bonus follows goals
  and assists and is scaled to the Scout's bonus rate; doubles are summed.
- `scripts/captain.py`: back-test on four archive seasons, a calibration check
  of haul chances, and a live record of this season's pick against FPL's
  most-captained player.

**The simulation found three bugs in the Scout.** Its mean disagreed with the
Scout's xP by +7% for defenders, −3% for keepers and up to +8% for some
midfielders, and each gap was a scoring rule applied to an average instead of
an outcome:
- Goals conceded cost a point per *complete* two: E[⌊G/2⌋], not E[G]/2.
- Saves pay per complete three, likewise.
- The defensive-contribution bar is cleared while playing:
  P(60) × P(clear | plays), not P(clear) at a rate diluted by P(60).

After the fixes the simulated mean matches the Scout within ~1% for every
position — now a unit test. Historical backtest 4.67 → 4.65, within noise.

**And a fourth, bigger one** — found because the captaincy page ranked Haaland
outside the top five with P(60+) of 0.61 after starting every match.
`load_current` labelled each match with the player's *current* club, so a
summer signing's matches for his old side were filed under his new one. Man
City appeared to have played nine matches in five gameweeks; every City
regular looked to have missed four. The club now comes from the fixture.

| live replay, 2026-27 | shortlist pts/pick | GW2-5 |
|---|---|---|
| before the club fix | 4.07 | 4.55 |
| **after** | **4.39** | **4.89** |
| points so far (naive) | 4.25 | 4.25 |
| last season (naive) | 4.35 | 4.46 |

**Results — captaincy back-test** (117 gameweeks, 2022-23 to 2025-26, points
before the armband):

| pick | mean |
|---|---|
| **Scout's top xP** | **6.96** |
| season's top scorer so far | 6.71 |
| most-owned player | 6.32 |
| hindsight (best possible) | 17.95 |

Paired edge over the most-owned player: **+0.63 ± 0.51** (1.2 SE) — a real
but uncertain advantage, and the page says so.

Haul calibration (10+ points): honest in the middle (predicted 8% / 12% / 17%
→ observed 10% / 15% / 22%), overconfident on favourites (39% → 34%) and
dismissive of long shots (2% → 8%). The simulation's tails are too thin: it
has no penalties, no hat-trick bonus correlation beyond the rule, and treats
rates as known rather than estimated.

Live this season: the Scout's captain scored 33 across GW1-5 against 39 for
the most-captained player. Three of the five weeks it picked the same player
(Haaland); the gap is GW1 (prior-only, picked a defender) and GW3.

**What I learned:** Building a second model on top of the first is one of the
best tests of the first. The simulation had to agree with the Scout on the
mean, and every place it did not was a rule the Scout had approximated. The
club-labelling bug was older and worse, and the captaincy page surfaced it in
one line because a ranking with Haaland missing looks wrong to any FPL player
— domain sense is a test suite too.

**Next step:** Recalibrate haul chances (isotonic regression, fitted
leave-one-season-out on the back-test), and wire the minutes model into the
Scout's P(60).


### Experiment 6 — Match odds, and regressing team ratings to the mean
**Date:** 2026-09-24
**Hypothesis:** The scout already estimates each side's expected goals for
every fixture. Treating goals as independent Poissons turns that pair into
win/draw/loss, clean-sheet, both-teams-to-score and scoreline probabilities —
the insights the lineups page needs — provided they are honest.

**What changed:**
- `src/models/match.py`: the scoreline grid (15 goals a side; at 10 the
  truncation moved clean-sheet odds by 3e-5) and the odds read off it.
- `scripts.lineups evidence`: every fixture of 2023-24 to 2025-26 predicted
  from the matches before it, scored by Brier score against the naive
  forecast (the same matches' home/draw/away rates), plus clean-sheet
  calibration.
- `TEAM_WEIGHT` in `src/models/scout.py`: each team's attack and defence
  rating is pulled toward the league average before the two are multiplied.

**Results** (991 matches):

| TEAM_WEIGHT | Brier | skill vs naive | clean-sheet calibration error | scout shortlist (4 seasons) |
|---|---|---|---|---|
| 1.0 (before) | 0.6099 | 5.9% | 0.051 | 4.654 |
| 0.8 | 0.6043 | 6.8% | 0.026 | 4.665 |
| **0.6** | **0.6039** | **6.8%** | **0.016** | **4.695** |
| 0.5 | 0.6062 | 6.5% | 0.017 | 4.662 |
| 0.3 | 0.6167 | 4.8% | 0.022 | 4.561 |

At 1.0 the odds were badly overconfident about strong defences: a predicted
58% clean sheet came off 39% of the time. At 0.6 draws are 23.6% predicted
against 24.3% observed (independent Poissons under-count draws slightly; the
gap is small here), clean sheets 24.5% against 22.9%.

Knock-on effects, all re-run: live shortlist this season 4.39 -> **4.67**
(naive pickers 4.25 and 4.35); captain back-test 6.96 -> 6.89 points (within
noise; edge over the most-owned player +0.56 ± 0.53); captain haul
calibration's top bin 39% -> 34% observed became 38% -> 40%.

**What I learned:** A six-match average of anything is an estimate, and an
estimate should be shrunk toward what is typical before it is used —
regression to the mean. Multiplying two unshrunk estimates (one team's attack
by the other's defence) compounds their noise, which is exactly why the
extremes were the worst-calibrated. One parameter fixed the match odds, the
clean-sheet points in every defender's projection, and the captaincy odds,
because they all run through the same number. The best value was the same on
three different measures, which is the reassurance that it is not a fit to
one of them.

Also worth remembering: 6.8% Brier skill is modest. The model knows team
quality from expected goals and nothing else — no injuries to key players,
no motivation, no market. The page presents the odds as the model's, not as
a bookmaker's.

**Next step:** A Dixon-Coles correction for the draw shortfall, and a
leave-one-season-out check of TEAM_WEIGHT.

### Experiment 7 — How far to trust this season, stat by stat, and a zero prior
**Date:** 2026-09-25
**Hypothesis:** Defenders looked undervalued. Bournemouth's Silva, making 11.2
defensive actions per 90, was projected well below team-mates with fewer. The
suspicion was the model's reliance on xGI; the cause turned out to be how
each rate is blended with its prior.

**What changed:**
- **Bug:** a player with no previous Premier League season falls back to his
  position's mean, averaged over players with 500+ minutes this season. Nobody
  has 500 minutes before Gameweek 6, so for five weeks that mean was **zero**,
  and every new player's rates (defensive actions, xG, xA, saves, bonus) were
  pulled halfway to nothing. It now averages this season's regulars (60% of
  the busiest player's minutes), or last season's rates before a ball is
  kicked. Silva's defensive rate went from 5.3 to 9.8.
- **Two blending speeds, per stat** (`SHRINK_PERSONAL`, `SHRINK_POSITIONAL`),
  replacing one 500-minute threshold for everything.
- **Defensive threshold as a negative binomial** (`defcon_clear_probability`)
  instead of Poisson, with dispersion 1.4 for defenders and 1.1 elsewhere.
- `scripts/rate_shrinkage.py`: the experiment below.

**Method:** at gameweeks 3, 5, 8 and 12, estimate each player's per-90 rate
from the matches so far, and score it against his rate over the rest of that
season (squared error, weighted by later minutes, players with 450+ later
minutes). Personal priors link players to their previous season by name,
since the archive re-numbers players each summer; 2025-26 defensive actions
take their 2024-25 prior from FPL's season summaries (238 of 258 matched).

**Results:**

| Question | Answer |
|---|---|
| Zero or positional-mean prior for a newcomer? | Zero is 9x the error for defensive actions, 6x for saves, 1.7x for xG and xA |
| Best k, own last season as prior | ~750 for every rate, bonus 1,500 |
| Best k, positional mean as prior | defensive actions 270, xG/xA 500, saves/bonus 1,500 |
| This season only (k = 15), established players | 2.5-2.8x the error of the best k |
| Club's regulars instead of the league's as a newcomer's prior | Worse for every stat (defensive actions 3.23 vs 2.80) |
| Defensive actions, variance / mean | 1.40 for defenders (77 players), 1.08 for midfielders |

Threshold calibration, defenders reaching 10 in a full match (2025-26):

| Predicted | Poisson: actual | Negative binomial: actual |
|---|---|---|
| ~7% | 10.3% | 7.0% |
| ~15% | 18.2% | 15.8% |
| ~27% | 31.5% | 29.2% |
| ~70% | 58.3% | 63.4% |

The dispersion is measured on the same season the calibration is checked on,
so this is a consistency check rather than an out-of-sample one.

Back-test, top five per position in gameweeks up to 8: defenders 4.24 -> 4.56,
keepers 3.87 -> 4.09, midfielders 4.67 -> 4.93, forwards 4.80 -> 5.15. Over
whole seasons the 20-player shortlist is unchanged (4.70). The back-test runs
without personal priors, so it cannot see the largest live effect: players
new to the league, most of three promoted squads among them, moved 5-7 points
over five gameweeks.

**What I learned:** "How much to trust this season" has no single answer. It
depends on the stat's noise and on the quality of what it is weighed against.
A player's own 38 matches are a far better prior than the average of his
position, so they deserve more weight. At Gameweek 5 that weight is about
63%, and this season still takes over as it goes (70% by midseason). A stat
counted ten times a match settles faster than one counted a tenth of a time,
but only relative to a weak prior. Averaging a team's own players sounds more
specific, but it is noisier than the league's: too few players, and full-backs
and centre-backs do different jobs.

**Next step:** Detect role changes, where a player's rate this season sits far
outside last season's (a new position or a new manager), and let this season
win sooner there. A heavy-tailed prior or a simple changepoint test would do it.

### Experiment 8 — Next gameweek's effective ownership, from last week's choices
**Date:** 2026-09-25
**Hypothesis:** Between deadlines the ownership page compared a planned team with
last gameweek's *realised* EO. That misleads twice. FPL rewrites picks with
automatic subs once matches are played, so João Pedro (75% fit at the GW5
deadline, didn't play) showed as started by 1.4% of a band where 80% owned
him. And the sampler listed only players with 1%+ EO, so he vanished
entirely. Managers' *choices*, adjusted for injury news since, should predict
next week's EO far better.

**What changed:**
- `intended_multipliers` rebuilds each sampled team as chosen, from the
  `automatic_subs` list and the armband flags. `eo.json` now carries
  `selected` (picked to start) and `intended` (chosen EO) beside the realised
  `starting` and `eo`, plus each player's `chanceAtDeadline` from the status
  snapshots.
- Every player owned by 1%+ of a band is listed, not only those at 1%+ EO.
- `projectBand` (frontend, at build time): chosen EO, with starts and
  captaincy scaled by (chance now / chance at the deadline) for anyone
  less fit. Anyone back from a knock (under 75% then) is started at the rate
  owners start fit players at his position with similar ownership.
- A planned team is compared with the projection; last week's confirmed team
  with what actually counted.

**Results** (the full GW5 resample, 1,000 managers a band):

| Top 10k | Owned | Realised EO | Picked to start | Chosen EO |
|---|---|---|---|---|
| João Pedro (75% at the deadline) | 78% | 1% | 58% | 60% |
| Groß (fit) | 78% | 69% | 45% | 45% |

Autosubs moved both, in opposite directions: João Pedro's owners picked him
and he came off their benches, and Groß came on for many of them.

**Fixture effect** (`scripts/eo_fixture_effect.py`, added after the user
pointed out that Groß was benched away at Arsenal): across 211 fit, owned
outfield player-bands in GW5's 10 matches, each step of FPL fixture
difficulty moved the log-odds of an owner starting a player by **-0.74**
(clustered SE 0.13; 95% CI -0.99 to -0.49), controlling for position, price
and band. The effect is large and clearly negative: a player started by 30%
of his owners would be started by about 65% two steps easier. The projection
uses -0.7, rounded towards zero, because ten matches are thin support for a
second decimal. This is a cross-section, not the same player followed from
week to week, so it could partly reflect which players face which
opponents. The week-to-week test needs two samples.

Projected GW6 EO in the top 10k: João Pedro 60% (realised GW5: 1%), Groß 58%
(a kinder fixture than Arsenal), Palmer 31% (flagged 75% now, fit at the GW5
deadline), Haaland 181%.

**Next step:** After the GW6 deadline, score the projection against the GW6
sample (projected vs picked, per band). Re-estimate the fixture effect within
players, from each player's change in start rate between GW5 and GW6 against
his change in fixture. Check whether the "similar players" start rate for
returning players, and the proportional scaling for doubtful ones, hold up.


### Experiment 9 — The minutes model in the Scout
**Date:** 2026-12-02
**Hypothesis:** The Scout's chance of playing an hour (`p60`) came from a
heuristic in `src/features/scout.py`: this season's starts and minutes, shrunk
toward last season's. Experiment 1 built a better instrument, a classifier
over out/cameo/full with a Brier score 25% below a naive baseline, but it never
reached the Scout, because it needs per-gameweek features most players lack
for the first few weeks. Swapping it in from gameweek 6 should sharpen the
probabilities, and with them the shortlist, since every points source but
goals and assists is multiplied by `p60`.

**What changed:**
- `scripts/minutes_in_scout.py`: walk-forward through 2024-25 and 2025-26
  from gameweek 6. The model is trained on every earlier period, past
  seasons included, refitted every four gameweeks. The heuristic is computed
  exactly as the Scout's back-test computes it. Both are scored on every
  player-match, then the Scout's twenty-player back-test (Experiment 2) is run
  once with each.
- `src/models/scout_eval.py`: `project_gameweek` and `backtest` take an
  optional playing-time override.

**Results:**

| | Brier P(60+) | log loss | shortlist pts/pick | rank corr. |
|---|---|---|---|---|
| 2024-25 heuristic | 0.1133 | 0.3524 | 4.81 | 0.633 |
| 2024-25 **model** | **0.0878** | **0.2794** | **5.06** | **0.716** |
| 2025-26 heuristic | 0.1060 | 0.3288 | 4.52 | 0.655 |
| 2025-26 **model** | **0.0772** | **0.2476** | **4.78** | **0.729** |

Picking by most points so far scored 4.27 and 4.18; by ownership 4.18 and
3.88. Averaging the two estimates was worse than the model alone in both
seasons (Brier 0.0927 and 0.0842), so the heuristic adds nothing once the
model has data. Both are well calibrated through the middle; the heuristic is
too high at the top (it says 0.95, 0.91 happen) and too high around 0.65.

**What I learned:** The heuristic answers "how often has he started", and the
Scout needs "will he start *next*". Those differ most for exactly the players
a manager is weighing: someone back from injury (Solanke, 0.54 to 0.79 on the
day this shipped), someone who has just lost his place, someone eased in
after a transfer. The model reads last week's minutes and the last three
separately, so it sees a change the season average smooths away. The gain in
rank correlation (0.63 to 0.72) is larger than the gain in the top twenty,
which says the whole ordering improved, not just the obvious picks.

Neither knows about injury flags or suspensions: a suspended player keeps his
usual figure. That was true before and is unchanged here; it is the obvious
next feature.

**Shipped:** `src/models/minutes_live.py` trains on the archive plus this
season's finished matches. It predicts each player's next match from a row
built by the same feature code as the training rows (tested to match a real
row exactly). Every projection uses it: the Scout, the planner's figures,
captaincy and lineups. `scout.json` records `minutesModel`. The scheduled
refreshes now import the archive (cached, about 20MB) and train in about 25
seconds. If the import fails, the Scout keeps the heuristic rather than
failing.

**Next step:** Add FPL's status flag and chance of playing as features, which
needs those flags archived per gameweek (the snapshots have them from August).
Then re-run the captaincy and lineups back-tests on the new `p60`, which
inherit it but were validated on the heuristic.


### Experiment 10 — Forecasting tonight's price changes
**Date:** 2026-12-02
**Hypothesis:** The price watch page ranked players by transfer pressure (net
transfers over the last day) and said plainly that it was "pressure, not a
prediction". FPL's thresholds are unpublished, but the three-hourly snapshots
committed since 18 August hold every change it has made since: 192 rises and
767 falls over 104 nights. A model trained on those, using net transfers
since a player's *last* change against how many own him, should name tonight's
movers better than pressure alone.

**What changed:**
- `src/features/price_nights.py`: one row per player per night. A night is the
  pair of samples either side of midnight UTC (~21:00 and ~00:20), which is
  where every change in the data lands. Net transfers since the last change
  are rebuilt from sample-to-sample increments of FPL's per-gameweek counters,
  through deadline resets, restarting at every price change.
- Features: net transfers since the last change (raw, per owner, and as a
  share of the whole market's movement that day), the same over the last 24
  hours, ownership, hours since the last change and its direction, injury
  flag and chance of playing, price, changes already this gameweek, and hours
  since and until a deadline.
- `src/models/price.py`: a three-class `HistGradientBoostingClassifier`
  (fall, hold, rise), walk-forward a night at a time after a three-week
  burn-in, refitted weekly. 83 nights scored, 55,465 player-nights.
- Two baselines: **transfer pressure** (the old page's ranking), and a
  **threshold** on net transfers per owner, refitted nightly to the cut that
  best separated earlier nights' movers.

**Results** (walk-forward, 83 nights):

| | rises caught by a nightly top 10 | falls caught by a nightly top 10 |
|---|---|---|
| model | **144 / 163 (88%)** | **114 / 574 (20%)** |
| transfer pressure | 113 / 163 (69%) | 59 / 574 (10%) |
| threshold on net per owner | 12 / 163 | 1 / 574 |

Brier score: rises 0.00236 against 0.00293 for the base rate, falls 0.01007
against 0.01025. Adding the deadline and market-share features moved rises
caught from 133 to 144 and falls from 100 to 114 over the first feature set.

Calibration is the weak point. Measured hit rates per probability band:

| model says | rises: happened | falls: happened |
|---|---|---|
| 50% or more | 49% (88 calls) | 32% (145 calls) |
| 20-50% | 34% (67) | 19% (305) |
| 5-20% | 23% (145) | 11% (1,068) |

**What I learned:** Rises are predictable and falls mostly are not. A rise
needs a crowd of buyers, which shows up in the data. Falls are mostly players
almost nobody owns, drifting down on a few thousand sales, and there are
seven a night spread over hundreds of candidates. The single threshold
baseline is useless because one cut cannot serve both a 50%-owned player and a
0.1%-owned one. That is the interaction the trees learn, and it is why FPL's
own rule is not a single number either.

The probabilities run high at the top and low at the bottom, so the page does
not print them. It prints each band's measured hit rate ("about 1 in 2"),
recomputed on every run from the same walk-forward test.

**Shipped:** `scripts/export_data.py` trains and tests the model on every
snapshot run (about 15 seconds), and `price_watch.json` gains a `forecast`
block: tonight's top 10 each way, each band's measured rate, and how many of
the season's moves a list like it named against transfer pressure. The price
page leads with it. The previous 24-hour movers table stays below.

**Next step:** Falls need something the snapshots do not have, most likely
the number of owners who would sell at all (a player owned by 0.2% has
almost no sellers left). Re-test calibration once there are 150 nights. If
the top band stays near 50%, try isotonic calibration on the walk-forward
predictions instead of printing band rates.

**Update, 2026-12-31:** FPL now publishes its own progress and prediction for
every player, so the price page shows those instead of this forecast. The model
still runs with each snapshot and its record still goes into
`track_record.json`; nothing on the site reads the `forecast` block any more.

### Experiment 11 — Context for the minutes model, and tuning it
**Date:** 2026-12-13
**Hypothesis:** The minutes model (Experiments 1 and 9) reads a team sheet almost
entirely from the player's own recent minutes. Managers also rotate on things
the model cannot see: a short turnaround, an easy opponent, a side already
comfortable. Adding that context, plus a longer view of how reliably he
starts, should sharpen P(60+). The booster's settings were never tuned either.

**What changed:**
- `src/features/minutes_context.py`, five groups, each known before kick-off:
  - **own team:** rolling xG for and against and points per match, from
    `src.features.teams`
  - **opponent:** the same three for the other side of the fixture
  - **rest:** days since the club's previous league match, capped at 21
  - **reliability:** share of the last ten matches' minutes, and starts in a row
  - **price:** what the game charges for him
- `scripts/minutes_experiment11.py`: Experiment 9's walk-forward (2024-25 and
  2025-26 from gameweek 6, refitted every four gameweeks on everything
  before), 50,008 player-matches. The Brier difference to the shipped model
  gets a 95% interval from a bootstrap that resamples whole gameweeks, since
  one team sheet moves many rows at once.

**Results:**

| features | Brier P(60+) | log loss | Δ Brier (95% interval) |
|---|---|---|---|
| shipped (Experiment 9) | 0.0823 | 0.2628 | — |
| + opponent | 0.0823 | 0.2627 | −0.00004 (−0.00023 to +0.00015) |
| + own team | 0.0822 | 0.2626 | −0.00009 (−0.00030 to +0.00012) |
| + rest | 0.0821 | 0.2623 | −0.00017 (−0.00040 to +0.00004) |
| + reliability | 0.0823 | 0.2627 | −0.00003 (−0.00025 to +0.00020) |
| + price | 0.0823 | 0.2624 | −0.00004 (−0.00020 to +0.00014) |
| **+ all five** | **0.0819** | **0.2612** | **−0.00045 (−0.00070 to −0.00022)** |

No group clears the noise alone, but together they do. Permutation importance
(fitted on the seasons before 2025-26, 2025-26 shuffled one column at a time)
puts last week's minutes far ahead of everything (+0.065 Brier when
shuffled). The three-match average comes next at +0.007. Of the new columns,
starts in a row (+0.0020) and the ten-match share (+0.0009) rank fourth and
seventh, then price (+0.0004) and rest (+0.0004). Opponent strength is not in
the top fifteen.

Tuning, all five groups added, same folds (18 settings; the extremes shown):

| learning rate | leaves | L2 | Brier | Δ vs 0.06 / 31 / 1.0 |
|---|---|---|---|---|
| **0.03** | **15** | **1.0** | **0.0814** | **−0.00050 (−0.00073 to −0.00029)** |
| 0.03 | 31 | 1.0 | 0.0814 | −0.00047 |
| 0.06 | 15 | 1.0 | 0.0815 | −0.00037 |
| 0.06 | 31 | 1.0 | 0.0819 | (old settings) |
| 0.06 | 63 | 0.0 | 0.0828 | +0.00093 |
| 0.1 | 63 | 0.0 | 0.0845 | +0.00261 |

Every slower or smaller setting beat the old one, and every faster or larger
one lost. The old settings sat at the edge of overfitting.

**What I learned:** Context helps a little, and only in combination: a short
turnaround matters more for a player who has started six in a row than for one
who has not. The trees can only use that interaction if both columns are
there. The bigger lesson is the tuning. Half the gain came from making the
model *smaller*: with 100,000 noisy rows, a 31-leaf booster at 0.06 was
fitting chance. The settings were picked on the same folds they are scored
on, so −0.0009 overall slightly flatters the model. The direction is
consistent across all 18 settings, though, so the choice is not luck.

In context: −0.0009 is about 1% of the Brier score. It is not a
step change, and nothing will look different on the Scout. Most of what is
knowable about who plays is already in last week's minutes.

**Shipped:**
- `feature_columns()` includes all five groups.
- The archive and this season's tables build them.
- `MinutesModel` defaults to learning rate 0.03 and 15 leaves.
- For the row being predicted, the live path (`src/models/minutes_live.py`)
  uses:
  - each club's form including its last match, and the next opponent's
  - days to the next kick-off
  - today's price, because this season's table stores none
- On this season, which the model never trained on, `season_check` moves from
  0.0884 to **0.0875** against the naive 0.1166, and calibration holds in
  every band.

**Next step:** The live table should store each gameweek's price, so this
season's rows train with it rather than leaving it blank. Beyond that, the
remaining error is mostly news the data does not hold: injuries announced at
a press conference, a manager's comments.

### Experiment 12 — What a rolled transfer is worth, and who is nailed in a busy run
**Date:** 2026-12-23
**Hypothesis:** Suggested transfers undervalue saving the transfer. In a
congested run regulars are rotated more, so nailed players matter more.

**What changed:** Measured on league matches, 2022-23 to 2026-27 GW16.

| Hour played in last 6 | Hour next, normal rest | Hour next, 4 days or less |
|---|---|---|
| 6 | 88.2% | 87.8% |
| 5 | 72.7% | 71.2% |
| 4 | 58.4% | 57.4% |
| 3 | 47.7% | 48.7% |

**Results:** A short turnaround barely changes who plays. A regular (an hour in
each of his last three) plays no part next time in 6.6% of matches, and is
booked in 14.7% of those he plays.

**What I learned:** The rotation half of the hypothesis is wrong for league
matches; European and cup ties are not in the data. Being nailed matters just
as much in any week. The rolling half holds, for a different reason: a move
made next week still earns the rest of its gain, so waiting gives up only the
first week's.

**Shipped:** (`frontend/lib/transfer-outlook.ts`)
- Rolling is advised when the extra transfer is worth more than the best move
  adds this week. Its worth is the hits it avoids over the deadlines in the
  next fortnight, if each regular who drops out must be replaced. That is an
  estimate, not a backtest: a good bench needs fewer replacements, and
  transfers also buy upgrades.
- With three or more deadlines in a fortnight, only players with an hour in
  five of their last six are suggested. That cut-off is a judgement.
- One yellow from a ban (5 by the club's 19th match, 10 by its 32nd) takes the
  expected cost of the ban off the projection, and is flagged.

**Next step:** Backtest rolling against moving on past seasons' projections.

### Experiment 13 — Real formations on the lineups page
**Date:** 2026-12-31
**Hypothesis:** Counting FPL positions in the last eleven gives shapes nobody
plays (3-7-0). Real formations and roles should fix the shape without getting
fewer starters right.

**What changed:** Real lineups for every match (`data/formations/`), turned into
a role per place. The formation is a recency-weighted vote. Eleven players then
go to eleven places by start probability plus role fit, as one assignment.

**Results:** Same team-matches for both methods, each predicted only from
earlier ones, after three matches. Settings were chosen on 2025-26; 2026-27
(to GW18) was scored once.

| | 2025-26 | 2026-27 (holdout) |
|---|---|---|
| Team-matches | 688 | 300 |
| Starters right, old method | 79.6% | 80.7% |
| **Starters right, new** | **79.6%** | **80.7%** |
| Formation right, same as last match | 71.5% | 82.0% |
| **Formation right, new** | **72.5%** | **86.3%** |
| Right starters given their actual role | 84.2% | 88.9% |
| Starters right if told who is out, old | 89.1% | 89.6% |
| **Starters right if told who is out, new** | **89.7%** | **90.6%** |

| Setting | Chosen | Tried |
|---|---|---|
| Formation vote, decay per match | 0.7 | 0 to 1 |
| Role history, decay per match | 0.7 | 0.3 to 1 |
| Role fit against start probability | 0.2 | 0.001 to 0.5 |

**What I learned:** Without team news both methods pick the same eleven, in all
988 team-matches: last week's. Anyone who started last time scores at least
0.6 and anyone who did not at most 0.4, and a fit weight of 0.2 does not
bridge that. So the published 79.5% over three seasons still describes the
page; picking by the new method over those seasons gives the same figure. From
0.3, fit begins to overrule the favourites and the score slips.

Fit earns its keep when somebody is missing. The last two rows tell both
methods which of last week's eleven will not start. They stand in for injury
flags and are not a forecast, since the absences come from the real team sheet.

The formation gain is small: seven matches in 2025-26, thirteen in 2026-27.
The vote mostly avoids copying a one-off. It costs about 0.8 points of role
accuracy in 2025-26 against copying the last match. The other constants
barely matter.

Six matches in 2025-26 are missing: the feed calls one side 4-5-1 but lists it
in 4-3-2-1 lines, so they are refused. None in 2026-27.

**Shipped:** (`src/models/formation.py`)
- `lineups.json` carries `formation`, `formationKnown`, `lines` and a role for
  each starter. 4-2-3-1 is the default when nothing is stored.
- Roles follow a player to a new club. With none on record, his FPL position
  places him.
- The comparison is under `formations` in `lineups_evidence.json`.

**Next step:** Learn stand-ins by role rather than by FPL position.
