"""Effective ownership among managers at a given rank, from a sample.

**Effective ownership (EO)** is what a player's points are worth to the
managers around you: the share who start him, plus an extra share for each who
captains him (and two extra for a triple captain). A player at 150% EO in the
top 10k gains the average top-10k manager one and a half times his points; not
owning him costs you exactly that much relative to them.

Picks carry this directly: every pick has a `multiplier` — 0 on the bench, 1
in the eleven, 2 as captain, 3 as triple captain, and 1 for the bench on a
Bench Boost. EO is the mean multiplier across managers, as a percentage.

**What counted, and what was chosen.** Once a gameweek's matches are played,
FPL rewrites the picks with automatic substitutions applied: a starter who
did not play is moved to the bench on multiplier 0, and if the captain did
not play the vice-captain carries the armband. The realised EO is right for
the gameweek just played. It is wrong as a guide to the next one: a player
picked by 80% of managers who then missed the match shows as started by 1%.
So the sample also rebuilds what each manager chose before the deadline,
from the `automatic_subs` list the same response carries.

**Why a sample.** The top 10k is 10,000 requests a gameweek at a respectful
rate — nearly three hours — and every band below it more. A random sample of
1,000 puts any ownership figure within about ±1.6 points (95%: ±3.1) of the
true value at a tenth of the cost. Managers are drawn a few per standings
page from randomly chosen pages, which costs fewer page requests; neighbours
in the standings are only loosely alike, so the loss of precision is small.
"""

from __future__ import annotations

import random
from dataclasses import dataclass

import pandas as pd

# The overall league, which every manager is in.
OVERALL_LEAGUE = 314

# Managers per standings page.
PAGE_SIZE = 50

# Managers taken from each sampled page.
PER_PAGE = 5

# Squad composition, for the template.
TEMPLATE_SHAPE = {"GKP": 2, "DEF": 5, "MID": 5, "FWD": 3}


@dataclass(frozen=True)
class Band:
    """A rank range to sample, and how many managers to take from it."""

    key: str
    label: str
    first: int
    last: int | None  # None: to the bottom of the league
    size: int

    def upper(self, total: int) -> int:
        """The last rank in the band, given how many managers there are."""
        return min(self.last, total) if self.last is not None else total

    def contains(self, rank: int, total: int) -> bool:
        """Whether a rank falls in this band."""
        return self.first <= rank <= self.upper(total)


# Disjoint on purpose: "managers near my rank" should mean managers like you,
# not a band dominated by the ones far above.
BANDS = (
    Band("top10k", "Top 10k", 1, 10_000, 1_000),
    Band("top100k", "10k to 100k", 10_001, 100_000, 1_000),
    Band("top1m", "100k to 1M", 100_001, 1_000_000, 1_000),
    Band("rest", "Below 1M", 1_000_001, None, 500),
)


