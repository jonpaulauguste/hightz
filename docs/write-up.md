# Hightz: predicting Fantasy Premier League, and checking the predictions

Live at https://hightz-rgde-xi.vercel.app. Figures for the current season run to
Gameweek 16 of 2026-27.

## The problem

In Fantasy Premier League (FPL) you pick fifteen footballers and score points
for what they do on the pitch. You usually get one free transfer a week, and
each extra one costs four points.

Two questions decide most weeks. Who will score? And who will score that the
managers above you don't already own? The second gets less attention, but a
player everyone near you owns cannot move you past them.

Hightz answers both, and tests its answers against what happened.

## Constraints

I set three rules at the start:

- **Free tiers only.** Nothing in the stack costs money to run.
- **No accounts.** Your team ID stays in your own browser.
- **Nothing always on.** Projections change about once a day, so they are built
  on a schedule rather than when someone asks.

The first plan had a FastAPI server and a hosted Postgres database. I dropped
both. A free server that takes 50 seconds to wake is a bad first impression,
and nothing on the site needed one.

## How it fits together

```mermaid
flowchart LR
  A[FPL API] --> B[Python + SQLite]
  H[Past seasons] --> B
  B --> C[Models]
  C --> D[JSON in the repo]
  D --> E[Next.js on Vercel]
  A --> P[Proxy routes] --> E
```

GitHub Actions pulls the data, trains the models and commits small JSON files.
The site is built from those. The runner keeps no database between runs, so
anything worth keeping has to be a file small enough for git.

The exception is anything personal or live, such as your team and your
mini-leagues. The FPL API sends no CORS headers, so a browser cannot call it
directly. A few small read-only routes pass those requests through.

## The models

### Will he play?

Exploring the data first showed that most of what looks predictable in FPL is
just whether a player gets on the pitch. So the first model predicts minutes,
as three outcomes: out, a cameo, or an hour or more. An average would say "40
minutes" for a rotation risk, which almost never happens.

It is a gradient-boosted classifier trained on about 110,000 player-gameweeks,
and always tested on gameweeks later than those it learned from. The Brier
score measures how far probabilities sit from what happened, and lower is
better:

| | Model | Naive baseline |
|---|---|---|
| First back-test | 0.078 | 0.104 |
| 2026-27 so far | 0.087 | 0.116 |

The baseline is the share of a player's last three games he started. The
probabilities hold up too: this season, players given about a 50% chance of an
hour got one 50% of the time.

### What will he score?

The Scout does not learn the scoring rules, because they are published. It
estimates rates such as expected goals, saves and defensive actions, then
applies the rules to them. Early in a season, each player's own numbers are
pulled toward his previous season's, by an amount measured for each stat.

The test is a shortlist of twenty players each week, scored by what they went
on to get. Averages per pick, Gameweeks 1 to 16 of 2026-27:

| Shortlist | Points per pick |
|---|---|
| Scout | 4.73 |
| Most points so far | 4.04 |
| Most points last season | 3.47 |
| All players | 1.33 |

"Most points so far" has no Gameweek 1, so its average covers fifteen weeks.
Fifteen of the Scout's sixteen weeks are replays, rebuilt from the matches
played before each deadline. They use a simpler estimate of playing time than
the trained model the site runs, and today's club for each player.

Since Gameweek 16, each week's picks are locked
at the deadline and never edited, so later improvements cannot flatter the
record from here on.

### What didn't work

- **The captain pick has not beaten the crowd this season.** It chose someone
  other than the most-captained player three times in sixteen weeks, and lost
  all three. The back-test over four seasons had it ahead by about half a point
  a week, with an error nearly as large.
- **Opponent strength added almost nothing to the minutes model.** Of five new
  groups of features, none helped measurably alone. Together they moved the
  Brier score from 0.0823 to 0.0819, and making the model smaller took it to
  0.0814. That is a 1% improvement, and the log says so.
- **Price falls are mostly unpredictable.** A nightly list of ten names has
  caught 87% of this season's rises, but only 23% of its falls. The page shows
  how often calls like each one came true, not the model's own confidence.

### Bugs the tests found

The most useful tests were the ones that made two parts of the system agree:

- An early Scout recommended eleven Arsenal players. It measured playing time
  against the league's matches, and only Arsenal had played.
- Finishing luck appeared to persist from one six-week stretch to the next. In fact, 14
  gameweeks of old data stored missing expected goals as zero, so every goal in
  them looked like a miracle.
- A captaincy simulation disagreed with the Scout's averages, which exposed
  three scoring rules applied to averages instead of outcomes. The same work
  showed that summer signings had matches filed under the wrong club.

All twelve experiments are in the [model log](model-log.md).

## Product decisions

**Measure against the band above.** Differentials compares you with the rank
band above your own, because those are the managers you are trying to pass. A
player's gain on them is his expected points times the share of them without
him: six points at 60% effective ownership gains 2.4.

**Let the reader set the risk.** The first version offered cut-offs of 5, 10
and 15% ownership. That hid the real question, which is often whether one
popular player is a better sale target than another. It is now a slider, with a
column comparing each option with the player you are selling.

**Search moves together.** Two transfers can work where neither does alone,
because selling one player funds the other. The two- and three-move search
pools the budget and charges for hits.

**Say when to do nothing.** If a saved transfer is worth more than the best move
adds this week, the site says to roll it.

**Remove what readers don't need.** I built a public track record page, then
took it out. The picks are still
[saved](../data/predictions) and [scored](../data/exports/track_record.json).

## Keeping it working

Every pull request runs Python and TypeScript unit tests, dependency audits, a
500KB limit on each page's HTML, and a browser test of the site's pages that
includes an accessibility check. None of it depends on the FPL API being up.

If the training data can't be fetched, the Scout falls back to a simpler
estimate and records that it did, rather than publishing nothing.

## What's next

- Compare rolling a transfer with using it, over past seasons.
- Store each gameweek's price, so this season's rows can train with it.
- Bring the two- and three-move search into the planner.

The [roadmap](roadmap.md) has the rest, and [architecture](architecture.md)
covers the design decisions in more depth.
