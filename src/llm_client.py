"""LLM client for Oracle-to-PostgreSQL SQL translation.

Wraps OpenAI with a carefully structured prompt that:
  1. Establishes the migration contract and rules
  2. Injects the static risk flags from risk_analyzer
  3. Injects schema mapping context
  4. Optionally injects previous attempt failure evidence for self-healing
  5. Returns candidate SQL + plain-English explanation
"""

from __future__ import annotations

import os
import re
import textwrap
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()

try:
    from openai import OpenAI
    _client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    _MODEL  = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    _OPENAI_AVAILABLE = True
except Exception:
    _OPENAI_AVAILABLE = False
    _client = None
    _MODEL  = "gpt-4o-mini"


# ---------------------------------------------------------------------------
# System prompt — the migration contract given to the LLM
# ---------------------------------------------------------------------------

_SYSTEM_PROMPT = textwrap.dedent("""\
    You are an expert Oracle-to-PostgreSQL SQL migration engineer.
    Your job is to translate Oracle SQL into semantically equivalent PostgreSQL SQL.

    CRITICAL RULES — violating any of these causes silent data bugs:
    1. JOIN SEMANTICS: Never move a filter on an outer-joined table from the ON clause
       into the WHERE clause. That silently converts a LEFT JOIN into an INNER JOIN,
       dropping unmatched rows. Always keep outer-join filters in the ON clause.
    2. EMPTY STRING vs NULL: Oracle stores '' as NULL. PostgreSQL does not.
       Never use bare COALESCE(col, default) for status/string columns.
       Always use COALESCE(NULLIF(col, ''), default) to handle both '' and NULL.
    3. DATE BOUNDARIES: Oracle TO_DATE('2021-06-30') truncates to midnight 00:00:00.
       Using <= TIMESTAMP '2021-06-30 00:00:00' silently omits all orders placed
       during June 30. Use col < DATE '2021-07-01' to include the full last day.
    4. TRUNC vs date_trunc: Oracle TRUNC(col, 'Q') → PostgreSQL date_trunc('quarter', col).
    5. NVL → COALESCE (but watch rule 2 above for string columns).
    6. DECODE → CASE WHEN (mind NULL equality differences).
    7. Table and column names: use lowercase snake_case as per the schema mapping.
    8. No Oracle-specific syntax: no (+), no ROWNUM, no CONNECT BY, no SYSDATE.

    OUTPUT FORMAT (strict — parsers depend on this):
    ---SQL---
    <translated PostgreSQL SQL here, nothing else>
    ---END---
    ---EXPLANATION---
    <plain English: what you changed and why, referencing each risk flag you addressed>
    ---END---

    Do not add any text outside these markers.
""")


# ---------------------------------------------------------------------------
# Prompt builders
# ---------------------------------------------------------------------------

def _build_user_prompt(
    oracle_sql:        str,
    risk_flags_block:  str,
    schema_context:    str,
    business_intent:   str,
    schema_mapping:    str,
    previous_attempts: list[dict] | None = None,
    human_hint:        str | None        = None,
) -> str:
    """Build the user-turn prompt for the LLM."""
    parts: list[str] = []

    # ── Business context ──────────────────────────────────────────────────
    if business_intent:
        parts.append(f"BUSINESS INTENT:\n{business_intent}\n")

    # ── Schema context ─────────────────────────────────────────────────────
    parts.append(f"SOURCE SCHEMA (Oracle):\n{schema_context}\n")
    parts.append(f"SCHEMA MAPPING (Oracle → PostgreSQL):\n{schema_mapping}\n")

    # ── Static risk flags ─────────────────────────────────────────────────
    parts.append(f"STATIC RISK ANALYSIS:\n{risk_flags_block}\n")

    # ── Previous failure evidence (self-healing) ──────────────────────────
    if previous_attempts:
        parts.append("PREVIOUS TRANSLATION ATTEMPTS THAT FAILED:")
        for i, attempt in enumerate(previous_attempts, 1):
            parts.append(f"\nAttempt {i}:")
            parts.append(f"  SQL tried:\n{attempt.get('sql', '')}")
            parts.append(f"  Failure: {attempt.get('error', 'Unknown error')}")
            if attempt.get("missing_rows"):
                rows_preview = attempt["missing_rows"][:5]
                parts.append(f"  Missing rows (first {len(rows_preview)} of "
                              f"{attempt.get('total_missing', len(rows_preview))}): "
                              f"{rows_preview}")
            if attempt.get("extra_rows"):
                rows_preview = attempt["extra_rows"][:5]
                parts.append(f"  Extra rows (first {len(rows_preview)}): {rows_preview}")
        parts.append("\nFix ALL the issues identified in the failed attempts above.\n")

    # ── Human hint (guided loop) ──────────────────────────────────────────
    if human_hint:
        parts.append(
            f"CRITICAL HUMAN REVIEWER GUIDANCE OVERRIDE:\n"
            f"A human database engineer/reviewer examined the execution failures and provided this directive:\n"
            f"  \"{human_hint}\"\n\n"
            f"HOW TO APPLY THIS HUMAN DIRECTIVE:\n"
            f"1. The human reviewer's guidance may be brief, colloquial, or high-level (e.g. 'fix outer join', 'keep 170 rows', 'filter in on clause', 'missing june 30 orders', 'null string problem').\n"
            f"2. You MUST interpret their intent in the context of the SQL failure evidence above.\n"
            f"3. Prioritize this human guidance over default assumptions. For example:\n"
            f"   - If they mention outer joins/WHERE/rows lost: move joined table conditions from WHERE into LEFT JOIN ... ON.\n"
            f"   - If they mention dates/midnight/cutoffs: adjust boundary to < next_day or use explicit INTERVAL.\n"
            f"   - If they mention NULLs/empty strings: use COALESCE(NULLIF(col, ''), default).\n"
            f"   - If they mention duplicates: check JOIN keys or add DISTINCT.\n"
            f"4. Apply this instruction decisively to produce the corrected PostgreSQL SQL.\n"
        )

    # ── The SQL to translate ───────────────────────────────────────────────
    parts.append(f"ORACLE SQL TO TRANSLATE:\n{oracle_sql}")

    return "\n".join(parts)


