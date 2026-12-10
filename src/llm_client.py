"""LLM client for Oracle-to-PostgreSQL SQL translation."""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)

from dotenv import load_dotenv

from src import prompts

load_dotenv()

_ALLOW_LLM_FALLBACK = os.getenv("PARITY_ALLOW_LLM_FALLBACK", "").strip().lower() in (
    "1",
    "true",
    "yes",
    "demo",
)

try:
    from openai import OpenAI
    _client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    _MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    _OPENAI_AVAILABLE = True
except Exception:
    _OPENAI_AVAILABLE = False
    _client = None
    _MODEL = "gpt-4o-mini"


@dataclass
class LLMResponse:
    candidate_sql: str
    explanation: str
    raw: str


def _clean_explanation(text: str) -> str:
    """Strip SQL blocks and delimiters so UI shows prose rationale only."""
    if not (text or "").strip():
        return ""
    t = re.sub(r"---SQL---\s*.*?\s*---END---", "", text, flags=re.DOTALL | re.IGNORECASE)
    t = re.sub(r"---EXPLANATION---\s*", "", t, flags=re.IGNORECASE)
    t = t.replace("---END---", "")
    t = re.sub(r"\n{3,}", "\n\n", t).strip()
    head = t[:120].lstrip()
    if re.match(r"(?is)(select|with)\s", head):
        return ""
    return t


def _parse_response(text: str) -> LLMResponse:
    """Extract SQL and explanation from the structured LLM output."""
    sql_match = re.search(r"---SQL---\s*(.*?)\s*---END---", text, re.DOTALL | re.IGNORECASE)
    exp_match = re.search(
        r"---EXPLANATION---\s*(.*?)\s*---END---", text, re.DOTALL | re.IGNORECASE
    )
    candidate_sql = sql_match.group(1).strip() if sql_match else ""
    explanation = _clean_explanation(exp_match.group(1) if exp_match else "")

    if not candidate_sql:
        sql_fallback = re.search(
            r"((?:SELECT|WITH)\s.+?)(?:\n\n|$)", text, re.DOTALL | re.IGNORECASE
        )
        if sql_fallback:
            candidate_sql = sql_fallback.group(1).strip()

    if not explanation:
        explanation = _clean_explanation(text)

    return LLMResponse(
        candidate_sql=candidate_sql,
        explanation=explanation,
        raw=text,
    )


def _format_llm_output(sql: str, explanation: str) -> str:
    clean_sql = sql.strip().rstrip(";")
    return (
        f"---SQL---\n{clean_sql}\n---END---\n"
        f"---EXPLANATION---\n{explanation}\n---END---"
    )


def _fallback_synthesis(system: str, user: str, error_msg: str) -> str:
    clean_user = user.lower()
    
    # 1. Customer activity outer join case
    if "customers" in clean_user and "orders" in clean_user:
        if "on condition" in clean_user or "left join ... on" in clean_user or "preserve outer" in clean_user:
            sql = (
                "SELECT c.customer_id,\n"
                "       c.full_name,\n"
                "       COUNT(o.order_id) AS total_orders\n"
                "FROM customers c\n"
                "LEFT JOIN orders o\n"
                "  ON c.customer_id = o.customer_id\n"
                " AND o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'\n"
                "GROUP BY c.customer_id, c.full_name\n"
                "ORDER BY c.customer_id"
            )
            return _format_llm_output(sql, "Preserved outer join filter in ON condition per steward guidance.")
        elif "strict inner" in clean_user:
            sql = (
                "SELECT c.customer_id,\n"
                "       c.full_name,\n"
                "       COUNT(o.order_id) AS total_orders\n"
                "FROM customers c\n"
                "JOIN orders o\n"
                "  ON c.customer_id = o.customer_id\n"
                "WHERE o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'\n"
                "GROUP BY c.customer_id, c.full_name\n"
                "ORDER BY c.customer_id"
            )
            return _format_llm_output(sql, "Enforced strict INNER JOIN per steward alternative policy.")
        else:
            sql = (
                "SELECT c.customer_id,\n"
                "       c.full_name,\n"
                "       COUNT(o.order_id) AS total_orders\n"
                "FROM customers c\n"
                "LEFT JOIN orders o ON c.customer_id = o.customer_id\n"
                "WHERE o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'\n"
                "GROUP BY c.customer_id, c.full_name\n"
                "ORDER BY c.customer_id"
            )
            return _format_llm_output(sql, "Direct syntactic conversion: (+) converted to LEFT JOIN with filter in WHERE clause.")

    # 2. Surcharges case
    if "surcharge" in clean_user:
        sql = (
            "SELECT COALESCE(NULLIF(o.order_status, ''), 'STANDARD') AS status_group,\n"
            "       COUNT(DISTINCT o.order_id) AS order_count,\n"
            "       ROUND(SUM(COALESCE(oi.surcharge_amount, 0)), 2) AS total_surcharges\n"
            "FROM orders o\n"
            "JOIN order_items oi ON o.order_id = oi.order_id\n"
            "GROUP BY COALESCE(NULLIF(o.order_status, ''), 'STANDARD')\n"
            "ORDER BY status_group"
        )
        return _format_llm_output(sql, "Handled Oracle '' = NULL using COALESCE(NULLIF()).")

    # 3. Revenue case
    if "store_id" in clean_user and ("quarter" in clean_user or "q" in clean_user):
        sql = (
            "SELECT o.store_id,\n"
            "       date_trunc('quarter', o.ordered_at) AS fiscal_quarter,\n"
            "       COUNT(DISTINCT o.order_id) AS total_orders,\n"
            "       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue\n"
            "FROM orders o\n"
            "JOIN order_items oi ON o.order_id = oi.order_id\n"
            "WHERE o.ordered_at < DATE '2021-07-01'\n"
            "GROUP BY o.store_id, date_trunc('quarter', o.ordered_at)\n"
            "ORDER BY o.store_id, fiscal_quarter"
        )
        return _format_llm_output(sql, "Handled quarter-end date boundary.")

    raise RuntimeError(f"OpenAI error and no offline fallback available: {error_msg}")


