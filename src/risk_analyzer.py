"""Static AST-based risk analyzer for Oracle SQL migration to PostgreSQL.

Uses SQLGlot to parse and inspect query structure. Returns a list of
RiskFlag objects before any LLM call is made — independent, deterministic
analysis only. Each flag carries a severity, category, and plain-English
description that gets injected into the LLM prompt.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

try:
    import sqlglot
    import sqlglot.expressions as exp
    _SQLGLOT_AVAILABLE = True
except ImportError:
    _SQLGLOT_AVAILABLE = False


class Severity(str, Enum):
    CRITICAL = "CRITICAL"   # Will produce wrong results if ignored
    WARNING  = "WARNING"    # Likely semantic change; needs validation
    INFO     = "INFO"       # Dialect difference; usually safe but worth noting


class RiskCategory(str, Enum):
    JOIN_SEMANTICS        = "join_semantics"
    NULL_AGGREGATION      = "null_type_or_aggregation_semantics"
    DATE_TIME             = "date_or_time_semantics"
    SILENT_FAILURE        = "silent_executable_failure"
    SCHEMA_MAPPING        = "schema_mapping"
    UNSUPPORTED_CONSTRUCT = "unsupported_construct"


@dataclass
class RiskFlag:
    category:    RiskCategory
    severity:    Severity
    title:       str
    description: str
    oracle_expr: Optional[str] = None   # The Oracle fragment that triggered this
    pg_fix:      Optional[str] = None   # Suggested PostgreSQL equivalent
    line_hint:   Optional[str] = None   # Context snippet from the raw SQL


# ---------------------------------------------------------------------------
# Regex patterns for constructs that SQLGlot may not fully parse as Oracle
# ---------------------------------------------------------------------------

_ORACLE_OUTER_JOIN_RE   = re.compile(r'\(\+\)',          re.IGNORECASE)
_NVL_RE                 = re.compile(r'\bNVL2?\s*\(',    re.IGNORECASE)
_DECODE_RE              = re.compile(r'\bDECODE\s*\(',   re.IGNORECASE)
_ROWNUM_RE              = re.compile(r'\bROWNUM\b',       re.IGNORECASE)
_SYSDATE_RE             = re.compile(r'\bSYSDATE\b',     re.IGNORECASE)
_TRUNC_DATE_RE          = re.compile(r'\bTRUNC\s*\(',    re.IGNORECASE)
_TO_DATE_RE             = re.compile(r'\bTO_DATE\s*\(',  re.IGNORECASE)
_TO_CHAR_RE             = re.compile(r'\bTO_CHAR\s*\(',  re.IGNORECASE)
_TO_NUMBER_RE           = re.compile(r'\bTO_NUMBER\s*\(',re.IGNORECASE)
_EMPTY_STR_COALESCE_RE  = re.compile(
    r"COALESCE\s*\(\s*\w+[\w.]*\s*,\s*'[^']+'\s*\)",    re.IGNORECASE
)
_CONNECT_BY_RE          = re.compile(r'\bCONNECT\s+BY\b', re.IGNORECASE)
_START_WITH_RE          = re.compile(r'\bSTART\s+WITH\b',  re.IGNORECASE)
_PIVOT_RE               = re.compile(r'\bPIVOT\s*\(',      re.IGNORECASE)
_LEVEL_RE               = re.compile(r'\bLEVEL\b',         re.IGNORECASE)


def _snippet(sql: str, match: re.Match, context: int = 40) -> str:
    """Return a short context snippet around a regex match."""
    s = max(0, match.start() - context)
    e = min(len(sql), match.end() + context)
    raw = sql[s:e].replace('\n', ' ').strip()
    return f"…{raw}…" if s > 0 or e < len(sql) else raw


def _regex_flags(sql: str) -> list[RiskFlag]:
    """Run all regex-based checks. These catch constructs SQLGlot may emit
    warnings for or silently strip during Oracle→DuckDB dialect conversion."""
    flags: list[RiskFlag] = []

    # ── (1) Oracle outer join (+) ──────────────────────────────────────────
    for m in _ORACLE_OUTER_JOIN_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.JOIN_SEMANTICS,
            severity    = Severity.CRITICAL,
            title       = "Oracle (+) Outer Join Syntax",
            description = (
                "Oracle's (+) notation is a non-ANSI outer join syntax. "
                "Translators often drop the (+) and convert the filter into a "
                "WHERE clause condition, silently turning the outer join into "
                "an inner join and dropping unmatched rows (e.g. customers "
                "with no orders)."
            ),
            oracle_expr = "(+)",
            pg_fix      = "Use explicit LEFT JOIN / RIGHT JOIN with the filter "
                          "kept in the ON clause, not the WHERE clause.",
            line_hint   = _snippet(sql, m),
        ))
        break  # One flag per pattern is enough; avoid noise

    # ── (2) NVL / NVL2 ───────────────────────────────────────────────────
    for m in _NVL_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.NULL_AGGREGATION,
            severity    = Severity.WARNING,
            title       = "Oracle NVL / NVL2 Function",
            description = (
                "NVL(x, default) is Oracle-only. It maps to COALESCE(x, default) "
                "in PostgreSQL, but beware: if the source query uses NVL to handle "
                "Oracle's empty-string-as-NULL, a bare COALESCE will miss empty "
                "strings in PostgreSQL. Use COALESCE(NULLIF(x, ''), default)."
            ),
            oracle_expr = m.group(0),
            pg_fix      = "COALESCE(x, default)  — or COALESCE(NULLIF(x,''), default) "
                          "if x can be an empty string.",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (3) DECODE ────────────────────────────────────────────────────────
    for m in _DECODE_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.NULL_AGGREGATION,
            severity    = Severity.WARNING,
            title       = "Oracle DECODE Function",
            description = (
                "DECODE is an Oracle-specific conditional that treats NULL as "
                "equal to NULL, unlike a standard CASE WHEN expression. "
                "Replacing DECODE with CASE WHEN may change NULL-handling semantics."
            ),
            oracle_expr = "DECODE(...)",
            pg_fix      = "CASE WHEN col IS NULL THEN ... WHEN col = val THEN ... END",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (4) Empty-string COALESCE without NULLIF ──────────────────────────
    #   Pattern: COALESCE(col, 'literal') — missing NULLIF guard
    found_coalesce = False
    for m in _EMPTY_STR_COALESCE_RE.finditer(sql):
        # Only flag if there's no NULLIF already wrapping it
        context_before = sql[max(0, m.start()-10):m.start()]
        if 'NULLIF' not in context_before.upper():
            flags.append(RiskFlag(
                category    = RiskCategory.NULL_AGGREGATION,
                severity    = Severity.CRITICAL,
                title       = "Empty-String vs NULL Trap (Oracle-to-PostgreSQL)",
                description = (
                    "Oracle stores empty strings '' as NULL; PostgreSQL does not. "
                    "A COALESCE(col, 'default') will correctly handle NULL values but "
                    "will NOT handle empty strings in PostgreSQL, causing a separate "
                    "blank group in aggregations instead of grouping with the default. "
                    "The fix is COALESCE(NULLIF(col, ''), 'default')."
                ),
                oracle_expr = m.group(0),
                pg_fix      = "COALESCE(NULLIF(col, ''), 'default')",
                line_hint   = _snippet(sql, m),
            ))
            found_coalesce = True
            break

    # Also flag if NVL was found (handled above) — NVL on a status field
    # is a strong signal for the empty-string trap even without COALESCE
    if not found_coalesce and _NVL_RE.search(sql):
        # Check if the status column is involved
        if re.search(r'(?:order_status|status)\s*,\s*\'', sql, re.IGNORECASE):
            flags.append(RiskFlag(
                category    = RiskCategory.NULL_AGGREGATION,
                severity    = Severity.CRITICAL,
                title       = "Empty-String vs NULL Trap via NVL",
                description = (
                    "NVL on a status column strongly suggests the Oracle query "
                    "relies on Oracle's empty-string-as-NULL behaviour. "
                    "In PostgreSQL, empty string '' ≠ NULL. The translated "
                    "COALESCE must wrap the column in NULLIF(col, '') first."
                ),
                oracle_expr = "NVL(order_status, 'DEFAULT')",
                pg_fix      = "COALESCE(NULLIF(order_status, ''), 'DEFAULT')",
            ))

    # ── (5) ROWNUM ────────────────────────────────────────────────────────
    for m in _ROWNUM_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.UNSUPPORTED_CONSTRUCT,
            severity    = Severity.CRITICAL,
            title       = "Oracle ROWNUM Pseudo-Column",
            description = (
                "ROWNUM is Oracle-specific row numbering evaluated before ORDER BY. "
                "In PostgreSQL, use LIMIT n or ROW_NUMBER() OVER (...) in a CTE. "
                "A direct translation of ROWNUM < n without adjustment "
                "produces non-deterministic results."
            ),
            oracle_expr = "ROWNUM",
            pg_fix      = "LIMIT n  (or ROW_NUMBER() OVER (ORDER BY ...) in a CTE)",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (6) SYSDATE ───────────────────────────────────────────────────────
    for m in _SYSDATE_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.DATE_TIME,
            severity    = Severity.WARNING,
            title       = "Oracle SYSDATE",
            description = (
                "SYSDATE returns the current date in Oracle (without time zone). "
                "PostgreSQL equivalent is CURRENT_DATE (date only) or NOW() / "
                "CURRENT_TIMESTAMP (with time zone). The correct replacement "
                "depends on whether the column is DATE or TIMESTAMP."
            ),
            oracle_expr = "SYSDATE",
            pg_fix      = "CURRENT_DATE  or  NOW()",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (7) TRUNC on a date/timestamp ─────────────────────────────────────
    for m in _TRUNC_DATE_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.DATE_TIME,
            severity    = Severity.CRITICAL,
            title       = "Oracle TRUNC Date Truncation",
            description = (
                "TRUNC(date_col, 'Q') in Oracle truncates to quarter start. "
                "In PostgreSQL, use date_trunc('quarter', col). The critical risk: "
                "a cutoff of TRUNC(col) <= TO_DATE('2021-06-30') compares midnight "
                "to midnight, silently omitting orders placed any time on June 30. "
                "Use col < DATE '2021-07-01' to include the full last day."
            ),
            oracle_expr = "TRUNC(col, 'Q') or TRUNC(col)",
            pg_fix      = "date_trunc('quarter', col)  and  col < DATE 'YYYY-MM-DD+1day'",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (8) TO_DATE ───────────────────────────────────────────────────────
    for m in _TO_DATE_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.DATE_TIME,
            severity    = Severity.WARNING,
            title       = "Oracle TO_DATE Function",
            description = (
                "TO_DATE('string', 'format') is Oracle-specific. PostgreSQL uses "
                "TO_DATE('string', 'format') with compatible format codes, but "
                "date arithmetic after TO_DATE may silently truncate timestamps. "
                "Prefer DATE 'YYYY-MM-DD' literals or TIMESTAMP literals in PostgreSQL."
            ),
            oracle_expr = "TO_DATE(...)",
            pg_fix      = "DATE 'YYYY-MM-DD'  or  TIMESTAMP 'YYYY-MM-DD HH:MM:SS'",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (9) TO_CHAR ───────────────────────────────────────────────────────
    for m in _TO_CHAR_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.DATE_TIME,
            severity    = Severity.INFO,
            title       = "Oracle TO_CHAR Function",
            description = (
                "TO_CHAR(col, 'format') works in PostgreSQL but format codes differ. "
                "Oracle 'YYYY-MM-DD HH24:MI:SS' maps to PostgreSQL 'YYYY-MM-DD HH24:MI:SS' "
                "(mostly compatible). Verify numeric format codes like '999,999'."
            ),
            oracle_expr = "TO_CHAR(...)",
            pg_fix      = "TO_CHAR(col, 'format') — verify format string compatibility",
            line_hint   = _snippet(sql, m),
        ))
        break

    # ── (10) CONNECT BY / hierarchical queries ────────────────────────────
    for m in _CONNECT_BY_RE.finditer(sql):
        flags.append(RiskFlag(
            category    = RiskCategory.UNSUPPORTED_CONSTRUCT,
            severity    = Severity.CRITICAL,
            title       = "Oracle CONNECT BY Hierarchical Query",
            description = (
                "CONNECT BY is Oracle's hierarchical recursion syntax. "
                "PostgreSQL requires a recursive CTE (WITH RECURSIVE). "
                "This is a structural rewrite, not a simple substitution."
            ),
            oracle_expr = "CONNECT BY ...",
            pg_fix      = "WITH RECURSIVE cte AS (base UNION ALL recursive_step) SELECT ...",
            line_hint   = _snippet(sql, m),
        ))
        break

    return flags


def _sqlglot_flags(sql: str) -> list[RiskFlag]:
    """Use SQLGlot AST to detect structural risks: predicate placement on
    outer joins, implicit date arithmetic, etc."""
    flags: list[RiskFlag] = []
    if not _SQLGLOT_AVAILABLE:
        return flags

    try:
        # Parse as generic SQL — Oracle dialect support in SQLGlot is partial
        ast = sqlglot.parse_one(sql, error_level=sqlglot.ErrorLevel.IGNORE)
    except Exception:
        return flags

    if ast is None:
        return flags

    # ── Detect outer join with a WHERE condition on the right-side table ──
    # This is the canonical silent-failure: LEFT JOIN ... ON key WHERE right.col
    for join in ast.find_all(exp.Join):
        if join.args.get("kind") in ("LEFT", "RIGHT", "FULL"):
            # Gather columns referenced in the right-side table
            right_table = join.this
            right_alias = None
            if isinstance(right_table, exp.Alias):
                right_alias = right_table.alias.lower()
                right_table = right_table.this
            right_name = (
                right_table.name.lower()
                if hasattr(right_table, "name") else ""
            )

            # Look for a WHERE clause in the parent SELECT that references
            # the right-side table — that's the bug
            select = join.find_ancestor(exp.Select)
            if select is None:
                continue
            where = select.args.get("where")
            if where is None:
                continue

            # Check if any column in WHERE references the right table alias
            for col in where.find_all(exp.Column):
                tbl = col.table
                if tbl and (
                    tbl.lower() == right_alias or tbl.lower() == right_name
                ):
                    flags.append(RiskFlag(
                        category    = RiskCategory.JOIN_SEMANTICS,
                        severity    = Severity.CRITICAL,
                        title       = "Outer Join Filter in WHERE Clause (Silent Inner-Join Bug)",
                        description = (
                            f"The column {col.sql()} on the outer-joined table "
                            f"'{right_alias or right_name}' appears in the WHERE clause. "
                            "This converts the outer join into an effective inner join, "
                            "silently dropping rows where no match exists "
                            "(e.g., customers with 0 orders after the cutoff date). "
                            "The filter must stay in the JOIN ON clause to preserve "
                            "unmatched rows."
                        ),
                        oracle_expr = f"...LEFT JOIN {right_alias or right_name} ON key "
                                      f"WHERE {col.sql()} ...",
                        pg_fix      = f"LEFT JOIN {right_alias or right_name} "
                                      f"ON key AND {col.sql()} condition",
                    ))
                    break  # One flag per join is enough

    return flags


def analyze(sql: str) -> list[RiskFlag]:
    """Main entry point. Returns all risk flags for the given Oracle SQL.

    Combines:
      1. Regex-based pattern matching (fast, always runs)
      2. SQLGlot AST structural analysis (when sqlglot is installed)

    Results are deduplicated by (category, title).
    """
    seen: set[tuple[str, str]] = set()
    all_flags: list[RiskFlag] = []

    for flag in _regex_flags(sql) + _sqlglot_flags(sql):
        key = (flag.category.value, flag.title)
        if key not in seen:
            seen.add(key)
            all_flags.append(flag)

    # Sort: CRITICAL first, then WARNING, then INFO
    order = {Severity.CRITICAL: 0, Severity.WARNING: 1, Severity.INFO: 2}
    all_flags.sort(key=lambda f: order[f.severity])
    return all_flags


def flags_to_prompt_block(flags: list[RiskFlag]) -> str:
    """Format risk flags as a structured block for injection into LLM prompts."""
    if not flags:
        return "No static risk flags detected."
    lines = ["STATIC RISK ANALYSIS — review every item before generating SQL:\n"]
    for i, f in enumerate(flags, 1):
        lines.append(f"[{i}] [{f.severity.value}] {f.title}  (category: {f.category.value})")
        lines.append(f"    Problem : {f.description}")
        if f.oracle_expr:
            lines.append(f"    Oracle  : {f.oracle_expr}")
        if f.pg_fix:
            lines.append(f"    PG fix  : {f.pg_fix}")
        if f.line_hint:
            lines.append(f"    Context : {f.line_hint}")
        lines.append("")
    return "\n".join(lines)
