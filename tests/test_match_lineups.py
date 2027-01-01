"""Real lineups from the match feed: what is trusted, stored and retried."""

import copy
import json
import logging
import sqlite3

import pytest
import requests

from src.ingestion import archive, match_lineups
from src.ingestion.fpl_client import FPLClient
from src.ingestion.match_lineups import (
    finished_fixtures,
    load_store,
    parse_lineups,
    season_label,
    update_store,
)


def team(team_id: int, formation: str = "4-2-3-1", first: int = 100) -> dict:
    """One side of a feed response, with ids counted up from `first`."""
    ids = iter(range(first, first + 11))
    sizes = [1, *(int(n) for n in formation.split("-"))]
    lines = [[str(next(ids)) for _ in range(size)] for size in sizes]
    return {
        "players": [{"id": pid, "position": "x"} for line in lines for pid in line],
        "teamId": str(team_id),
        "formation": {"formation": formation, "teamId": str(team_id), "lineup": lines, "subs": []},
    }


def payload() -> dict:
    return {"home_team": team(3), "away_team": team(54, "3-4-2-1", first=200)}


EMPTY = {
    "home_team": {"players": [], "teamId": "3", "formation": {}},
    "away_team": {"players": [], "teamId": "54", "formation": {}},
}


def fixture(code: int, round_: int = 1, teams: tuple[int, int] = (3, 54)) -> dict:
    return {
        "code": code,
        "round": round_,
        "kickoff": f"2026-08-{code:02d}T14:00:00Z",
        "teams": teams,
    }


class TestParse:
    """Only two complete elevens that match their formations are trusted."""

    def test_keeps_codes_formation_and_lines_in_order(self):
        parsed = parse_lineups(payload())
        assert parsed[3] == {
            "formation": "4-2-3-1",
            "lines": [[100], [101, 102, 103, 104], [105, 106], [107, 108, 109], [110]],
        }
        assert parsed[54]["formation"] == "3-4-2-1"

    def test_a_match_without_lineups_is_none(self):
        assert parse_lineups(EMPTY) is None

    @pytest.mark.parametrize(
        "junk", [None, [], {}, "busy", {"home_team": None, "away_team": []}, {"home_team": {}}]
    )
    def test_junk_is_none(self, junk):
        assert parse_lineups(junk) is None

    @pytest.mark.parametrize("side", ["home_team", "away_team"])
    def test_ten_men_is_none(self, side):
        broken = payload()
        broken[side]["formation"]["lineup"][1].pop()
        assert parse_lineups(broken) is None

    def test_the_same_player_twice_is_none(self):
        broken = payload()
        broken["home_team"]["formation"]["lineup"][4] = ["101"]
        assert parse_lineups(broken) is None

    def test_a_player_on_both_sides_is_none(self):
        broken = payload()
        broken["away_team"] = team(54, first=110)
        assert parse_lineups(broken) is None

    def test_lines_that_do_not_spell_the_formation_are_none(self):
        broken = payload()
        broken["home_team"]["formation"]["formation"] = "4-3-3"
        assert parse_lineups(broken) is None

    @pytest.mark.parametrize("sizes", [(5, 5), (4, 4, 2, 0), (10,)])
    def test_lines_no_side_lines_up_in_are_none(self, sizes):
        # The export has a role for every line, so these must never reach the store.
        broken = payload()
        broken["home_team"] = team(3, "-".join(str(n) for n in sizes))
        assert parse_lineups(broken) is None

    def test_two_keepers_are_none(self):
        broken = payload()
        lines = broken["home_team"]["formation"]["lineup"]
        lines[0].append(lines[1].pop())
        broken["home_team"]["formation"]["formation"] = "3-2-3-1"
        assert parse_lineups(broken) is None

    def test_a_side_playing_itself_is_none(self):
        broken = payload()
        broken["away_team"]["teamId"] = "3"
        assert parse_lineups(broken) is None

    def test_an_id_that_is_not_a_number_is_none(self):
        broken = payload()
        broken["home_team"]["formation"]["lineup"][4] = ["abc"]
        assert parse_lineups(broken) is None