# ---------------------------------------------------------------------------
# Response parser
# ---------------------------------------------------------------------------

@dataclass
class LLMResponse:
    candidate_sql: str
    explanation:   str
    raw:           str


def _parse_response(text: str) -> LLMResponse:
    """Extract SQL and explanation from the structured LLM output."""
    sql_match = re.search(
        r'---SQL---\s*(.*?)\s*---END---', text, re.DOTALL
    )
    exp_match = re.search(
        r'---EXPLANATION---\s*(.*?)\s*---END---', text, re.DOTALL
    )
    candidate_sql = sql_match.group(1).strip() if sql_match else ""
    explanation   = exp_match.group(1).strip() if exp_match else ""

    # Fallback: if markers are missing, try to extract a SELECT/WITH block
    if not candidate_sql:
        sql_fallback = re.search(
            r'((?:SELECT|WITH)\s.+?)(?:\n\n|$)', text, re.DOTALL | re.IGNORECASE
        )
        if sql_fallback:
            candidate_sql = sql_fallback.group(1).strip()

    if not explanation:
        explanation = text.strip()

    return LLMResponse(
        candidate_sql=candidate_sql,
        explanation=explanation,
        raw=text,
    )


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def translate(
    oracle_sql:        str,
    risk_flags_block:  str,
    schema_context:    str,
    business_intent:   str,
    schema_mapping:    str,
    previous_attempts: list[dict] | None = None,
    human_hint:        str | None        = None,
    temperature:       float             = 0.0,
) -> LLMResponse:
    """Call the LLM to translate Oracle SQL to PostgreSQL.

    Args:
        oracle_sql:        The raw Oracle SQL string.
        risk_flags_block:  Pre-formatted string from risk_analyzer.flags_to_prompt_block.
        schema_context:    Oracle DDL string (for column/type context).
        business_intent:   Plain-English description of what the query does.
        schema_mapping:    YAML or text description of table/column renames.
        previous_attempts: List of dicts with keys 'sql', 'error', 'missing_rows',
                           'extra_rows', 'total_missing'. For self-healing rounds.
        human_hint:        Optional guidance from a human reviewer (guided loop).
        temperature:       LLM temperature. 0.0 for deterministic first attempts,
                           slightly higher (0.2) for correction rounds.

    Returns:
        LLMResponse with candidate_sql and explanation.

    Raises:
        RuntimeError: If OpenAI client is not available or the API call fails.
    """
    if not _OPENAI_AVAILABLE or _client is None:
        raise RuntimeError(
            "OpenAI client not available. Check OPENAI_API_KEY in .env."
        )

    user_prompt = _build_user_prompt(
        oracle_sql        = oracle_sql,
        risk_flags_block  = risk_flags_block,
        schema_context    = schema_context,
        business_intent   = business_intent,
        schema_mapping    = schema_mapping,
        previous_attempts = previous_attempts,
        human_hint        = human_hint,
    )

    response = _client.chat.completions.create(
        model       = _MODEL,
        temperature = temperature,
        messages    = [
            {"role": "system", "content": _SYSTEM_PROMPT},
            {"role": "user",   "content": user_prompt},
        ],
    )

    raw_text = response.choices[0].message.content or ""
    return _parse_response(raw_text)
