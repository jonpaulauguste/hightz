"""Forecasting tonight's price changes.

FPL moves a player's price once a night when enough managers have bought or
sold him since his last change, relative to how many own him. The thresholds
are unpublished and shift through the season, so instead of guessing them this
learns them: a gradient-boosted classifier over three outcomes (fall, hold,
rise), trained on every earlier night of samples (src.features.price_nights).

It is judged walk-forward, a night at a time, against two simpler ways of
saying who will move:

* **Transfer pressure**: the most net transfers over the last day, which is
  roughly what the price watch page has shown so far.
* **A learned threshold**: net transfers since the last change, as a share of
  owners, cut at whatever value best separated movers on earlier nights.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from itertools import pairwise

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

from src.features.price_nights import FEATURES

FALL, HOLD, RISE = -1, 0, 1

# Three weeks of nights before the first forecast is scored: before that the
# training set holds only a few dozen changes.
MIN_TRAIN_NIGHTS = 21

# Probability at which the model's yes/no call is yes.
CALL_AT = 0.5

# How many names a "most likely to rise / fall tonight" list carries.
TOP = 10


class PriceModel:
    """P(fall), P(hold), P(rise) for each player tonight."""

    def __init__(self, random_state: int = 0) -> None:
        """An unfitted model; `random_state` makes a re-run reproduce the same numbers."""
        self.classifier = HistGradientBoostingClassifier(
            max_iter=150,
            learning_rate=0.08,
            max_leaf_nodes=15,
            min_samples_leaf=40,
            l2_regularization=1.0,
            early_stopping=False,
            random_state=random_state,
        )

    def fit(self, train: pd.DataFrame) -> PriceModel:
        """Fit on earlier nights' rows (FEATURES and `target`)."""
        self.classifier.fit(train[FEATURES], train["target"])
        return self

    def predict_proba(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Columns `fall`, `hold`, `rise`; a class never seen in training is zero."""
        raw = self.classifier.predict_proba(frame[FEATURES])
        result = pd.DataFrame(0.0, index=frame.index, columns=["fall", "hold", "rise"])
        names = {FALL: "fall", HOLD: "hold", RISE: "rise"}
        for position, cls in enumerate(self.classifier.classes_):
            result[names[int(cls)]] = raw[:, position]
        return result


def threshold(train: pd.DataFrame, direction: int) -> float:
    """The cut on `net_share` that best separated earlier nights' movers in `direction`, by F1."""
    moved = (train["target"] == direction).to_numpy()
    values = train["net_share"].to_numpy() * direction
    best, best_f1 = np.inf, -1.0
    for cut in np.quantile(values[moved], np.linspace(0.02, 0.9, 45)) if moved.any() else []:
        predicted = values >= cut
        tp = (predicted & moved).sum()
        if tp == 0:
            continue
        f1 = 2 * tp / (predicted.sum() + moved.sum())
        if f1 > best_f1:
            best, best_f1 = float(cut), f1
    return best


@dataclass
class Counts:
    """Hits and misses for one way of calling one direction."""

    tp: int = 0
    fp: int = 0
    fn: int = 0
    top_hits: int = 0
    top_calls: int = 0

    def add(
        self, called: np.ndarray, moved: np.ndarray, ranked_hits: int, ranked_calls: int
    ) -> None:
        """Count one night: the yes/no calls, and the ranked list's hits and length."""
        self.tp += int((called & moved).sum())
        self.fp += int((called & ~moved).sum())
        self.fn += int((~called & moved).sum())
        self.top_hits += ranked_hits
        self.top_calls += ranked_calls

    @property
    def precision(self) -> float:
        """Share of yes calls that moved."""
        return self.tp / (self.tp + self.fp) if self.tp + self.fp else float("nan")

    @property
    def recall(self) -> float:
        """Share of moves that were called."""
        return self.tp / (self.tp + self.fn) if self.tp + self.fn else float("nan")

    @property
    def top_precision(self) -> float:
        """Share of ranked-list names that moved."""
        return self.top_hits / self.top_calls if self.top_calls else float("nan")


@dataclass
class Evaluation:
    """What a walk-forward run found, per method and direction."""

    nights: int = 0
    rows: int = 0
    methods: dict[str, dict[int, Counts]] = field(default_factory=dict)
    brier: dict[int, float] = field(default_factory=dict)
    brier_base: dict[int, float] = field(default_factory=dict)
    log_loss: float = float("nan")
    calibration: dict[int, list[tuple[float, float, int]]] = field(default_factory=dict)
    # Every scored probability and what happened, per direction.
    scored: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)

    def counts(self, method: str, direction: int) -> Counts:
        """The tally for one method and direction, created on first use."""
        return self.methods.setdefault(method, {}).setdefault(direction, Counts())


def _top(score: np.ndarray, moved: np.ndarray, k: int) -> tuple[int, int]:
    """Hits among the k highest scores. Fewer calls when fewer have any score."""
    order = np.argsort(-score)[:k]
    order = order[score[order] > 0]
    return int(moved[order].sum()), len(order)


