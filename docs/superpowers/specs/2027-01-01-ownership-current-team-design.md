# Ownership for the team you're playing now

## Why

After the Gameweek 19 deadline, /ownership showed only the planned team
(Gameweek 20) and the Gameweek 18 team. A manager wants the ownership and
effective ownership (EO) of the team that is playing: every starter, every
benched player, and who can hurt them.

## Design (approved 2027-01-01)

- A switch: **Gameweek L · playing now** and **Gameweek L+1 · planned**.
  It opens on L until L's matches finish. L is the latest gameweek whose
  deadline has passed, decided in the browser, not at build time.
- All fifteen players of the selected team, XI then bench: owned, EO, your
  role, net. A player under the sample's 1% floor reads "<1%".
- "Working against you" stays below. The "Working for you" list goes: the
  squad table's net column says the same for every player.
- The big table follows the switch.
- Until the sample for L exists, the team for L shows at once against the
  last sample, labelled with that gameweek.
- The sampling job checks hourly instead of every six hours (public repo,
  so Actions minutes are free).

## Non-goals

No live (in-match) EO, no new data in eo.json, no change to the sampling
method.

## Approaches

1. **Switch plus full squad table (picked).** One gameweek on screen at a time.
2. A "my players only" filter on the big table: less work, but keeps
   Gameweek L+1 projections next to the Gameweek L team.
