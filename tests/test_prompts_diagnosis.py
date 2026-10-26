from __future__ import annotations

from src.diagnosis import classify_failure
from src.invariants import format_invariants_for_prompt, load_rules
from src import prompts
from src.risk_analyzer import flags_dicts_to_prompt_block, risk_flags_warrant_multi_candidate


def test_format_invariants_for_case1() -> None:
    oracle = "customer_id(+) order_tms(+)"
    text = format_invariants_for_prompt(oracle, load_rules())
    assert "170" in text
    assert "Account Conservation" in text


def test_risk_flags_warrant_multi_candidate() -> None:
    flags = [{"severity": "CRITICAL", "category": "join_semantics", "title": "Oracle (+) Outer Join Syntax"}]
    assert risk_flags_warrant_multi_candidate(flags) is True
    assert risk_flags_warrant_multi_candidate([]) is False
    rownum = [{"severity": "CRITICAL", "category": "unsupported_construct", "title": "Oracle ROWNUM Pseudo-Column"}]
    assert risk_flags_warrant_multi_candidate(rownum) is False


def test_flags_dicts_no_double_header_in_user_prompt() -> None:
    flags = [{"severity": "WARNING", "category": "join_semantics", "title": "T", "description": "D"}]
    block = flags_dicts_to_prompt_block(flags)
    user = prompts.build_user_prompt(
        oracle_sql="SELECT 1",
        risk_flags_block=block,
        schema_context="-- ddl",
        schema_mapping="map:",
    )
    assert user.count("STATIC RISK ANALYSIS") == 1


def test_classify_outer_join_row_loss() -> None:
    d = classify_failure(
        oracle_sql="(+)",
        candidate_sql="SELECT 1",
        error="",
        flags=[],
        candidate_ast=[],
        tot_missing=13,
        tot_extra=0,
        expected_rows=170,
        actual_rows=157,
        proof_gap=False,
        awaiting_candidate_selection=False,
    )
    assert d.classification == "OUTER_JOIN_PREDICATE_DISPLACEMENT"
    assert d.suggested_hints
