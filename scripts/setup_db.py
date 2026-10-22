"""Create a local QueryShift database from team-supplied SQL files."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.database import create_database  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("schema", type=Path, help="Target schema SQL file")
    parser.add_argument("--seed", type=Path, help="Optional seed SQL file")
    parser.add_argument(
        "--database",
        type=Path,
        default=ROOT / "queryshift.duckdb",
        help="DuckDB output path",
    )
    parser.add_argument(
        "--replace",
        action="store_true",
        help="Replace an existing database at the exact output path",
    )
    args = parser.parse_args()

    if args.database.exists():
        if not args.replace:
            parser.error(
                f"Database already exists: {args.database}. Use --replace explicitly."
            )
        args.database.unlink()

    connection = create_database(args.schema, args.seed, args.database)
    try:
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'main' ORDER BY table_name"
            ).fetchall()
        ]
    finally:
        connection.close()

    print(f"Created {args.database}")
    print(f"Tables: {', '.join(tables) if tables else '(none)'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
