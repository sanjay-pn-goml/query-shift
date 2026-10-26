#!/usr/bin/env python3
"""Run 3 HITL-prone modernization scenarios; print honest outcome summary."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from api import CASES, LEGACY_SCHEMA, TARGET_SCHEMA, SCHEMA_MAPPING  # noqa: E402
from src.agent import ModernizationRequest, modernize_sql  # noqa: E402

CASE3 = CASES["case3"]


def run_one(name: str, req: ModernizationRequest) -> dict:
    events: list[tuple[str, dict]] = []

    def cb(ev: str, payload: dict):
        events.append((ev, payload))

    result = modernize_sql(req, event_callback=cb)
    last_measure = next(
        (p for e, p in reversed(events) if e == "measure_completed"),
        {},
    )
    return {
        "name": name,
        "outcome": result.outcome,
        "needs_human_review": result.needs_human_review,
        "confidence": result.confidence,
        "human_assisted": result.human_assisted,
        "attempts": result.correction_attempts,
        "validation_summary": (result.validation_summary or "")[:200],
        "proof_gap": bool(result.dossier.get("proof_gap") or last_measure.get("proof_gap")),
        "passed_flag_in_measure": last_measure.get("passed"),
        "reference_rows": result.reference_row_count,
        "actual_rows": result.actual_row_count,
        "dossier_summary": (result.dossier.get("summary") or "")[:160],
        "event_tail": [e for e, _ in events[-8:]],
    }


def base(**kwargs) -> ModernizationRequest:
    return ModernizationRequest(
        legacy_sql=kwargs["legacy_sql"],
        reference_sql=kwargs.get("reference_sql", ""),
        business_intent=kwargs.get("business_intent", ""),
        source_dialect="oracle",
        target_dialect="postgres",
        source_schema=LEGACY_SCHEMA,
        target_schema=TARGET_SCHEMA,
        schema_mapping=SCHEMA_MAPPING,
        multi_candidate=kwargs.get("multi_candidate", False),
        preflight_acknowledged=kwargs.get("preflight_acknowledged", True),
    )


def main():
    scenarios = [
        (
            "1_proof_gap_custom",
            base(
                legacy_sql="SELECT customer_id, full_name FROM customers WHERE ROWNUM <= 10",
                business_intent="List customers.",
                reference_sql="",
            ),
        ),
        (
            "2_case3_date_boundary_run_a",
            base(
                legacy_sql=CASE3["oracle_sql"],
                reference_sql=CASE3["reference_sql"],
                business_intent=CASE3["business_intent"],
            ),
        ),
        (
            "3_case3_date_boundary_run_b",
            base(
                legacy_sql=CASE3["oracle_sql"],
                reference_sql=CASE3["reference_sql"],
                business_intent=CASE3["business_intent"],
            ),
        ),
    ]

    reports = []
    for name, req in scenarios:
        print(f"\n>>> Running {name}...", flush=True)
        try:
            reports.append(run_one(name, req))
        except Exception as exc:
            reports.append({"name": name, "error": str(exc)})

    print("\n" + "=" * 72)
    print(json.dumps(reports, indent=2))


if __name__ == "__main__":
    main()
