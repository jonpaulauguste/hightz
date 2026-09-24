"""Effective ownership from sampled picks.

EO is defined by FPL's own multipliers, so these pin the arithmetic against
hand-counted cases, and the sampler against its bands' edges.
"""

import random
from itertools import pairwise

import pytest

from src.features.eo import (
    BANDS,
    PAGE_SIZE,
    Band,
    chips_played,
    managers_from_page,
    ownership,
    sample_pages,
    template,
)


def team(*picks, chip=None):
    """A picks response: (element, multiplier, is_captain) triples."""
    return {
        "active_chip": chip,
        "picks": [{"element": e, "multiplier": m, "is_captain": c} for e, m, c in picks],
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
