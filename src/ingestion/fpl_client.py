"""A rate-limited client for the official Fantasy Premier League API.

Everything that touches the network lives here. Nothing in this module knows
about pandas or SQLite — it returns plain decoded JSON. That separation is what
lets the rest of the pipeline be tested without a network connection.

Why a class rather than loose functions: the rate limiter and the HTTP session
are *state* that must be shared across calls. A session reuses the underlying
TCP connection instead of reopening one per request, which matters when pulling
600+ player histories in a row.
"""

from __future__ import annotations

import logging
import time
from typing import Any, Self

import requests

logger = logging.getLogger(__name__)

BASE_URL = "https://fantasy.premierleague.com/api"

# The FPL API has no published rate limit and no auth. Being a good citizen is
# a hard project constraint: one request per second, no more.
MIN_SECONDS_BETWEEN_REQUESTS = 1.0
REQUEST_TIMEOUT_SECONDS = 15
MAX_RETRIES = 3

# Status codes worth retrying: the server is overloaded or rate limiting us.
# A 404 is not retried — the resource genuinely is not there.
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class FPLClient:
    """Fetches JSON from the FPL API, one request per second, with retries."""

    def __init__(
        self, min_interval: float = MIN_SECONDS_BETWEEN_REQUESTS, base_url: str = BASE_URL
    ) -> None:
        """Create a client.

        Args:
            min_interval: Minimum seconds between requests. Lower it only in
                tests — the 1/sec default is a project constraint.
            base_url: API root. The match feed shares this client's manners.
        """
        self.min_interval = min_interval
        self.base_url = base_url
        self._last_request_at: float | None = None

        self.session = requests.Session()
        self.session.headers.update({"User-Agent": "fpl-predictor/0.1 (learning project)"})

    def _wait_for_rate_limit(self) -> None:
        """Sleep just long enough that requests stay at most 1/sec.

        Uses time.monotonic() rather than time.time() because monotonic never
        goes backwards. Wall-clock time can jump (NTP sync, DST) and would then
        produce a negative or absurdly long sleep.
        """
        if self._last_request_at is None:
            return

        elapsed = time.monotonic() - self._last_request_at
        remaining = self.min_interval - elapsed
        if remaining > 0:
            time.sleep(remaining)

    def get(self, path: str) -> Any:
        """GET a path relative to the API root and return decoded JSON.

        Args:
            path: Endpoint path, e.g. "bootstrap-static/".

        Returns:
            The decoded JSON — a dict for most endpoints, a list for /fixtures/.

        Raises:
            requests.HTTPError: on a non-retryable bad status, or after the
                retry budget is exhausted.
            requests.RequestException: on network failures that keep failing.
        """
        url = f"{self.base_url}/{path.lstrip('/')}"
        last_error: Exception | None = None

        for attempt in range(1, MAX_RETRIES + 1):
            self._wait_for_rate_limit()
            self._last_request_at = time.monotonic()

            try:
                response = self.session.get(url, timeout=REQUEST_TIMEOUT_SECONDS)

                if response.status_code in RETRYABLE_STATUS_CODES:
                    response.raise_for_status()

                # Any other bad status (404, 403) raises here and is NOT retried,
                # because retrying will not change the answer.
                response.raise_for_status()
                return response.json()

            except requests.HTTPError as error:
                status = error.response.status_code if error.response is not None else None
                if status not in RETRYABLE_STATUS_CODES:
                    raise
                last_error = error

            except requests.RequestException as error:
                # Timeouts and connection errors are transient — worth retrying.
                last_error = error

            # Exponential backoff: 2s, then 4s. Each doubling gives a struggling
            # server meaningfully more room to recover than a fixed delay would.
            if attempt < MAX_RETRIES:
                backoff = self.min_interval * (2**attempt)
                logger.warning(
                    "Request to %s failed (attempt %d/%d): %s — retrying in %.1fs",
                    url,
                    attempt,
                    MAX_RETRIES,
                    last_error,
                    backoff,
                )
                time.sleep(backoff)

        assert last_error is not None
        raise last_error

    # --- Endpoint wrappers -------------------------------------------------
    # Thin named methods rather than making callers remember URL strings.
    # Typos become AttributeErrors at import time instead of 404s at runtime.

    def bootstrap_static(self) -> dict[str, Any]:
        """All players, teams, gameweeks and game settings in one payload."""
        return self.get("bootstrap-static/")

    def fixtures(self) -> list[dict[str, Any]]:
        """All 380 fixtures, with scores and difficulty ratings."""
        return self.get("fixtures/")

    def element_summary(self, player_id: int) -> dict[str, Any]:
        """One player's gameweek history, past seasons, and upcoming fixtures.

        Returns a dict with three keys:
            history      — this season, one row per gameweek played
            history_past — one row per previous season (totals, not per-GW)
            fixtures     — this player's upcoming fixtures
        """
        return self.get(f"element-summary/{player_id}/")

    def event_live(self, gameweek: int) -> dict[str, Any]:
        """Live stats for every player in a given gameweek."""
        return self.get(f"event/{gameweek}/live/")

    def close(self) -> None:
        """Release the underlying HTTP connection."""
        self.session.close()

    def __enter__(self) -> Self:
        """Enter the context manager."""
        return self

    def __exit__(self, *exc_info: object) -> None:
        """Close the session on exit."""
        self.close()
