"""Tests for the JSON to DataFrame transforms."""

import pandas as pd
import pytest

from src.ingestion import database, transform


def test_string_numerics_become_numbers(bootstrap, db):
    """The headline job of the transform layer: no numbers left as text."""
    df = transform.players_frame(bootstrap, database.table_columns(db, "players"))

    for column in [
        "selected_by_percent",
        "form",
        "points_per_game",
        "expected_goals",
        "ict_index",
    ]:
        assert pd.api.types.is_numeric_dtype(df[column]), f"{column} should be numeric"

    assert df.loc[df["id"] == 1, "selected_by_percent"].item() == 56.3
    assert df.loc[df["id"] == 1, "expected_goals"].item() == 24.51


def test_unparseable_values_become_null_not_crash(caplog):
    """A junk value should be coerced to NaN and logged, not raise."""
    df = pd.DataFrame({"form": ["5.1", "not a number", "3.0"]})
    result = transform.coerce_numeric(df, ["form"])

    assert result["form"].isna().sum() == 1
    assert result["form"].tolist()[0] == 5.1
    assert "could not be parsed" in caplog.text


def test_coerce_numeric_ignores_absent_columns():
    """The same field list is reused across endpoints, so missing names are fine."""
    df = pd.DataFrame({"form": ["5.1"]})
    result = transform.coerce_numeric(df, ["form", "does_not_exist"])
    assert result["form"].item() == 5.1


def test_derived_columns(bootstrap, db):
    df = transform.players_frame(bootstrap, database.table_columns(db, "players")).set_index("id")

    assert df.loc[1, "position"] == "FWD"
    assert df.loc[2, "position"] == "MID"
    assert df.loc[1, "price"] == 15.1  # now_cost 151 is in tenths of a million
    assert df.loc[1, "full_name"] == "Erling Haaland"
    assert df.loc[1, "team_id"] == 13
    assert df.loc[1, "snapshot_at"]  # provenance stamp is always set


def test_unknown_api_fields_are_dropped(bootstrap, db):
    """A new API field must not break the pipeline."""
    bootstrap["elements"][0]["brand_new_field_2027"] = "surprise"
    df = transform.players_frame(bootstrap, database.table_columns(db, "players"))
    assert "brand_new_field_2027" not in df.columns


def test_empty_elements_raises(db):
    with pytest.raises(ValueError, match="no 'elements'"):
        transform.players_frame({"elements": []}, database.table_columns(db, "players"))


def test_fixtures_drops_nested_stats(fixtures, db):
    """'stats' is a nested list and has no place in a flat SQL column."""
    df = transform.fixtures_frame(fixtures, database.table_columns(db, "fixtures"))
    assert "stats" not in df.columns
    assert len(df) == 2


def test_empty_fixtures_raises(db):
    with pytest.raises(ValueError, match="no rows"):
        transform.fixtures_frame([], database.table_columns(db, "fixtures"))


def test_player_gameweeks_maps_fixture_id(element_summary, db):
    df = transform.player_gameweeks_frame(
        1, element_summary, database.table_columns(db, "player_gameweeks")
    )

    assert len(df) == 1
    assert df["player_id"].item() == 1
    assert df["fixture_id"].item() == 1  # renamed from the API's 'fixture'
    assert df["total_points"].item() == 8
    assert pd.api.types.is_numeric_dtype(df["influence"])


def test_empty_history_returns_empty_frame_not_error(db):
    """Pre-season this is the normal case, not a failure."""
    columns = database.table_columns(db, "player_gameweeks")
    df = transform.player_gameweeks_frame(1, {"history": [], "history_past": []}, columns)

    assert df.empty
    assert list(df.columns) == columns


def test_missing_history_key_returns_empty_frame(db):
    columns = database.table_columns(db, "player_gameweeks")
    assert transform.player_gameweeks_frame(1, {}, columns).empty


def test_player_seasons(element_summary, db):
    df = transform.player_seasons_frame(
        1, element_summary, database.table_columns(db, "player_seasons")
    )

    assert len(df) == 1
    assert df["season_name"].item() == "2024/25"
    assert df["player_id"].item() == 1
    assert df["expected_goals"].item() == 26.11
