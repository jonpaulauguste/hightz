"""Effective ownership from sampled picks.

EO is defined by FPL's own multipliers, so these pin the arithmetic against
hand-counted cases, and the sampler against its bands' edges.
"""

import random
from itertools import pairwise

import pandas as pd
import pytest

from src.features.eo import (
    BANDS,
    PAGE_SIZE,
    Band,
    chances_at,
    chips_played,
    managers_from_page,
    ownership,
    sample_pages,
    template,
)


def team(*picks, chip=None, subs=(), vice=None):
    """A picks response: (element, multiplier, is_captain) triples.

    `subs` are (element_in, element_out) pairs, as FPL lists automatic
    substitutions once a gameweek has been played; `vice` is the vice-captain.
    """
    return {
        "active_chip": chip,
        "automatic_subs": [{"element_in": i, "element_out": o} for i, o in subs],
        "picks": [
            {"element": e, "multiplier": m, "is_captain": c, "is_vice_captain": e == vice}
            for e, m, c in picks
        ],
    }


class TestOwnership:
    """The four numbers the page shows per player."""

    def test_captaincy_counts_double_and_the_bench_counts_nothing(self):
        picks = [
            team((1, 2, True), (2, 1, False), (3, 0, False)),
            team((1, 1, False), (2, 2, True), (3, 0, False)),
        ]
        frame = ownership(picks).set_index("element")

        assert frame.loc[1, "eo"] == 150.0  # (2 + 1) / 2
        assert frame.loc[1, "owned"] == 100.0
        assert frame.loc[1, "captain"] == 50.0
        assert frame.loc[3, "eo"] == 0.0
        assert frame.loc[3, "starting"] == 0.0

    def test_a_triple_captain_counts_triple(self):
        frame = ownership([team((1, 3, True)), team((2, 1, False))]).set_index("element")
        assert frame.loc[1, "eo"] == 150.0

    def test_a_bench_boost_starts_the_bench(self):
        frame = ownership([team((9, 1, False), chip="bboost")]).set_index("element")
        assert frame.loc[9, "starting"] == 100.0

    def test_nobody_sampled_is_an_empty_table(self):
        assert ownership([]).empty

    def test_an_autosubbed_starter_counts_as_selected_but_not_as_started(self):
        """The João Pedro case: picked by his owners, did not play, benched by FPL."""
        subbed = team((1, 2, True), (7, 0, False), (8, 1, False), subs=[(8, 7)])
        benched = team((1, 2, True), (7, 0, False), (8, 1, False))
        frame = ownership([subbed, benched]).set_index("element")

        assert frame.loc[7, "starting"] == 0.0  # what counted
        assert frame.loc[7, "selected"] == 50.0  # what was chosen
        assert frame.loc[7, "intended"] == 50.0
        assert frame.loc[8, "selected"] == 50.0  # on for one, chosen by the other

    def test_a_captain_who_did_not_play_gets_his_armband_back(self):
        # FPL moved the armband to the vice (4) and autosubbed the captain off.
        played = team((1, 0, True), (4, 2, False), (9, 1, False), subs=[(9, 1)], vice=4)
        frame = ownership([played]).set_index("element")

        assert frame.loc[1, "intended"] == 200.0
        assert frame.loc[4, "intended"] == 100.0
        assert frame.loc[9, "intended"] == 0.0
        assert frame.loc[4, "eo"] == 200.0  # realised: the vice's points were doubled

    def test_a_triple_captain_who_did_not_play_was_still_chosen_three_times(self):
        played = team((1, 0, True), (4, 3, False), subs=[(5, 1)], vice=4, chip="3xc")
        played["picks"].append({"element": 5, "multiplier": 1, "is_captain": False})
        frame = ownership([played]).set_index("element")

        assert frame.loc[1, "intended"] == 300.0
        assert frame.loc[4, "intended"] == 100.0


class TestChancesAt:
    """Availability as FPL flagged it at a deadline, from the snapshots."""

    def test_the_last_snapshot_before_the_moment_wins(self):
        snapshots = pd.DataFrame(
            [
                {
                    "captured_at": "2026-09-15T00:00:00+00:00",
                    "id": 1,
                    "status": "a",
                    "chance_of_playing_next_round": None,
                },
                {
                    "captured_at": "2026-09-17T00:00:00+00:00",
                    "id": 1,
                    "status": "d",
                    "chance_of_playing_next_round": 75.0,
                },
                {
                    "captured_at": "2026-09-20T00:00:00+00:00",
                    "id": 1,
                    "status": "a",
                    "chance_of_playing_next_round": None,
                },
                {
                    "captured_at": "2026-09-17T00:00:00+00:00",
                    "id": 2,
                    "status": "i",
                    "chance_of_playing_next_round": None,
                },
            ]
        )
        chances = chances_at(snapshots, "2026-09-18T17:30:00Z")

        assert chances == {1: 75.0, 2: 0.0}

    def test_an_unflagged_player_is_certain(self):
        snapshots = pd.DataFrame(
            [
                {
                    "captured_at": "2026-09-01T00:00:00+00:00",
                    "id": 3,
                    "status": "a",
                    "chance_of_playing_next_round": None,
                }
            ]
        )
        assert chances_at(snapshots, "2026-09-02T00:00:00Z") == {3: 100.0}


def test_chips_are_shares_of_managers():
    played = chips_played([team(chip="wildcard"), team(), team(), team(chip="wildcard")])
    assert played == {"wildcard": 50.0}


class TestSampling:
    """Drawing managers from a band's ranks, and only its ranks."""

    def test_pages_stay_inside_the_band(self):
        band = Band("mid", "Mid", 10_001, 100_000, 1_000)
        pages = sample_pages(band, 11_000_000, random.Random(0))

        assert len(pages) == len(set(pages)) == 200
        assert min(pages) >= 10_001 // PAGE_SIZE
        assert max(pages) <= 100_000 // PAGE_SIZE

    def test_a_small_band_never_asks_for_more_pages_than_it_has(self):
        band = Band("tiny", "Tiny", 1, 100, 1_000)
        assert sample_pages(band, 11_000_000, random.Random(0)) == [1, 2]

    def test_rows_outside_the_band_are_never_chosen(self):
        band = Band("top", "Top", 1, 10_000, 1_000)
        rows = [{"entry": rank, "rank": rank} for rank in range(9_976, 10_026)]
        chosen = managers_from_page(rows, band, 11_000_000, random.Random(1), per_page=50)

        assert chosen and max(chosen) <= 10_000

    def test_the_bands_do_not_overlap(self):
        for upper, lower in pairwise(BANDS):
            assert upper.last is not None
            assert lower.first == upper.last + 1


def test_the_template_is_the_most_owned_at_each_position():
    picks = [team((1, 1, False), (2, 0, False), (3, 1, False))] * 3 + [team((4, 1, False))]
    positions = {1: "GKP", 2: "GKP", 3: "FWD", 4: "GKP"}
    squad = template(ownership(picks), positions)

    assert squad[:2] == [1, 2]  # keepers first, by ownership
    assert 4 not in squad  # a third keeper does not fit
    assert squad[-1] == 3


@pytest.mark.parametrize("band", BANDS)
def test_every_band_contains_its_own_edges(band):
    total = 11_000_000
    assert band.contains(band.first, total)
    assert band.contains(band.upper(total), total)