def sample_pages(band: Band, total: int, rng: random.Random, per_page: int = PER_PAGE) -> list[int]:
    """Distinct standings pages to fetch for a band, chosen at random.

    Args:
        band: The rank range.
        total: Managers in the game, which bounds the last band.
        rng: Seeded, so a run can be reproduced.
        per_page: Managers to take from each page.

    Returns:
        Page numbers, sorted. Enough to supply `band.size` managers.
    """
    first_page = (band.first - 1) // PAGE_SIZE + 1
    last_page = (band.upper(total) - 1) // PAGE_SIZE + 1
    pages = range(first_page, last_page + 1)
    wanted = min(len(pages), -(-band.size // per_page))
    return sorted(rng.sample(pages, wanted))


def managers_from_page(
    rows: list[dict], band: Band, total: int, rng: random.Random, per_page: int = PER_PAGE
) -> list[int]:
    """A few random managers from one standings page, inside the band's ranks.

    Pages at a band's edges straddle its neighbour, so rows are filtered by
    rank before choosing.
    """
    inside = [row["entry"] for row in rows if band.contains(int(row["rank"]), total)]
    return rng.sample(inside, min(per_page, len(inside)))


def intended_multipliers(team: dict) -> dict[int, int]:
    """Each pick's multiplier as the manager set it, before automatic subs.

    Args:
        team: One picks response, possibly rewritten after the gameweek.

    Returns:
        Element id to multiplier: a player autosubbed off goes back into the
        eleven (with the armband, if he had it), the one who came on goes back
        to the bench, and a vice-captain who inherited the armband loses it.
        A response from before any subs comes back unchanged.
    """
    picks = team.get("picks", [])
    intended = {pick["element"]: int(pick["multiplier"]) for pick in picks}
    armband = 3 if team.get("active_chip") == "3xc" else 2
    captain = next((p["element"] for p in picks if p.get("is_captain")), None)
    vice = next((p["element"] for p in picks if p.get("is_vice_captain")), None)

    if captain is not None and intended.get(captain) != armband:
        # The captain did not play: FPL moved the armband to the vice.
        intended[captain] = armband
        if vice is not None and intended.get(vice) == armband:
            intended[vice] = 1

    for sub in team.get("automatic_subs") or []:
        came_on, went_off = sub.get("element_in"), sub.get("element_out")
        if came_on in intended:
            intended[came_on] = 0
        if went_off in intended:
            intended[went_off] = armband if went_off == captain else 1

    return intended


def ownership(picks: list[dict]) -> pd.DataFrame:
    """Ownership, starts, captaincy and EO per player, from managers' picks.

    Args:
        picks: One `/entry/{id}/event/{gw}/picks/` response per manager.

    Returns:
        One row per player id, all as percentages of the managers sampled:
        `owned`; `starting` and `eo` as they counted, after automatic subs;
        `selected` and `intended`, the same two as managers chose them; and
        `captain`, which the armband flag records as chosen either way.
    """
    managers = len(picks)
    columns = ["element", "owned", "starting", "captain", "eo", "selected", "intended"]
    if managers == 0:
        return pd.DataFrame(columns=columns)

    rows = []
    for team in picks:
        chosen = intended_multipliers(team)
        for pick in team["picks"]:
            rows.append(
                {
                    "element": pick["element"],
                    "owned": 1,
                    "starting": int(pick["multiplier"] > 0),
                    "captain": int(pick.get("is_captain", False)),
                    "multiplier": pick["multiplier"],
                    "selected": int(chosen[pick["element"]] > 0),
                    "intended": chosen[pick["element"]],
                }
            )
    frame = pd.DataFrame(rows).groupby("element", as_index=False).sum()
    frame["eo"] = frame.pop("multiplier")
    for column in ["owned", "starting", "captain", "eo", "selected", "intended"]:
        frame[column] = (frame[column] / managers * 100).round(1)

    return frame[columns].sort_values("eo", ascending=False).reset_index(drop=True)


def chances_at(snapshots: pd.DataFrame, moment: str) -> dict[int, float]:
    """Each player's chance of playing, as FPL flagged it at a moment.

    Args:
        snapshots: The price-and-status snapshots (data/snapshots), with
            `captured_at`, `id`, `status` and `chance_of_playing_next_round`.
        moment: ISO timestamp, such as a deadline.

    Returns:
        Player id to percent: the last snapshot at or before `moment`. An
        unflagged player ("a") is 100; a flag without a figure is 0.
    """
    if snapshots.empty:
        return {}
    before = snapshots[pd.to_datetime(snapshots["captured_at"], utc=True) <= pd.Timestamp(moment)]
    if before.empty:
        return {}
    latest = before.sort_values("captured_at").groupby("id").last()
    chance = pd.to_numeric(latest["chance_of_playing_next_round"], errors="coerce")
    chance = chance.where(latest["status"] != "a", 100.0).fillna(0.0)
    return {int(k): float(v) for k, v in chance.items()}


def chips_played(picks: list[dict]) -> dict[str, float]:
    """Share of managers playing each chip this gameweek, in percent."""
    if not picks:
        return {}
    counts = pd.Series([team.get("active_chip") for team in picks]).value_counts()
    return {str(chip): round(float(n) / len(picks) * 100, 1) for chip, n in counts.items()}


def template(frame: pd.DataFrame, positions: dict[int, str]) -> list[int]:
    """The template squad: the most-owned players at each position, 2/5/5/3.

    Args:
        frame: Output of ownership().
        positions: Player id to position.

    Returns:
        Fifteen player ids (fewer if a position is short), keepers first.
    """
    with_position = frame.assign(position=frame["element"].map(positions)).dropna(
        subset=["position"]
    )
    ids: list[int] = []
    for position, count in TEMPLATE_SHAPE.items():
        group = with_position[with_position["position"] == position]
        ids += group.nlargest(count, ["owned", "eo"])["element"].astype(int).tolist()
    return ids
