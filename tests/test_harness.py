from __future__ import annotations

import pandas as pd
import pytest

from src.database import UnsafeQueryError, create_database, execute_candidate
from src.validator import compare_results


@pytest.fixture
def database_files(tmp_path):
    schema = tmp_path / "schema.sql"
    seed = tmp_path / "seed.sql"
    schema.write_text(
        "CREATE TABLE items (item_id INTEGER, amount DECIMAL(10, 2));",
        encoding="utf-8",
    )
    seed.write_text(
        "INSERT INTO items VALUES (1, 10.00), (2, NULL);",
        encoding="utf-8",
    )
    return schema, seed


def test_configurable_database(database_files) -> None:
    schema, seed = database_files
    connection = create_database(schema, seed)
    try:
        assert connection.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 2
    finally:
        connection.close()


def test_executor_blocks_writes(database_files) -> None:
    schema, seed = database_files
    connection = create_database(schema, seed)
    try:
        with pytest.raises(UnsafeQueryError):
            execute_candidate(connection, "DROP TABLE items")
    finally:
        connection.close()


def test_validator_preserves_duplicate_counts() -> None:
    expected = pd.DataFrame({"value": [1, 1, 2]})
    actual = pd.DataFrame({"value": [1, 2, 2]})
    report = compare_results(expected, actual)
    assert not report.passed
    assert report.missing_rows == [(1.0,)]
    assert report.additional_rows == [(2.0,)]
