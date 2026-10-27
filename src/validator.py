"""Deterministic source-result versus target-result comparison."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from numbers import Number
from typing import Any

import pandas as pd


@dataclass
class ValidationReport:
    passed: bool
    expected_rows: int
    actual_rows: int
    missing_rows: list[tuple[object, ...]] = field(default_factory=list)
    additional_rows: list[tuple[object, ...]] = field(default_factory=list)
    message: str = ""
    cell_diffs: list[dict[str, Any]] = field(default_factory=list)
    column_summaries: list[dict[str, Any]] = field(default_factory=list)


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


def _compute_data_diff(
    expected: pd.DataFrame,
    actual: pd.DataFrame
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Computes cell-level diffs and column-level parity metrics."""
    if expected.empty and actual.empty:
        return [], []

    exp_cols = [str(c).lower() for c in expected.columns]
    act_cols = [str(c).lower() for c in actual.columns]
    
    # 1. Column summaries
    all_cols = list(dict.fromkeys(exp_cols + act_cols))
    column_summaries: list[dict[str, Any]] = []
    common_cols = [c for c in exp_cols if c in act_cols]
    
    for c in all_cols:
        in_exp = c in exp_cols
        in_act = c in act_cols
        
        if not in_exp:
            column_summaries.append({
                "column": c,
                "status": "UNEXPECTED_COLUMN",
                "match_rate": 0.0,
                "null_diff": 0,
                "detail": "Column only present in target candidate"
            })
            continue
        if not in_act:
            column_summaries.append({
                "column": c,
                "status": "MISSING_COLUMN",
                "match_rate": 0.0,
                "null_diff": 0,
                "detail": "Column missing from target candidate"
            })
            continue

        exp_nulls = int(expected[c].isna().sum()) if c in expected else 0
        act_nulls = int(actual[c].isna().sum()) if c in actual else 0
        null_diff = act_nulls - exp_nulls
        
        sum_delta = None
        if c in expected and c in actual and pd.api.types.is_numeric_dtype(expected[c]) and pd.api.types.is_numeric_dtype(actual[c]):
            try:
                exp_sum = float(expected[c].fillna(0).sum())
                act_sum = float(actual[c].fillna(0).sum())
                sum_delta = round(act_sum - exp_sum, 4)
            except Exception:
                sum_delta = None

        match_rate = 100.0
        if len(expected) > 0 and len(actual) > 0:
            min_len = min(len(expected), len(actual))
            max_len = max(len(expected), len(actual))
            try:
                matches = sum(
                    1 for v1, v2 in zip(expected[c].iloc[:min_len], actual[c].iloc[:min_len])
                    if _normalise_value(v1) == _normalise_value(v2)
                )
                match_rate = round((matches / max_len) * 100, 1)
            except Exception:
                match_rate = 0.0

        status = "MATCH" if match_rate == 100.0 and null_diff == 0 else "MISMATCH"
        column_summaries.append({
            "column": c,
            "status": status,
            "match_rate": match_rate,
            "null_diff": null_diff,
            "sum_delta": sum_delta,
            "expected_nulls": exp_nulls,
            "actual_nulls": act_nulls,
        })

    # 2. Cell-level diffs
    key_col = None
    for c in exp_cols:
        if c.endswith("_id") or c == "id" or "code" in c or "group" in c:
            if c in act_cols:
                key_col = c
                break
    if not key_col and common_cols:
        key_col = common_cols[0]

    cell_diffs: list[dict[str, Any]] = []
    if key_col and key_col in expected and key_col in actual:
        try:
            exp_norm = expected.copy()
            act_norm = actual.copy()
            exp_norm[key_col] = exp_norm[key_col].apply(_normalise_value)
            act_norm[key_col] = act_norm[key_col].apply(_normalise_value)
            
            merged = pd.merge(
                exp_norm, act_norm, on=key_col, how="outer", suffixes=("_src", "_tgt")
            )
            
            for _, row in merged.iterrows():
                if len(cell_diffs) >= 40:
                    break
                k_val = row[key_col]
                
                is_missing_in_tgt = any(pd.isna(row.get(f"{col}_tgt")) for col in common_cols if col != key_col) and all(not pd.isna(row.get(f"{col}_src")) for col in common_cols if col != key_col)
                is_extra_in_tgt = any(pd.isna(row.get(f"{col}_src")) for col in common_cols if col != key_col) and all(not pd.isna(row.get(f"{col}_tgt")) for col in common_cols if col != key_col)
                
                if is_missing_in_tgt:
                    cell_diffs.append({
                        "key": str(k_val),
                        "key_col": key_col,
                        "column": "(Entire Record)",
                        "source_value": "Present in Source",
                        "target_value": "[DROPPED / NULL]",
                        "delta": "-1 row",
                        "status": "ROW_DROPPED"
                    })
                    continue
                elif is_extra_in_tgt:
                    cell_diffs.append({
                        "key": str(k_val),
                        "key_col": key_col,
                        "column": "(Entire Record)",
                        "source_value": "[NOT IN SOURCE]",
                        "target_value": "Spurious Target Record",
                        "delta": "+1 row",
                        "status": "ROW_EXTRA"
                    })
                    continue
                
                for col in common_cols:
                    if col == key_col:
                        continue
                    s_val = row.get(f"{col}_src")
                    t_val = row.get(f"{col}_tgt")
                    s_norm = _normalise_value(s_val)
                    t_norm = _normalise_value(t_val)
                    
                    if s_norm != t_norm:
                        delta = ""
                        if isinstance(s_norm, (int, float)) and isinstance(t_norm, (int, float)):
                            diff = round(t_norm - s_norm, 4)
                            delta = f"{'+' if diff > 0 else ''}{diff}"
                        else:
                            delta = "value_mismatch"
                        cell_diffs.append({
                            "key": str(k_val),
                            "key_col": key_col,
                            "column": col,
                            "source_value": str(s_norm) if s_norm is not None else "NULL",
                            "target_value": str(t_norm) if t_norm is not None else "NULL",
                            "delta": delta,
                            "status": "VALUE_MISMATCH"
                        })
        except Exception:
            pass

    return cell_diffs, column_summaries


def compare_results(expected: pd.DataFrame, actual: pd.DataFrame) -> ValidationReport:
    """Compare as an unordered multiset, preserving duplicate-row counts."""
    expected_columns = [str(column).lower() for column in expected.columns]
    actual_columns = [str(column).lower() for column in actual.columns]
    
    cell_diffs, column_summaries = _compute_data_diff(expected, actual)

    if expected_columns != actual_columns:
        return ValidationReport(
            passed=False,
            expected_rows=len(expected),
            actual_rows=len(actual),
            message=(
                f"Column mismatch. Expected {expected_columns}; got {actual_columns}."
            ),
            cell_diffs=cell_diffs,
            column_summaries=column_summaries,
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
        cell_diffs=cell_diffs,
        column_summaries=column_summaries,
    )
