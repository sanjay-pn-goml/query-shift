"""QueryShift FastAPI Backend.

Provides:
- GET /cases               -> Preloaded Oracle modernization cases
- GET /health              -> Server status
- POST /modernize          -> Streams Plan->Act->Measure->Diagnose->Correct/Escalate SSE events
- POST /modernize/retry    -> Streams human-guided retry SSE events
- POST /modernize/report   -> Comprehensive Markdown parity report export
"""

from __future__ import annotations

import asyncio
import json
import queue
import textwrap
import threading
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from src.agent import (
    ModernizationRequest,
    ModernizationResult,
    AttemptRecord,
    modernize_sql,
    continue_modernization_run,
    validate_candidate_only,
    ORACLE_DB_PATH,
)
from src.preflight import assess_preflight
from src.risk_analyzer import analyze as analyze_risks
from src.invariants import load_rules, save_rules
from src.parity_report import build_parity_report_markdown

ROOT = Path(__file__).parent
LEGACY_SCHEMA = (ROOT / "schemas" / "legacy_schema.sql").read_text()
TARGET_SCHEMA = (ROOT / "schemas" / "target_schema.sql").read_text()
SCHEMA_MAPPING = (ROOT / "schemas" / "schema_mapping.yaml").read_text()

CASES = {
    "case1": {
        "id": "case1",
        "title": "Case 1 — Inactive Customer Audit (Join Semantics)",
        "oracle_sql": textwrap.dedent("""\
            SELECT c.CUSTOMER_ID,
                   c.FULL_NAME,
                   COUNT(o.ORDER_ID) AS total_orders
            FROM   CUSTOMERS c, ORDERS o
            WHERE  c.CUSTOMER_ID = o.CUSTOMER_ID(+)
            AND    o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
            GROUP BY c.CUSTOMER_ID, c.FULL_NAME
            ORDER BY c.CUSTOMER_ID
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT c.customer_id,
                   c.full_name,
                   COUNT(o.order_id) AS total_orders
            FROM   customers c
            LEFT JOIN orders o
              ON   c.customer_id = o.customer_id
             AND   o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
            GROUP BY c.customer_id, c.full_name
            ORDER BY c.customer_id
        """).strip(),
        "business_intent": (
            "List ALL customers (including those with zero recent orders) and count "
            "orders placed on or after 2021-06-01. Customers with no qualifying orders "
            "must appear with a count of 0 — not be silently excluded."
        ),
        "risk_hint": "Oracle (+) outer join → naive translators drop 13 dormant customers (170→157 rows)",
    },
    "case2": {
        "id": "case2",
        "title": "Case 2 — Monthly Surcharge Aggregation (NULL Semantics)",
        "oracle_sql": textwrap.dedent("""\
            SELECT NVL(o.ORDER_STATUS, 'STANDARD') AS status_group,
                   COUNT(DISTINCT o.ORDER_ID)        AS order_count,
                   ROUND(SUM(NVL(oi.SURCHARGE_AMT, 0)), 2) AS total_surcharges
            FROM   ORDERS o
            JOIN   ORDER_ITEMS oi ON o.ORDER_ID = oi.ORDER_ID
            GROUP BY NVL(o.ORDER_STATUS, 'STANDARD')
            ORDER BY status_group
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT COALESCE(NULLIF(o.order_status, ''), 'STANDARD') AS status_group,
                   COUNT(DISTINCT o.order_id)                        AS order_count,
                   ROUND(SUM(COALESCE(oi.surcharge_amount, 0)), 2)  AS total_surcharges
            FROM   orders o
            JOIN   order_items oi ON o.order_id = oi.order_id
            GROUP BY COALESCE(NULLIF(o.order_status, ''), 'STANDARD')
            ORDER BY status_group
        """).strip(),
        "business_intent": (
            "Group order surcharges by status. Treat both NULL and empty-string '' "
            "statuses as 'STANDARD'. Expect exactly 4 groups: CANCELLED, COMPLETE, "
            "REFUNDED, STANDARD."
        ),
        "risk_hint": "Oracle '' = NULL; bare COALESCE misses empty strings → creates spurious blank group",
    },
    "case3": {
        "id": "case3",
        "title": "Case 3 — Quarter-End Revenue Report (Date Boundary)",
        "oracle_sql": textwrap.dedent("""\
            SELECT o.STORE_ID,
                   TRUNC(o.ORDER_TMS, 'Q') AS fiscal_quarter,
                   COUNT(DISTINCT o.ORDER_ID) AS total_orders,
                   ROUND(SUM(oi.UNIT_PRICE * oi.QUANTITY), 2) AS total_revenue
            FROM   ORDERS o
            JOIN   ORDER_ITEMS oi ON o.ORDER_ID = oi.ORDER_ID
            WHERE  o.ORDER_TMS <= TO_DATE('2021-06-30', 'YYYY-MM-DD')
            GROUP BY o.STORE_ID, TRUNC(o.ORDER_TMS, 'Q')
            ORDER BY o.STORE_ID, fiscal_quarter
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT o.store_id,
                   date_trunc('quarter', o.ordered_at) AS fiscal_quarter,
                   COUNT(DISTINCT o.order_id)           AS total_orders,
                   ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
            FROM   orders o
            JOIN   order_items oi ON o.order_id = oi.order_id
            WHERE  o.ordered_at < DATE '2021-07-01'
            GROUP BY o.store_id, date_trunc('quarter', o.ordered_at)
            ORDER BY o.store_id, fiscal_quarter
        """).strip(),
        "business_intent": (
            "Aggregate quarterly revenue by store up to end-of-Q2 2021. "
            "Must include ALL orders placed on June 30 (including 23:59:59). "
            "Revenue invariant: total must match reference sum to within $0.01."
        ),
        "risk_hint": "<= TO_DATE('2021-06-30') truncates at midnight → $66.68 revenue drift",
    },
    "case4": {
        "id": "case4",
        "title": "Case 4 — Churn Risk Customer Retention (Steward Policy Escalation)",
        "oracle_sql": textwrap.dedent("""\
            SELECT c.CUSTOMER_ID,
                   c.FULL_NAME,
                   COUNT(o.ORDER_ID) AS total_orders
            FROM   CUSTOMERS c, ORDERS o
            WHERE  c.CUSTOMER_ID = o.CUSTOMER_ID(+)
              AND  o.ORDER_TMS(+) >= TO_DATE('2021-06-01', 'YYYY-MM-DD')
            GROUP BY c.CUSTOMER_ID, c.FULL_NAME
            ORDER BY c.CUSTOMER_ID
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT c.customer_id,
                   c.full_name,
                   COUNT(o.order_id) AS total_orders
            FROM   customers c
            LEFT JOIN orders o
              ON   c.customer_id = o.customer_id
             AND   o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
            GROUP BY c.customer_id, c.full_name
            ORDER BY c.customer_id;
        """).strip(),
        "business_intent": (
            "Audit customer activity and count orders placed on or after 2021-06-01. "
            "When outer join filter displacement risks silent customer drops, "
            "escalate to DBA steward for policy resolution."
        ),
        "risk_hint": "Oracle (+) outer join in WHERE drops 13 dormant customers → Escalate to Steward Decision Gate",
    },
}

