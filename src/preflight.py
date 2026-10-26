"""Pre-flight steward checks before the first LLM translation attempt."""

from __future__ import annotations

from typing import Any


def _critical_risk_count(risk_flags: list[dict]) -> int:
    n = 0
    for f in risk_flags:
        sev = str(f.get("severity", "")).upper()
        if sev in ("CRITICAL", "WARNING"):
            n += 1
    return n


def assess_preflight(risk_flags: list[dict], business_intent: str) -> tuple[bool, list[dict[str, str]]]:
    """
    Return (needs_confirmation, questions).
    Requires steward acknowledgment when risks are high and intent is thin.
    """
    intent = (business_intent or "").strip()
    critical = _critical_risk_count(risk_flags)
    thin_intent = len(intent) < 48

    if critical == 0 or not thin_intent:
        return False, []

    questions: list[dict[str, str]] = []
    titles = " ".join(f.get("title", "") for f in risk_flags).lower()
    hay = (intent + " " + titles).lower()

    if "(+)" in hay or "outer join" in hay or "join" in titles:
        questions.append({
            "id": "include_zero_rows",
            "prompt": "Should rows with NO matching joined records still appear (e.g. count = 0)?",
            "default": "yes",
        })
    if "date" in hay or "trunc" in hay or "to_date" in hay:
        questions.append({
            "id": "cutoff_inclusive",
            "prompt": "Should the cutoff date include the entire last day (through 23:59:59)?",
            "default": "yes",
        })
    if "nvl" in hay or "null" in hay or "empty" in hay:
        questions.append({
            "id": "empty_as_null",
            "prompt": "Treat empty string '' the same as NULL for grouping?",
            "default": "yes",
        })

    if not questions:
        questions.append({
            "id": "confirm_intent",
            "prompt": "Briefly confirm what the report must include (who/what must NOT be dropped).",
            "default": "",
        })

    return True, questions


def _constraint_include_zero_rows(val: str) -> str:
    v = (val or "").strip().lower()
    if v in ("yes", "y", "true", "1"):
        return (
            "Unmatched join keys MUST still appear in the result (e.g. COUNT = 0). "
            "Use LEFT JOIN and keep filters on the optional table in the ON clause, not WHERE."
        )
    return "Only rows with matching join keys may appear (inner join semantics)."


def _constraint_cutoff_inclusive(val: str) -> str:
    v = (val or "").strip().lower()
    if v in ("yes", "y", "true", "1"):
        return (
            "The cutoff date MUST include the entire calendar day through 23:59:59. "
            "Use half-open bounds: col < start_of_next_day."
        )
    return "Cutoff is exclusive at midnight on the stated date."


def _constraint_empty_as_null(val: str) -> str:
    v = (val or "").strip().lower()
    if v in ("yes", "y", "true", "1"):
        return (
            "Treat empty string '' the same as NULL for grouping and defaults: "
            "COALESCE(NULLIF(col, ''), default)."
        )
    return "Distinguish empty string from NULL in PostgreSQL."


def _constraint_confirm_intent(val: str) -> str:
    text = (val or "").strip()
    if not text:
        return ""
    return f"Steward confirmed report scope: {text}"


_PREFLIGHT_ID_TO_CONSTRAINT = {
    "include_zero_rows": _constraint_include_zero_rows,
    "cutoff_inclusive": _constraint_cutoff_inclusive,
    "empty_as_null": _constraint_empty_as_null,
    "confirm_intent": _constraint_confirm_intent,
}


def append_preflight_answers(business_intent: str, answers: dict[str, str]) -> str:
    """Merge steward pre-flight answers into business intent for the LLM."""
    if not answers:
        return business_intent
    lines = [business_intent.strip()] if business_intent.strip() else []
    lines.append("STEWARD PRE-FLIGHT CONFIRMATIONS (binding constraints):")
    for key, val in answers.items():
        if not val:
            continue
        mapper = _PREFLIGHT_ID_TO_CONSTRAINT.get(key)
        if mapper:
            sentence = mapper(val)
            if sentence:
                lines.append(f"- {sentence}")
        else:
            lines.append(f"- {key}: {val}")
    return "\n".join(lines)
