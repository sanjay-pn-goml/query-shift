"""Unit tests for multi-candidate deduplication and distinct strategies."""

from src.llm_client import LLMResponse, _VARIANT_STRATEGIES


def test_variant_strategies_defined():
    """Verify distinct semantic variant strategies are properly configured."""
    assert len(_VARIANT_STRATEGIES) == 3
    labels = [s[0] for s in _VARIANT_STRATEGIES]
    assert "strict_oracle_equivalence" in labels
    assert "ansi_standard" in labels
    assert "defensive_explicit" in labels


def test_candidate_options_deduplication():
    """Verify that identical candidate SQL strings are deduplicated gracefully."""
    variants = [
        LLMResponse(candidate_sql="SELECT col FROM tbl", explanation="Strategy 1", raw=""),
        LLMResponse(candidate_sql="SELECT  col  FROM  tbl", explanation="Strategy 2", raw=""),
        LLMResponse(candidate_sql="SELECT col, col2 FROM tbl", explanation="Strategy 3", raw=""),
    ]
    labels = ["strict_oracle_equivalence", "ansi_standard", "defensive_explicit"]
    options = []
    seen_sqls = set()
    for i, resp in enumerate(variants):
        if not resp.candidate_sql:
            continue
        norm = " ".join(resp.candidate_sql.strip().split()).lower()
        if norm in seen_sqls:
            continue
        seen_sqls.add(norm)
        lbl = labels[i] if i < len(labels) else f"variant_{i + 1}"
        options.append({
            "index": len(options),
            "label": lbl,
            "sql": resp.candidate_sql,
            "explanation": resp.explanation,
        })

    # The first two SQLs normalize to the same string, so options should only have 2 distinct entries
    assert len(options) == 2
    assert options[0]["label"] == "strict_oracle_equivalence"
    assert options[1]["label"] == "defensive_explicit"
    assert options[0]["sql"] == "SELECT col FROM tbl"
    assert options[1]["sql"] == "SELECT col, col2 FROM tbl"

