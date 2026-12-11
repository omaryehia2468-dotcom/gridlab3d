"""Challenges are judged by the solver: a preset fails, a solver-verified solution passes, and guards block shortcuts."""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _preset(pid):
    return client.get(f"/api/scenarios/{pid}").json()


def _check(cid, sc):
    r = client.post("/api/challenge/check", json={"challenge_id": cid, "scenario": sc})
    assert r.status_code == 200, r.text
    return r.json()


def test_list():
    ids = [c["id"] for c in client.get("/api/challenges").json()]
    assert ids == ["nadir", "kcrit", "share", "avr"]


def test_presets_do_not_pass():
    for cid, pid in (("nadir", "A"), ("kcrit", "A"), ("share", "B"), ("avr", "S-AVR")):
        assert not _check(cid, _preset(pid))["passed"], cid


def test_nadir_solution_and_guard():
    sc = _preset("A")
    sc["units"][0].update(R_pu_own=0.025, H_s=10)
    assert _check("nadir", sc)["passed"]
    sc["events"] = []  # removing the disturbance is not a solution
    assert not _check("nadir", sc)["passed"]


def test_kcrit_band_from_solver():
    sc = _preset("A")
    kc = client.post("/api/analyze", json=sc).json()["root_locus"]["crossings"][0]["K"]
    sc["units"][0]["R_pu_own"] = 1 / (0.97 * kc)
    assert _check("kcrit", sc)["passed"]
    sc["units"][0]["R_pu_own"] = 1 / (1.01 * kc)  # unstable side
    assert not _check("kcrit", sc)["passed"]


def test_share_equal_with_droops_only():
    sc = _preset("B")
    sc["units"][0]["R_pu_own"] = 0.06
    sc["units"][1]["R_pu_own"] = 0.05  # R1/600 = R2/500 on the common base
    assert _check("share", sc)["passed"]
    sc["units"][1]["H_s"] = 6
    assert not _check("share", sc)["passed"]


def test_avr_error_needs_faster_amplifier():
    sc = _preset("S-AVR")
    sc["units"][0]["avr"].update(Ka=25)
    r = _check("avr", sc)
    assert not r["passed"]  # error is small but the loop is unstable
    sc["units"][0]["avr"].update(Ka=25, Ta=0.05)
    assert _check("avr", sc)["passed"]


def test_unstable_avr_reports_no_vt_steady_state():
    sc = _preset("S-AVR")
    sc["units"][0]["avr"].update(Ka=40)
    body = client.post("/api/analyze", json=sc).json()
    assert body["avr_stability"]["g1"] == "unstable" and "g1" not in body["steady_state"]["avr_vt_pu"]
