"""Each player's price and ownership over the season, one point a day.

The snapshots are taken every three hours, which is the right resolution for
catching the transfer rush before a price change and far too fine for a
season-long chart. So each day keeps its last sample: the price and ownership
a player ended that day on.

A player with no sample on a day (signed later, or a gap in the sampling)
gets a null there, which the chart draws as a break rather than inventing a
value.
"""

from __future__ import annotations

import pandas as pd


def daily_history(snapshots: pd.DataFrame) -> dict:
    """Price (in £m) and ownership (%) per player per day.

    Args:
        snapshots: Rows with `captured_at` (UTC datetimes), `id`, `now_cost`
            (in tenths of a million, as FPL stores it) and
            `selected_by_percent`.

    Returns:
        {"days": [ISO dates], "players": {id: {"price": [...], "own": [...]}}},
        each list aligned with `days`.
    """
    if snapshots.empty:
        return {"days": [], "players": {}}

    frame = snapshots.assign(day=snapshots["captured_at"].dt.strftime("%Y-%m-%d"))
    last = frame.sort_values("captured_at").groupby(["id", "day"], as_index=False).last()
    days = sorted(last["day"].unique())

    price = last.pivot(index="id", columns="day", values="now_cost").reindex(columns=days)
    own = last.pivot(index="id", columns="day", values="selected_by_percent").reindex(columns=days)

    def values(row: pd.Series, scale: float, places: int) -> list[float | None]:
        return [None if pd.isna(v) else round(float(v) / scale, places) for v in row]

    return {
        "days": days,
        "players": {
            int(pid): {"price": values(price.loc[pid], 10, 1), "own": values(own.loc[pid], 1, 1)}
            for pid in price.index
        },
    }
