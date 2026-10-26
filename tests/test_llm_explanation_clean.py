from src.llm_client import _clean_explanation, _parse_response


def test_clean_explanation_strips_sql_block():
    raw = """---SQL---
SELECT 1 FROM dual
---END---
---EXPLANATION---
Used LEFT JOIN to preserve outer join semantics.
---END---"""
    assert "SELECT" not in _clean_explanation(raw)
    parsed = _parse_response(raw)
    assert "LEFT JOIN" in parsed.explanation
    assert parsed.candidate_sql.strip().startswith("SELECT")


def test_clean_explanation_rejects_sql_only_fallback():
    assert _clean_explanation("SELECT * FROM customers") == ""