app = FastAPI(title="QueryShift API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ModernizePayload(BaseModel):
    oracle_sql: str
    reference_sql: Optional[str] = ""
    business_intent: Optional[str] = ""
    source_dialect: Optional[str] = "oracle"
    target_dialect: Optional[str] = "postgres"
    preflight_acknowledged: bool = False
    preflight_answers: dict = {}
    multi_candidate: bool = True
    require_steward_review: bool = False


class AttemptHistoryPayload(BaseModel):
    attempt_number: int
    candidate_sql: str
    error: str = ""
    total_missing: int = 0
    total_extra: int = 0
    missing_rows: list = []
    extra_rows: list = []


class RetryPayload(BaseModel):
    oracle_sql: str
    reference_sql: Optional[str] = ""
    business_intent: Optional[str] = ""
    human_hint: str
    history_count: Optional[int] = 3
    attempt_history: Optional[list[AttemptHistoryPayload]] = None
    run_id: Optional[str] = None


class SteerPayload(BaseModel):
    human_hint: str


class ApproveCandidatePayload(BaseModel):
    candidate_sql: Optional[str] = None


class SelectCandidatePayload(BaseModel):
    candidate_index: int


class PreflightPayload(BaseModel):
    oracle_sql: str
    business_intent: Optional[str] = ""


class ValidatePayload(BaseModel):
    oracle_sql: str
    reference_sql: Optional[str] = ""
    business_intent: Optional[str] = ""
    candidate_sql: str


class ParityReportRequest(BaseModel):
    """Client-assembled run snapshot for exportable Markdown report."""

    run_id: Optional[str] = ""
    case_id: Optional[str] = ""
    case_title: Optional[str] = ""
    oracle_sql: Optional[str] = ""
    reference_sql: Optional[str] = ""
    target_sql: Optional[str] = ""
    candidate_sql: Optional[str] = ""
    business_intent: Optional[str] = ""
    explanation: Optional[str] = ""
    outcome: Optional[str] = ""
    passed: Optional[bool] = False
    proof_gap: Optional[bool] = False
    needs_human_review: Optional[bool] = False
    attempts: Optional[int] = 1
    confidence: Optional[float] = None
    validation_summary: Optional[str] = ""
    summary: Optional[str] = ""
    risk_flags: Optional[list] = None
    validation: Optional[dict] = None
    dossier: Optional[dict] = None
    attempt_history: Optional[list] = None
    candidate_measurements: Optional[list] = None
    invariant_results: Optional[list] = None


class InvariantRulePayload(BaseModel):
    id: Optional[str] = None
    title: str
    category: str = "Business Logic"
    severity: str = "HIGH"
    rule: str
    sqlCheck: Optional[str] = ""
    enabled: bool = True
    # Custom proof rules (UI): persisted to schemas/proof_rules.yaml for measure_node
    triggerKeywords: Optional[str] = None
    checkType: Optional[str] = None
    checkMin: Optional[int] = None
    checkColumn: Optional[str] = None
    checkEquals: Optional[int] = None
    checkTolerance: Optional[float] = None


class InvariantsPutPayload(BaseModel):
    rules: list[InvariantRulePayload]


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "oracle_db_exists": ORACLE_DB_PATH.exists(),
        "cases_count": len(CASES),
    }


