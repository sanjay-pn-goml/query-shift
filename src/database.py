"""Configurable local database setup and constrained query execution."""

from __future__ import annotations

import re
from pathlib import Path

import duckdb
import pandas as pd

_FORBIDDEN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|MERGE|COPY|ATTACH|"
    r"DETACH|INSTALL|LOAD|CALL|PRAGMA|GRANT|REVOKE)\b",
    re.IGNORECASE,
)


class UnsafeQueryError(ValueError):
    """Raised when candidate SQL is not a single read-only query."""


def _read_required(path: str | Path, description: str) -> str:
    resolved = Path(path)
    if not resolved.is_file():
        raise FileNotFoundError(f"{description} not found: {resolved}")
    return resolved.read_text(encoding="utf-8")


def create_database(
    schema_path: str | Path,
    seed_path: str | Path | None = None,
    database_path: str | Path = ":memory:",
) -> duckdb.DuckDBPyConnection:
    """Create a database from team-supplied target schema and optional seed SQL."""
    connection = duckdb.connect(str(database_path))
    try:
        connection.execute(_read_required(schema_path, "Schema file"))
        if seed_path is not None:
            connection.execute(_read_required(seed_path, "Seed file"))
    except Exception:
        connection.close()
        raise
    return connection


def assert_read_only(sql: str) -> None:
    """Apply the starter safety policy before candidate SQL is executed."""
    without_comments = re.sub(r"/\*.*?\*/|--[^\n]*", "", sql, flags=re.DOTALL)
    statements = [part.strip() for part in without_comments.split(";") if part.strip()]
    if len(statements) != 1:
        raise UnsafeQueryError("Submit exactly one SQL statement.")
    if not re.match(r"^(SELECT|WITH|EXPLAIN)\b", statements[0], re.IGNORECASE):
        raise UnsafeQueryError("Only SELECT, WITH, or EXPLAIN statements are allowed.")
    if _FORBIDDEN.search(statements[0]):
        raise UnsafeQueryError("DDL, DML, extension loading, and external access are blocked.")


def execute_candidate(
    connection: duckdb.DuckDBPyConnection,
    sql: str,
    max_rows: int = 10_000,
) -> pd.DataFrame:
    """Execute target SQL and enforce a result-row limit."""
    assert_read_only(sql)
    result = connection.execute(sql).fetch_df()
    if len(result) > max_rows:
        raise ValueError(f"Result contains {len(result)} rows; limit is {max_rows}.")
    return result
