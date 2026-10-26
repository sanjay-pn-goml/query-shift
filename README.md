# Parity

**Your agent for legacy SQL to verified execution.**

Parity modernizes Oracle SQL for PostgreSQL, detects semantic differences, and proves correctness through **independent execution** and **deterministic result comparison**—not model confidence scores.

Built for the QueryShift challenge as a full-stack demo: **LangGraph agent**, **FastAPI** backend, **React** workbench, **DuckDB** sandbox, and **YAML proof contracts**.

---

## What it does

| Capability | Description |
|------------|-------------|
| **Dialect scan** | Static Oracle risk analysis (SQLGlot + rules): outer join `(+)`, NULL/empty string, date boundaries, etc. |
| **Translation** | LLM generates PostgreSQL using schema mapping, risk context, and applicable proof rules in the prompt. |
| **Approve, then execute** | Graph **interrupts** before sandbox run; you review/edit SQL, then proof runs in DuckDB. |
| **Multiset diff** | Compares candidate vs reference result sets (missing/extra rows with samples). |
| **Proof rules** | `schemas/proof_rules.yaml`—rules trigger on Oracle SQL patterns; enforced at measure time. |
| **Auto-retry** | Up to 3 attempts with diagnosis-driven retry guidance; else **human review** dossier. |
| **Parity report** | Export Markdown evidence from the workbench. |

---

## User-facing app

| Route | Page |
|-------|------|
| `/` | Landing — product story + animated workbench loop |
| `/contracts` | Proof rules (YAML), DDL schemas, schema mapping |
| `/workbench` | Run modernization: Oracle SQL, reference SQL, SSE terminal, proof & human-review tabs |

---

## Agent flow (backend)

```text
plan (risk scan)
  → preflight (optional halt if intent too thin)
  → act (LLM translate; optional 3 variants on risky attempt 1)
  → steward approval  ← INTERRUPT (UI modal)
  → measure (DuckDB + multiset + proof rules)
  → diagnose
       → pass
       → act (retry, max 3)
       → human review  ← INTERRUPT (hint / edited SQL)
```

State is checkpointed with LangGraph **`MemorySaver`**; resume via `run_id` (`/approve`, `/steer`, `/retry`).

**Proof modes:**

1. **Reference parity** — User or demo case supplies Postgres reference SQL; multiset compare.
2. **Rules only** — Matching YAML rules run on the candidate DataFrame (no reference).
3. **Both** — e.g. quarter-end revenue case (reference sum + rules).

**Proof gap** — No reference and no triggered rules → cannot certify; UI prompts Contracts or reference SQL.

---

## Demo cases (Workbench)

Preloaded via `GET /cases` (Cases **1–3**):

| Case | Focus |
|------|--------|
| **1** | Inactive customer audit — `(+)` join must keep **170** rows |
| **2** | Surcharge by status — NULL/`''` → **4** status buckets |
| **3** | Quarter-end revenue — full June 30; revenue within **$0.01** of reference |

Sandbox database: **`queryshift_oracle.duckdb`** (retail `customers`, `orders`, `order_items`).

---

## Project layout

```text
starter-pack/
├── api.py                 # FastAPI routes + SSE streaming
├── queryshift_oracle.duckdb
├── schemas/
│   ├── legacy_schema.sql
│   ├── target_schema.sql
│   ├── schema_mapping.yaml
│   └── proof_rules.yaml   # Proof contracts (UI + engine)
├── src/
│   ├── agent.py           # LangGraph modernization graph
│   ├── risk_analyzer.py   # Oracle scan + transpile preview
│   ├── llm_client.py      # Translate + multi-variant strategies
│   ├── invariants.py      # YAML proof rules evaluation
│   ├── diagnosis.py       # Failure classification + retry hints
│   ├── parity_report.py   # Markdown parity export
│   ├── preflight.py
│   └── prompts.py
├── frontend/              # Vite + React (Landing, Contracts, Workbench)
├── tests/
├── scripts/
└── examples/retail-oracle-to-postgresql/
```

---

## Setup

**Requirements:** Python 3.11+, Node 18+ (frontend), OpenAI API key for translation.

```bash
cd starter-pack
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env        # add OPENAI_API_KEY; never commit .env
```

**Backend:**

```bash
uvicorn api:app --reload --port 8000
```

**Frontend** (proxies `/api` → backend):

```bash
cd frontend && npm install && npm run dev
```

Open the URL Vite prints (typically `http://localhost:5173`).

**Tests:**

```bash
python -m pytest tests/ -q
```

**Optional — model smoke test:**

```bash
python scripts/smoke_test_openai.py
```

---

## API (summary)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health`, `/cases` | Status and demo cases |
| GET/PUT/DELETE | `/invariants`, `/invariants/{id}` | Proof rules ↔ YAML |
| POST | `/modernize` | Start run (SSE) |
| POST | `/modernize/{run_id}/approve` | Resume after approval modal |
| POST | `/modernize/{run_id}/steer`, `/modernize/retry` | Human hint / retry |
| POST | `/modernize/validate` | Measure only (no LLM) |
| POST | `/modernize/report` | Parity report Markdown |

---

## Safety baseline

- Read-only SQL execution in DuckDB for proof runs.
- Bounded auto-retries; explicit human review on exhaustion or proof gap.
- Synthetic retail data only in the bundled sandbox.
- Do not commit `.env` or credentials.

---

## Hackathon artifacts

- **`SUBMISSION_TEMPLATE.md`** — final submission checklist  
- **`USE_CASE_PROPOSAL.md`** — use case contract (retail Oracle → PostgreSQL)  
- **`challenge_requirements.json`** — event minimums  

The retail example under `examples/` illustrates harness patterns; **Parity** is the integrated product implementation in this repo.