class TestStore:
    """Fetch what is missing, keep what is good, survive what is not."""

    def test_writes_one_match_per_line_and_nothing_but_codes(self, tmp_path):
        path = tmp_path / "formations" / "2026-27.json"
        assert update_store(path, [fixture(2), fixture(1)], lambda code: payload()) == 2

        stored = load_store(path)
        assert [m["code"] for m in stored] == [1, 2]
        assert set(stored[0]) == {"code", "round", "kickoff", "teams"}
        assert set(stored[0]["teams"]["3"]) == {"formation", "lines"}
        assert sum('"code"' in line for line in path.read_text().splitlines()) == 2

    def test_stored_matches_are_not_fetched_again(self, tmp_path):
        path = tmp_path / "s.json"
        update_store(path, [fixture(1)], lambda code: payload())
        line = path.read_text().splitlines()[1]
        asked = []

        def fetch(code):
            asked.append(code)
            return payload()

        assert update_store(path, [fixture(1), fixture(2)], fetch) == 1
        assert asked == [2]
        assert path.read_text().splitlines()[1].rstrip(",") == line

    def test_an_empty_response_is_logged_and_retried_next_run(self, tmp_path, caplog):
        path = tmp_path / "s.json"
        with caplog.at_level(logging.WARNING):
            assert update_store(path, [fixture(1)], lambda code: EMPTY) == 0
        assert "1" in caplog.text
        assert load_store(path) == []
        assert update_store(path, [fixture(1)], lambda code: payload()) == 1

    def test_the_wrong_clubs_are_not_stored(self, tmp_path):
        path = tmp_path / "s.json"
        assert update_store(path, [fixture(1, teams=(3, 7))], lambda code: payload()) == 0

    def test_one_failure_does_not_stop_the_rest(self, tmp_path, caplog):
        def fetch(code):
            if code == 2:
                raise requests.ConnectionError("down")
            return payload()

        path = tmp_path / "s.json"
        with caplog.at_level(logging.WARNING):
            assert update_store(path, [fixture(c) for c in (1, 2, 3)], fetch) == 2
        assert "down" in caplog.text

    def test_a_dead_feed_is_given_up_on(self, tmp_path, caplog):
        asked = []

        def fetch(code):
            asked.append(code)
            raise requests.ConnectionError("down")

        with caplog.at_level(logging.WARNING):
            assert update_store(tmp_path / "s.json", [fixture(c) for c in range(1, 21)], fetch) == 0
        assert len(asked) == match_lineups.MAX_FAILURES_IN_A_ROW
        assert "giving up" in caplog.text

    def test_a_feed_that_answers_with_nothing_useful_is_given_up_on(self, tmp_path):
        asked = []

        def fetch(code):
            asked.append(code)
            return {}

        update_store(tmp_path / "s.json", [fixture(c) for c in range(1, 31)], fetch)
        assert len(asked) == match_lineups.MAX_UNUSABLE_IN_A_ROW

    def test_a_crash_keeps_what_was_fetched(self, tmp_path):
        def fetch(code):
            if code == 2:
                raise KeyboardInterrupt
            return payload()

        path = tmp_path / "s.json"
        with pytest.raises(KeyboardInterrupt):
            update_store(path, [fixture(1), fixture(2)], fetch)
        assert [m["code"] for m in load_store(path)] == [1]

    def test_a_failed_write_leaves_the_old_file(self, tmp_path, monkeypatch):
        path = tmp_path / "s.json"
        update_store(path, [fixture(1)], lambda code: payload())
        before = path.read_bytes()

        def refuse(*_args, **_kwargs):
            raise OSError("disk full")

        monkeypatch.setattr(match_lineups.os, "replace", refuse)
        with pytest.raises(OSError, match="disk full"):
            update_store(path, [fixture(1), fixture(2)], lambda code: payload())
        assert path.read_bytes() == before
        assert list(tmp_path.iterdir()) == [path]

    def test_nothing_stored_yet_is_an_empty_list(self, tmp_path):
        assert load_store(tmp_path / "none.json") == []


def test_the_season_runs_from_summer_to_summer():
    assert season_label("2026-08-21T19:00:00Z") == "2026-27"
    assert season_label("2027-05-23T15:00:00Z") == "2026-27"
    assert season_label("2099-08-01T15:00:00Z") == "2099-00"


