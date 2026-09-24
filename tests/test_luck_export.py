"""Tests for the per-player luck export behind the player pages (scripts/luck.py)."""

import pandas as pd
import pytest

from scripts.luck import all_players
from tests.test_luck import player_row


def test_every_outfield_player_is_exported_and_keepers_are_not():
    rows = pd.DataFrame(
        [
            player_row(1, "GKP"),
            player_row(2, "DEF"),
            player_row(3, "MID", goals=1, xg=0.3),
            player_row(4, "FWD", xg=0.8),
        ]
    )

    exported = all_players(rows, ratio=1.0)

    assert sorted(exported) == [2, 3, 4]


def test_the_tail_follows_the_direction_of_the_gap():
    """Over-performers get P(at least this well), under-performers P(this badly or worse)."""
    rows = pd.DataFrame([player_row(1, "MID", goals=2, xg=0.4), player_row(2, "FWD", xg=2.0)])

    exported = all_players(rows, ratio=1.0)

    lucky, unlucky = exported[1], exported[2]
    assert lucky["gap"] > 0 and unlucky["gap"] < 0
    # Two goals from 0.4 xG is rare; so is a blank from 2.0 xG (e^-2, about 0.14).
    assert lucky["p"] < 0.1
    assert unlucky["p"] == pytest.approx(0.1353, abs=0.001)