def _check_from_ui_payload(item: InvariantRulePayload) -> list[dict]:
    ctype = (item.checkType or "").strip().lower()
    if not ctype:
        return []
    if ctype == "min_rows":
        return [{"type": "min_rows", "min": int(item.checkMin or 1)}]
    if ctype == "column_min":
        col = (item.checkColumn or "").strip()
        if not col:
            return []
        return [{"type": "column_min", "column": col, "min": item.checkMin or 0}]
    if ctype == "distinct_count":
        col = (item.checkColumn or "").strip()
        if not col:
            return []
        return [{"type": "distinct_count", "column": col, "equals": int(item.checkEquals or 0)}]
    if ctype == "reference_sum_match":
        col = (item.checkColumn or "").strip()
        if not col:
            return []
        return [{
            "type": "reference_sum_match",
            "column": col,
            "tolerance": float(item.checkTolerance if item.checkTolerance is not None else 0.01),
        }]
    return []


def _ui_rule_from_doc(rule: dict) -> dict:
    checks = rule.get("checks") or []
    sql_check = rule.get("sql_check_display") or ""
    if not sql_check and checks:
        sql_check = "; ".join(f"{c.get('type')}" for c in checks)
    triggers = rule.get("trigger_keywords") or []
    return {
        "id": rule.get("id"),
        "title": rule.get("title", ""),
        "category": rule.get("category", ""),
        "severity": rule.get("severity", "HIGH"),
        "rule": rule.get("description", rule.get("rule", "")),
        "sqlCheck": sql_check or "Deterministic check",
        "enabled": rule.get("enabled", True),
        "triggerKeywords": ", ".join(triggers),
        "checkType": checks[0].get("type") if len(checks) == 1 else "",
    }


def _merge_ui_rules_into_doc(ui_rules: list[InvariantRulePayload]) -> dict:
    current = load_rules()
    by_id = {str(r.get("id")): r for r in current.get("rules", [])}
    merged: list[dict] = []
    for item in ui_rules:
        rid = str(item.id) if item.id else f"custom_{abs(hash(item.title)) % 10**8}"
        base = by_id.get(rid, {
            "id": rid,
            "trigger_keywords": [],
            "checks": [],
        })
        base.update({
            "id": rid,
            "title": item.title,
            "category": item.category,
            "severity": item.severity,
            "description": item.rule,
            "enabled": item.enabled,
            "sql_check_display": item.sqlCheck or base.get("sql_check_display", ""),
        })
        if item.triggerKeywords is not None:
            keys = [k.strip().lower() for k in item.triggerKeywords.split(",") if k.strip()]
            if keys:
                base["trigger_keywords"] = keys
        new_checks = _check_from_ui_payload(item)
        if new_checks:
            base["checks"] = new_checks
        merged.append(base)
    return {"version": current.get("version", 1), "rules": merged}


