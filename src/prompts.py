"""Prompt construction for Oracle→PostgreSQL translation (system + user messages)."""

from __future__ import annotations

import textwrap
from typing import Any, Optional


_BASE_SYSTEM = textwrap.dedent("""\
    You are an expert Oracle-to-PostgreSQL SQL migration engineer.
    Your job is to translate Oracle SQL into semantically equivalent PostgreSQL SQL.

    PROOF CONTRACT (non-negotiable):
    - Your SQL will be executed in a sandbox and compared to a reference result set and/or invariant rules.
    - Pass/fail is decided by deterministic execution, NOT by your confidence.
    - In ---EXPLANATION---, describe choices honestly; do not claim the migration is verified until the engine proves it.

    CRITICAL RULES — violating any of these causes silent data bugs:
    1. JOIN SEMANTICS: Never move a filter on an outer-joined table from the ON clause
       into the WHERE clause. That silently converts a LEFT JOIN into an INNER JOIN,
       dropping unmatched rows. Always keep outer-join filters in the ON clause.
    2. ORACLE (+) OUTER JOIN: Predicates on the table marked with (+) belong in LEFT JOIN ... ON,
       not WHERE. Preserve all driving-table rows (e.g. customers with zero matching orders).
    3. EMPTY STRING vs NULL: Oracle treats '' as NULL. PostgreSQL does not.
       Never use bare COALESCE(col, default) for status/string columns.
       Always use COALESCE(NULLIF(col, ''), default) to handle both '' and NULL.
    4. DATE BOUNDARIES: Oracle TO_DATE('2021-06-30') truncates to midnight 00:00:00.
       Using <= TIMESTAMP '2021-06-30 00:00:00' silently omits orders on June 30.
       Use col < DATE '2021-07-01' to include the full last day.
    5. TRUNC vs date_trunc: Oracle TRUNC(col, 'Q') → PostgreSQL date_trunc('quarter', col).
    6. NVL → COALESCE (apply rule 3 for string columns).
    7. DECODE → CASE WHEN (mind NULL equality differences).
    8. Table and column names: lowercase snake_case per schema mapping.
    9. Output PostgreSQL only: no (+), ROWNUM, CONNECT BY, SYSDATE, or Oracle TO_DATE format strings.

    OUTPUT FORMAT (strict — parsers depend on this):
    ---SQL---
    <translated PostgreSQL SQL here, nothing else>
    ---END---
    ---EXPLANATION---
    Use these section headings (plain text):
    Semantic goal:
    Join semantics:
    NULL / strings:
    Dates:
    Schema mapping:
    Risks addressed:
    ---END---

    Do not add any text outside these markers.
""")


_APPENDIX_OUTER_JOIN = textwrap.dedent("""\
    APPENDIX — OUTER JOIN (+) detected:
    - Rewrite to explicit LEFT JOIN; keep optional-side filters in ON.
    - Self-check: would a row with no join match still appear with NULL/zero aggregates?
""")


_APPENDIX_DATE = textwrap.dedent("""\
    APPENDIX — DATE / TRUNC / TO_DATE detected:
    - Prefer half-open intervals: col < start_of_next_period.
    - TRUNC(..., 'Q') → date_trunc('quarter', col) with consistent timezone semantics.
""")


_APPENDIX_NULL = textwrap.dedent("""\
    APPENDIX — NVL / status grouping detected:
    - Use COALESCE(NULLIF(col, ''), default) in SELECT and GROUP BY.
""")


_APPENDIX_ROWNUM = textwrap.dedent("""\
    APPENDIX — ROWNUM detected:
    - PostgreSQL: ORDER BY ... LIMIT n (ROWNUM in Oracle subqueries often becomes LIMIT on the outer query).
    - Always qualify column names (e.g. c.customer_id) when multiple tables are in scope.
    - Do not use bare ROWNUM; preserve top-N ordering semantics.
""")


