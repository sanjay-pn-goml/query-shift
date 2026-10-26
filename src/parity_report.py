"""Exportable Parity migration report (Markdown)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


def build_dossier_summary(
    *,
    classification: str,
    proof_gap: bool,
    awaiting_candidate_selection: bool,
    attempts: int,
    tot_missing: int,
    tot_extra: int,
    error: str = "",
) -> str:
    """Human-readable escalation summary; avoids claiming row drift when proof is missing."""
    if proof_gap or classification == "PROOF_GAP":
        return (
            f"No deterministic proof contract configured (after {attempts} attempt(s)). "
            "Add reference PostgreSQL SQL and/or proof rules on Contracts before sign-off."
        )
    if awaiting_candidate_selection or classification == "MULTI_CANDIDATE_SELECTION":
        return (
            f"Multiple translation candidates were measured; none passed proof ({attempts} attempt(s)). "
            "Select a candidate or apply steward guidance, then re-test."
        )
    if tot_missing or tot_extra:
        return (
            f"Verification failed after {attempts} attempt(s). "
            f"Multiset drift vs reference: {tot_missing} missing row(s), {tot_extra} extra row(s)."
        )
    if error.strip():
        return f"Verification failed after {attempts} attempt(s). {error.strip()[:240]}"
    return (
        f"Verification failed after {attempts} attempt(s). "
        "See classification and suggested hints below."
    )


def _md_code_block(lang: str, text: str) -> str:
    body = (text or "").strip() or "(empty)"
    return f"```{lang}\n{body}\n```"


def _section(title: str, body: str) -> str:
    return f"## {title}\n\n{body.strip()}\n"


def build_parity_report_markdown(data: dict[str, Any]) -> str:
    """Build a steward-facing Markdown report from a JSON payload (UI or API)."""
    generated = data.get("generated_at") or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    outcome = data.get("outcome") or "UNKNOWN"
    passed = bool(data.get("passed"))
    proof_gap = bool(data.get("proof_gap") or (data.get("dossier") or {}).get("proof_gap"))

    lines: list[str] = [
        "# Parity — SQL modernization report",
        "",
        f"**Generated:** {generated}  ",
        f"**Run ID:** `{data.get('run_id', '—')}`  ",
        f"**Case:** {data.get('case_title') or data.get('case_id') or 'Custom query'}  ",
        "",
        "---",
        "",
    ]

    # Verdict table (Datafold-style high-level summary)
    verdict = "PASS" if passed else ("PROOF GAP" if proof_gap else "NEEDS REVIEW" if data.get("needs_human_review") else "FAIL")
    lines.append("## Executive summary")
    lines.append("")
    lines.append("| Check | Result |")
    lines.append("| --- | --- |")
    lines.append(f"| Final outcome | **{outcome}** ({verdict}) |")
    lines.append(f"| Proof engine | DuckDB sandbox + multiset compare |")
    lines.append(f"| LLM used for | Translation only (not pass/fail) |")
    lines.append(f"| Attempts | {data.get('attempts', '—')} |")
    if data.get("confidence") is not None and passed:
        lines.append(f"| Post-measure confidence label | {data.get('confidence')} |")
    lines.append(f"| Summary | {data.get('validation_summary') or data.get('summary') or '—'} |")
    lines.append("")

    intent = (data.get("business_intent") or "").strip()
    if intent:
        lines.append(_section("Business intent", intent))

    lines.append(_section("Proof method", _proof_method_paragraph(data)))

    risks = data.get("risk_flags") or []
    if risks:
        risk_lines = []
        for f in risks:
            title = f.get("title", "Risk")
            sev = f.get("severity", "")
            src = f.get("source", "rule")
            desc = (f.get("description") or "").strip()
            risk_lines.append(f"- **{title}** ({sev}, {src}): {desc}")
        lines.append(_section("Migration risks (scan)", "\n".join(risk_lines)))

    lines.append(_section("Legacy Oracle SQL", _md_code_block("sql", data.get("oracle_sql", ""))))
    ref = (data.get("reference_sql") or "").strip()
    if ref:
        lines.append(_section("Reference PostgreSQL SQL", _md_code_block("sql", ref)))
    lines.append(_section("Candidate PostgreSQL SQL", _md_code_block("sql", data.get("target_sql") or data.get("candidate_sql", ""))))

    expl = (data.get("explanation") or "").strip()
    if expl:
        lines.append(_section("Translation notes", expl))

    v = data.get("validation") or {}
    lines.append(_section("Row parity (multiset)", _row_parity_section(v, proof_gap)))

    inv = v.get("invariant_results") or data.get("invariant_results") or []
    if inv:
        inv_lines = []
        for r in inv:
            mark = "PASS" if r.get("passed") else "FAIL"
            inv_lines.append(f"- [{mark}] **{r.get('title', 'Invariant')}** — {r.get('message', '')}")
        lines.append(_section("Proof rule checks", "\n".join(inv_lines)))

    history = data.get("attempt_history") or []
    if history:
        hist_parts = []
        for h in history:
            n = h.get("attempt_number") or h.get("attempt_num") or "?"
            hist_parts.append(
                f"### Attempt {n}\n"
                f"- Error: {h.get('error', '—')}\n"
                f"- Drift: {h.get('total_missing', 0)} missing / {h.get('total_extra', 0)} extra\n"
                + (_md_code_block("sql", h.get("candidate_sql") or h.get("sql", "")) if h.get("candidate_sql") or h.get("sql") else "")
            )
        lines.append(_section("Attempt history", "\n\n".join(hist_parts)))

    dossier = data.get("dossier") or {}
    if dossier or data.get("needs_human_review"):
        lines.append(_section("Human review", _human_review_section(dossier, data)))

    candidates = data.get("candidate_measurements") or dossier.get("candidate_measurements") or []
    if candidates:
        c_lines = []
        for c in candidates:
            ok = c.get("validation_passed")
            label = c.get("label") or f"Candidate {(c.get('index') or 0) + 1}"
            if ok:
                status = "PASS"
            else:
                status = f"FAIL (-{c.get('total_missing', 0)}/+{c.get('total_extra', 0)})"
            c_lines.append(
                f"- **{label}**: {c.get('actual_rows')}/{c.get('expected_rows')} rows — {status}"
            )
        lines.append(_section("Multi-candidate comparison", "\n".join(c_lines)))

    lines.append(_section(
        "Limitations",
        "- Proof runs on the local DuckDB sandbox (`queryshift_oracle.duckdb`), not live Oracle vs production PostgreSQL.\n"
        "- Row parity compares multiset results against reference SQL and/or configured invariants.\n"
        "- This report does not replace cross-database Data Diff at production scale.",
    ))

    lines.append("\n---\n*Parity — Oracle to PostgreSQL migration with execution proof*\n")
    return "\n".join(lines)


def _proof_method_paragraph(data: dict[str, Any]) -> str:
    proof_gap = bool(data.get("proof_gap") or (data.get("dossier") or {}).get("proof_gap"))
    v = data.get("validation") or {}
    if proof_gap:
        return (
            "**Status: proof gap** — No reference SQL and no applicable invariant rules. "
            "Parity cannot certify correctness until a proof contract is configured."
        )
    if v.get("invariants_only"):
        return "**Reference + invariant checks** on sandbox execution."
    if (data.get("reference_sql") or "").strip():
        return "**Reference multiset comparison** — candidate output compared to reference query on the same sandbox data."
    return "**Invariant-only proof** on sandbox execution."


def _row_parity_section(v: dict[str, Any], proof_gap: bool) -> str:
    if proof_gap:
        return (
            "Not applicable — proof gap (no reference/invariants).\n\n"
            f"- Candidate row count (informational only): {v.get('actual_rows', '—')}"
        )
    exp = v.get("expected_rows", "—")
    act = v.get("actual_rows", "—")
    miss = v.get("total_missing", 0)
    extra = v.get("total_extra", 0)
    passed = v.get("passed")
    body = [
        f"- **Expected rows (reference):** {exp}",
        f"- **Actual rows (candidate):** {act}",
        f"- **Missing vs reference multiset:** {miss}",
        f"- **Extra vs reference multiset:** {extra}",
        f"- **Result:** {'PASS' if passed else 'FAIL'}",
    ]
    missing = v.get("missing_rows_sample") or []
    extra_s = v.get("extra_rows_sample") or []
    if missing:
        body.append("\n**Sample missing rows:**")
        for row in missing[:10]:
            body.append(f"- `{row}`")
    if extra_s:
        body.append("\n**Sample extra rows:**")
        for row in extra_s[:10]:
            body.append(f"- `{row}`")
    return "\n".join(body)


def _human_review_section(dossier: dict[str, Any], data: dict[str, Any]) -> str:
    if data.get("outcome") == "PREFLIGHT_REQUIRED":
        return (
            "**Pre-flight required** — pipeline paused before translation. "
            "Confirm business intent (join semantics, date cutoffs, NULL/empty string rules) and re-run."
        )
    if not dossier:
        return "Human review flagged; no dossier payload attached."
    parts = [
        f"**Summary:** {dossier.get('summary', '—')}",
        f"**Classification:** `{dossier.get('classification', '—')}`",
    ]
    if dossier.get("technical_details"):
        parts.append(f"\n{dossier['technical_details']}")
    if dossier.get("suspect_clause"):
        parts.append(f"\n**Suspect area:** {dossier['suspect_clause']}")
    hints = dossier.get("suggested_hints") or []
    if hints:
        parts.append("\n**Suggested review hints:**")
        for h in hints:
            parts.append(f"- {h}")
    return "\n".join(parts)
