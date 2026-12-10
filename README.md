# QueryShift

> An agentic SQL modernization engine that migrates legacy Oracle SQL to PostgreSQL 16 and proves mathematical correctness through isolated execution—not LLM confidence scores.

![Python 3.11+](https://img.shields.io/badge/python-3.11+-blue.svg)
![LangGraph](https://img.shields.io/badge/orchestration-LangGraph-orange.svg)
![DuckDB](https://img.shields.io/badge/sandbox-DuckDB_1.0-yellow.svg)
![SQLGlot](https://img.shields.io/badge/compiler-SQLGlot-purple.svg)
![React Vite](https://img.shields.io/badge/frontend-React_18_+_Vite-61dafb.svg)

---

This repository is **wired to demonstrate an idea** for a hackathon proof-of-concept: *translate legacy Oracle SQL, let a human approve before execution, and prove parity in a sandbox instead of trusting model confidence.*

It is **not** a production-ready migration platform. The **LangGraph** workflow (`plan` → `preflight` → `act` → steward approve → `measure` → `diagnose` → pass / retry / human review) is real enough to run the demo cases end-to-end, but **production-level practices are not fully implemented**. Treat the graph nodes as **orchestration sketches** that show how scan, translate, proof, and HITL could fit together not as hardened services.

| In scope for this POC | Not wired to prod standards (yet) |
| --------------------- | --------------------------------- |
| One shared graph + DuckDB proof loop for demo cases | Durable checkpoints (`MemorySaver` only; no clustered persistence) |
| Deterministic multiset + YAML proof rules | Per-tenant sandboxes, query timeouts, cost/rate limits |
| Steward approve + human review interrupts | AuthZ on `run_id`, audit logging, PII-safe prompt retention |
| Demo fixtures in `schemas/demo_cases.yaml` | Arbitrary customer SQL at scale without reference/rules |
| Optional `PARITY_ALLOW_LLM_FALLBACK=demo` for air-gap demos | Offline fallback disabled by default; not a substitute for the LLM in prod |

---

## Why We Built This

If you have ever worked on migrating a database from Oracle to PostgreSQL, you know that syntax errors aren't the hard part. The Postgres parser will immediately tell you if you wrote invalid syntax.

The real headache is **silent semantic drift**—queries that compile cleanly, exit with code 0, and silently corrupt your data:

1. **Outer Join Predicate Displacement**: In legacy Oracle, people wrote `WHERE c.id = o.id(+) AND o.created_date(+) >= '2021-01-01'`. If you naively convert this to ANSI SQL and leave the date filter in the `WHERE` clause, Postgres silently turns your `LEFT JOIN` into an `INNER JOIN`. You just lost every customer who had zero orders, and neither the database nor your unit tests threw an error.
2. **Empty String vs NULL**: In Oracle, `''` is literally `NULL`. In PostgreSQL, `''` is a valid string with length 0. A bare `COALESCE(status, 'STANDARD')` in Postgres will leave `''` untouched, creating a phantom status bucket in your analytics.
3. **Date Boundary Truncations**: Filtering `<= TO_DATE('2021-06-30')` in Oracle truncates at `00:00:00`. Any transaction that happened on the afternoon of June 30 is dropped, leaving a financial discrepancy at quarter close.

Most migration tools today fall into one of three buckets:

- **Transpilers (AWS SCT, SnowConvert)**: They convert syntax reasonably well, but they don't understand relational semantics. When `(+)` or `NVL` behave differently across engines, they fail quietly.
- **Data Differs (Datafold, Monte Carlo)**: They are great at pointing out that table A and table B don't match, but they don't rewrite or repair the broken SQL queries for you.
- **LLM Converters**: They can write plausible SQL, but having an LLM grade its own output and say *"I am 98% confident this query is equivalent"* is meaningless.

We built QueryShift on a simple principle: **A confidence score from the model that wrote the code is not proof. The only real proof is running the query in a sandbox and comparing the actual row-by-row multiset output.**

---

## How It Works

QueryShift is built as an autonomous loop using **LangGraph**, backed by an isolated **DuckDB** sandbox loaded with synthetic retail transaction data (2,467 records across customers, orders, and line items).

```mermaid
flowchart TD
    A[Legacy Oracle SQL + Intent] --> B[Plan: Static Risk Scan via SQLGlot]
    B --> C{Preflight Check}
    C -->|Ambiguity Detected| D[Preflight Prompt: Clarify Business Intent]
    C -->|Clear Intent| E[Act: LLM Translation]
    D --> E
    E --> F[Steward Approval Gate: Inspect Proposed Candidate]
    F --> G[Measure: Execute in DuckDB Sandbox]
    G --> H{Multiset Comparison}
    H -->|0 Drift - Parity Proven| I[Pass: Certified PostgreSQL 16 Query]
    H -->|Row Drift Detected & Retries < 3| J[Diagnose: Extract AST Mismatches + Missing Rows]
    J --> E
    H -->|Exhausted Retries or Policy Ambiguity| K[Human Review Dossier: Steward Decision Cards]
    K -->|Apply Selected Policy| E
```

### The Modernization Cycle

1. **Plan**: We run the Oracle SQL through `sqlglot` and custom dialect rules to spot known hazards (`(+)` outer joins, `TRUNC`, `NVL`, `TO_DATE`).
2. **Act**: The model synthesizes candidate PostgreSQL queries using target schema context and dialect mapping rules.
3. **Approve**: A human checkpoint lets you inspect or tweak the candidate SQL before anything touches a database engine.
4. **Measure**: We run both the source baseline and the target candidate against DuckDB in a read-only transaction and compare the result sets as multisets (order-independent, counting exact row frequencies and cell values).
5. **Diagnose & Self-Heal**: If rows are missing or duplicated, we don't just tell the model *"try again"*. We compute an AST diff using `sqlglot.diff`, extract sample dropped rows, and pass the exact structural failure into the retry prompt.
6. **Human-in-the-Loop Escalation**: If the query fails after 3 automated attempts, or if the drift is caused by a genuine business policy choice, the agent pauses and presents actionable **Steward Decision Cards** with pre-formulated fixes.

---

## What Makes QueryShift Different

### 1. AST Semantic Diffing, Not Line Diffs

Traditional `git diff` is noisy for SQL. Change an indentation, add a newline, or reorder column aliases, and you get walls of red and green.

We built an **AST Diff Studio** powered by `sqlglot.diff`. It parses both queries into abstract syntax trees and tells you the exact structural transformation:

- `MOVE`: A filter was relocated from `WHERE` to `LEFT JOIN ... ON`.
- `UPDATE`: `NVL()` was swapped for `COALESCE(NULLIF())`.
- `INSERT` / `REMOVE`: Redundant clauses or alias changes.

### 2. Proof Contracts (When Reference SQL Doesn't Exist)

In the real world, you don't always have a trusted PostgreSQL reference query sitting around to diff against. 

In the **Contracts** tab (`/contracts`), you can define declarative invariant rules in YAML:

- **Uniqueness Invariants**: Ensure child joins haven't duplicated primary keys.
- **Non-Null Invariants**: Verify aggregated financial figures never evaluate to `NULL`.
- **Row Count Bounds**: Catch Cartesian explosions or unintended record filtering.

If a query has neither a reference SQL nor matching contracts, QueryShift stops and flags a `PROOF_GAP`—it refuses to give a false green checkmark.

### 3. Human Steward Review

When an automated loop gets stuck or encounters an intentional policy question (e.g. should inactive customers count as 0 or be excluded?), it shouldn't guess. 

QueryShift surfaces a **Human Review Dossier** showing:

- Exact row delta (`-13 missing / +0 extra`).
- Suspect clause in the candidate SQL.
- Two or three concrete resolution paths. Clicking a resolution passes human guidance back to the agent, which applies the fix and re-verifies the output.

---

## Benchmark Cases Included

We included four preloaded queries in the workbench that demonstrate real-world edge cases:

| Case | What It Tests | The Subtle Trap | How QueryShift Handles It |
| :--- | :--- | :--- | :--- |
| **Case 1: Inactive Customer Audit** | Join Semantics | Oracle `(+)` with a date filter in `WHERE` drops 13 dormant accounts (157 vs 170 rows). | **Self-Heals**: Catches 13 missing rows on Attempt 1, diagnoses the join displacement, moves the filter into the `ON` clause, and passes on Attempt 2. |
| **Case 2: Monthly Surcharges** | NULL Semantics | In Oracle, `''` is `NULL`. A naive `COALESCE` in Postgres treats `''` as a distinct value. | **Self-Heals**: Detects an unexpected 5th status category, rewrites using `COALESCE(NULLIF(col, ''), 'STANDARD')`, and hits 4/4 groups. |
| **Case 3: Quarter-End Revenue** | Date Boundaries | `<= TO_DATE('2021-06-30')` truncates at midnight, missing the last afternoon of Q2 ($66.68 revenue drift). | **Self-Heals**: Invariant contract catches the dollar discrepancy, updates the upper bound to `< DATE '2021-07-01'`, and verifies the total. |
| **Case 4: Churn Risk Retention** | Policy Escalation | Ambiguous outer join behavior where business policy needs human sign-off. | **Human Review**: Stops at the Steward Decision Gate. You pick "Preserve Outer Semantics in JOIN ON", and the agent applies your decision to achieve full parity (`PASS_STEWARD_ASSISTED`). |

---

## Platform Walkthrough

### Pages

- `/workbench`: The main workspace. Select a preloaded case or paste custom SQL. Watch the LangGraph execution pipeline live via Server-Sent Events (SSE), inspect multiset row diffs, review generated AST transformations, and view execution output tables.
- `/ast-diff`: Standalone visual AST diff studio. Compare queries across Oracle, PostgreSQL, DuckDB, Snowflake, and BigQuery.
- `/contracts`: View and edit the YAML invariant rules that govern query verification.
- `/`: The landing page introducing the problem space and architecture.

---

## Project Structure

```text
starter-pack/
├── api.py                    # FastAPI server + SSE streaming endpoints
├── queryshift_oracle.duckdb  # Read-only DuckDB test sandbox (2,467 retail records)
├── schemas/
│   ├── legacy_schema.sql     # Oracle 19c schema (customers, orders, order_items)
│   ├── target_schema.sql     # PostgreSQL 16 schema
│   ├── schema_mapping.yaml   # Dialect column & table mapping rules
│   ├── demo_cases.yaml       # Demo Oracle SQL + reference Postgres (Workbench cases 1–4)
│   └── proof_rules.yaml      # Declarative invariant proof rules
├── src/
│   ├── agent.py              # LangGraph StateGraph (Plan -> Act -> Measure -> Diagnose -> Heal)
│   ├── demo_cases.py         # Loads demo_cases.yaml for GET /api/cases
│   ├── ast_diff.py           # AST tree differencing via SQLGlot
│   ├── database.py           # DuckDB runner with AST safety checks (blocks write ops)
│   ├── diagnosis.py          # Deterministic failure classifier & steward suggestion generator
│   ├── invariants.py         # Invariant rules evaluator
│   ├── llm_client.py         # LLM translation (optional PARITY_ALLOW_LLM_FALLBACK=demo)
│   ├── prompts.py            # Prompt templates (used only by act_node / llm_client)
│   ├── parity_report.py      # Exportable Markdown audit report generator
│   ├── preflight.py          # Ambiguity scanner
│   ├── risk_analyzer.py      # Static dialect hazard detection
│   └── validator.py          # Multiset row/cell comparator
├── frontend/                 # React 18 + Vite UI
│   ├── src/pages/            # Workbench, AST Diff Studio, Contracts, Landing
│   └── src/components/       # AST Diff Inspector, Human Review Dossier, CodeMirror editors
└── tests/                    # 39 passing Pytest unit and integration tests
```

---

## For teams

| Question | Start here |
|----------|------------|
| How is the agent wired? | `src/agent.py` — `create_modernization_graph()`, node functions, `interrupt_after` |
| What does the LLM see? | `src/prompts.py` (`PROMPT_VERSION`, fingerprint logged per call) + `src/llm_client.py` (only **Act**) |
| How is pass/fail decided? | `measure_node` → `validator.py` multiset + `invariants.py` / `schemas/proof_rules.yaml` |
| Why did retry attempt 2 fire? | `src/diagnosis.py` → `retry_guidance` in the next user prompt |
| Demo SQL fixtures | `schemas/demo_cases.yaml` (UI loads via `GET /api/cases`) |
| Change proof contracts | `/contracts` or edit `schemas/proof_rules.yaml` |

**LangGraph flow (all cases):** `plan` → `preflight` → `act` → **steward approve** (pause) → `measure` → `diagnose` → pass, retry (`act`), or human review (pause). Case 4 sets `require_steward_review: true` in YAML so a passing measure still routes to steward policy review until you submit guidance.

**Environment:**

- `OPENAI_API_KEY` — required for real translation (recommended for exploration).
- `PARITY_ALLOW_LLM_FALLBACK=demo` — optional canned SQL when OpenAI is unavailable

---

## Getting Started

### Prerequisites

- Python 3.11+
- Node.js 18+ and npm
- OpenAI API key recommended (`OPENAI_API_KEY` in `.env`). For offline demos only, set `PARITY_ALLOW_LLM_FALLBACK=demo` in `.env`.

### 1. Set Up the Backend

```bash
cd starter-pack

# Create virtual environment
python3 -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate

# Install Python packages
pip install -r requirements.txt

# (Optional) Add your OpenAI key
cp .env.example .env
# Open .env and set OPENAI_API_KEY="sk-..."

# Run the API server
uvicorn api:app --reload --port 8000
```

The API will start at `http://localhost:8000` (interactive API documentation is available at `http://localhost:8000/docs`).

### 2. Set Up the Frontend

```bash
cd starter-pack/frontend

# Install dependencies
npm install

# Start the dev server
npm run dev
```

Open `http://localhost:5173` in your browser.

### 3. Run the Test Suite

```bash
cd starter-pack
PYTHONPATH=. .venv/bin/pytest tests/ -q
```

All 39 tests should pass in under one second:

```
.......................................                                  [100%]
39 passed in 0.72s
```

---

## Safety & Isolation

- **DuckDB Sandbox**: All validation queries run inside an embedded DuckDB instance using read-only connections.
- **AST Safety Checks**: The execution engine parses all incoming SQL statements with `sqlglot` and actively blocks destructive keywords (`DROP`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, `TRUNCATE`) or multi-statement injections.
- **Checkpointing**: Every LangGraph run state is persisted with `MemorySaver`, allowing runs to pause at approval gates and resume reliably without losing context.
