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


def test_build_translation_prompts_metadata() -> None:
    built = prompts.build_translation_prompts(
        oracle_sql="SELECT 1",
        risk_flags_block="",
        schema_context="-- ddl",
        schema_mapping="map:",
    )
    assert built.version == prompts.PROMPT_VERSION
    assert len(built.fingerprint) == 16
    assert built.fingerprint == prompts.fingerprint(built.system, built.user)


def test_oracle_sql_wrapped_in_tags() -> None:
    user = prompts.build_user_prompt(
        oracle_sql="SELECT 1 FROM dual",
        risk_flags_block="",
        schema_context="x",
        schema_mapping="y",
    )
    assert "<oracle_sql>" in user
    assert "SELECT 1 FROM dual" in user
    assert "</oracle_sql>" in user


def test_previous_attempts_capped_in_prompt() -> None:
    history = [{"sql": f"SELECT {i}", "error": "fail", "total_missing": i} for i in range(5)]
    block = prompts._format_previous_attempts(history)
    assert "Showing last 2 of 5" in block
    assert "SELECT 3" in block or "SELECT 4" in block


def test_appendix_from_join_semantics_category() -> None:
    flags = [{"category": "join_semantics", "title": "Oracle (+) Outer Join Syntax"}]
    appendix = prompts.dynamic_system_appendix(flags)
    assert "OUTER JOIN" in appendix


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
