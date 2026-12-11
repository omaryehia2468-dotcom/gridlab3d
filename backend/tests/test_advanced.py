"""M5 gate: Advanced presets through the API, the two tie-line conventions, and AGC gains (AMB-12 proposal)."""
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _an(sc):
    r = client.post("/api/analyze", json=sc)
    assert r.status_code == 200, r.text
    return r.json()


def _with(sc, conv=None, ki=None):
    sc = dict(sc)
    if conv:
        sc["tie_lines"] = [{**sc["tie_lines"][0], "convention": conv}]
    if ki is not None:
        sc["areas"] = [{**a, "agc_enabled": True, "Ki": ki} for a in sc["areas"]]
    return sc


@pytest.mark.parametrize("conv", ["lecture_pu_speed", "physical_per_rad"])
def test_example_C_targets_through_api(conv):
    ss = _an(_with(client.get("/api/scenarios/C").json(), conv))["steady_state"]
    assert [a["beta_pu"] for a in ss["areas"]] == pytest.approx([20.6, 16.9])
    assert all(a["f_hz"] == pytest.approx(59.7) for a in ss["areas"])
    assert [u["dP_mw"] for u in ss["units"]] == pytest.approx([100.0, 80.0])
    assert [a["load_relief_mw"] for a in ss["areas"]] == pytest.approx([3.0, 4.5])
    assert ss["p12_mw"] == pytest.approx(-84.5)


def test_convention_changes_transients_only():
    c = client.get("/api/scenarios/C").json()
    lec, phys = _an(_with(c, "lecture_pu_speed")), _an(_with(c, "physical_per_rad"))
    fast = max(abs(p[1]) for p in phys["poles"])
    assert fast == pytest.approx(13.04, abs=0.01)  # 2.08 Hz, nearly undamped (proposal §3)
    assert max(abs(p[1]) for p in lec["poles"]) < 2.0
    assert lec["metrics"]["a1.settling_time_s"] < 20 < phys["metrics"]["a1.settling_time_s"]
    assert any("Tie-line transient scaling is unverified" in w for w in lec["warnings"])  # AMB-12


@pytest.mark.parametrize("conv", ["lecture_pu_speed", "physical_per_rad"])
def test_two_area_agc_gain_range(conv):
    c = client.get("/api/scenarios/C").json()
    for ki in (0.1, 0.3, 0.5):
        assert _an(_with(c, conv, ki))["stability"] == "stable"
    assert _an(_with(c, conv, 1.0))["stability"] == "unstable"


def test_C_AGC_preset_returns_to_schedule():
    sc = client.get("/api/scenarios/C-AGC").json()
    assert sc["source"].startswith("supplemental")
    body = _an(sc)
    ss = body["steady_state"]
    assert body["stability"] == "stable"
    assert all(abs(a["df_hz"]) < 1e-9 and abs(a["ace_pu"]) < 1e-9 for a in ss["areas"])
    assert ss["p12_mw"] == pytest.approx(0, abs=1e-9)
    assert [u["dP_mw"] for u in ss["units"]] == pytest.approx([187.5, 0.0], abs=1e-9)


def test_A_AGC_preset_restores_frequency():
    body = _an(client.get("/api/scenarios/A-AGC").json())
    assert body["stability"] == "stable"
    assert body["steady_state"]["areas"][0]["df_hz"] == pytest.approx(0, abs=1e-12)
    assert body["steady_state"]["units"][0]["dP_mw"] == pytest.approx(50)
    assert body["metrics"]["a1.settling_time_s"] < 15


def test_simulation_has_tie_line_and_ace_series():
    sc = client.get("/api/scenarios/C-AGC").json()
    r = client.post("/api/simulate", json={"scenario": sc, "duration_s": 2, "dt_s": 0.1}).json()
    names = {s["name"] for s in r["series"]}
    assert {"p12_mw", "ace_pu.a1", "ace_pu.a2", "f_hz.a1", "f_hz.a2"} <= names
