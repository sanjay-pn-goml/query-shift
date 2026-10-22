"""Deterministic source-result versus target-result comparison."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from numbers import Number

import pandas as pd


@dataclass
class ValidationReport:
    passed: bool
    expected_rows: int
    actual_rows: int
    missing_rows: list[tuple[object, ...]] = field(default_factory=list)
    additional_rows: list[tuple[object, ...]] = field(default_factory=list)
    message: str = ""


def _normalise_value(value: object) -> object:
    if pd.isna(value):
        return None
    if isinstance(value, (datetime, date, pd.Timestamp)):
        return value.date().isoformat() if hasattr(value, "date") else value.isoformat()
    if isinstance(value, (Decimal, Number)) and not isinstance(value, bool):
        return round(float(value), 6)
    return str(value) if not isinstance(value, str) else value


def _rows(frame: pd.DataFrame) -> Counter[tuple[object, ...]]:
    return Counter(
        tuple(_normalise_value(value) for value in row)
        for row in frame.itertuples(index=False, name=None)
    )


def compare_results(expected: pd.DataFrame, actual: pd.DataFrame) -> ValidationReport:
    """Compare as an unordered multiset, preserving duplicate-row counts."""
    expected_columns = [str(column).lower() for column in expected.columns]
    actual_columns = [str(column).lower() for column in actual.columns]
    if expected_columns != actual_columns:
        return ValidationReport(
            passed=False,
            expected_rows=len(expected),
            actual_rows=len(actual),
            message=(
                f"Column mismatch. Expected {expected_columns}; got {actual_columns}."
            ),
        )

    expected_rows = _rows(expected)
    actual_rows = _rows(actual)
    missing = list((expected_rows - actual_rows).elements())
    additional = list((actual_rows - expected_rows).elements())
    passed = not missing and not additional
    return ValidationReport(
        passed=passed,
        expected_rows=len(expected),
        actual_rows=len(actual),
        missing_rows=missing[:20],
        additional_rows=additional[:20],
        message=(
            "Results are semantically equivalent."
            if passed
            else f"{len(missing)} missing row(s), {len(additional)} additional row(s)."
        ),
    )
