"""Six focused queries validating SQLGlot-enhanced risk analysis + measure accuracy."""

from __future__ import annotations

import duckdb
import pytest

from src.agent import _measure_candidate
from src.risk_analyzer import (
    analyze,
    analyze_candidate,
    structural_diff_summary,
    transpile_baseline,
)
from src.validator import compare_results

DB = "queryshift_oracle.duckdb"

# ── Query fixtures (oracle legacy + postgres good/buggy pairs) ─────────────

CASE1_ORACLE = """
SELECT c.CUSTOMER_ID, COUNT(o.ORDER_ID)
FROM CUSTOMERS c, ORDERS o
WHERE c.CUSTOMER_ID = o.CUSTOMER_ID(+)
AND o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
GROUP BY c.CUSTOMER_ID
"""

CASE1_GOOD_PG = """
SELECT c.customer_id, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o ON c.customer_id = o.customer_id
 AND o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id
"""

CASE1_BUGGY_PG = """
SELECT c.customer_id, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o ON c.customer_id = o.customer_id
WHERE o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id
"""

CASE2_BUGGY_PG = """
SELECT COALESCE(o.order_status, 'STANDARD') AS status_group,
       COUNT(DISTINCT o.order_id) AS order_count
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
GROUP BY COALESCE(o.order_status, 'STANDARD')
"""

CASE2_GOOD_PG = """
SELECT COALESCE(NULLIF(o.order_status, ''), 'STANDARD') AS status_group,
       COUNT(DISTINCT o.order_id) AS order_count
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
GROUP BY COALESCE(NULLIF(o.order_status, ''), 'STANDARD')
"""

CASE3_GOOD_PG = """
SELECT o.store_id, ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
WHERE o.ordered_at < DATE '2021-07-01'
GROUP BY o.store_id
"""

CASE3_BUGGY_PG = """
SELECT o.store_id, ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
WHERE o.ordered_at <= TIMESTAMP '2021-06-30 00:00:00'
GROUP BY o.store_id
"""


def test_q1_oracle_legacy_flags_outer_join_plus() -> None:
    titles = [f.title for f in analyze(CASE1_ORACLE)]
    assert "Oracle (+) Outer Join Syntax" in titles


def test_q2_candidate_buggy_join_where_detected() -> None:
    titles = [f.title for f in analyze_candidate(CASE1_BUGGY_PG)]
    assert any("Outer Join Filter in WHERE" in t for t in titles)


def test_q3_candidate_good_join_no_where_bug_flag() -> None:
    titles = [f.title for f in analyze_candidate(CASE1_GOOD_PG)]
    assert not any("Outer Join Filter in WHERE" in t for t in titles)


def test_q4_measure_case1_good_vs_buggy_row_counts() -> None:
    good = _measure_candidate(CASE1_GOOD_PG, CASE1_ORACLE, CASE1_GOOD_PG)
    buggy = _measure_candidate(CASE1_BUGGY_PG, CASE1_ORACLE, CASE1_GOOD_PG)
    assert good["validation_passed"] is True
    assert good["actual_rows"] == 170
    assert buggy["validation_passed"] is False
    assert buggy["actual_rows"] == 157
    assert buggy["total_missing"] == 13


def test_q5_measure_case2_nullif_grouping() -> None:
    con = duckdb.connect(DB, read_only=True)
    try:
        good_df = con.execute(CASE2_GOOD_PG).fetch_df()
        buggy_df = con.execute(CASE2_BUGGY_PG).fetch_df()
    finally:
        con.close()
    report = compare_results(good_df, buggy_df)
    assert report.passed is False


def test_q6_structural_diff_and_transpile_baseline() -> None:
    diff = structural_diff_summary(CASE1_GOOD_PG, CASE1_BUGGY_PG)
    assert len(diff) >= 1
    baseline, err = transpile_baseline(CASE1_ORACLE)
    assert baseline is not None or err is not None
