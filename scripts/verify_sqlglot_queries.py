#!/usr/bin/env python3
"""Run 6 SQLGlot + measure checks (human-readable). Usage: PYTHONPATH=. python scripts/verify_sqlglot_queries.py"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.agent import _measure_candidate
from src.risk_analyzer import analyze, analyze_candidate, structural_diff_summary, transpile_baseline

CASE1_ORACLE = """
SELECT c.CUSTOMER_ID, c.FULL_NAME, COUNT(o.ORDER_ID) AS total_orders
FROM CUSTOMERS c, ORDERS o
WHERE c.CUSTOMER_ID = o.CUSTOMER_ID(+)
AND o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
GROUP BY c.CUSTOMER_ID, c.FULL_NAME
"""

CASE1_GOOD = """
SELECT c.customer_id, c.full_name, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o ON c.customer_id = o.customer_id
 AND o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name ORDER BY c.customer_id
"""

CASE1_BUGGY = """
SELECT c.customer_id, c.full_name, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o ON c.customer_id = o.customer_id
WHERE o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name ORDER BY c.customer_id
"""


def main() -> int:
    print("=" * 60)
    print("Q1 Oracle legacy — expect (+) outer join flag")
    print("=" * 60)
    for f in analyze(CASE1_ORACLE):
        print(f"  [{f.severity.value}] {f.title}")

    print("\n" + "=" * 60)
    print("Q2 Buggy Postgres candidate — expect WHERE-on-outer flag")
    print("=" * 60)
    for f in analyze_candidate(CASE1_BUGGY):
        print(f"  [{f.severity.value}] {f.title}")

    print("\n" + "=" * 60)
    print("Q3 Good Postgres candidate — expect no WHERE-on-outer flag")
    print("=" * 60)
    flags = analyze_candidate(CASE1_GOOD)
    print(f"  Flags: {len(flags)} (want 0 critical join flags)")
    for f in flags:
        print(f"  [{f.severity.value}] {f.title}")

    print("\n" + "=" * 60)
    print("Q4 Measure good vs buggy vs reference (170 vs 157)")
    print("=" * 60)
    g = _measure_candidate(CASE1_GOOD, CASE1_ORACLE, CASE1_GOOD)
    b = _measure_candidate(CASE1_BUGGY, CASE1_ORACLE, CASE1_GOOD)
    print(f"  Good:  passed={g['validation_passed']} rows={g['actual_rows']}")
    print(f"  Buggy: passed={b['validation_passed']} rows={b['actual_rows']} missing={b['total_missing']}")

    print("\n" + "=" * 60)
    print("Q5 Structural diff (reference vs buggy candidate)")
    print("=" * 60)
    for line in structural_diff_summary(CASE1_GOOD, CASE1_BUGGY)[:5]:
        print(f"  {line}")

    print("\n" + "=" * 60)
    print("Q6 SQLGlot transpile baseline (informational only)")
    print("=" * 60)
    sql, err = transpile_baseline(CASE1_ORACLE)
    if err:
        print(f"  Baseline skip: {err}")
    else:
        print(f"  Baseline length: {len(sql or '')} chars")
        try:
            m = _measure_candidate(sql or "", CASE1_ORACLE, CASE1_GOOD)
            print(f"  Baseline measure passed={m['validation_passed']} rows={m['actual_rows']}")
        except Exception as exc:
            print(f"  Baseline not executable on DuckDB (expected): {exc.__class__.__name__}")

    ok = g["validation_passed"] and not b["validation_passed"] and b["total_missing"] == 13
    print("\n" + ("ALL CHECKS OK" if ok else "SOME CHECKS FAILED"))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
