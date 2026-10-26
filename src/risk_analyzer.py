"""Static AST-based risk analyzer for Oracle SQL migration to PostgreSQL.

Uses regex for Oracle-specific tokens ((+), etc.) and SQLGlot for dialect-aware
parse, structural join checks, function walks, optional transpile baseline, and diff.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import Enum
from typing import Optional

try:
    import sqlglot
    import sqlglot.expressions as exp
    _SQLGLOT_AVAILABLE = True
except ImportError:
    _SQLGLOT_AVAILABLE = False


class Severity(str, Enum):
    CRITICAL = "CRITICAL"
    WARNING  = "WARNING"
    INFO     = "INFO"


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
    oracle_expr: Optional[str] = None
    pg_fix:      Optional[str] = None
    line_hint:   Optional[str] = None
    source:      str = "legacy"  # legacy | candidate | sqlglot


_ORACLE_OUTER_JOIN_RE   = re.compile(r"\(\+\)", re.IGNORECASE)
_NVL_RE                 = re.compile(r"\bNVL2?\s*\(", re.IGNORECASE)
_DECODE_RE              = re.compile(r"\bDECODE\s*\(", re.IGNORECASE)
_ROWNUM_RE              = re.compile(r"\bROWNUM\b", re.IGNORECASE)
_SYSDATE_RE             = re.compile(r"\bSYSDATE\b", re.IGNORECASE)
_TRUNC_DATE_RE          = re.compile(r"\bTRUNC\s*\(", re.IGNORECASE)
_TO_DATE_RE             = re.compile(r"\bTO_DATE\s*\(", re.IGNORECASE)
_TO_CHAR_RE             = re.compile(r"\bTO_CHAR\s*\(", re.IGNORECASE)
_EMPTY_STR_COALESCE_RE  = re.compile(
    r"COALESCE\s*\(\s*\w+[\w.]*\s*,\s*'[^']+'\s*\)", re.IGNORECASE
)
_CONNECT_BY_RE          = re.compile(r"\bCONNECT\s+BY\b", re.IGNORECASE)

_OUTER_JOIN_WHERE_TITLE = "Outer Join Filter in WHERE Clause (Silent Inner-Join Bug)"
_CANDIDATE_OUTER_TITLE  = "Generated SQL: Outer Join Filter in WHERE Clause"


def _snippet(sql: str, match: re.Match, context: int = 40) -> str:
    s = max(0, match.start() - context)
    e = min(len(sql), match.end() + context)
    raw = sql[s:e].replace("\n", " ").strip()
    return f"…{raw}…" if s > 0 or e < len(sql) else raw


def _parse_ast(sql: str, dialect: str) -> tuple[Optional[exp.Expression], bool]:
    """Return (ast, parse_ok). parse_ok False if SQLGlot unavailable or hard fail."""
    if not _SQLGLOT_AVAILABLE or not (sql or "").strip():
        return None, False
    try:
        ast = sqlglot.parse_one(
            sql,
            read=dialect,
            error_level=sqlglot.ErrorLevel.WARN,
        )
        return ast, ast is not None
    except Exception:
        return None, False


def _parse_failure_flag(dialect: str) -> RiskFlag:
    return RiskFlag(
        category=RiskCategory.UNSUPPORTED_CONSTRUCT,
        severity=Severity.WARNING,
        title=f"SQLGlot Parse Incomplete ({dialect})",
        description=(
            "The query could not be fully parsed into an AST. Regex checks still apply, "
            "but structural SQLGlot rules (join placement, function walk) may be incomplete. "
            "Prefer simpler SQL or manual review."
        ),
        source="sqlglot",
    )


def _regex_flags(sql: str) -> list[RiskFlag]:
    flags: list[RiskFlag] = []

    for m in _ORACLE_OUTER_JOIN_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.JOIN_SEMANTICS,
            severity=Severity.CRITICAL,
            title="Oracle (+) Outer Join Syntax",
            description=(
                "Oracle's (+) notation is a non-ANSI outer join syntax. "
                "Translators often drop the (+) and convert the filter into a "
                "WHERE clause condition, silently turning the outer join into "
                "an inner join and dropping unmatched rows."
            ),
            oracle_expr="(+)",
            pg_fix="Use explicit LEFT JOIN with filters in the ON clause, not WHERE.",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _NVL_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.NULL_AGGREGATION,
            severity=Severity.WARNING,
            title="Oracle NVL / NVL2 Function",
            description=(
                "NVL maps to COALESCE but may miss empty-string semantics in PostgreSQL. "
                "Use COALESCE(NULLIF(col, ''), default) when status columns are involved."
            ),
            oracle_expr=m.group(0),
            pg_fix="COALESCE(NULLIF(x, ''), default)",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _DECODE_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.NULL_AGGREGATION,
            severity=Severity.WARNING,
            title="Oracle DECODE Function",
            description="DECODE NULL semantics differ from ANSI CASE WHEN.",
            oracle_expr="DECODE(...)",
            pg_fix="CASE WHEN col IS NULL THEN ... END",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _EMPTY_STR_COALESCE_RE.finditer(sql):
        context_before = sql[max(0, m.start() - 10): m.start()]
        if "NULLIF" not in context_before.upper():
            flags.append(RiskFlag(
                category=RiskCategory.NULL_AGGREGATION,
                severity=Severity.CRITICAL,
                title="Empty-String vs NULL Trap (Oracle-to-PostgreSQL)",
                description=(
                    "Bare COALESCE without NULLIF will not map empty strings to a default in PostgreSQL."
                ),
                oracle_expr=m.group(0),
                pg_fix="COALESCE(NULLIF(col, ''), 'default')",
                line_hint=_snippet(sql, m),
                source="legacy",
            ))
            break

    for m in _ROWNUM_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.UNSUPPORTED_CONSTRUCT,
            severity=Severity.CRITICAL,
            title="Oracle ROWNUM Pseudo-Column",
            description="Use LIMIT or ROW_NUMBER() OVER (...) in PostgreSQL.",
            oracle_expr="ROWNUM",
            pg_fix="LIMIT n",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _TRUNC_DATE_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.DATE_TIME,
            severity=Severity.CRITICAL,
            title="Oracle TRUNC Date Truncation",
            description="Use date_trunc in PostgreSQL; watch quarter-end cutoff boundaries.",
            oracle_expr="TRUNC(...)",
            pg_fix="date_trunc(...) and half-open date ranges",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _TO_DATE_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.DATE_TIME,
            severity=Severity.WARNING,
            title="Oracle TO_DATE Function",
            description="Verify date boundaries; prefer DATE/TIMESTAMP literals where possible.",
            oracle_expr="TO_DATE(...)",
            pg_fix="DATE 'YYYY-MM-DD'",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    for m in _CONNECT_BY_RE.finditer(sql):
        flags.append(RiskFlag(
            category=RiskCategory.UNSUPPORTED_CONSTRUCT,
            severity=Severity.CRITICAL,
            title="Oracle CONNECT BY Hierarchical Query",
            description="Requires WITH RECURSIVE rewrite in PostgreSQL.",
            oracle_expr="CONNECT BY",
            pg_fix="WITH RECURSIVE ...",
            line_hint=_snippet(sql, m),
            source="legacy",
        ))
        break

    return flags


def _outer_join_where_flags(ast: exp.Expression, *, candidate: bool) -> list[RiskFlag]:
    flags: list[RiskFlag] = []
    title = _CANDIDATE_OUTER_TITLE if candidate else _OUTER_JOIN_WHERE_TITLE

    for join in ast.find_all(exp.Join):
        kind = (join.args.get("kind") or "").upper()
        if kind not in ("LEFT", "RIGHT", "FULL", "OUTER"):
            side = join.side or ""
            if side.upper() not in ("LEFT", "RIGHT", "FULL"):
                continue

        right_table = join.this
        right_alias = None
        if isinstance(right_table, exp.Alias):
            right_alias = (right_table.alias or "").lower()
            right_table = right_table.this
        if isinstance(right_table, exp.Table):
            alias_node = right_table.args.get("alias")
            if alias_node is not None:
                if isinstance(alias_node, exp.TableAlias):
                    right_alias = (alias_node.name or "").lower()
                elif hasattr(alias_node, "name"):
                    right_alias = (alias_node.name or "").lower()
                else:
                    right_alias = str(alias_node).lower()
        right_name = ""
        if isinstance(right_table, exp.Table):
            right_name = (right_table.name or "").lower()

        select = join.find_ancestor(exp.Select)
        if select is None:
            continue
        where = select.args.get("where")
        if where is None:
            continue

        for col in where.find_all(exp.Column):
            tbl = (col.table or "").lower()
            if tbl and (tbl == right_alias or tbl == right_name):
                flags.append(RiskFlag(
                    category=RiskCategory.JOIN_SEMANTICS,
                    severity=Severity.CRITICAL,
                    title=title,
                    description=(
                        f"The column {col.sql()} on the outer-joined table "
                        f"'{right_alias or right_name}' appears in the WHERE clause. "
                        "This effectively inner-joins and can drop unmatched rows."
                    ),
                    pg_fix=f"Move {col.sql()} predicate into the JOIN ON clause.",
                    source="candidate" if candidate else "sqlglot",
                ))
                break

    return flags


def _sqlglot_function_flags(ast: exp.Expression, *, candidate: bool) -> list[RiskFlag]:
    flags: list[RiskFlag] = []
    prefix = "Generated SQL: " if candidate else ""

    for node in ast.find_all(exp.Func):
        name = (node.name or "").upper()
        if name in ("NVL", "NVL2") and not candidate:
            flags.append(RiskFlag(
                category=RiskCategory.NULL_AGGREGATION,
                severity=Severity.WARNING,
                title=f"{prefix}Oracle NVL Function (AST)",
                description="NVL detected in parse tree; verify NULLIF for empty strings.",
                oracle_expr=name,
                pg_fix="COALESCE(NULLIF(col, ''), default)",
                source="sqlglot",
            ))
        elif name == "DECODE" and not candidate:
            flags.append(RiskFlag(
                category=RiskCategory.NULL_AGGREGATION,
                severity=Severity.WARNING,
                title=f"{prefix}Oracle DECODE Function (AST)",
                description="DECODE in parse tree; use CASE WHEN in PostgreSQL.",
                source="sqlglot",
            ))
        elif name == "TRUNC":
            flags.append(RiskFlag(
                category=RiskCategory.DATE_TIME,
                severity=Severity.WARNING if candidate else Severity.CRITICAL,
                title=f"{prefix}TRUNC Function (AST)",
                description="TRUNC/date truncation — verify quarter-end and midnight boundaries.",
                pg_fix="date_trunc(...) and col < next_day",
                source="sqlglot",
            ))
        elif name == "TO_DATE" and not candidate:
            flags.append(RiskFlag(
                category=RiskCategory.DATE_TIME,
                severity=Severity.WARNING,
                title=f"{prefix}TO_DATE Function (AST)",
                description="TO_DATE in parse tree; prefer DATE/TIMESTAMP literals in PostgreSQL.",
                source="sqlglot",
            ))

    if not candidate:
        for _ in ast.find_all(exp.Column):
            pass
        if re.search(r"\bROWNUM\b", ast.sql(), re.IGNORECASE):
            flags.append(RiskFlag(
                category=RiskCategory.UNSUPPORTED_CONSTRUCT,
                severity=Severity.CRITICAL,
                title="Oracle ROWNUM (AST)",
                description="ROWNUM detected in parse tree.",
                pg_fix="LIMIT or ROW_NUMBER()",
                source="sqlglot",
            ))

    return flags


def _sqlglot_structural_flags(sql: str, dialect: str, *, candidate: bool) -> list[RiskFlag]:
    flags: list[RiskFlag] = []
    if not _SQLGLOT_AVAILABLE:
        return flags

    ast, parse_ok = _parse_ast(sql, dialect)
    if not parse_ok:
        flags.append(_parse_failure_flag(dialect))
        return flags

    assert ast is not None
    flags.extend(_outer_join_where_flags(ast, candidate=candidate))
    flags.extend(_sqlglot_function_flags(ast, candidate=candidate))
    return flags


def _merge_flags(*groups: list[RiskFlag]) -> list[RiskFlag]:
    seen: set[tuple[str, str]] = set()
    merged: list[RiskFlag] = []
    for group in groups:
        for flag in group:
            key = (flag.category.value, flag.title)
            if key in seen:
                continue
            seen.add(key)
            merged.append(flag)
    order = {Severity.CRITICAL: 0, Severity.WARNING: 1, Severity.INFO: 2}
    merged.sort(key=lambda f: order[f.severity])
    return merged


def analyze(sql: str) -> list[RiskFlag]:
    """Analyze legacy Oracle source SQL (regex + SQLGlot read=oracle)."""
    return _merge_flags(
        _regex_flags(sql),
        _sqlglot_structural_flags(sql, "oracle", candidate=False),
    )


def analyze_candidate(sql: str) -> list[RiskFlag]:
    """Analyze generated PostgreSQL candidate SQL before/after execution."""
    flags = _sqlglot_structural_flags(sql, "postgres", candidate=True)
    flags.extend(_regex_flags(sql))
    return _merge_flags(flags)


def structural_diff_summary(reference_sql: str, candidate_sql: str) -> list[str]:
    """Human-readable structural diff lines for escalation dossiers."""
    if not _SQLGLOT_AVAILABLE:
        return []
    ref_ast, ref_ok = _parse_ast(reference_sql, "postgres")
    cand_ast, cand_ok = _parse_ast(candidate_sql, "postgres")
    if not ref_ok or not cand_ok or ref_ast is None or cand_ast is None:
        return ["Structural diff unavailable (parse failed on reference or candidate)."]

    try:
        from sqlglot.diff import diff as sqlglot_diff

        changes = sqlglot_diff(ref_ast, cand_ast)
        if not changes:
            return ["AST diff: no structural changes detected (semantic drift may still exist)."]
        lines: list[str] = []
        for i, change in enumerate(changes[:12], 1):
            lines.append(f"{i}. {change}")
        if len(changes) > 12:
            lines.append(f"... and {len(changes) - 12} more AST edits")
        return lines
    except Exception as exc:
        return [f"Structural diff error: {exc}"]


def transpile_baseline(oracle_sql: str) -> tuple[Optional[str], Optional[str]]:
    """
    Best-effort Oracle→Postgres via SQLGlot (not trusted for proof).
    Returns (postgres_sql, error_message).
    """
    if not _SQLGLOT_AVAILABLE:
        return None, "SQLGlot not installed"
    try:
        out = sqlglot.transpile(
            oracle_sql,
            read="oracle",
            write="postgres",
            error_level=sqlglot.ErrorLevel.WARN,
        )
        if not out:
            return None, "Transpile returned empty"
        return out[0], None
    except Exception as exc:
        return None, str(exc)


def _format_flags_lines(flags: list[dict]) -> list[str]:
    if not flags:
        return ["No static risk flags detected."]
    lines = ["STATIC RISK ANALYSIS — review every item before generating SQL:\n"]
    for i, f in enumerate(flags, 1):
        sev = f.get("severity", "WARNING")
        if hasattr(sev, "value"):
            sev = sev.value
        cat = f.get("category", "")
        if hasattr(cat, "value"):
            cat = cat.value
        lines.append(f"[{i}] [{sev}] {f.get('title', '')}  (category: {cat})")
        lines.append(f"    Problem : {f.get('description', '')}")
        if f.get("oracle_expr"):
            lines.append(f"    Oracle  : {f.get('oracle_expr')}")
        if f.get("pg_fix"):
            lines.append(f"    PG fix  : {f.get('pg_fix')}")
            lines.append(f"    Action  : Apply this fix in your PostgreSQL translation.")
        if f.get("line_hint"):
            lines.append(f"    Context : {f.get('line_hint')}")
        lines.append("")
    return lines


def flags_to_prompt_block(flags: list[RiskFlag]) -> str:
    return flags_dicts_to_prompt_block(flags_to_dicts(flags))


def flags_dicts_to_prompt_block(flags: list[dict]) -> str:
    return "\n".join(_format_flags_lines(flags))


def risk_flags_warrant_multi_candidate(flags: list[dict]) -> bool:
    """Use multi-candidate LLM when join/NULL/date silent-failure risks are material.

    CRITICAL unsupported constructs (ROWNUM, CONNECT BY) are usually a single clear
    rewrite — multi-candidate adds bad SQL variants without helping semantics.
    """
    semantic_cats = {
        "join_semantics",
        "date_or_time_semantics",
        "null_type_or_aggregation_semantics",
        "silent_executable_failure",
    }
    for f in flags:
        sev = str(f.get("severity", "")).upper()
        cat = str(f.get("category", "")).lower()
        if cat == "unsupported_construct":
            continue
        if sev == "CRITICAL" and cat in semantic_cats:
            return True
        if sev == "WARNING" and cat in semantic_cats:
            return True
    return False


def flags_to_dicts(flags: list[RiskFlag]) -> list[dict]:
    return [
        {
            "category": f.category.value,
            "title": f.title,
            "severity": f.severity.value,
            "description": f.description,
            "oracle_expr": f.oracle_expr,
            "pg_fix": f.pg_fix,
            "line_hint": f.line_hint,
            "source": f.source,
        }
        for f in flags
    ]
