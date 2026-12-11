from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    r = client.get("/api/health").json()
    assert r["status"] == "ok" and r["advanced_enabled"] is True  # unlocked in M5


def test_all_presets_visible_when_unlocked():
    ids = [s["id"] for s in client.get("/api/scenarios").json()]
    assert ids == ["A", "B", "B-D1.5", "S-LOWR", "S-AVR", "S-4U", "S-TRIP", "C", "C-AGC", "A-AGC"]


def test_analyze_endpoint_returns_steps_and_poles():
    sc = client.get("/api/scenarios/A").json()
    r = client.post("/api/analyze", json=sc)
    assert r.status_code == 200
    body = r.json()
    assert body["stability"] == "stable" and len(body["poles"]) == 3
    assert body["root_locus"]["crossings"][0]["K"] > 73
    assert any(s["group"] == "Dynamics" for s in body["steps"])


def test_simulate_endpoint_continuation_and_validation():
    sc = client.get("/api/scenarios/B").json()
    r = client.post("/api/simulate", json={"scenario": sc, "duration_s": 5, "dt_s": 0.05}).json()
    assert len(r["t_s"]) == 101 and len(r["states"]) == 101
    x = r["states"][-1]
    r2 = client.post("/api/simulate", json={"scenario": sc, "t0_s": 5, "duration_s": 5, "dt_s": 0.05, "x0": x}).json()
    assert r2["t_s"][0] == 5 and r2["states"][0] == x
    bad = client.post("/api/simulate", json={"scenario": sc, "x0": [0, 1]})
    assert bad.status_code == 422


def test_advanced_can_be_locked_again(monkeypatch):
    import app.main as main
    from app.scenarios import PRESET_C
    monkeypatch.setattr(main, "ADVANCED_ENABLED", False)
    assert client.post("/api/analyze", json=PRESET_C.model_dump(mode="json")).status_code == 403
    assert client.get("/api/scenarios/C").status_code == 404
    assert [s["id"] for s in client.get("/api/scenarios").json()][-1] == "S-TRIP"


def test_supplemental_presets_are_labelled_and_behave():
    for sid, expect in (("S-LOWR", "unstable"), ("S-AVR", "stable"), ("S-4U", "stable"), ("S-TRIP", "stable")):
        sc = client.get(f"/api/scenarios/{sid}").json()
        assert sc["source"].startswith("supplemental")
        body = client.post("/api/analyze", json=sc).json()
        assert body["stability"] == expect, sid
    sc = client.get("/api/scenarios/S-AVR").json()
    body = client.post("/api/analyze", json=sc).json()
    assert body["avr_stability"] == {"g1": "stable"}
