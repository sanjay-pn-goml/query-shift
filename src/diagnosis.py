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
    resolution_actions: tuple[dict[str, Any], ...] = ()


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

    # Dynamically generate enterprise resolution action cards
    resolution_actions: list[dict[str, Any]] = []

    if classification == "OUTER_JOIN_PREDICATE_DISPLACEMENT":
        resolution_actions = [
            {
                "id": "act_preserve_outer",
                "title": "Preserve Outer Semantics in JOIN ON",
                "strategy": "MODERN_STANDARD",
                "badge": "Recommended",
                "badge_color": "emerald",
                "description": "Relocate the WHERE clause filter on the outer-joined table directly into the LEFT JOIN ... ON condition. This ensures entities without matching joined records (e.g., customers with zero orders) are preserved with aggregate counts of 0.",
                "hint_text": "Move the WHERE clause filter on the outer-joined table directly into the LEFT JOIN ... ON condition so non-matching rows are not dropped."
            },
            {
                "id": "act_strict_inner",
                "title": "Enforce Strict Inner Join (Filter Non-Matching)",
                "strategy": "LEGACY_PARITY",
                "badge": "Alternative Policy",
                "badge_color": "blue",
                "description": "If company business policy genuinely intends to exclude non-matching entities, convert this into an explicit INNER JOIN.",
                "hint_text": "Convert to an explicit INNER JOIN, confirming that entities without matching child records should be excluded."
            },
            {
                "id": "act_outer_invariant",
                "title": "Enforce Outer Join Invariant Rule",
                "strategy": "CONTRACT_GUARDRAIL",
                "badge": "Rulebook",
                "badge_color": "purple",
                "description": "Require that all unique primary keys from the driving table appear in the output dataset.",
                "hint_text": "Ensure that every primary key from the driving table is present in the final result set."
            }
        ]
    elif classification == "EMPTY_STRING_NULL_EQUIVALENCE":
        resolution_actions = [
            {
                "id": "act_nullif_coalesce",
                "title": "Coalesce Both Empty String and NULL via NULLIF",
                "strategy": "MODERN_STANDARD",
                "badge": "Recommended",
                "badge_color": "emerald",
                "description": "In Oracle, '' is identical to NULL. In PostgreSQL, use COALESCE(NULLIF(col, ''), 'DEFAULT') to catch both blank strings and NULL values, merging them into the standard category.",
                "hint_text": "Use COALESCE(NULLIF(col, ''), 'DEFAULT') so that both empty strings '' and NULL are merged into the default category."
            },
            {
                "id": "act_preserve_empty_string",
                "title": "Treat Empty String as a Distinct Category",
                "strategy": "DATA_INTEGRITY",
                "badge": "Alternative Policy",
                "badge_color": "amber",
                "description": "If business requirements consider '' a distinct status separate from NULL, use standard COALESCE without NULLIF.",
                "hint_text": "Use bare COALESCE(col, 'DEFAULT') without NULLIF to preserve empty strings as a separate valid category."
            }
        ]
    elif classification == "DATE_BOUNDARY_TIMEZONE_TRUNCATION":
        resolution_actions = [
            {
                "id": "act_next_day_boundary",
                "title": "Inclusive Full Day Coverage (< Next Day 00:00)",
                "strategy": "MODERN_STANDARD",
                "badge": "Recommended",
                "badge_color": "emerald",
                "description": "Replace <= TO_DATE('YYYY-MM-DD') with < DATE 'YYYY-MM-(DD+1)' to capture transactions recorded throughout the entire final day (up to 23:59:59).",
                "hint_text": "Use < DATE (start of following day) instead of <= TO_DATE(...) so that afternoon transactions on the cutoff date are included."
            },
            {
                "id": "act_strict_midnight",
                "title": "Strict Midnight Cutoff (00:00:00)",
                "strategy": "LEGACY_PARITY",
                "badge": "Legacy Parity",
                "badge_color": "blue",
                "description": "If the legacy reporting system explicitly intended to exclude transactions occurring on the cutoff date after midnight, cast explicitly to TIMESTAMP 00:00:00.",
                "hint_text": "Cast explicitly to TIMESTAMP 'YYYY-MM-DD 00:00:00' to enforce strict midnight cutoff."
            },
            {
                "id": "act_date_trunc",
                "title": "Standardize via DATE_TRUNC",
                "strategy": "MODERN_STANDARD",
                "badge": "Clean ANSI",
                "badge_color": "emerald",
                "description": "Use date_trunc('day', col) or date_trunc('quarter', col) to align temporal aggregations cleanly.",
                "hint_text": "Use date_trunc for date grouping to ensure midnight alignment across timezones."
            }
        ]
    elif classification == "PROOF_GAP":
        resolution_actions = [
            {
                "id": "act_supply_reference",
                "title": "Provide Trusted Reference PostgreSQL Query",
                "strategy": "LEGACY_PARITY",
                "badge": "Deterministic Proof",
                "badge_color": "blue",
                "description": "Paste the trusted reference PostgreSQL SQL query in the Workbench to unlock automated row-by-row multiset comparison.",
                "hint_text": "Provide reference PostgreSQL query for deterministic multiset comparison."
            },
            {
                "id": "act_create_invariants",
                "title": "Synthesize Invariant Proof Rules",
                "strategy": "CONTRACT_GUARDRAIL",
                "badge": "Rulebook",
                "badge_color": "purple",
                "description": "Define uniqueness, non-null, and row count invariants on the Contracts page to certify the query without reference SQL.",
                "hint_text": "Assert uniqueness on primary key and non-null values for numeric metrics in the sandbox."
            }
        ]
    elif classification == "CARDINALITY_DUPLICATION":
        resolution_actions = [
            {
                "id": "act_add_distinct",
                "title": "Deduplicate Output via SELECT DISTINCT",
                "strategy": "MODERN_STANDARD",
                "badge": "Recommended",
                "badge_color": "emerald",
                "description": "Add DISTINCT to projection columns to collapse duplicate rows created by one-to-many child table joins.",
                "hint_text": "Add DISTINCT to the SELECT clause to eliminate duplicate rows caused by one-to-many relationship."
            },
            {
                "id": "act_pre_aggregate",
                "title": "Aggregate Child Table in CTE Before Joining",
                "strategy": "DATA_INTEGRITY",
                "badge": "Performance",
                "badge_color": "amber",
                "description": "Pre-aggregate the child table in a Common Table Expression (CTE) before joining to the parent entity.",
                "hint_text": "Pre-aggregate the joined child table in a CTE before joining to prevent Cartesian row inflation."
            }
        ]
    else:
        resolution_actions = [
            {
                "id": "act_align_dialect",
                "title": "Normalize PostgreSQL Dialect Syntax",
                "strategy": "MODERN_STANDARD",
                "badge": "Syntax Fix",
                "badge_color": "emerald",
                "description": "Correct dialect-specific functions, column identifiers, and type casting for PostgreSQL 16 compatibility.",
                "hint_text": "Fix PostgreSQL syntax compatibility, replace Oracle-specific functions, and ensure column names match schema mapping."
            },
            {
                "id": "act_verify_keys",
                "title": "Verify Foreign Key Joins & Filters",
                "strategy": "DATA_INTEGRITY",
                "badge": "Data Integrity",
                "badge_color": "amber",
                "description": "Inspect composite join keys and WHERE clause filters to ensure correct relationship mapping.",
                "hint_text": "Check foreign key join conditions and verify filter predicates against the schema mapping."
            }
        ]

    return FailureDiagnosis(
        classification=classification,
        technical_details=technical_details,
        suspect_clause=suspect_clause,
        suggested_hints=tuple(suggested_hints),
        hypothesis=hypothesis,
        resolution_actions=tuple(resolution_actions),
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
