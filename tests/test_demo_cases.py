from src.demo_cases import CASES, load_demo_cases


def test_demo_cases_load_from_yaml() -> None:
    cases = load_demo_cases()
    assert "case1" in cases
    assert "case2" in cases
    assert "case3" in cases
    assert cases["case1"]["oracle_sql"]
    assert cases["case1"]["reference_sql"]
    assert cases["case4"].get("require_steward_review") is True


def test_module_level_cases_populated() -> None:
    assert len(CASES) >= 4