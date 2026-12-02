"""One row per player per price-change night, from the three-hourly snapshots.

FPL changes prices once a night. In the snapshots that shows up as a jump in
`now_cost` between the ~21:00 UTC sample and the ~00:20 UTC one, every night
of the season so far, so a "night" is defined from the data rather than from a
clock: a pair of consecutive samples, the later one taken between 00:00 and
05:00 UTC, the earlier one on the previous day and at least two hours before.

Each row carries what was knowable at the earlier sample and, as the target,
whether the price then rose (+1), fell (-1) or held (0).

The one feature that needs care is **net transfers since the player's last
price change**, which is what FPL's (unpublished) algorithm is widely
understood to run on. FPL only exposes transfers *this gameweek*
(`transfers_in_event`, `transfers_out_event`), and those counters reset at
every deadline. So the running total is rebuilt from sample-to-sample
increments: a counter that went down has been reset, and its new value is the
increment. The total restarts at zero whenever the price moves.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# The later sample of a night falls in this UTC window.
NIGHT_HOURS = range(0, 5)
# And the earlier one at least this long before it, so two samples taken
# minutes apart never pass for a night.
MIN_GAP = pd.Timedelta(hours=2)


def _increment(counter: pd.Series, by: pd.Series) -> pd.Series:
    """Sample-to-sample increase in a per-gameweek counter, through resets."""
    previous = counter.groupby(by).shift()
    step = counter - previous
    # A fall means the gameweek rolled over and the counter restarted. A
    # player's first sample has nothing before it to count from.
    return step.where(step.isna() | (step >= 0), counter).fillna(0)


def player_timeline(snapshots: pd.DataFrame) -> pd.DataFrame:
    """Every sample for every player, with running totals since the last price change.

    Args:
        snapshots: Rows of data/snapshots/*.csv, `captured_at` as UTC datetimes.

    Returns:
        The samples ordered by player and time, with `net_step` (net transfers
        since the previous sample), `price_step` (tenths of a million), and
        `net_since_change`, `hours_since_change`, `last_change` (+1/-1/0).
    """
    frame = snapshots.sort_values(["id", "captured_at"]).reset_index(drop=True).copy()
    for column in ("transfers_in_event", "transfers_out_event", "now_cost", "selected_by_percent"):
        frame[column] = pd.to_numeric(frame[column], errors="coerce").fillna(0)

    by = frame["id"]
    frame["net_step"] = _increment(frame["transfers_in_event"], by) - _increment(
        frame["transfers_out_event"], by
    )
    frame["price_step"] = frame.groupby("id")["now_cost"].diff().fillna(0)

    # A new segment starts at every price change, and the running total
    # restarts there. The step that carries the change is left out of the new
    # segment: those transfers were made before it, and are what caused it.
    changed = frame["price_step"] != 0
    segment = changed.astype(int).groupby(by).cumsum()
    counted = frame["net_step"].where(~changed, 0)
    frame["net_since_change"] = counted.groupby([by, segment]).cumsum()

    start = frame.groupby([by, segment])["captured_at"].transform("first")
    frame["hours_since_change"] = (frame["captured_at"] - start) / pd.Timedelta(hours=1)
    direction = np.sign(frame["price_step"]).where(changed)
    frame["last_change"] = direction.groupby(by).ffill().fillna(0)
    return frame


def nights(snapshots: pd.DataFrame, deadlines: pd.Series | None = None) -> pd.DataFrame:
    """The modelling table: one row per player per night.

    Args:
        snapshots: Rows of data/snapshots/*.csv, `captured_at` as UTC datetimes.
        deadlines: Gameweek deadlines as UTC datetimes, for the timing
            features. Without them those features are missing (NaN), which
            the model tolerates.

    Returns:
        One row per player per night with the features below, `night` (the
        date of the later sample) and `target` in {-1, 0, 1}. Players without
        a sample at both ends of a night are left out of it.
    """
    timeline = player_timeline(snapshots)
    times = pd.Series(sorted(timeline["captured_at"].unique()))
    pairs = pd.DataFrame({"before": times.shift(), "after": times}).dropna()
    pairs = pairs[
        pairs["after"].dt.hour.isin(NIGHT_HOURS)
        & (pairs["after"] - pairs["before"] >= MIN_GAP)
        # The earlier sample is the evening before: the 00:20 -> 03:00 pair
        # sits inside one night, not across one.
        & (pairs["before"].dt.normalize() < pairs["after"].dt.normalize())
    ]

    rows = []
    indexed = timeline.set_index(["captured_at", "id"])
    day = pd.Timedelta(hours=24)
    for before, after in zip(pairs["before"], pairs["after"], strict=True):
        start = indexed.loc[before]
        end = indexed.loc[after][["now_cost"]].rename(columns={"now_cost": "cost_after"})
        night = start.join(end, how="inner")

        # Net transfers over the last day, from the samples in it.
        recent = timeline[
            (timeline["captured_at"] > before - day) & (timeline["captured_at"] <= before)
        ]
        night["net_24h"] = recent.groupby("id")["net_step"].sum().reindex(night.index).fillna(0)

        night["target"] = np.sign(night["cost_after"] - night["now_cost"]).astype(int)
        night["night"] = pd.Timestamp(after).normalize()
        night["captured_at"] = before
        rows.append(night.reset_index())

    if not rows:
        return pd.DataFrame()

    table = pd.concat(rows, ignore_index=True)
    return add_features(table, deadlines)


def tonight(snapshots: pd.DataFrame, deadlines: pd.Series | None = None) -> pd.DataFrame:
    """Features for every player at the latest sample, to forecast the coming night.

    Built from the same timeline as the training rows, so the running totals
    mean the same thing. Taken from whatever time the latest sample is; the
    training rows are ~21:00 samples, so an afternoon forecast sees fewer of
    the day's transfers than the one that settles it.
    """
    timeline = player_timeline(snapshots)
    latest = timeline["captured_at"].max()
    rows = timeline[timeline["captured_at"] == latest].copy()
    day = timeline[timeline["captured_at"] > latest - pd.Timedelta(hours=24)]
    rows["net_24h"] = rows["id"].map(day.groupby("id")["net_step"].sum()).fillna(0)
    rows["night"] = (latest + pd.Timedelta(hours=6)).normalize()
    return add_features(rows.reset_index(drop=True), deadlines)


# How many managers a percentage point of ownership is. FPL has around eleven
# million teams; the exact figure moves through the season and only scales the
# ratios below, which the model learns from rather than reads literally.
MANAGERS = 11_000_000


def add_features(table: pd.DataFrame, deadlines: pd.Series | None = None) -> pd.DataFrame:
    """Ratios, flags and timing derived from the raw sample columns.

    Two kinds of context beyond the player's own numbers:

    * **The market.** How many transfers it takes to move a price is a share
      of owners, but how many transfers happen at all swings with the
      calendar: a Friday before a deadline is several times busier than a
      Tuesday. Each player's net transfers as a share of the whole night's
      movement says how much of that night's attention he took.
    * **The deadline.** Hours since the last one and until the next.
    """
    frame = table.copy()
    owners = (frame["selected_by_percent"].clip(lower=0.05) / 100) * MANAGERS
    frame["owners"] = owners
    frame["net_share"] = frame["net_since_change"] / owners
    frame["net_24h_share"] = frame["net_24h"] / owners
    frame["flagged"] = (frame["status"].astype(str) != "a").astype(int)
    default = pd.Series(np.where(frame["flagged"] == 1, 0, 100), index=frame.index)
    frame["chance"] = pd.to_numeric(frame["chance_of_playing_next_round"], errors="coerce").fillna(
        default
    )
    frame["price"] = frame["now_cost"] / 10
    frame["changes_this_gw"] = pd.to_numeric(frame["cost_change_event"], errors="coerce").fillna(0)

    volume = frame.groupby("night")["net_24h"].transform(lambda s: s.abs().sum()).replace(0, np.nan)
    frame["net_24h_vs_market"] = frame["net_24h"] / volume
    frame["net_vs_market"] = frame["net_since_change"] / volume

    frame["hours_to_deadline"] = np.nan
    frame["hours_since_deadline"] = np.nan
    if deadlines is not None and len(deadlines):
        times = pd.to_datetime(frame["captured_at"], utc=True)
        ordered = pd.Series(sorted(pd.to_datetime(deadlines, utc=True)))
        index = np.searchsorted(ordered.to_numpy(), times.to_numpy())
        upcoming = ordered.reindex(index).to_numpy()
        previous = ordered.reindex(index - 1).to_numpy()
        frame["hours_to_deadline"] = (upcoming - times.to_numpy()) / np.timedelta64(1, "h")
        frame["hours_since_deadline"] = (times.to_numpy() - previous) / np.timedelta64(1, "h")
    return frame


FEATURES = [
    "net_since_change",
    "net_share",
    "net_24h",
    "net_24h_share",
    "selected_by_percent",
    "hours_since_change",
    "last_change",
    "flagged",
    "chance",
    "price",
    "changes_this_gw",
    "net_24h_vs_market",
    "net_vs_market",
    "hours_to_deadline",
    "hours_since_deadline",
]