_VARIANT_SYSTEM_ADDENDA: dict[str, str] = {
    "strict_oracle_equivalence": (
        "STRATEGY: Strict Oracle Equivalence. Outer join predicates MUST stay in JOIN ... ON clauses. "
        "Use COALESCE(NULLIF(col, ''), default) to strictly preserve Oracle's empty-string=NULL behavior. "
        "Use half-open date boundaries (< next day)."
    ),
    "ansi_standard": (
        "STRATEGY: Standard ANSI PostgreSQL. Use standard ANSI LEFT JOIN ... ON, standard COALESCE(col, default) "
        "without NULLIF wrappers, and canonical date_trunc."
    ),
    "defensive_explicit": (
        "STRATEGY: Defensive Explicit SQL. Use explicit CASE WHEN conditions for null and empty checks "
        "(e.g. CASE WHEN col IS NULL OR col = '' THEN default ELSE col END), explicit type casts, and defensive filter placement."
    ),
    "join_on_filters": "STRATEGY: Prioritize correct OUTER JOIN semantics; outer-table filters MUST stay in ON, with strict NULLIF handling.",
    "null_and_dates": "STRATEGY: Prioritize standard ANSI COALESCE without NULLIF wrappers and canonical date boundaries.",
    "literal_mapping": "STRATEGY: Prioritize explicit CASE WHEN constructs and direct column mapping.",
}


def dynamic_system_appendix(risk_flags: list[dict]) -> str:
    """Category-specific system addendum from static PLAN flags."""
    hay = " ".join(
        f"{f.get('title', '')} {f.get('category', '')}" for f in risk_flags
    ).lower()
    parts: list[str] = []
    if "(+)" in hay or "outer join" in hay or "join_semantics" in hay:
        parts.append(_APPENDIX_OUTER_JOIN)
    if "date" in hay or "trunc" in hay or "to_date" in hay or "date_or_time" in hay:
        parts.append(_APPENDIX_DATE)
    if "nvl" in hay or "null" in hay or "empty-string" in hay or "null_type" in hay:
        parts.append(_APPENDIX_NULL)
    if "rownum" in hay:
        parts.append(_APPENDIX_ROWNUM)
    return "\n".join(parts).strip()


def build_system_prompt(
    risk_flags: list[dict] | None = None,
    variant_label: str | None = None,
) -> str:
    parts = [_BASE_SYSTEM]
    appendix = dynamic_system_appendix(risk_flags or [])
    if appendix:
        parts.append(appendix)
    if variant_label and variant_label in _VARIANT_SYSTEM_ADDENDA:
        parts.append(_VARIANT_SYSTEM_ADDENDA[variant_label])
    return "\n\n".join(p.strip() for p in parts if p.strip())


def build_user_prompt(
    *,
    oracle_sql: str,
    risk_flags_block: str,
    schema_context: str,
    schema_mapping: str,
    business_intent: str = "",
    target_schema: str = "",
    invariants_block: str = "",
    proof_mode_line: str = "",
    transpile_preview: str = "",
    previous_attempts: list[dict] | None = None,
    retry_guidance: dict[str, Any] | None = None,
    human_hint: str | None = None,
    translation_strategy: str = "",
) -> str:
    parts: list[str] = []

    if business_intent:
        parts.append(f"BUSINESS INTENT:\n{business_intent}\n")

    if proof_mode_line:
        parts.append(f"PROOF EXPECTATIONS:\n{proof_mode_line}\n")

    if invariants_block:
        parts.append(f"INVARIANTS (must satisfy after execution):\n{invariants_block}\n")

    if risk_flags_block.strip():
        block = risk_flags_block.strip()
        if not block.lower().startswith("static risk"):
            block = f"STATIC RISK ANALYSIS:\n{block}"
        parts.append(f"{block}\n")

    if translation_strategy:
        parts.append(f"TRANSLATION STRATEGY EMPHASIS:\n{translation_strategy}\n")

    if transpile_preview:
        parts.append(
            "SQLGLOT NAIVE TRANSPILATION PREVIEW (untrusted — semantics may be wrong; do not copy blindly):\n"
            f"{transpile_preview}\n"
        )

    parts.append(f"SCHEMA MAPPING (Oracle → PostgreSQL):\n{schema_mapping}\n")
    parts.append(f"SOURCE SCHEMA (Oracle):\n{schema_context}\n")

    if target_schema.strip():
        parts.append(f"TARGET SCHEMA (PostgreSQL reference):\n{target_schema}\n")

    if retry_guidance and not human_hint:
        parts.append(_format_retry_guidance(retry_guidance))

    if previous_attempts:
        parts.append(_format_previous_attempts(previous_attempts))

    if human_hint:
        parts.append(_format_human_hint(human_hint))

    parts.append(f"ORACLE SQL TO TRANSLATE:\n{oracle_sql}")

    return "\n".join(parts)


