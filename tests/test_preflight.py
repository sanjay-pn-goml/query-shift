from __future__ import annotations

from src.preflight import assess_preflight, append_preflight_answers


def test_preflight_required_when_intent_thin_and_risks() -> None:
    flags = [{"severity": "CRITICAL", "title": "Oracle (+) Outer Join Syntax"}]
    need, questions = assess_preflight(flags, "")
    assert need is True
    assert len(questions) >= 1


def test_preflight_skipped_when_intent_rich() -> None:
    flags = [{"severity": "CRITICAL", "title": "Oracle (+) Outer Join Syntax"}]
    intent = "List ALL customers including zero orders; preserve 170 rows; cutoff June 1 inclusive for all."
    need, _ = assess_preflight(flags, intent)
    assert need is False


def test_append_preflight_answers() -> None:
    out = append_preflight_answers("Base intent", {"include_zero_rows": "yes"})
    assert "STEWARD PRE-FLIGHT" in out
    assert "LEFT JOIN" in out


def test_append_preflight_cutoff() -> None:
    out = append_preflight_answers("", {"cutoff_inclusive": "yes"})
    assert "23:59:59" in out