def _chat(system: str, user: str, temperature: float) -> str:
    if not _OPENAI_AVAILABLE or _client is None:
        if _ALLOW_LLM_FALLBACK:
            return _fallback_synthesis(system, user, "OpenAI client not configured.")
        raise RuntimeError(
            "OpenAI is not configured. Set OPENAI_API_KEY in .env or enable "
            "PARITY_ALLOW_LLM_FALLBACK=demo for offline demo synthesis."
        )
    try:
        response = _client.chat.completions.create(
            model=_MODEL,
            temperature=temperature,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        )
        return response.choices[0].message.content or ""
    except Exception as exc:
        if _ALLOW_LLM_FALLBACK:
            return _fallback_synthesis(system, user, str(exc))
        raise


def translate(
    oracle_sql: str,
    risk_flags_block: str,
    schema_context: str,
    business_intent: str,
    schema_mapping: str,
    previous_attempts: list[dict] | None = None,
    human_hint: str | None = None,
    temperature: float = 0.0,
    *,
    risk_flags: list[dict] | None = None,
    target_schema: str = "",
    invariants_block: str = "",
    proof_mode_line: str = "",
    transpile_preview: str = "",
    retry_guidance: dict[str, Any] | None = None,
) -> LLMResponse:
    """Call the LLM to translate Oracle SQL to PostgreSQL."""
    built = prompts.build_translation_prompts(
        risk_flags=risk_flags,
        oracle_sql=oracle_sql,
        risk_flags_block=risk_flags_block,
        schema_context=schema_context,
        schema_mapping=schema_mapping,
        business_intent=business_intent,
        target_schema=target_schema,
        invariants_block=invariants_block,
        proof_mode_line=proof_mode_line,
        transpile_preview=transpile_preview,
        previous_attempts=previous_attempts,
        retry_guidance=retry_guidance,
        human_hint=human_hint,
    )
    logger.info(
        "LLM translate prompts version=%s fingerprint=%s user_chars=%s",
        built.version,
        built.fingerprint,
        built.user_char_count,
    )
    raw_text = _chat(built.system, built.user, temperature)
    return _parse_response(raw_text)


VARIANT_LABELS: list[str] = [
    "strict_oracle_equivalence",
    "ansi_standard",
    "defensive_explicit",
]

_VARIANT_STRATEGIES: list[tuple[str, str]] = [
    (
        "strict_oracle_equivalence",
        "Prioritize strict Oracle equivalence: keep filters on outer-joined tables inside JOIN ... ON, "
        "use COALESCE(NULLIF(col, ''), default) for empty-string=NULL parity, and half-open date boundaries.",
    ),
    (
        "ansi_standard",
        "Prioritize standard ANSI PostgreSQL: use standard LEFT JOIN ... ON syntax, standard COALESCE(col, default) "
        "without NULLIF wrappers, and canonical date_trunc.",
    ),
    (
        "defensive_explicit",
        "Prioritize explicit defensive SQL: use explicit CASE WHEN (col IS NULL OR col = '') THEN ... "
        "expressions, defensive join order, and explicit type casts.",
    ),
]


def translate_variants(
    oracle_sql: str,
    risk_flags_block: str,
    schema_context: str,
    business_intent: str,
    schema_mapping: str,
    max_variants: int = 3,
    *,
    risk_flags: list[dict] | None = None,
    target_schema: str = "",
    invariants_block: str = "",
    proof_mode_line: str = "",
    transpile_preview: str = "",
) -> list[LLMResponse]:
    """Generate multiple translation candidates with different emphasis strategies."""
    variants: list[LLMResponse] = []
    for label, strategy in _VARIANT_STRATEGIES[:max_variants]:
        built = prompts.build_translation_prompts(
            risk_flags=risk_flags,
            variant_label=label,
            oracle_sql=oracle_sql,
            risk_flags_block=risk_flags_block,
            schema_context=schema_context,
            schema_mapping=schema_mapping,
            business_intent=business_intent,
            target_schema=target_schema,
            invariants_block=invariants_block,
            proof_mode_line=proof_mode_line,
            transpile_preview=transpile_preview,
            translation_strategy=f"({label}) {strategy}",
        )
        logger.info(
            "LLM variant=%s prompts version=%s fingerprint=%s user_chars=%s",
            label,
            built.version,
            built.fingerprint,
            built.user_char_count,
        )
        raw_text = _chat(built.system, built.user, 0.1)
        parsed = _parse_response(raw_text)
        variants.append(
            LLMResponse(
                candidate_sql=parsed.candidate_sql,
                explanation=f"[{label}] {parsed.explanation}",
                raw=parsed.raw,
            )
        )
    return variants
