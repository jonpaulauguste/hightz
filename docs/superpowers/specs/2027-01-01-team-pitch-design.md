# My Team live pitch: design

## Intent
A manager checking a gameweek on their phone should see their team as a team:
who scored what, at a glance. The two lists under the live score become a pitch.

## Goals
- The eleven in formation, the bench beneath, points the biggest thing on a card.
- Tap a player to see where the points came from.
- Live polling, provisional bonus and provisional auto-subs keep working.

Not in scope: the score header, leagues, best transfers, the league-view card.

## Approaches
1. **New big-points card (picked).** Photo card with a large score. Most legible;
   one new component.
2. Reuse the league view's `SquadCard`. Less code, but the score is tiny.

For a tap: **points breakdown (picked)** over a link to the player page. The
breakdown still links to that page.

## Decisions
- A player whose matches are not over and who has not appeared shows a dash, not 0.
- A starter's figure includes the captain's multiplier; a bench figure is raw.
- Markers: C, V, 3 (triple captain) top right; SUB for a provisional auto-sub.
- The breakdown opens in a native modal sheet, as the planner's does.
- Loading shows an empty pitch of the same shape, so nothing jumps.
- A player the site's data does not know still appears, on a line of his own.