@app.get("/invariants")
def get_invariants():
    doc = load_rules()
    return {
        "version": doc.get("version", 1),
        "rules": [_ui_rule_from_doc(r) for r in doc.get("rules", [])],
        "count": len(doc.get("rules", [])),
    }


@app.put("/invariants")
def put_invariants(payload: InvariantsPutPayload):
    doc = _merge_ui_rules_into_doc(payload.rules)
    save_rules(doc)
    return get_invariants()


@app.delete("/invariants/{rule_id}")
def delete_invariant(rule_id: str):
    doc = load_rules()
    rules = doc.get("rules") or []
    kept = [r for r in rules if str(r.get("id")) != rule_id]
    if len(kept) == len(rules):
        raise HTTPException(status_code=404, detail=f"Proof rule '{rule_id}' not found")
    doc["rules"] = kept
    save_rules(doc)
    return get_invariants()


@app.get("/cases")
def get_cases():
    return {
        "cases": list(CASES.values()),
        "legacy_schema": LEGACY_SCHEMA,
        "target_schema": TARGET_SCHEMA,
        "schema_mapping": SCHEMA_MAPPING,
    }


def _finished_payload(result: ModernizationResult) -> dict:
    passed = result.outcome in ("PASS", "PASS_STEWARD_ASSISTED")
    return {
        "passed": passed,
        "run_id": result.run_id,
        "outcome": result.outcome,
        "target_sql": result.target_sql,
        "explanation": result.explanation,
        "confidence": result.confidence,
        "attempts": result.correction_attempts,
        "needs_human_review": result.needs_human_review,
        "summary": result.validation_summary,
        "human_assisted": result.human_assisted,
        "dossier": result.dossier or None,
        "ast_diff": getattr(result, "ast_diff", None) or {},
    }


def _run_streaming_agent(
    request_obj: ModernizationRequest,
    human_hint: Optional[str] = None,
    prev_history: Optional[list[AttemptRecord]] = None,
    run_id: Optional[str] = None,
):
    """Generator that runs modernize_sql in a worker thread and yields SSE lines."""
    q = queue.Queue()

    def callback(event_name: str, payload: dict):
        q.put({"type": event_name, "payload": payload})

    def worker():
        try:
            result = modernize_sql(
                request=request_obj,
                human_hint=human_hint,
                prev_history=prev_history,
                event_callback=callback,
                run_id=run_id,
            )
            if result.outcome == "AWAITING_STEWARD_APPROVAL":
                q.put({
                    "type": "run_awaiting_approval",
                    "payload": {"run_id": result.run_id, "outcome": result.outcome},
                })
            else:
                q.put({"type": "finished", "payload": _finished_payload(result)})
        except Exception as exc:
            q.put({"type": "fatal_error", "payload": {"error": str(exc)}})
        finally:
            q.put(None)  # Sentinel

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()

    while True:
        try:
            item = q.get(timeout=60)
            if item is None:
                break
            json_str = json.dumps(item)
            yield f"data: {json_str}\n\n"
        except queue.Empty:
            yield "data: {\"type\": \"heartbeat\"}\n\n"


def _run_streaming_continue(
    run_id: str,
    human_hint: Optional[str] = None,
    candidate_index: Optional[int] = None,
    approved_candidate_sql: Optional[str] = None,
):
    q = queue.Queue()

    def callback(event_name: str, payload: dict):
        q.put({"type": event_name, "payload": payload})

    def worker():
        try:
            result = continue_modernization_run(
                run_id=run_id,
                human_hint=human_hint,
                selected_candidate_index=candidate_index,
                approved_candidate_sql=approved_candidate_sql,
                event_callback=callback,
            )
            if result.outcome == "AWAITING_STEWARD_APPROVAL":
                q.put({
                    "type": "run_awaiting_approval",
                    "payload": {"run_id": result.run_id, "outcome": result.outcome},
                })
            else:
                q.put({"type": "finished", "payload": _finished_payload(result)})
        except Exception as exc:
            q.put({"type": "fatal_error", "payload": {"error": str(exc)}})
        finally:
            q.put(None)

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()

    while True:
        try:
            item = q.get(timeout=120)
            if item is None:
                break
            yield f"data: {json.dumps(item)}\n\n"
        except queue.Empty:
            yield "data: {\"type\": \"heartbeat\"}\n\n"


