"""Shared test fixtures.

The payloads here are hand-written miniatures of real FPL API responses — two
players, two teams, two fixtures. Small enough to reason about, complete enough
to exercise every transform. No test in this suite touches the network.
"""

import pytest

from src.ingestion import database


@pytest.fixture
def bootstrap():
    """A minimal /bootstrap-static/ response."""
    return {
        "teams": [
            {"id": 1, "code": 3, "name": "Arsenal", "short_name": "ARS", "strength": 5},
            {
                "id": 13,
                "code": 43,
                "name": "Man City",
                "short_name": "MCI",
                "strength": 5,
            },
        ],
        "events": [
            {
                "id": 1,
                "name": "Gameweek 1",
                "deadline_time": "2026-08-21T17:30:00Z",
                "finished": False,
                "is_current": False,
                "is_next": True,
                "is_previous": False,
            },
            {
                "id": 2,
                "name": "Gameweek 2",
                "deadline_time": "2026-08-28T17:30:00Z",
                "finished": False,
                "is_current": False,
                "is_next": False,
                "is_previous": False,
            },
        ],
        "elements": [
            {
                "id": 1,
                "code": 154561,
                "web_name": "Haaland",
                "first_name": "Erling",
                "second_name": "Haaland",
                "team": 13,
                "element_type": 4,
                "now_cost": 151,
                "status": "a",
                "total_points": 224,
                "minutes": 2800,
                "goals_scored": 27,
                # The API sends these as strings — the transform must fix them.
                "selected_by_percent": "56.3",
                "form": "7.2",
                "points_per_game": "6.8",
                "expected_goals": "24.51",
                "ict_index": "289.4",
                "chance_of_playing_next_round": None,
            },
            {
                "id": 2,
                "code": 223340,
                "web_name": "Saka",
                "first_name": "Bukayo",
                "second_name": "Saka",
                "team": 1,
                "element_type": 3,
                "now_cost": 100,
                "status": "d",
                "total_points": 180,
                "minutes": 2400,
                "goals_scored": 12,
                "selected_by_percent": "31.7",
                "form": "5.1",
                "points_per_game": "5.3",
                "expected_goals": "9.87",
                "ict_index": "241.0",
                "chance_of_playing_next_round": 75,
            },
        ],
    }


@pytest.fixture
def fixtures():
    """A minimal /fixtures/ response, one finished and one upcoming."""
    return [
        {
            "id": 1,
            "code": 2645195,
            "event": 1,
            "kickoff_time": "2026-08-21T19:00:00Z",
            "team_h": 1,
            "team_a": 13,
            "team_h_score": 2,
            "team_a_score": 1,
            "team_h_difficulty": 4,
            "team_a_difficulty": 3,
            "started": True,
            "finished": True,
            "minutes": 90,
            "stats": [{"identifier": "goals_scored"}],
        },
        {
            "id": 2,
            "code": 2645196,
            "event": 2,
            "kickoff_time": "2026-08-28T19:00:00Z",
            "team_h": 13,
            "team_a": 1,
            "team_h_score": None,
            "team_a_score": None,
            "team_h_difficulty": 3,
            "team_a_difficulty": 4,
            "started": False,
            "finished": False,
            "minutes": 0,
            "stats": [],
        },
    ]


@pytest.fixture
def element_summary():
    """A minimal /element-summary/{id}/ response with history and past seasons."""
    return {
        "history": [
            {
                "element": 1,
                "fixture": 1,
                "round": 1,
                "opponent_team": 1,
                "was_home": False,
                "kickoff_time": "2026-08-21T19:00:00Z",
                "minutes": 90,
                "total_points": 8,
                "goals_scored": 1,
                "assists": 0,
                "clean_sheets": 0,
                "bonus": 2,
                "bps": 45,
                "influence": "52.4",
                "creativity": "10.2",
                "threat": "61.0",
                "ict_index": "12.4",
                "expected_goals": "0.87",
                "expected_assists": "0.12",
                "value": 151,
                "selected": 4200000,
            },
        ],
        "history_past": [
            {
                "season_name": "2024/25",
                "element_code": 154561,
                "start_cost": 140,
                "end_cost": 151,
                "total_points": 218,
                "minutes": 2900,
                "goals_scored": 27,
                "assists": 5,
                "influence": "1200.4",
                "creativity": "310.2",
                "threat": "1800.0",
                "ict_index": "331.2",
                "expected_goals": "26.11",
            },
        ],
        "fixtures": [],
    }


@pytest.fixture
def db(tmp_path):
    """An open connection to a fresh, schema-created database in a temp dir.

    tmp_path is a pytest built-in that gives each test its own directory and
    cleans it up afterwards — so tests never touch the real data/fpl.db.
    """
    with database.connect(tmp_path / "test.db") as conn:
        database.create_schema(conn)
        yield conn
