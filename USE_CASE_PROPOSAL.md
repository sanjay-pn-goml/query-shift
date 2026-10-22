# QueryShift use-case contract

## Team

- Team name: Team 2
- Members and roles (for this project scope): Tanu Kumari - Backend & AI Engineer, Sanjay P N - Backend & Data Engineer, Diwakar R M - AI Engineer, Sivakarthick B - AI Engineer
- Repository: https://github.com/sanjay-pn-goml/query-shift.git

## Business problem

- Domain: Enterprise E-Commerce
- Intended user: Data Engineers, DBAs, and Migration Engineers moving legacy database queries to modern platforms
- Current modernization pain: Migrating analytical queries from Oracle (11g/19c) to PostgreSQL 16 is prone to silent data drift. Oracle has subtle dialect behaviors—such as old-style outer joins `(+)`, empty strings `''` evaluating as `NULL`, and implicit date-to-timestamp arithmetic. Standard transpilers and raw LLMs produce valid PostgreSQL SQL that executes with zero errors, but silently returns wrong numbers: dropping inactive accounts or corrupting aggregated metrics.
- Business impact: Automates query verification by comparing row-level outputs and checking mathematical invariants in a local sandbox, catching silent data bugs before queries hit staging or production.

## Technical scope

- Source platform and dialect: Oracle 11g/19c (legacy `(+)` join syntax, `NVL`/`NVL2`, `DECODE`, date math)
- Target platform and dialect: PostgreSQL 16 (explicit ANSI `LEFT JOIN`, `COALESCE`, `CASE`, explicit `INTERVAL`)
- Input format: Legacy Oracle SQL, source and target DDL schemas (`.sql`), declarative column/type mapping (`.yaml`), and query invariants
- Output format: Target PostgreSQL SQL, static risk tags, execution comparison report (multiset diff + invariants), and status (`PASS`, `CORRECTED`, `HUMAN_REVIEW`)
- Execution environment: Isolated local DuckDB instance in PostgreSQL dialect mode, read-only AST guard, 5s timeout, 10,000-row cap
- Model provider and model: OpenAI `gpt-4o-mini` / `gpt-4o`

## Schemas and data

- Source schema:
  - `CUSTOMERS`: Customer master (`CUSTOMER_ID NUMBER PRIMARY KEY`, `EMAIL_ADDRESS VARCHAR2(255)`, `FULL_NAME VARCHAR2(255)`)
  - `ORDERS`: Order ledger (`ORDER_ID NUMBER PRIMARY KEY`, `ORDER_TMS TIMESTAMP`, `CUSTOMER_ID NUMBER`, `STORE_ID NUMBER`, `ORDER_STATUS VARCHAR2(20)`)
  - `ORDER_ITEMS`: Line items (`ORDER_ID NUMBER`, `LINE_ITEM_ID NUMBER`, `PRODUCT_ID NUMBER`, `UNIT_PRICE NUMBER(10,2)`, `QUANTITY NUMBER`, `SURCHARGE_AMT NUMBER(8,2)`)
- Target schema:
  - `customers`: (`customer_id BIGINT PRIMARY KEY`, `email_address VARCHAR(255)`, `full_name VARCHAR(255)`)
  - `orders`: (`order_id BIGINT PRIMARY KEY`, `ordered_at TIMESTAMP`, `customer_id BIGINT REFERENCES customers`, `store_id BIGINT`, `order_status VARCHAR(20)`)
  - `order_items`: (`order_id BIGINT REFERENCES orders`, `line_item_id BIGINT`, `product_id BIGINT`, `unit_price NUMERIC(10,2)`, `quantity INTEGER`, `surcharge_amount NUMERIC(8,2)`)
- Schema-mapping approach: Declarative YAML mapping (`schemas/schema_mapping.yaml`) handling table renames, snake_case normalization, and type conversions (`NUMBER` to `BIGINT`/`NUMERIC`, Oracle `TIMESTAMP` to ISO `TIMESTAMP`)
- Data source: Oracle's official open-source benchmark dataset (`oracle-samples/db-sample-schemas/customer_orders`), curated to 2,467 rows (170 customers, 763 orders, 1,534 order items), including 10 zero-order test accounts, empty-string statuses, and quarter-end boundary dates
- Confirmation that data is synthetic, public, or approved: Confirmed. 100% public open-source data under Oracle UPL license plus synthetic edge-case rows. No production customer data or PII.

## Query cases

