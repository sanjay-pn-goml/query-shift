"""Deterministic failure classification for measure/diagnose/escalation (no LLM)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class FailureDiagnosis:
    classification: str
    technical_details: str
    suspect_clause: str
    suggested_hints: tuple[str, ...]
    hypothesis: str


def classify_failure(
    *,
    oracle_sql: str,
    candidate_sql: str,
    error: str,
    flags: list[dict],
    candidate_ast: list[dict],
    tot_missing: int,
    tot_extra: int,
    expected_rows: int,
    actual_rows: int,
    proof_gap: bool,
    awaiting_candidate_selection: bool,
) -> FailureDiagnosis:
    """Classify a failed measure attempt and produce steward/retry guidance."""
    err = error or ""
    classification = "SEMANTIC_OUTPUT_DIVERGENCE"
    technical_details = ""
    suggested_hints: list[str] = []
    suspect_clause = ""

    if awaiting_candidate_selection:
        classification = "MULTI_CANDIDATE_SELECTION"
        technical_details = (
            "Multiple translation candidates were measured; none passed deterministic proof. "
            "Select the candidate that best matches business intent, then re-test or apply steward guidance."
        )
        suggested_hints = [
            "Select candidate with date filter inside JOIN ON",
            "Select candidate with NULLIF for empty strings",
        ]
        suspect_clause = "Ambiguous join / NULL / date translation fork"
    elif proof_gap:
        classification = "PROOF_GAP"
        technical_details = (
            "Deterministic proof is not configured for this query. "
            "Add reference SQL and/or proof rules on the Contracts page that match this Oracle query."
        )
        suggested_hints = [
            "Paste a trusted reference PostgreSQL query in the Workbench",
            "Add proof rules on Contracts that trigger for this Oracle SQL pattern",
        ]
        suspect_clause = "Missing proof contract (reference + invariants)"
    elif any(
        "Outer Join Filter in WHERE" in (f.get("title") or "")
        for f in candidate_ast
    ) or (tot_missing > 0 and tot_extra == 0):
        classification = "OUTER_JOIN_PREDICATE_DISPLACEMENT"
        technical_details = (
            f"The candidate query returned {actual_rows} rows, which is MISSING {tot_missing} "
            f"rows present in the {expected_rows}-row reference dataset. "
            "In Oracle, (+) notation in the WHERE clause preserves rows from the primary table even when joined "
            "table conditions fail. Translating this filter into a standard WHERE clause in PostgreSQL implicitly "
            "converts the LEFT JOIN into an INNER JOIN, silently discarding records (such as customers with 0 orders)."
        )
        suspect_clause = "WHERE clause filtering on the outer-joined table"
        suggested_hints = [
            "Move WHERE filter into LEFT JOIN ... ON clause",
            "Keep joined table filters in the ON condition so non-matching rows are retained",
            "Ensure customers with 0 matching orders are preserved",
        ]
    elif (
        "date" in err.lower()
        or "trunc" in err.lower()
        or "timestamp" in err.lower()
        or any("date" in f.get("title", "").lower() for f in flags)
    ):
        classification = "DATE_BOUNDARY_TIMEZONE_TRUNCATION"
        technical_details = (
            "Date or timestamp boundary condition discrepancy. In Oracle, TO_DATE('YYYY-MM-DD') truncates at midnight (00:00:00). "
            "A filter like `<= TO_DATE('2021-06-30')` silently drops records created during the rest of that day (up to 23:59:59.999). "
            "In PostgreSQL, the robust boundary convention is `< DATE '2021-07-01'` (start of next day) or explicit `date_trunc`."
        )
        suspect_clause = "<= TO_DATE / date comparison boundary"
        suggested_hints = [
            "Use < DATE '2021-07-01' instead of <= TO_DATE('2021-06-30')",
            "Use date_trunc('quarter', col) and strict day intervals",
            "Include orders placed up to 23:59:59 on the cutoff date",
        ]
    elif (
        "null" in err.lower()
        or "group" in err.lower()
        or any("null" in f.get("title", "").lower() for f in flags)
    ):
        classification = "EMPTY_STRING_NULL_EQUIVALENCE"
        technical_details = (
            "Oracle treats empty strings '' identically to NULL. In PostgreSQL, '' is a distinct, non-null string value. "
            "Using bare COALESCE(status, 'STANDARD') fails to map empty strings to 'STANDARD', producing spurious grouping buckets. "
            "The standard pattern in PostgreSQL is COALESCE(NULLIF(col, ''), 'STANDARD')."
        )
        suspect_clause = "COALESCE or status grouping expression"
        suggested_hints = [
            "Use COALESCE(NULLIF(col, ''), 'STANDARD') to catch both empty strings and NULLs",
            "Ensure status grouping aggregates empty strings into the default category",
        ]
    elif tot_extra > 0:
        classification = "CARDINALITY_DUPLICATION"
        technical_details = (
            f"The candidate query generated {tot_extra} EXTRA row(s) beyond the expected reference count. "
            "This typically indicates an unintentional Cartesian product, missing join key, or omitted DISTINCT keyword."
        )
        suspect_clause = "JOIN condition or missing DISTINCT"
        suggested_hints = [
            "Add DISTINCT to eliminate duplicate rows",
            "Verify join keys between source and joined tables",
        ]
    else:
        classification = "EXECUTION_OR_SYNTAX_ERROR"
        technical_details = f"Query execution failed: {err}" if err else "Verification failed without row-level drift."
        suggested_hints = ["Review syntax compatibility and column names"]

    hypothesis = suggested_hints[0] if suggested_hints else technical_details[:200]
    return FailureDiagnosis(
        classification=classification,
        technical_details=technical_details,
        suspect_clause=suspect_clause,
        suggested_hints=tuple(suggested_hints),
        hypothesis=hypothesis,
    )


def diagnosis_from_state(state: dict[str, Any]) -> FailureDiagnosis:
    """Build diagnosis from LangGraph modernization state after a failed measure."""
    candidate_sql = state.get("candidate_sql", "")
    structural_diff = state.get("structural_diff") or []
    reference_sql = (state.get("reference_sql") or "").strip()
    if not structural_diff and candidate_sql and reference_sql:
        from src import risk_analyzer

        structural_diff = risk_analyzer.structural_diff_summary(reference_sql, candidate_sql)

    return classify_failure(
        oracle_sql=state.get("oracle_sql", ""),
        candidate_sql=candidate_sql,
        error=state.get("error", ""),
        flags=state.get("risk_flags", []),
        candidate_ast=state.get("candidate_risk_flags", []),
        tot_missing=int(state.get("total_missing", 0)),
        tot_extra=int(state.get("total_extra", 0)),
        expected_rows=int(state.get("expected_rows", 0)),
        actual_rows=int(state.get("actual_rows", 0)),
        proof_gap=bool(state.get("proof_gap", False)),
        awaiting_candidate_selection=bool(state.get("awaiting_candidate_selection", False)),
    )


def retry_guidance_dict(diagnosis: FailureDiagnosis, state: dict[str, Any]) -> dict[str, Any]:
    """Compact packet for LLM self-heal prompts."""
    return {
        "classification": diagnosis.classification,
        "hypothesis": diagnosis.hypothesis,
        "suggested_hints": list(diagnosis.suggested_hints),
        "technical_summary": diagnosis.technical_details,
        "expected_rows": state.get("expected_rows", 0),
        "actual_rows": state.get("actual_rows", 0),
        "total_missing": state.get("total_missing", 0),
        "total_extra": state.get("total_extra", 0),
        "structural_diff": (state.get("structural_diff") or [])[:5],
        "candidate_ast_titles": [
            f.get("title", "") for f in (state.get("candidate_risk_flags") or [])[:5]
        ],
    }
