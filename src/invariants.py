"""Deterministic invariant checks for modernization proof (Slide 8 evidence chain)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Optional

import pandas as pd
import yaml

DEFAULT_RULES_PATH = Path(__file__).parent.parent / "schemas" / "proof_rules.yaml"
_LEGACY_JSON_PATH = Path(__file__).parent.parent / "schemas" / "invariant_rules.json"


def _migrate_json_to_yaml_if_needed(yaml_path: Path) -> None:
    if yaml_path.is_file() or not _LEGACY_JSON_PATH.is_file():
        return
    import json

    data = json.loads(_LEGACY_JSON_PATH.read_text(encoding="utf-8"))
    save_rules(data, yaml_path)


def load_rules(path: Path | None = None) -> dict[str, Any]:
    p = path or DEFAULT_RULES_PATH
    _migrate_json_to_yaml_if_needed(p)
    if not p.is_file():
        return {"version": 1, "rules": []}
    doc = yaml.safe_load(p.read_text(encoding="utf-8"))
    if not isinstance(doc, dict):
        return {"version": 1, "rules": []}
    doc.setdefault("version", 1)
    doc.setdefault("rules", [])
    return doc


def save_rules(data: dict[str, Any], path: Path | None = None) -> None:
    p = path or DEFAULT_RULES_PATH
    p.parent.mkdir(parents=True, exist_ok=True)
    header = (
        "# Parity proof rules — edited by Contracts UI or directly in this file.\n"
        "# A rule runs when every trigger_keywords substring appears in the Oracle SQL (case-insensitive).\n"
    )
    body = yaml.safe_dump(
        data,
        sort_keys=False,
        allow_unicode=True,
        default_flow_style=False,
        width=100,
    )
    p.write_text(header + body, encoding="utf-8")


def _normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out.columns = [str(c).lower() for c in out.columns]
    return out


def _sql_match_text(text: str) -> str:
    """Lowercase and collapse whitespace so triggers match formatted SQL."""
    return re.sub(r"\s+", " ", (text or "").lower().strip())


def rules_for_oracle(oracle_sql: str, rules_doc: dict[str, Any]) -> list[dict[str, Any]]:
    """Return enabled rules whose trigger_keywords all appear in oracle_sql."""
    hay = _sql_match_text(oracle_sql)
    matched: list[dict[str, Any]] = []
    for rule in rules_doc.get("rules", []):
        if not rule.get("enabled", True):
            continue
        keys = [_sql_match_text(k) for k in rule.get("trigger_keywords") or []]
        if not keys:
            continue
        if all(k in hay for k in keys):
            matched.append(rule)
    return matched


def _find_column(df: pd.DataFrame, name: str) -> Optional[str]:
    target = name.lower()
    for col in df.columns:
        if str(col).lower() == target:
            return col
    return None


def _run_check(
    check: dict[str, Any],
    actual_df: pd.DataFrame,
    ref_df: Optional[pd.DataFrame],
) -> tuple[bool, str]:
    ctype = check.get("type", "")
    act = _normalize_columns(actual_df)

    if ctype == "min_rows":
        minimum = int(check.get("min", 0))
        n = len(act)
        if n >= minimum:
            return True, f"Row count {n} >= {minimum}"
        return False, f"Row count {n} < required minimum {minimum}"

    if ctype == "column_min":
        col = _find_column(act, check.get("column", ""))
        if not col:
            return False, f"Column '{check.get('column')}' not found in result"
        minimum = check.get("min", 0)
        try:
            val = act[col].min()
        except Exception as exc:
            return False, f"Could not compute min({col}): {exc}"
        if val is not None and val >= minimum:
            return True, f"min({col})={val} >= {minimum}"
        return False, f"min({col})={val} < required {minimum}"

    if ctype == "distinct_count":
        col = _find_column(act, check.get("column", ""))
        if not col:
            return False, f"Column '{check.get('column')}' not found in result"
        expected = int(check.get("equals", 0))
        n = int(act[col].nunique(dropna=True))
        if n == expected:
            return True, f"distinct({col})={n} as expected"
        return False, f"distinct({col})={n}, expected {expected}"

    if ctype == "reference_sum_match":
        if ref_df is None or ref_df.empty:
            return True, "Skipped (no reference result for sum match)"
        col_name = check.get("column", "")
        tol = float(check.get("tolerance", 0.01))
        act_col = _find_column(act, col_name)
        ref_col = _find_column(_normalize_columns(ref_df), col_name)
        if not act_col or not ref_col:
            return False, f"Column '{col_name}' missing in candidate or reference"
        try:
            act_sum = float(pd.to_numeric(act[act_col], errors="coerce").sum())
            ref_sum = float(pd.to_numeric(ref_df[ref_col], errors="coerce").sum())
        except Exception as exc:
            return False, f"Sum comparison failed: {exc}"
        delta = abs(act_sum - ref_sum)
        if delta <= tol:
            return True, f"|sum({col_name}) delta|={delta:.4f} <= {tol}"
        return False, f"|sum({col_name}) delta|={delta:.4f} > tolerance {tol}"

    return True, f"Unknown check type '{ctype}' skipped"


def evaluate_invariants(
    oracle_sql: str,
    actual_df: pd.DataFrame,
    ref_df: Optional[pd.DataFrame] = None,
    rules_doc: dict[str, Any] | None = None,
) -> tuple[bool, list[dict[str, Any]]]:
    """
    Run applicable invariant rules against the candidate result set.
    Returns (all_passed, detailed_results).
    """
    doc = rules_doc if rules_doc is not None else load_rules()
    applicable = rules_for_oracle(oracle_sql, doc)
    results: list[dict[str, Any]] = []

    if not applicable:
        return True, results

    all_ok = True
    for rule in applicable:
        checks = rule.get("checks") or []
        if not checks:
            continue
        rule_ok = True
        check_details: list[dict[str, Any]] = []
        for i, chk in enumerate(checks):
            ok, msg = _run_check(chk, actual_df, ref_df)
            check_details.append({"index": i, "type": chk.get("type"), "passed": ok, "message": msg})
            if not ok:
                rule_ok = False
        results.append({
            "rule_id": rule.get("id"),
            "title": rule.get("title"),
            "severity": rule.get("severity"),
            "passed": rule_ok,
            "checks": check_details,
        })
        if not rule_ok:
            all_ok = False

    return all_ok, results


def format_invariants_for_prompt(oracle_sql: str, rules_doc: dict[str, Any] | None = None) -> str:
    """Plain-text invariant contract for LLM prompts (rules triggered by oracle SQL)."""
    doc = rules_doc if rules_doc is not None else load_rules()
    applicable = rules_for_oracle(oracle_sql, doc)
    if not applicable:
        return ""
    lines: list[str] = []
    for rule in applicable:
        lines.append(f"- [{rule.get('severity', 'INFO')}] {rule.get('title', rule.get('id', ''))}")
        desc = (rule.get("description") or "").strip()
        if desc:
            lines.append(f"  {desc}")
        for chk in rule.get("checks") or []:
            ctype = chk.get("type", "")
            if ctype == "min_rows":
                lines.append(f"  Check: result row count >= {chk.get('min', 0)}")
            elif ctype == "column_min":
                lines.append(
                    f"  Check: min({chk.get('column')}) >= {chk.get('min', 0)}"
                )
            elif ctype == "distinct_count":
                lines.append(
                    f"  Check: distinct({chk.get('column')}) == {chk.get('equals')}"
                )
            elif ctype == "reference_sum_match":
                lines.append(
                    f"  Check: |sum({chk.get('column')}) - reference| <= {chk.get('tolerance', 0.01)}"
                )
    return "\n".join(lines)


def has_executable_proof(oracle_sql: str, reference_sql: str, rules_doc: dict[str, Any] | None = None) -> bool:
    """True if we can prove correctness via reference SQL and/or triggered invariant checks."""
    if (reference_sql or "").strip():
        return True
    doc = rules_doc if rules_doc is not None else load_rules()
    for rule in rules_for_oracle(oracle_sql, doc):
        if rule.get("checks"):
            return True
    return False