def database(path=":memory:") -> sqlite3.Connection:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE teams (id INTEGER, code INTEGER);
        CREATE TABLE fixtures (code INTEGER, event INTEGER, kickoff_time TEXT,
                               team_h INTEGER, team_a INTEGER, finished INTEGER);
        INSERT INTO teams VALUES (1, 3), (2, 54);
        INSERT INTO fixtures VALUES (11, 1, '2026-08-21T19:00:00Z', 1, 2, 1),
                                    (12, 2, '2026-08-28T19:00:00Z', 2, 1, 0);
        """
    )
    return conn


def test_only_finished_fixtures_are_asked_for():
    assert finished_fixtures(database()) == [
        {"code": 11, "round": 1, "kickoff": "2026-08-21T19:00:00Z", "teams": (3, 54)}
    ]


class StubResponse:
    """A 200 with a JSON body."""

    status_code = 200

    def __init__(self, body) -> None:
        """Hold the body to decode."""
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


class TestCommand:
    """The refresh step, end to end with the HTTP session stubbed."""

    @pytest.fixture
    def db(self, tmp_path):
        path = tmp_path / "fpl.db"
        conn = database(path)
        conn.commit()
        conn.close()
        return path

    def test_stores_the_season_named_by_the_fixtures(self, db, tmp_path, monkeypatch):
        urls = []

        def get(_self, url, **_kwargs):
            urls.append(url)
            return StubResponse(copy.deepcopy(payload()))

        monkeypatch.setattr(requests.Session, "get", get)
        args = ["--db", str(db), "--store", str(tmp_path / "formations")]
        assert match_lineups.main(args) == 0
        assert urls == [f"{match_lineups.FEED_URL}/matches/11/lineups"]
        stored = json.loads((tmp_path / "formations" / "2026-27.json").read_text())
        assert stored["matches"][0]["code"] == 11

    def test_a_network_failure_is_logged_and_does_not_fail_the_refresh(
        self, db, tmp_path, monkeypatch, caplog
    ):
        def get(_self, url, **_kwargs):
            raise requests.ConnectionError("no route")

        monkeypatch.setattr(requests.Session, "get", get)
        monkeypatch.setattr("time.sleep", lambda _s: None)
        with caplog.at_level(logging.WARNING):
            assert match_lineups.main(["--db", str(db), "--store", str(tmp_path / "f")]) == 0
        assert "no route" in caplog.text


def test_a_past_season_comes_from_the_archive_and_stays_out_of_git(tmp_path, monkeypatch):
    monkeypatch.setattr(archive, "ARCHIVE_DIR", tmp_path / "archive")
    (tmp_path / "archive").mkdir()
    (tmp_path / "archive" / "2025-26-fixtures.csv").write_text(
        "code,event,kickoff_time,team_h,team_a\n"
        "21,2.0,2025-08-22T19:00:00Z,2,1\n"
        "20,1.0,2025-08-15T19:00:00Z,1,2\n"
    )
    (tmp_path / "archive" / "2025-26-players_raw.csv").write_text(
        "code,element_type,team,team_code\n100,1,1,3\n200,1,2,54\n201,4,2,54\n"
    )
    monkeypatch.setattr(match_lineups, "PAST_DIR", tmp_path / "raw")
    monkeypatch.setattr(requests.Session, "get", lambda *_a, **_k: StubResponse(payload()))
    monkeypatch.setattr("time.sleep", lambda _s: None)

    assert match_lineups.main(["--season", "2025-26"]) == 0
    stored = load_store(tmp_path / "raw" / "2025-26.json")
    assert [(m["code"], m["round"]) for m in stored] == [(20, 1), (21, 2)]
    assert match_lineups.past_positions("2025-26").to_dict() == {
        100: "GKP",
        200: "GKP",
        201: "FWD",
    }


def test_the_client_can_point_at_another_host(monkeypatch):
    urls = []

    def get(_self, url, **_kwargs):
        urls.append(url)
        return StubResponse({})

    monkeypatch.setattr(requests.Session, "get", get)
    FPLClient(base_url="https://feed.test/v3").get("matches/1/lineups")
    assert urls == ["https://feed.test/v3/matches/1/lineups"]
