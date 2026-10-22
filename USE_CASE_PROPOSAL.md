# QueryShift use-case contract

## Team

- Team name: Team 2 
- Members and roles (for this project scope) : Tanu Kumari - Backend & AI Engineer, Sanjay P N - Backend & Data Engineer, Diwakar R M - AI engineer, Sivakarthick B - AI engineer
- Repository: https://github.com/sanjay-pn-goml/query-shift.git

## Business problem

- Domain: Enterprise E-Commerce 
- Intended user: Enterprise Data Migration Engineers Data Engineers, Database Administrators (DBAs), and Systems Modernization Architects
- Current modernization pain: Enterprises are actively migrating mission-critical billing and order pipelines from legacy Oracle (11g/19c) databases to cloud-native PostgreSQL 16. Legacy Oracle SQL relies on procedural assumptions and deprecated syntax (such as legacy outer-join operators `(+)`, empty string `''` evaluating identically to `NULL`, and implicit date arithmetic). Traditional syntax transpilers and raw LLMs generate SQL that compiles and executes with exit code 0, but silently drops accounts with zero recent orders or miscalculates aggregated surcharges, triggering severe financial reconciliation and audit failures.
- Business impact: Replaces weeks of error-prone manual dual-run testing with automated mathematical and multiset proof, eliminates migration risk, and guarantees zero silent data drift across dialect transitions.

## Technical scope

- Source platform and dialect: Oracle Database 11g/19c (PL/SQL SQL dialect: legacy `(+)` outer-join syntax, `NVL`/`NVL2`, `DECODE`, Oracle date/timestamp math)
- Target platform and dialect: PostgreSQL 16 (ANSI SQL:2023: explicit `LEFT JOIN`, `COALESCE`, `CASE`, ISO-8601 timestamps, explicit `INTERVAL`)
- Input format: Legacy Oracle SQL query text, Source and Target DDL schemas (`.sql`), Declarative Column/Type mapping (`.yaml`), and business invariant declarations
- Output format: Target PostgreSQL SQL, dialect risk audit report, deterministic execution comparison report (multiset diff + invariant checks), and auditable escalation verdict (`PASS`, `CORRECTED`, `HUMAN_REVIEW`)
- Execution environment: Local isolated DuckDB execution engine configured with PostgreSQL dialect compatibility, read-only AST enforcement, 5.0-second timeout, and 10,000-row execution limits
- Model provider and model: Openai, gpt-4o-mini/gpt-4o

## Schemas and data

- Source schema:
  - `CUSTOMERS`: Legacy customer master (`CUSTOMER_ID NUMBER PRIMARY KEY`, `EMAIL_ADDRESS VARCHAR2(255)`, `FULL_NAME VARCHAR2(255)`)
  - `ORDERS`: Core transaction ledger (`ORDER_ID NUMBER PRIMARY KEY`, `ORDER_TMS TIMESTAMP`, `CUSTOMER_ID NUMBER`, `STORE_ID NUMBER`, `ORDER_STATUS VARCHAR2(20)`)
  - `ORDER_ITEMS`: Line item billing (`ORDER_ID NUMBER`, `LINE_ITEM_ID NUMBER`, `PRODUCT_ID NUMBER`, `UNIT_PRICE NUMBER(10,2)`, `QUANTITY NUMBER`, `SURCHARGE_AMT NUMBER(8,2)`)
- Target schema:
  - `customers`: Modern customer table (`customer_id BIGINT PRIMARY KEY`, `email_address VARCHAR(255)`, `full_name VARCHAR(255)`)
  - `orders`: Modern transaction ledger (`order_id BIGINT PRIMARY KEY`, `ordered_at TIMESTAMP`, `customer_id BIGINT REFERENCES customers`, `store_id BIGINT`, `order_status VARCHAR(20)`)
  - `order_items`: Line item billing (`order_id BIGINT REFERENCES orders`, `line_item_id BIGINT`, `product_id BIGINT`, `unit_price NUMERIC(10,2)`, `quantity INTEGER`, `surcharge_amount NUMERIC(8,2)`)
- Schema-mapping approach: Explicit declarative YAML mapping (`schemas/schema_mapping.yaml`) specifying table transformations, column snake_case normalization, and precision type casting (`NUMBER` -> `BIGINT`/`NUMERIC`, `VARCHAR2` -> `VARCHAR`, Oracle `TIMESTAMP` -> ISO `TIMESTAMP`)
- Data source: Curated representative benchmark dataset derived from Oracle Corporation's official open-source repository (`oracle-samples/db-sample-schemas/customer_orders`), scaled to 2,467 total rows (170 customers, 763 orders, 1,534 order items), augmented with 10 curated adversarial zero-order accounts, empty string status codes, and quarter-end boundary timestamps
- Confirmation that data is synthetic, public, or approved: Confirmed. 100% public open-source benchmark data (licensed under Oracle Universal Permissive License) plus synthetic adversarial edge-case rows. Zero proprietary, confidential, or production customer PII.

## Query cases