def evaluate(
    table: pd.DataFrame, min_train: int = MIN_TRAIN_NIGHTS, top: int = TOP, refit: int = 7
) -> Evaluation:
    """Walk forward a night at a time: fit on earlier nights, score this one.

    The model is refitted every `refit` nights on every night before the one
    being scored; between refits the last fit is reused, which only ever makes
    it staler, never leakier. The threshold is refitted every night (it is
    cheap).

    Each method makes two kinds of call per direction: a yes/no for every
    player (the model at probability 0.5, the threshold at its cut, transfer
    pressure at the same number of calls the model made, so the two are
    compared like for like), and a ranked "top" list of `top` names.
    """
    result = Evaluation()
    nights = sorted(table["night"].unique())
    probs: dict[int, list[np.ndarray]] = {RISE: [], FALL: []}
    outcomes: dict[int, list[np.ndarray]] = {RISE: [], FALL: []}
    base: dict[int, list[float]] = {RISE: [], FALL: []}
    losses: list[np.ndarray] = []

    model: PriceModel | None = None
    for index in range(min_train, len(nights)):
        train = table[table["night"] < nights[index]]
        test = table[table["night"] == nights[index]]
        if model is None or (index - min_train) % refit == 0:
            model = PriceModel().fit(train)
        proba = model.predict_proba(test)
        result.nights += 1
        result.rows += len(test)

        truth = test["target"].to_numpy()
        picked = proba.to_numpy()[np.arange(len(test)), truth + 1]
        losses.append(-np.log(np.clip(picked, 1e-9, 1)))

        for direction, column in ((RISE, "rise"), (FALL, "fall")):
            moved = truth == direction
            p = proba[column].to_numpy()
            probs[direction].append(p)
            outcomes[direction].append(moved.astype(float))
            base[direction].append(float((train["target"] == direction).mean()))

            called = p >= CALL_AT
            result.counts("model", direction).add(called, moved, *_top(p, moved, top))

            share = test["net_share"].to_numpy() * direction
            cut = threshold(train, direction)
            result.counts("threshold", direction).add(
                share >= cut, moved, *_top(share - cut + 1e-9, moved, top)
            )

            pressure = test["net_24h"].to_numpy() * direction
            n_calls = max(int(called.sum()), 1)
            by_pressure = np.zeros(len(test), dtype=bool)
            by_pressure[np.argsort(-pressure)[:n_calls]] = True
            by_pressure &= pressure > 0
            result.counts("transfer pressure", direction).add(
                by_pressure, moved, *_top(pressure, moved, top)
            )

    for direction in (RISE, FALL):
        if not probs[direction]:
            continue
        p = np.concatenate(probs[direction])
        y = np.concatenate(outcomes[direction])
        # The base rate: the share of players who moved this way on earlier nights.
        rate = np.concatenate(
            [np.full(len(a), b) for a, b in zip(probs[direction], base[direction], strict=True)]
        )
        result.scored[direction] = (p, y)
        result.brier[direction] = float(((p - y) ** 2).mean())
        result.brier_base[direction] = float(((rate - y) ** 2).mean())
        bins = [0.0, 0.05, 0.2, 0.4, 0.6, 0.8, 1.01]
        cells = []
        for low, high in pairwise(bins):
            mask = (p >= low) & (p < high)
            if mask.sum():
                cells.append((float(p[mask].mean()), float(y[mask].mean()), int(mask.sum())))
        result.calibration[direction] = cells

    if losses:
        result.log_loss = float(np.concatenate(losses).mean())
    return result


# How a forecast is worded: the probability bands the page shows, each with
# the hit rate actually measured for it walk-forward. The raw probabilities
# are overconfident at the top (Experiment 10), so the page states the
# measured rate, not the model's number.
BANDS = ((0.5, 1.01), (0.2, 0.5), (0.05, 0.2))


def bands(evaluation: Evaluation, direction: int) -> list[dict]:
    """Observed hit rate in each probability band, from the walk-forward run."""
    if direction not in evaluation.scored:
        return []
    p, y = evaluation.scored[direction]
    out = []
    for low, high in BANDS:
        mask = (p >= low) & (p < high)
        out.append(
            {
                "from": low,
                "to": min(high, 1.0),
                "called": int(mask.sum()),
                "observed": round(float(y[mask].mean()), 3) if mask.any() else None,
            }
        )
    return out


def forecast(
    history: pd.DataFrame,
    tonight: pd.DataFrame,
    players: pd.DataFrame,
    top: int = TOP,
) -> dict:
    """Tonight's likeliest risers and fallers, with the evidence for trusting the list.

    Args:
        history: nights() over every sample so far.
        tonight: tonight() from the latest sample.
        players: `id`, `web_name`, `team`, `position`, `price`.
        top: How many names per list.

    Returns:
        The payload's `forecast` block, or an empty dict while there are too
        few nights to have tested it.
    """
    if history.empty or history["night"].nunique() <= MIN_TRAIN_NIGHTS:
        return {}

    evaluation = evaluate(history, top=top)
    model = PriceModel().fit(history)
    proba = model.predict_proba(tonight)
    names = players.set_index("id")

    def listing(direction: int, column: str) -> dict:
        counts = evaluation.counts("model", direction)
        pressure = evaluation.counts("transfer pressure", direction)
        measured = bands(evaluation, direction)
        p = proba[column].to_numpy()
        order = [i for i in np.argsort(-p)[:top] if p[i] >= BANDS[-1][0]]
        rows = []
        for i in order:
            pid = int(tonight["id"].iloc[i])
            if pid not in names.index:
                continue
            band = next((b for b in measured if b["from"] <= p[i] < b["to"] + 1e-9), None)
            meta = names.loc[pid]
            rows.append(
                {
                    "id": pid,
                    "web_name": meta["web_name"],
                    "team": meta["team"],
                    "position": meta["position"],
                    "price": float(meta["price"]),
                    "probability": round(float(p[i]), 3),
                    "observed": band["observed"] if band else None,
                }
            )
        return {
            "players": rows,
            "moves": counts.tp + counts.fn,
            "caught": counts.top_hits,
            "caught_by_pressure": pressure.top_hits,
            "bands": measured,
        }

    return {
        "as_of": pd.Timestamp(tonight["captured_at"].max()).isoformat(),
        "nights_tested": evaluation.nights,
        "top": top,
        "rise": listing(RISE, "rise"),
        "fall": listing(FALL, "fall"),
    }