@app.post("/modernize/preflight")
async def preflight_endpoint(payload: PreflightPayload):
    flags = analyze_risks(payload.oracle_sql)
    serialized = [
        {
            "title": f.title,
            "severity": f.severity.value,
            "category": f.category.value,
            "description": f.description,
        }
        for f in flags
    ]
    need, questions = assess_preflight(serialized, payload.business_intent or "")
    return {"required": need, "questions": questions, "risk_flags": serialized}


@app.post("/modernize")
async def modernize_endpoint(payload: ModernizePayload):
    req = ModernizationRequest(
        legacy_sql=payload.oracle_sql,
        source_dialect=payload.source_dialect or "oracle",
        target_dialect=payload.target_dialect or "postgres",
        source_schema=LEGACY_SCHEMA,
        target_schema=TARGET_SCHEMA,
        schema_mapping=SCHEMA_MAPPING,
        business_intent=payload.business_intent or "",
        reference_sql=payload.reference_sql or "",
        preflight_acknowledged=payload.preflight_acknowledged,
        preflight_answers=payload.preflight_answers or {},
        multi_candidate=payload.multi_candidate,
        require_steward_review=payload.require_steward_review,
    )

    return StreamingResponse(
        _run_streaming_agent(req, human_hint=None),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/modernize/{run_id}/approve")
async def approve_candidate_endpoint(run_id: str, payload: ApproveCandidatePayload):
    """Steward approved proposed SQL — resume graph at MEASURE (sandbox proof)."""
    return StreamingResponse(
        _run_streaming_continue(run_id, approved_candidate_sql=payload.candidate_sql or ""),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/modernize/{run_id}/steer")
async def steer_endpoint(run_id: str, payload: SteerPayload):
    return StreamingResponse(
        _run_streaming_continue(run_id, human_hint=payload.human_hint),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/modernize/{run_id}/select-candidate")
async def select_candidate_endpoint(run_id: str, payload: SelectCandidatePayload):
    return StreamingResponse(
        _run_streaming_continue(run_id, candidate_index=payload.candidate_index),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/modernize/retry")
async def retry_endpoint(payload: RetryPayload):
    if payload.run_id:
        return StreamingResponse(
            _run_streaming_continue(payload.run_id, human_hint=payload.human_hint),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    req = ModernizationRequest(
        legacy_sql=payload.oracle_sql,
        source_dialect="oracle",
        target_dialect="postgres",
        source_schema=LEGACY_SCHEMA,
        target_schema=TARGET_SCHEMA,
        schema_mapping=SCHEMA_MAPPING,
        business_intent=payload.business_intent or "",
        reference_sql=payload.reference_sql or "",
    )

    prev_history: list[AttemptRecord] = []
    if payload.attempt_history:
        for h in payload.attempt_history:
            prev_history.append(
                AttemptRecord(
                    attempt_number=h.attempt_number,
                    candidate_sql=h.candidate_sql,
                    explanation="Prior attempt from automated loop",
                    error=h.error,
                    missing_rows=h.missing_rows,
                    extra_rows=h.extra_rows,
                    total_missing=h.total_missing,
                    total_extra=h.total_extra,
                )
            )
    else:
        count = payload.history_count or 3
        prev_history = [
            AttemptRecord(
                attempt_number=i + 1,
                candidate_sql="-- Previous auto-attempt (no history supplied)",
                explanation="Failed during automated loop",
                error="Validation mismatch",
            )
            for i in range(count)
        ]

    q = queue.Queue()

    def callback(event_name: str, event_data: dict):
        q.put({"type": event_name, "payload": event_data})

    def worker():
        try:
            result = modernize_sql(
                request=req,
                human_hint=payload.human_hint,
                prev_history=prev_history,
                event_callback=callback,
            )
            finished = _finished_payload(result)
            finished["human_assisted"] = True
            q.put({"type": "finished", "payload": finished})
        except Exception as exc:
            q.put({"type": "fatal_error", "payload": {"error": str(exc)}})
        finally:
            q.put(None)

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()

    def event_stream():
        while True:
            try:
                item = q.get(timeout=60)
                if item is None:
                    break
                json_str = json.dumps(item)
                yield f"data: {json_str}\n\n"
            except queue.Empty:
                yield "data: {\"type\": \"heartbeat\"}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/modernize/report")
async def parity_report_endpoint(payload: ParityReportRequest):
    """Build a comprehensive steward-facing parity report (Markdown)."""
    body = payload.model_dump(exclude_none=True)
    md = build_parity_report_markdown(body)
    slug = (body.get("run_id") or "export").replace("/", "-")[:48]
    return {"markdown": md, "filename": f"parity-report-{slug}.md"}


@app.post("/modernize/validate")
async def validate_endpoint(payload: ValidatePayload):
    """Measure-only: re-test steward-edited candidate SQL without calling the LLM."""
    req = ModernizationRequest(
        legacy_sql=payload.oracle_sql,
        source_dialect="oracle",
        target_dialect="postgres",
        source_schema=LEGACY_SCHEMA,
        target_schema=TARGET_SCHEMA,
        schema_mapping=SCHEMA_MAPPING,
        business_intent=payload.business_intent or "",
        reference_sql=payload.reference_sql or "",
    )
    measure = validate_candidate_only(req, payload.candidate_sql.strip())
    passed = measure.get("validation_passed", False)
    outcome = "PASS" if passed else "HUMAN_REVIEW"
    return {
        "passed": passed,
        "outcome": outcome,
        "candidate_sql": payload.candidate_sql,
        "validation": measure.get("validation_report"),
        "error": measure.get("error", ""),
        "expected_rows": measure.get("expected_rows", 0),
        "actual_rows": measure.get("actual_rows", 0),
        "total_missing": measure.get("total_missing", 0),
        "total_extra": measure.get("total_extra", 0),
        "proof_gap": measure.get("proof_gap", False),
        "invariant_results": measure.get("invariant_results", []),
        "target_rows_preview": measure.get("target_rows_preview") or (measure.get("validation_report") or {}).get("target_rows_preview") or [],
        "source_rows_preview": measure.get("source_rows_preview") or (measure.get("validation_report") or {}).get("source_rows_preview") or [],
        "result_columns": measure.get("result_columns") or [],
        "missing_rows_sample": measure.get("missing_rows_sample") or [],
        "extra_rows_sample": measure.get("extra_rows_sample") or [],
        "cell_diffs": measure.get("cell_diffs") or (measure.get("validation_report") or {}).get("cell_diffs") or [],
        "column_summaries": measure.get("column_summaries") or (measure.get("validation_report") or {}).get("column_summaries") or [],
        "ast_diff": measure.get("ast_diff") or {},
    }


class AstDiffPayload(BaseModel):
    source_sql: str
    target_sql: str
    source_dialect: Optional[str] = "oracle"
    target_dialect: Optional[str] = "postgres"


@app.post("/modernize/ast-diff")
async def ast_diff_endpoint(payload: AstDiffPayload):
    from src.ast_diff import compute_semantic_ast_diff
    return compute_semantic_ast_diff(
        source_sql=payload.source_sql,
        target_sql=payload.target_sql,
        source_dialect=payload.source_dialect or "oracle",
        target_dialect=payload.target_dialect or "postgres",
    )


class DetectIntentPayload(BaseModel):
    sql: str
    dialect: Optional[str] = "oracle"


@app.post("/modernize/detect-intent")
async def detect_intent_endpoint(payload: DetectIntentPayload):
    """Summarizes business goal and semantic preservation intent for any arbitrary SQL."""
    sql = payload.sql.strip()
    if not sql:
        return {"intent": "Preserve exact relational semantics and mathematical parity."}

    # Fast heuristic check first or LLM call
    try:
        from src.llm_client import prompt_llm
        prompt = (
            "You are a Senior Enterprise Database Architect. Summarize the core business goal and data preservation intent "
            "of this Oracle query in 1-2 clear, professional sentences. Focus on what entities are being analyzed "
            "and what data must not be lost (e.g. outer-joined records, null surcharges, date boundaries). "
            "Output plain text only with no markdown or formatting.\n\n"
            f"SQL:\n{sql}"
        )
        intent = prompt_llm(prompt)
        intent = intent.strip().replace('"', '').replace('**', '')
        if len(intent) > 320:
            intent = intent[:317] + "..."
        return {"intent": intent}
    except Exception:
        clean = sql.lower()
        if "(+)" in clean or "left join" in clean:
            intent = "Retrieve driving entity records including those with zero matching joined rows, preserving outer join completeness."
        elif "trunc" in clean or "date" in clean:
            intent = "Aggregate temporal metrics by calendar period, ensuring exact start and end date boundary preservation."
        elif "nvl" in clean or "coalesce" in clean:
            intent = "Group records by operational status, ensuring null and blank categories are mapped to standard defaults."
        else:
            intent = "Extract and transform relational records while guaranteeing deterministic data parity."
        return {"intent": intent}