| Case | Business purpose | Difficulty | Main semantic risks | Expected behavior or invariant |
|---|---|---|---|---|
| 1 | **Inactive Customer Audit**: List all customers and count orders placed after the Q2 cutoff (2021-06-01). | Hard | **Join Semantics & Silent Failure**: Oracle `c.CUSTOMER_ID = o.CUSTOMER_ID(+)` with filter `o.ORDER_TMS(+) >= ...`. A naive translation moves the filter to `WHERE`, silently dropping 13 customers who placed 0 orders after the cutoff (170 expected rows vs 157 actual rows). | Must retain all 170 customers. Invariant: `Count(result) >= 170` and exact multiset row match. |
| 2 | **Monthly Surcharge Aggregation**: Group order items by status and sum surcharges, defaulting empty statuses to `'STANDARD'`. | Medium | **NULL & Aggregation Semantics**: Oracle treats empty string `''` as `NULL`, so `NVL(ORDER_STATUS, 'STANDARD')` replaces it. In Postgres, `COALESCE(order_status, 'STANDARD')` misses `''` because empty strings are not NULL, creating a separate blank group. | Must use `COALESCE(NULLIF(order_status, ''), 'STANDARD')`. Invariant: Exactly 4 status groups (`CANCELLED`, `COMPLETE`, `REFUNDED`, `STANDARD`). |
| 3 | **Quarter-End Revenue Report**: Aggregate quarterly revenue by store up to the Q2 boundary (2021-06-30). | Medium | **Date/Time Semantics**: Oracle `TRUNC(ORDER_TMS, 'Q')` vs Postgres `date_trunc('quarter', ...)`. Cutoff `o.ORDER_TMS <= TO_DATE('2021-06-30')` truncates at midnight `00:00:00`, silently omitting orders placed throughout June 30 ($66.68 revenue drift). | Must include all orders placed on June 30. Invariant: Total revenue matches reference sum within $10^{-6}$ precision. |

## Required risk coverage

- Date or time semantics: Case 3 (Quarterly date truncation, midnight timestamp truncation vs explicit day intervals)
- NULL, type, or aggregation semantics: Case 2 (Oracle empty-string as NULL vs Postgres empty string, `NVL` vs `COALESCE(NULLIF(...))`)
- Join semantics: Case 1 (Preserving outer joins; preventing accidental inner-join conversion when predicates target the joined table)
- Silent executable failure: Case 1 (The query executes with 0 syntax errors, but returns 157 rows instead of 170 because 13 dormant accounts are silently omitted by a misplaced `WHERE` clause)

## Validation plan

- Authoritative baseline: Deterministic reference outputs generated by running the source queries on the curated Oracle test double (`queryshift_oracle.duckdb`, 2,467 rows)
- Result-comparison method: Multiset row equivalence (order-agnostic, duplicate-preserving multiset count), case-insensitive column matching, and numeric rounding tolerance ($10^{-6}$) via `src/validator.py`
- Invariants:
  1. Revenue conservation: Sum of revenue matches reference total
  2. Account conservation: Row count >= 170 (all 13 zero-order customers retained)
  3. Categorical sanity: No blank string or unexpected NULL status groups
- Adversarial test rows:
  - 10 customers (IDs 161–170) with 0 placed orders
  - Order #6 with empty string `''` status code
  - Order #11 on quarter boundary (`2021-06-30 23:59:59.000`)
  - Fractional surcharge calculation (`price * qty * 0.025` with `1.00` floor)
- Failure and escalation behavior: If validation fails, extract the failing row diff, identify error type (syntax error, row count delta, invariant failure), and feed back into the repair loop. If unresolved after 3 attempts, output a human-review dossier.

## Agentic workflow

- Model-assisted decisions:
  1. Static risk identification (`(+)`, `NVL`, date math patterns in query)
  2. Target SQL synthesis (`gpt-4o-mini` / `gpt-4o`)
  3. Mismatch diagnosis (explaining why candidate returned 157 rows instead of 170 using diff evidence)
- Deterministic tools:
  1. Read-only SQL safety guard (`src/database.py`)
  2. Sandboxed DuckDB execution engine (5s timeout, isolated memory)
  3. Deterministic multiset comparator (`src/validator.py`)
- Maximum correction attempts: 3 bounded attempts
- Human-review trigger:
  - Mismatch persists after 3 repair attempts
  - Ambiguous business intent (e.g. missing timezone specifications)
  - Missing column in target schema mapping

## Scope boundaries

- Included: Single-query SELECT transformations, Oracle-to-PostgreSQL translations, deterministic multiset validation, automated self-correction, and audit reports
- Explicitly excluded: Stored procedures/PL-SQL packages (`CREATE PROCEDURE`), recursive triggers, live DDL migrations, and live database connections
- Known platform limitations: DuckDB acts as the local execution double for PostgreSQL ANSI dialect; proprietary Oracle C-extensions are mapped to standard SQL equivalents

## Friday checkpoint

A working pipeline that takes Case 1 (the Inactive Customer query with the `(+)` outer join risk), translates it to PostgreSQL, runs deterministic validation against our DuckDB database, demonstrates detection of the silent failure (157 rows vs 170 rows), automatically heals the query, and verifies row-count parity.

## Organizer decision

- Status: Pending
- Organizer:
- Date:
- Required changes:
