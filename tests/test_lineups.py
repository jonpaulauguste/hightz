"""Predicted elevens: the matrix, the weights, the shape and the deputies."""

import pandas as pd
import pytest

from src.models.lineups import (
    deputies,
    last_shape,
    predict_xi,
    start_matrix,
    start_probability,
)


def rows_for(matches: list[list[int]], squad: list[int]) -> pd.DataFrame:
    """One team's rows: `matches` lists the starters of each match, oldest first."""
    rows = []
    for round_, starters in enumerate(matches, start=1):
        for player in squad:
            rows.append(
                {
                    "fixture": round_,
                    "round": round_,
                    "player_key": player,
                    "starts": int(player in starters),
                }
            )
    return pd.DataFrame(rows)


def positions(**classes) -> pd.Series:
    return pd.Series({pid: pos for pos, ids in classes.items() for pid in ids})


class TestStartMatrix:
    """Who started which match."""

    def test_rows_are_matches_oldest_first(self):
        matrix = start_matrix(rows_for([[1], [2]], [1, 2]))
        assert matrix.index.tolist() == [1, 2]
        assert matrix.loc[1, 1] == 1 and matrix.loc[1, 2] == 0


class TestStartProbability:
    """Recency weighting."""

    def test_the_last_match_carries_the_most_weight(self):
        matrix = start_matrix(rows_for([[1], [1], [2]], [1, 2]))
        p = start_probability(matrix, (0.6, 0.3, 0.1))
        assert p[2] == pytest.approx(0.6)
        assert p[1] == pytest.approx(0.4)

    def test_weights_renormalise_when_there_are_fewer_matches(self):
        matrix = start_matrix(rows_for([[1]], [1]))
        assert start_probability(matrix, (0.6, 0.3, 0.1))[1] == pytest.approx(1.0)


def test_the_shape_is_the_last_elevens():
    pos = positions(GKP=[1], DEF=[2, 3, 4], MID=[5, 6, 7, 8, 9], FWD=[10, 11, 12])
    matrix = start_matrix(rows_for([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], list(range(1, 13))))
    assert last_shape(matrix, pos) == {"GKP": 1, "DEF": 3, "MID": 5, "FWD": 2}


class TestPredictXI:
    """Filling the shape with the likeliest starters."""

    pos = positions(GKP=[1, 20], DEF=[2, 3, 4, 5, 21], MID=[6, 7, 8, 9, 22], FWD=[10, 11, 23])

    def test_keeps_the_shape_and_picks_the_likeliest(self):
        p = pd.Series({i: 0.9 for i in range(1, 12)} | {20: 0.1, 21: 0.2, 22: 0.3, 23: 0.1})
        xi = predict_xi(p, self.pos, {"GKP": 1, "DEF": 4, "MID": 4, "FWD": 2})
        assert sorted(xi) == list(range(1, 12))

    def test_a_short_class_is_filled_from_the_rest_of_the_outfield(self):
        p = pd.Series({i: 0.9 for i in range(1, 12)} | {22: 0.5})
        xi = predict_xi(p, self.pos, {"GKP": 1, "DEF": 4, "MID": 4, "FWD": 4})
        assert len(xi) == 11


def test_a_deputy_is_whoever_starts_when_the_regular_does_not():
    pos = positions(MID=[1, 2, 3])
    # Player 1 starts four, misses the fifth; player 2 only ever starts then.
    matrix = start_matrix(rows_for([[1, 3], [1, 3], [1, 3], [1, 3], [2, 3]], [1, 2, 3]))
    found = deputies(matrix, pos)

    assert found[1].player == 2
    assert found[1].matches == 1
    assert 3 not in found  # never missed a match, so nothing to learn
