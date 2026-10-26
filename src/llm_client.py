"""LLM client for Oracle-to-PostgreSQL SQL translation."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Any

from dotenv import load_dotenv

from src import prompts

load_dotenv()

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


def _chat(system: str, user: str, temperature: float) -> str:
    if not _OPENAI_AVAILABLE or _client is None:
        raise RuntimeError(
            "OpenAI client not available. Check OPENAI_API_KEY in .env."
        )
    response = _client.chat.completions.create(
        model=_MODEL,
        temperature=temperature,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    )
    return response.choices[0].message.content or ""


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
    system = prompts.build_system_prompt(risk_flags=risk_flags or [])
    user_prompt = prompts.build_user_prompt(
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
    raw_text = _chat(system, user_prompt, temperature)
    return _parse_response(raw_text)


_VARIANT_STRATEGIES: list[tuple[str, str]] = [
    (
        "join_on_filters",
        "Prioritize correct OUTER JOIN semantics: keep filters on outer-joined tables "
        "inside the JOIN ... ON clause, not in WHERE.",
    ),
    (
        "null_and_dates",
        "Prioritize NULL/empty-string equivalence (NULLIF) and half-open date boundaries "
        "(< next day instead of <= midnight).",
    ),
    (
        "literal_mapping",
        "Prioritize faithful schema mapping (lowercase snake_case) and literal Oracle→PostgreSQL "
        "function replacements (NVL, TRUNC, DECODE).",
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
        system = prompts.build_system_prompt(
            risk_flags=risk_flags or [],
            variant_label=label,
        )
        user_prompt = prompts.build_user_prompt(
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
        raw_text = _chat(system, user_prompt, 0.1)
        parsed = _parse_response(raw_text)
        variants.append(
            LLMResponse(
                candidate_sql=parsed.candidate_sql,
                explanation=f"[{label}] {parsed.explanation}",
                raw=parsed.raw,
            )
        )
    return variants
