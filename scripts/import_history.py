"""Import past-season per-gameweek history into the database.

    python -m scripts.import_history
    python -m scripts.import_history --refresh          # ignore the disk cache
    python -m scripts.import_history --season 2024-25   # one season only

Run as a module, not as a path: `src` is only importable from the project root.

Downloaded CSVs are cached under data/raw/archive/ and are gitignored — the
repository stores the code that fetches data, never the data itself.
"""

from __future__ import annotations

import argparse
import logging

from src.ingestion.archive import SEASONS, import_all
from src.ingestion.database import connect, create_schema, row_counts


def main() -> int:
    """Run the import. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--season",
        action="append",
        choices=SEASONS,
        help="Import only this season. Repeatable. Defaults to all.",
    )
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Re-download even if a cached copy exists.",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
    seasons = tuple(args.season) if args.season else SEASONS

    with connect() as conn:
        create_schema(conn)
        written = import_all(conn, seasons, refresh=args.refresh)
        counts = row_counts(conn)

    print(f"\n{'=' * 60}\nImported per-gameweek history\n{'=' * 60}")
    for season, rows in written.items():
        print(f"  {season}  {rows:>7,} rows")
    print(f"\n  total in table: {counts['player_gameweek_history']:,}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
