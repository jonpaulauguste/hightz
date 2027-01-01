# Real formations on the lineups page

## Why

The page counted last week's starters by FPL position class and called the
result a formation, so it published shapes nobody plays (3-7-0, 5-5-0, 3-6-1).
Readers compare it with match apps and it looks wrong, because it is.

## Approaches

- **A. Real formations from the Premier League match feed (chosen).** Exact
  formation, lines and left-right order. The feed is undocumented: it may
  change, and its terms have not been checked.
- B. Snap our counts to the nearest legal shape. No new source, still guesses.
- C. Hand-kept role list. Full control, constant upkeep.

## Design

- **Source:** `GET https://sdp-prem-prod.premier-league-prod.pulselive.com/api/v3/matches/{fixture code}/lineups`.
  Match id = FPL `fixtures.code`, player id = `players.code`, team id =
  `teams.code`. Each line is ordered from the team's right to its left.
- **Store:** one committed JSON per season, holding only codes, formation and
  lines. New finished matches are fetched incrementally, one request a second.
- **Formation:** the club's recent formations, recency-weighted.
- **Eleven:** fill the formation's slots with the likeliest available starters,
  weighing how well each player's past roles fit the slot.
- **Fallback:** feed down: use what is stored. Nothing stored: 4-2-3-1.
  A published formation always has ten outfielders and a striker line.
- **Gate:** back-tested elevens must not get fewer starters right than the
  current method on the same matches.
- **Pitch:** lines staggered and spread by real order, wide players wide,
  full pitch markings, nobody clipped. Vertical on phones, sideways from md.

## Not in scope

Player role editing, in-match formation changes, the planner's pitch.
