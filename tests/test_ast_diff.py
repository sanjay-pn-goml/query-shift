"""
Unit tests for the AST Semantic Diff Analyzer.
"""

from src.ast_diff import compute_semantic_ast_diff


def test_case1_outer_join_ast_diff():
    oracle_sql = """
    SELECT c.customer_id, count(o.order_id)
    FROM customers c, orders o
    WHERE c.customer_id = o.customer_id(+)
      AND o.order_date(+) > DATE '2023-01-01'
    GROUP BY c.customer_id
    """
    pg_sql = """
    SELECT c.customer_id, count(o.order_id)
    FROM customers c
    LEFT JOIN orders o ON c.customer_id = o.customer_id AND o.order_date > DATE '2023-01-01'
    GROUP BY c.customer_id
    """
    res = compute_semantic_ast_diff(oracle_sql, pg_sql)
    assert res["available"] is True
    assert res["summary"]["total_changes"] > 0
    categories = [t["category"] for t in res["transformations"]]
    assert "outer_join_preservation" in categories
    assert any("join" in t["title"].lower() or "outer" in t["title"].lower() for t in res["transformations"])
    assert res["source_tree"] is not None
    assert res["target_tree"] is not None


def test_case2_nvl_coalesce_ast_diff():
    oracle_sql = "SELECT customer_id, NVL(surcharge, 0) as fee FROM orders"
    pg_sql = "SELECT customer_id, COALESCE(surcharge, 0) as fee FROM orders"
    res = compute_semantic_ast_diff(oracle_sql, pg_sql)
    assert res["available"] is True
    assert res["summary"]["updates"] >= 1
    categories = [t["category"] for t in res["transformations"]]
    assert "null_handling" in categories


def test_case3_trunc_date_trunc_ast_diff():
    oracle_sql = "SELECT TRUNC(order_date) as day, count(*) FROM orders GROUP BY TRUNC(order_date)"
    pg_sql = "SELECT DATE_TRUNC('day', order_date) as day, count(*) FROM orders GROUP BY DATE_TRUNC('day', order_date)"
    res = compute_semantic_ast_diff(oracle_sql, pg_sql)
    assert res["available"] is True
    categories = [t["category"] for t in res["transformations"]]
    assert "date_truncation" in categories


def test_identical_queries_ast_diff():
    sql = "SELECT id, name FROM users WHERE active = true"
    res = compute_semantic_ast_diff(sql, sql, source_dialect="postgres", target_dialect="postgres")
    assert res["available"] is True
    assert len(res["transformations"]) >= 1
    assert res["transformations"][0]["type"] == "ISOMORPHIC"


def test_malformed_query_ast_diff():
    res = compute_semantic_ast_diff("SELECT FROM WHERE ???", "SELECT 1")
    assert res["available"] is False
    assert res["error"] is not None


def test_ast_diff_api_endpoint():
    from fastapi.testclient import TestClient
    from api import app

    client = TestClient(app)
    response = client.post(
        "/modernize/ast-diff",
        json={
            "source_sql": "SELECT c.customer_id, count(o.order_id) FROM customers c, orders o WHERE c.customer_id = o.customer_id(+) GROUP BY c.customer_id",
            "target_sql": "SELECT c.customer_id, count(o.order_id) FROM customers c LEFT JOIN orders o ON c.customer_id = o.customer_id GROUP BY c.customer_id",
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["available"] is True
    assert data["summary"]["total_changes"] > 0
    assert len(data["transformations"]) > 0

