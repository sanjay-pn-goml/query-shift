"""QueryShift FastAPI Backend.

Provides:
- GET /cases               -> Preloaded Oracle modernization cases
- GET /health              -> Server status
- POST /modernize          -> Streams Plan->Act->Measure->Diagnose->Correct/Escalate SSE events
- POST /modernize/retry    -> Streams human-guided retry SSE events
"""

from __future__ import annotations

import asyncio
import json
import queue
import textwrap
import threading
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from src.agent import (
    ModernizationRequest,
    ModernizationResult,
    AttemptRecord,
    modernize_sql,
    ORACLE_DB_PATH,
)
from src.risk_analyzer import RiskFlag, Severity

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
        "title": "Case 4 — Store Channel Performance (DECODE Trap)",
        "oracle_sql": textwrap.dedent("""\
            SELECT DECODE(o.store_id, 1, 'FLAGSHIP_STORE', 2, 'ONLINE_STORE', 'SECONDARY_OUTLET') AS store_channel,
                   COUNT(DISTINCT o.order_id) AS total_orders,
                   ROUND(SUM(oi.unit_price * oi.quantity), 2) AS gross_sales
            FROM   orders o
            JOIN   order_items oi ON o.order_id = oi.order_id
            GROUP BY DECODE(o.store_id, 1, 'FLAGSHIP_STORE', 2, 'ONLINE_STORE', 'SECONDARY_OUTLET')
            ORDER BY gross_sales DESC
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT CASE o.store_id WHEN 1 THEN 'FLAGSHIP_STORE' WHEN 2 THEN 'ONLINE_STORE' ELSE 'SECONDARY_OUTLET' END AS store_channel,
                   COUNT(DISTINCT o.order_id) AS total_orders,
                   ROUND(SUM(oi.unit_price * oi.quantity), 2) AS gross_sales
            FROM   orders o
            JOIN   order_items oi ON o.order_id = oi.order_id
            GROUP BY CASE o.store_id WHEN 1 THEN 'FLAGSHIP_STORE' WHEN 2 THEN 'ONLINE_STORE' ELSE 'SECONDARY_OUTLET' END
            ORDER BY gross_sales DESC
        """).strip(),
        "business_intent": "Classify orders into Flagship (store 1), Online (store 2), and Secondary. Must correctly aggregate all sales items across stores.",
        "risk_hint": "Oracle DECODE() is proprietary branching syntax; requires translation to ANSI CASE WHEN.",
    },
    "case5": {
        "id": "case5",
        "title": "Case 5 — Top-10 Spender VIPs (ROWNUM Trap)",
        "oracle_sql": textwrap.dedent("""\
            SELECT *
            FROM (
                SELECT c.customer_id,
                       c.full_name,
                       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_spent
                FROM   customers c
                JOIN   orders o ON c.customer_id = o.customer_id
                JOIN   order_items oi ON o.order_id = oi.order_id
                GROUP BY c.customer_id, c.full_name
                ORDER BY total_spent DESC
            )
            WHERE ROWNUM <= 10
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT c.customer_id,
                   c.full_name,
                   ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_spent
            FROM   customers c
            JOIN   orders o ON c.customer_id = o.customer_id
            JOIN   order_items oi ON o.order_id = oi.order_id
            GROUP BY c.customer_id, c.full_name
            ORDER BY total_spent DESC
            LIMIT 10
        """).strip(),
        "business_intent": "Identify the top 10 highest-spending customers across all orders.",
        "risk_hint": "Oracle ROWNUM evaluates before ORDER BY; requires PostgreSQL LIMIT or window function.",
    },
    "case6": {
        "id": "case6",
        "title": "Case 6 — 30-Day Campaign Window (Date Math Trap)",
        "oracle_sql": textwrap.dedent("""\
            SELECT o.store_id,
                   COUNT(DISTINCT o.order_id) AS orders_in_window
            FROM   orders o
            WHERE  o.ordered_at >= TO_DATE('2021-03-01', 'YYYY-MM-DD')
              AND  o.ordered_at <  TO_DATE('2021-03-01', 'YYYY-MM-DD') + 30
            GROUP BY o.store_id
            ORDER BY o.store_id
        """).strip(),
        "reference_sql": textwrap.dedent("""\
            SELECT o.store_id,
                   COUNT(DISTINCT o.order_id) AS orders_in_window
            FROM   orders o
            WHERE  o.ordered_at >= TIMESTAMP '2021-03-01 00:00:00'
              AND  o.ordered_at <  TIMESTAMP '2021-03-01 00:00:00' + INTERVAL '30 days'
            GROUP BY o.store_id
            ORDER BY o.store_id
        """).strip(),
        "business_intent": "Count orders placed in a 30-day campaign starting on March 1, 2021 by store.",
        "risk_hint": "Oracle allows date + integer (days); in PostgreSQL this requires explicit + INTERVAL '30 days'.",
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


class RetryPayload(BaseModel):
    oracle_sql: str
    reference_sql: Optional[str] = ""
    business_intent: Optional[str] = ""
    human_hint: str
    history_count: Optional[int] = 3


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "oracle_db_exists": ORACLE_DB_PATH.exists(),
        "cases_count": len(CASES),
    }


@app.get("/cases")
def get_cases():
    return {
        "cases": list(CASES.values()),
        "legacy_schema": LEGACY_SCHEMA,
        "target_schema": TARGET_SCHEMA,
        "schema_mapping": SCHEMA_MAPPING,
    }


def _run_streaming_agent(request_obj: ModernizationRequest, human_hint: Optional[str] = None):
    """Generator that runs modernize_sql in a worker thread and yields SSE lines."""
    q = queue.Queue()

    def callback(event_name: str, payload: dict):
        q.put({"type": event_name, "payload": payload})

    def worker():
        try:
            result = modernize_sql(
                request=request_obj,
                human_hint=human_hint,
                event_callback=callback,
            )
            # Final completion event
            q.put({
                "type": "finished",
                "payload": {
                    "passed": not result.needs_human_review,
                    "target_sql": result.target_sql,
                    "explanation": result.explanation,
                    "confidence": result.confidence,
                    "attempts": result.correction_attempts,
                    "needs_human_review": result.needs_human_review,
                    "summary": result.validation_summary,
                    "human_assisted": result.human_assisted,
                    "dossier": result.dossier if result.needs_human_review else None,
                }
            })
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


@app.post("/modernize/retry")
async def retry_endpoint(payload: RetryPayload):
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

    # For retry, we synthesize previous attempt history placeholders so attempt number starts at 4+
    fake_history = [
        AttemptRecord(
            attempt_number=i + 1,
            candidate_sql="-- Previous auto-attempt",
            explanation="Failed during automated loop",
            error="Validation mismatch",
        )
        for i in range(payload.history_count or 3)
    ]

    q = queue.Queue()

    def callback(event_name: str, event_data: dict):
        q.put({"type": event_name, "payload": event_data})

    def worker():
        try:
            result = modernize_sql(
                request=req,
                human_hint=payload.human_hint,
                prev_history=fake_history,
                event_callback=callback,
            )
            q.put({
                "type": "finished",
                "payload": {
                    "passed": not result.needs_human_review,
                    "target_sql": result.target_sql,
                    "explanation": result.explanation,
                    "confidence": result.confidence,
                    "attempts": result.correction_attempts,
                    "needs_human_review": result.needs_human_review,
                    "summary": result.validation_summary,
                    "human_assisted": True,
                    "dossier": result.dossier if result.needs_human_review else None,
                }
            })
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
