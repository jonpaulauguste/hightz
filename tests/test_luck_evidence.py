"""The history test behind the luck page's claims.

Pinned: windows never cross a summer and never overlap, and the regression
reads a gap that carries no information as carrying none.
"""

import numpy as np
import pandas as pd
import pytest

from src.models.luck_evidence import summarise, windows


def test_windows_do_not_cross_seasons_or_overlap():
    rows = pd.DataFrame(
        [{"season": s, "round": r} for s in ("2023-24", "2024-25") for r in range(1, 14)]
    )
    pairs = windows(rows, window=6)

    assert len(pairs) == 2  # 13 rounds: one (1-6, 7-12) pair per season
    for season, past, future in pairs:
        assert set(past["season"]) == set(future["season"]) == {season}
        assert past["round"].max() < future["round"].min()
        assert sorted(past["round"].unique()) == list(range(1, 7))


def test_a_season_too_short_for_two_windows_gives_nothing():
    rows = pd.DataFrame([{"season": "2026-27", "round": r} for r in range(1, 6)])
    assert windows(rows, window=6) == []


def synthetic(noise_carries: float, n: int = 4000, seed: int = 0) -> pd.DataFrame:
    """Players whose next window follows xPts, plus some share of the old gap."""
    rng = np.random.default_rng(seed)
    xpts = rng.normal(4, 1, n)
    gap = rng.normal(0, 1, n)
    nxt = 1 + 0.5 * xpts + noise_carries * 0.5 * gap + rng.normal(0, 0.5, n)
    return pd.DataFrame(
        {
            "pts90": xpts + gap,
            "xpts90": xpts,
            "gap90": gap,
            "pts90_next": nxt,
            "gap90_next": rng.normal(0, 1, n),
        }
    )


def teams_frame() -> pd.DataFrame:
    rng = np.random.default_rng(1)
    return pd.DataFrame(
        {
            "cs_rate": rng.uniform(0, 1, 50),
            "xcs_rate": rng.uniform(0, 1, 50),
            "gap_rate": rng.normal(0, 0.2, 50),
            "cs_rate_next": rng.uniform(0, 1, 50),
            "gap_rate_next": rng.normal(0, 0.2, 50),
        }
    )


def test_pure_luck_carries_over_nothing():
    evidence = summarise(synthetic(0.0), teams_frame(), ["x"], 1.4)

    assert evidence.carry_over == pytest.approx(0, abs=0.05)
    assert abs(evidence.gap_coef) < 2 * evidence.gap_se + 0.01


def test_real_skill_shows_up_as_carry_over():
    evidence = summarise(synthetic(1.0), teams_frame(), ["x"], 1.4)

    assert evidence.carry_over == pytest.approx(1.0, abs=0.05)


def test_deciles_run_from_unluckiest_to_luckiest():
    evidence = summarise(synthetic(0.0), teams_frame(), ["x"], 1.4)
    gaps = [row["gap90"] for row in evidence.deciles]

    assert len(gaps) == 10
    assert gaps == sorted(gaps)
