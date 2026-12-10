"""Load demo modernization cases from schemas/demo_cases.yaml."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

_DEMO_CASES_PATH = Path(__file__).parent.parent / "schemas" / "demo_cases.yaml"


def load_demo_cases(path: Path | None = None) -> dict[str, dict[str, Any]]:
    """Return cases keyed by id."""
    p = path or _DEMO_CASES_PATH
    if not p.is_file():
        return {}
    doc = yaml.safe_load(p.read_text(encoding="utf-8"))
    if not isinstance(doc, dict):
        return {}
    cases_list = doc.get("cases") or []
    out: dict[str, dict[str, Any]] = {}
    for item in cases_list:
        if not isinstance(item, dict):
            continue
        cid = item.get("id")
        if not cid:
            continue
        out[str(cid)] = {
            "id": str(cid),
            "title": item.get("title", str(cid)),
            "oracle_sql": (item.get("oracle_sql") or "").strip(),
            "reference_sql": (item.get("reference_sql") or "").strip(),
            "business_intent": item.get("business_intent") or "",
            "risk_hint": item.get("risk_hint") or "",
            "require_steward_review": bool(item.get("require_steward_review", False)),
        }
    return out


CASES: dict[str, dict[str, Any]] = load_demo_cases()