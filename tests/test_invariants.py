from __future__ import annotations

import pandas as pd

from src.invariants import evaluate_invariants, has_executable_proof, load_rules


def test_has_executable_proof_with_reference() -> None:
    assert has_executable_proof("SELECT 1", "SELECT 1", load_rules())


def test_min_rows_invariant_fails() -> None:
    df = pd.DataFrame({"customer_id": list(range(157)), "total_orders": [0] * 157})
    oracle = "customer_id(+) order_tms(+)"
    passed, results = evaluate_invariants(oracle, df, None, load_rules())
    assert not passed
    assert results
    assert results[0]["rule_id"] == "account_conservation"


def test_min_rows_invariant_passes() -> None:
    df = pd.DataFrame({"customer_id": list(range(170)), "total_orders": [0] * 170})
    oracle = "customer_id(+) order_tms(+)"
    passed, _ = evaluate_invariants(oracle, df, None, load_rules())
    assert passed


def test_custom_rule_payload_builds_checks() -> None:
    from api import InvariantRulePayload, _check_from_ui_payload

    checks = _check_from_ui_payload(
        InvariantRulePayload(
            title="T",
            rule="d",
            triggerKeywords="from customers",
            checkType="min_rows",
            checkMin=1,
        )
    )
    assert checks == [{"type": "min_rows", "min": 1}]


def test_trigger_matches_oracle_with_extra_whitespace() -> None:
    doc = {
        "version": 1,
        "rules": [
            {
                "id": "custom_count",
                "title": "Count sanity",
                "enabled": True,
                "trigger_keywords": ["from customers"],
                "checks": [{"type": "min_rows", "min": 1}],
            }
        ],
    }
    oracle = "SELECT COUNT(*) AS customer_count\nFROM   CUSTOMERS;"
    df = pd.DataFrame({"customer_count": [170]})
    passed, results = evaluate_invariants(oracle, df, None, doc)
    assert passed
    assert results


def test_custom_triggered_invariant_on_count_query() -> None:
    doc = load_rules()
    doc = {
        "version": 1,
        "rules": [
            {
                "id": "custom_count",
                "title": "Count sanity",
                "enabled": True,
                "trigger_keywords": ["from customers"],
                "checks": [{"type": "min_rows", "min": 1}],
            }
        ],
    }
    df = pd.DataFrame({"customer_count": [170]})
    oracle = "SELECT COUNT(*) FROM CUSTOMERS"
    passed, results = evaluate_invariants(oracle, df, None, doc)
    assert passed
    assert results[0]["rule_id"] == "custom_count"
