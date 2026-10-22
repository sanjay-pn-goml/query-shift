# QueryShift participant starter pack

> **Choose the use case. Modernize the query. Preserve the meaning. Prove the
> result.**

QueryShift is now a generic challenge. Your team selects an approved enterprise
domain and source-to-target SQL modernization scenario. Every team follows the
same technical minimums and proof standard.

## What you must build

A bounded agentic workflow that:

1. accepts legacy SQL, schemas, mappings, and target dialect;
2. identifies migration risks;
3. produces target SQL;
4. validates behavior deterministically;
5. diagnoses a mismatch;
6. corrects within a bounded retry policy or requests human review;
7. explains the outcome and remaining risk.

You must implement at least three non-trivial query cases and cover:

- a date or time-semantic risk;
- a NULL, type, or aggregation risk;
- a join-semantic risk;
- one silent failure that executes but returns the wrong result.

## Pack structure

```text
starter-pack/
├── challenge_requirements.json
├── USE_CASE_PROPOSAL_TEMPLATE.md
├── SUBMISSION_TEMPLATE.md
├── examples/
│   └── retail-oracle-to-postgresql/  # Optional harness demonstration
├── src/
│   ├── agent.py                      # Suggested implementation boundary
│   ├── database.py                   # Configurable local DB + SQL guard
│   └── validator.py                  # Deterministic result comparison
├── scripts/
│   ├── setup_db.py
│   ├── validate.py
│   └── smoke_test_openai.py
└── tests/test_harness.py
```

The retail example is not the event solution and has no special scoring
advantage. It only demonstrates how to configure and call the generic harness.

## Setup

Python 3.11 or newer is recommended.

```bash
cd starter-pack
python -m venv .venv
```

Activate the environment:

```bash
# macOS/Linux
source .venv/bin/activate

# Windows PowerShell
.venv\Scripts\Activate.ps1
```

Install and test:

```bash
python -m pip install -r requirements.txt
python -m pytest -q
```

Expected result:

```text
3 passed
```

## Model API check

Copy the environment template and add credentials through the approved secure
process:

```bash
cp .env.example .env
python scripts/smoke_test_openai.py
```

Never commit `.env`, print a key, or place credentials in source code.

## Try the optional validation example

Create a local DuckDB database:

```bash
python scripts/setup_db.py \
  examples/retail-oracle-to-postgresql/target_schema.sql \
  --seed examples/retail-oracle-to-postgresql/seed_target.sql \
  --database queryshift.duckdb \
  --replace
```

Validate the example translation:

```bash
python scripts/validate.py \
  examples/retail-oracle-to-postgresql/translated_example.sql \
  examples/retail-oracle-to-postgresql/expected_result.csv \
  --schema examples/retail-oracle-to-postgresql/target_schema.sql \
  --seed examples/retail-oracle-to-postgresql/seed_target.sql
```

The validator:

- checks column names case-insensitively;
- compares rows as an unordered multiset;
- preserves duplicate-row counts;
- treats NULL only as NULL;
- normalizes dates;
- rounds numeric values to six decimal places;
- reports missing and additional examples.

DuckDB is optional. Teams may use another repeatable execution environment and
reuse only the comparison library.

## First event deliverable

Complete `USE_CASE_PROPOSAL_TEMPLATE.md` and submit it by Friday at 11:00 AM.
The approved contract becomes your team's judging baseline.

Good scope:

- one business domain;
- one source-to-target pairing;
- three strong query cases;
- clear acceptance evidence;
- a working flow by Friday;
- extension points that can be explained honestly.

Bad scope:

- “supports every database” without proof;
- a syntax-only find-and-replace tool;
- a toy query with no migration risk;
- a production-data dependency;
- a platform requiring judges to obtain unavailable paid access.

## Suggested repository layout

```text
your-team/
├── README.md
├── use-case-contract.md
├── src/
├── schemas/
├── cases/
│   ├── case-01/
│   ├── case-02/
│   └── case-03/
├── tests/
├── evidence/
└── SUBMISSION.md
```

For every case, retain the legacy query, generated target query, expected
behavior, validation report, and important agent decisions.

## Safety baseline

- execute generated SQL as read-only;
- use time, row, and retry limits;
- block DDL, DML, extension loading, and external access unless explicitly
  required and safely isolated;
- fail explicitly on unsupported inputs;
- use synthetic, public, or approved data only;
- redact prompts and traces before sharing them.

## Final submission

Use `SUBMISSION_TEMPLATE.md`. Provide exact setup commands, validation evidence,
known limitations, and a final commit or tag.