def _format_retry_guidance(g: dict[str, Any]) -> str:
    lines = [
        "DETERMINISTIC FAILURE ANALYSIS (from last execution — prioritize fixing this):",
        f"  Classification: {g.get('classification', '')}",
        f"  Hypothesis: {g.get('hypothesis', '')}",
        f"  Reference rows: {g.get('expected_rows', '?')} | Candidate rows: {g.get('actual_rows', '?')} | "
        f"Missing: {g.get('total_missing', 0)} | Extra: {g.get('total_extra', 0)}",
    ]
    hints = g.get("suggested_hints") or []
    if hints:
        lines.append("  Suggested fixes:")
        for h in hints[:4]:
            lines.append(f"    - {h}")
    summary = g.get("technical_summary", "")
    if summary:
        lines.append(f"  Details: {summary[:600]}")
    ast_titles = g.get("candidate_ast_titles") or []
    if ast_titles:
        lines.append(f"  Candidate SQLGlot flags: {', '.join(ast_titles)}")
    diff = g.get("structural_diff") or []
    if diff:
        lines.append("  Structural diff (excerpt):")
        for line in diff[:3]:
            lines.append(f"    {line}")
    lines.append("")
    return "\n".join(lines)


def _format_previous_attempts(previous_attempts: list[dict]) -> str:
    lines = ["PREVIOUS TRANSLATION ATTEMPTS THAT FAILED:"]
    for i, attempt in enumerate(previous_attempts, 1):
        lines.append(f"\nAttempt {i}:")
        lines.append(f"  SQL tried:\n{attempt.get('sql', '')}")
        err = attempt.get("error", "")
        if err:
            lines.append(f"  Failure: {err}")
        tm = attempt.get("total_missing")
        te = attempt.get("total_extra")
        if tm is not None or te is not None:
            lines.append(f"  Row drift: missing={tm or 0}, extra={te or 0}")
        if attempt.get("missing_rows"):
            rows_preview = attempt["missing_rows"][:5]
            lines.append(
                f"  Missing rows (first {len(rows_preview)} of "
                f"{attempt.get('total_missing', len(rows_preview))}): {rows_preview}"
            )
        if attempt.get("extra_rows"):
            rows_preview = attempt["extra_rows"][:5]
            lines.append(f"  Extra rows (first {len(rows_preview)}): {rows_preview}")
    lines.append("\nFix ALL issues above; address row loss before syntax tweaks.\n")
    return "\n".join(lines)


def _format_human_hint(human_hint: str) -> str:
    return textwrap.dedent(f"""\
        CRITICAL HUMAN REVIEWER GUIDANCE:
        "{human_hint}"

        Apply this directive using the failure evidence above. Human guidance overrides default assumptions
        for join placement, date cutoffs, and NULLIF/COALESCE patterns.
    """)


def proof_mode_line(reference_sql: str, has_invariants: bool) -> str:
    ref = (reference_sql or "").strip()
    if ref and has_invariants:
        return (
            "Multiset comparison against reference SQL AND invariant rules must pass. "
            "Row count and aggregates must match exactly (within configured tolerances)."
        )
    if ref:
        return "Multiset comparison against reference SQL must pass (every row, with multiplicity)."
    if has_invariants:
        return "Invariant rules must pass; there is no reference SQL for row-by-row comparison."
    return (
        "Proof may be limited (no reference SQL / no invariants). Still produce best-effort semantic SQL."
    )