| Case | Business purpose | Difficulty | Main semantic risks | Expected behavior or invariant |
|---|---|---|---|---|
| 1 | **Inactive & Dormant Customer Audit**: Identify all customers and count orders placed after the Q2 cutoff date (2021-06-01). | Hard | **Join Semantics & Silent Failure**: Oracle `c.CUSTOMER_ID = o.CUSTOMER_ID(+)` with date filter `o.ORDER_TMS(+) >= ...`. Naive LLM moves date filter into `WHERE`, silently dropping 13 dormant customers with zero orders (170 expected rows vs 157 actual rows). | Must preserve all 170 customers. Invariant: `Count(result) >= 170` and multiset row parity. |
| 2 | **Monthly Surcharge Accrual & Status Fallback Audit**: Group order items by status and aggregate surcharges, defaulting unspecified statuses to `'STANDARD'`. | Medium | **NULL & Aggregation Semantics**: Oracle empty string `''` being treated as `NULL` (`NVL(ORDER_STATUS, 'STANDARD')`). In Postgres, `COALESCE(order_status, 'STANDARD')` fails because `''` is not NULL, grouping empty string orders into a separate blank group. | Empty strings must be mapped using `COALESCE(NULLIF(order_status, ''), 'STANDARD')`. Invariant: Exactly 4 status groups (`CANCELLED`, `COMPLETE`, `REFUNDED`, `STANDARD`). |
| 3 | **Quarter-End Revenue & Order Valuation Schedule**: Aggregate quarterly revenue grouped by store up to the Q2 fiscal boundary (2021-06-30). | Medium | **Date/Time Semantics**: Oracle `TRUNC(ORDER_TMS, 'Q')` vs Postgres `date_trunc('quarter', ...)`; date cutoff `o.ORDER_TMS <= TO_DATE('2021-06-30')` truncates at `00:00:00` and silently drops orders placed on June 30th ($66.68 revenue loss). | Boundary orders placed on June 30 must not be omitted. Invariant: Sum of revenue matches reference baseline within $10^{-6}$ precision. |

## Required risk coverage

- Date or time semantics: Case 3 (Quarterly date truncation, timestamp boundary cutoffs, and implicit time-component truncation vs explicit `INTERVAL`/date limits)
- NULL, type, or aggregation semantics: Case 2 (Oracle empty-string == `NULL` divergence, `NVL` vs `COALESCE(NULLIF(...))` translation, numeric aggregate rounding)
- Join semantics: Case 1 (Outer join preservation; preventing accidental inner join degradation when predicates target the right-hand table)
- Silent executable failure: Case 1 (The query executes with 0 syntax errors, but returns 157 rows instead of 170 because 13 dormant accounts with no orders are silently omitted by a misplaced `WHERE` clause)

## Validation plan

- Authoritative baseline: Deterministic reference outputs computed from the source queries executed against our curated Oracle test double (`queryshift_oracle.duckdb`) containing 2,467 rows
- Result-comparison method: Multiset row equivalence (order-agnostic, duplicate-preserving count hash), column-name case-insensitive normalization, and floating-point numeric tolerance ($10^{-6}$) via `src/validator.py`
- Invariants:
  1. Ledger & Revenue conservation: Sum of revenue == Reference Total
  2. Dormancy conservation: Output count >= 170 (must retain all 13 customers with 0 orders)
  3. No unintended NULL or blank string propagation in non-nullable categorical metrics
- Adversarial test rows:
  - 10 customers (IDs 161–170) with exact zero placed orders
  - Order #6 with empty string `''` status code
  - Order #11 on quarter boundary timestamp (`2021-06-30 23:59:59.000`)
  - Precision surcharge decimals (`0.025` rate with `1.00` minimums)
- Failure and escalation behavior: If validation fails, capture the exact failing row diff, classify error type (Syntax, Row Count Mismatch, Invariant Breach), and route to self-healing agent loop. If unresolved after 3 bounded retries, generate a Human Review Audit 

## Agentic workflow

- Model-assisted decisions:
  1. Semantic Risk Extraction (identifying `(+)`, `NVL`, date math in query AST)
  2. Dialect Mapping & Target SQL Synthesis (`gpt-4o-mini`)
  3. Mismatch Diagnosis (analyzing why target returned 157 rows instead of 170 based on validator diffs)
- Deterministic tools:
  1. SQL AST Parser / Pattern Guards (`sqlglot` / regex read-only enforcers)
  2. Sandboxed DuckDB Execution Engine (read-only, bounded resources, 5s timeout)
  3. Deterministic Multiset & Invariant Comparator (`src/validator.py`)
- Maximum correction attempts: Exactly 3 bounded attempts
- Human-review trigger:
  - Persistent invariant violation after 3 attempts
  - Ambiguous legacy business intent (e.g. unspecified timezone offset)
  - Schema mapping conflict (missing mandatory target column)

## Scope boundaries

- Included: Single-query DML/SELECT transformations, Oracle-to-PostgreSQL dialect translations, deterministic multiset validation, automated self-correction, and audit trail generation
- Explicitly excluded: Stored procedures/PL-SQL packages (`CREATE PROCEDURE`), recursive triggers, DDL migration/table creation on live databases, and network-connected live databases
- Known platform limitations: DuckDB serves as our execution sandbox and test double for PostgreSQL ANSI dialect; certain proprietary Oracle-only internal C-extensions are substituted with deterministic SQL standard equivalents

## Friday checkpoint

A pipeline that takes Case 1 (the Inactive Customer query with the `(+)` outer join risk), translates it to PostgreSQL, runs deterministic validation against our DuckDB database, demonstrates detection of the silent failure, automatically heals the query, and verifies row-count parity.

## Organizer decision

- Status: Pending
- Organizer:
- Date:
- Required changes:
