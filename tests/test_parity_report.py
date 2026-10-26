from src.parity_report import build_dossier_summary, build_parity_report_markdown


def test_dossier_summary_proof_gap_no_drift_wording():
    s = build_dossier_summary(
        classification="PROOF_GAP",
        proof_gap=True,
        awaiting_candidate_selection=False,
        attempts=1,
        tot_missing=0,
        tot_extra=0,
    )
    assert "proof contract" in s.lower()
    assert "missing" not in s.lower() or "drift" not in s.lower()


def test_dossier_summary_row_drift():
    s = build_dossier_summary(
        classification="SEMANTIC_DISCREPANCY",
        proof_gap=False,
        awaiting_candidate_selection=False,
        attempts=3,
        tot_missing=13,
        tot_extra=0,
    )
    assert "13" in s
    assert "missing" in s.lower()


def test_parity_report_markdown_includes_sections():
    md = build_parity_report_markdown(
        {
            "run_id": "test-run",
            "case_title": "Case 1",
            "oracle_sql": "SELECT 1 FROM dual",
            "target_sql": "SELECT 1",
            "passed": False,
            "proof_gap": True,
            "outcome": "HUMAN_REVIEW",
            "validation": {"actual_rows": 5, "passed": False, "proof_gap": True},
            "dossier": {
                "classification": "PROOF_GAP",
                "summary": "No proof contract.",
                "proof_gap": True,
            },
        }
    )
    assert "# Parity" in md
    assert "Executive summary" in md
    assert "Proof gap" in md or "proof gap" in md.lower()
    assert "Limitations" in md
