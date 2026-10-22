"""Validate candidate target SQL against a team-supplied expected result."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.database import create_database, execute_candidate  # noqa: E402
from src.validator import compare_results  # noqa: E402


def existing_file(value: str) -> Path:
    path = Path(value)
    if not path.is_file():
        raise argparse.ArgumentTypeError(f"File not found: {path}")
    return path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("candidate_sql", type=existing_file)
    parser.add_argument("expected_csv", type=existing_file)
    parser.add_argument("--schema", type=existing_file, required=True)
    parser.add_argument("--seed", type=existing_file)
    parser.add_argument("--max-rows", type=int, default=10_000)
    args = parser.parse_args()

    if args.max_rows < 1:
        parser.error("--max-rows must be at least 1")

    expected = pd.read_csv(args.expected_csv)
    connection = create_database(args.schema, args.seed)
    try:
        actual = execute_candidate(
            connection,
            args.candidate_sql.read_text(encoding="utf-8"),
            max_rows=args.max_rows,
        )
    finally:
        connection.close()

    report = compare_results(expected, actual)
    print(report.message)
    print(f"Expected rows: {report.expected_rows}; actual rows: {report.actual_rows}")
    if report.missing_rows:
        print(f"Missing examples: {report.missing_rows[:5]}")
    if report.additional_rows:
        print(f"Additional examples: {report.additional_rows[:5]}")
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
