"""
Unit tests for the Cell Value Reconciliation Diff
and Dynamic Human Review Resolution Action Cards.
"""

import pandas as pd
from src.validator import compare_results
from src.diagnosis import classify_failure


def test_cell_diff_generation():
    # Source expected: 4 customers (including Charlie & David with 0 orders)
    expected = pd.DataFrame({
        "customer_id": [101, 102, 103, 104],
        "full_name": ["Alice", "Bob", "Charlie", "David"],
        "total_orders": [5, 2, 0, 0]
    })
    
    # Candidate actual: only Alice and Bob (Charlie and David dropped)
    actual = pd.DataFrame({
        "customer_id": [101, 102],
        "full_name": ["Alice", "Bob"],
        "total_orders": [5, 2]
    })

    rep = compare_results(expected, actual)
    assert rep.passed is False
    assert len(rep.cell_diffs) >= 2
    # Verify dropped rows are captured
    statuses = [d["status"] for d in rep.cell_diffs]
    assert "ROW_DROPPED" in statuses
    # Verify column match rates
    col_names = [c["column"] for c in rep.column_summaries]
    assert "total_orders" in col_names


def test_value_mismatch_diff():
    # Value discrepancy (e.g. revenue 200 vs 180)
    expected = pd.DataFrame({
        "customer_id": ["A", "B", "C"],
        "revenue": [250.0, 200.0, 400.0]
    })
    actual = pd.DataFrame({
        "customer_id": ["A", "B", "C"],
        "revenue": [250.0, 180.0, 400.0]
    })

    rep = compare_results(expected, actual)
    assert rep.passed is False
    assert len(rep.cell_diffs) == 1
    diff = rep.cell_diffs[0]
    assert diff["key"] == "B"
    assert diff["column"] == "revenue"
    assert diff["source_value"] == "200.0"
    assert diff["target_value"] == "180.0"
    assert diff["delta"] == "-20.0"
    assert diff["status"] == "VALUE_MISMATCH"


def test_dynamic_resolution_action_cards():
    # Outer join classification
    diag1 = classify_failure(
        oracle_sql="SELECT ... (+) ...",
        candidate_sql="SELECT ... WHERE ...",
        error="",
        flags=[],
        candidate_ast=[{"title": "Outer Join Filter in WHERE"}],
        tot_missing=13,
        tot_extra=0,
        expected_rows=170,
        actual_rows=157,
        proof_gap=False,
        awaiting_candidate_selection=False,
    )
    assert diag1.classification == "OUTER_JOIN_PREDICATE_DISPLACEMENT"
    assert len(diag1.resolution_actions) >= 2
    assert any("Preserve Outer Semantics" in a["title"] for a in diag1.resolution_actions)
    assert any("inner join" in a["title"].lower() for a in diag1.resolution_actions)

    # Empty string NULL classification
    diag2 = classify_failure(
        oracle_sql="SELECT NVL(status, 'STANDARD')",
        candidate_sql="SELECT COALESCE(status, 'STANDARD')",
        error="null grouping mismatch",
        flags=[{"title": "Oracle NVL"}],
        candidate_ast=[],
        tot_missing=0,
        tot_extra=1,
        expected_rows=4,
        actual_rows=5,
        proof_gap=False,
        awaiting_candidate_selection=False,
    )
    assert diag2.classification == "EMPTY_STRING_NULL_EQUIVALENCE"
    assert len(diag2.resolution_actions) >= 2
    assert any("NULLIF" in a["title"] for a in diag2.resolution_actions)

    # Proof gap classification
    diag3 = classify_failure(
        oracle_sql="SELECT 1",
        candidate_sql="SELECT 1",
        error="",
        flags=[],
        candidate_ast=[],
        tot_missing=0,
        tot_extra=0,
        expected_rows=0,
        actual_rows=0,
        proof_gap=True,
        awaiting_candidate_selection=False,
    )
    assert diag3.classification == "PROOF_GAP"
    assert len(diag3.resolution_actions) >= 2
    assert any("Reference" in a["title"] for a in diag3.resolution_actions)
