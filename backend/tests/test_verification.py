"""M6 verification: controller switching mid-run, topology changes, analytical vs numerical agreement over many
configurations, extreme (but valid) inputs and invalid API input. No classroom answers here: every expectation is
derived from the model's own definitions (β, final value theorem, the state equations)."""
import itertools

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from app.main import app
from app.scenarios import PRESET_A, PRESET_B, PRESET_C
from app.schemas import Area, LoadStep, Scenario, TieLine, Unit
from app.solvers import service
from app.solvers.model import build, input_at
from app.solvers.simulate import run

client = TestClient(app)


def unit(i, area="a1", **kw):
    d = dict(id=f"g{i}", name=f"U{i}", area_id=area, rating_mva=150 + 50 * i, p_max_mw=150 + 50 * i, p0_mw=80,
             R_pu_own=0.04 + 0.004 * i, H_s=3.5 + 0.5 * i, Tg_s=0.2 + 0.03 * i, Tt_s=0.3 + 0.08 * i)
    d.update(kw)
    return Unit(**d)


def two_area(n1, n2, agc=False, conv="lecture_pu_speed", steps=((("a1", 60),), ())):
    units = [unit(i, "a1") for i in range(n1)] + [unit(n1 + i, "a2") for i in range(n2)]
    areas = [Area(id="a1", name="Area 1", D_pu=0.8, load0_mw=600, agc_enabled=agc, Ki=0.3 if agc else 0.0),
             Area(id="a2", name="Area 2", D_pu=1.0, load0_mw=600, agc_enabled=agc, Ki=0.3 if agc else 0.0)]
    ev = [LoadStep(t_s=0, area_id=a, dP_mw=p) for grp in steps for a, p in grp]
    return Scenario(id="v", title="v", module="advanced", source="test", base_mva=1000, areas=areas, units=units,
                    tie_lines=[TieLine(from_area="a1", to_area="a2", Ps_pu=2.0, convention=conv)], events=ev)


def reference(m, t0, t1, x0, t_eval):
    """Independent integration of the same state equations (RK45, tight tolerances)."""
    sol = solve_ivp(lambda t, x: m.A @ x + m.B @ input_at(m, t), (t0, t1), x0, t_eval=t_eval,
                    rtol=1e-10, atol=1e-12, max_step=0.01)
    return sol.y.T


# --- controller switching mid-run (what the lab does when a switch is flipped at the playhead) -------------------

@pytest.mark.parametrize("change", ["lfc_off", "avr_off", "droop", "agc_gain"])
def test_switch_mid_run_continues_from_the_backend_state(change):
    base = PRESET_A if change != "agc_gain" else PRESET_A.model_copy(update={
        "module": "advanced", "areas": [PRESET_A.areas[0].model_copy(update={"agc_enabled": True, "Ki": 7.0})]})
    first = run(base, 0, 5, 0.02)
    u0 = base.units[0]
    upd = {"lfc_off": {"units": [u0.model_copy(update={"primary_control": False})]},
           "avr_off": {"units": [u0.model_copy(update={"avr": u0.avr.model_copy(update={"enabled": False})})]},
           "droop": {"units": [u0.model_copy(update={"R_pu_own": 0.1})]},
           "agc_gain": {"areas": [base.areas[0].model_copy(update={"Ki": 3.0})]}}[change]
    after = base.model_copy(update=upd)
    m2 = build(after)
    assert len(m2.state_names) == len(build(base).state_names)  # live edits keep the state layout
    x5 = first["X"][-1]
    second = run(after, 5, 10, 0.02, x0=x5)
    # state continuity at the switch: the new run starts exactly where the old one stopped
    assert np.array_equal(second["X"][0], x5)
    # and it then follows the switched model's own equations
    ref = reference(m2, 5, 15, x5, second["t"])
    assert np.max(np.abs(ref - second["X"])) < 1e-7


def test_lfc_off_mid_run_moves_to_the_damping_only_steady_state():
    # a small step (0.04 pu) so the damping-only deviation stays inside the validity bound
    small = PRESET_A.model_copy(update={"events": [LoadStep(t_s=0, area_id="a1", dP_mw=0.04 * PRESET_A.base_mva)]})
    first = run(small, 0, 5, 0.02)
    off = small.model_copy(update={"units": [small.units[0].model_copy(update={"primary_control": False})]})
    second = run(off, 5, 120, 0.02, x0=first["X"][-1])
    m = build(off)
    w = second["X"][-1, m.ix["a1.w"]]
    assert w == pytest.approx(-0.04 / 0.8, rel=1e-4)  # Δω_ss = −ΔP_L / L once the 1/R term is removed


def test_api_continuation_with_a_switched_scenario():
    sc = client.get("/api/scenarios/A").json()
    r = client.post("/api/simulate", json={"scenario": sc, "duration_s": 4, "dt_s": 0.02}).json()
    sc2 = {**sc, "units": [{**sc["units"][0], "primary_control": False}]}
    r2 = client.post("/api/simulate", json={"scenario": sc2, "t0_s": 4, "duration_s": 4, "dt_s": 0.02,
                                            "x0": r["states"][-1]}).json()
    f1 = next(s["values"] for s in r["series"] if s["name"] == "f_hz.a1")
    f2 = next(s["values"] for s in r2["series"] if s["name"] == "f_hz.a1")
    assert f2[0] == pytest.approx(f1[-1], abs=1e-12)  # no jump in the plotted frequency


# --- topology changes ------------------------------------------------------------------------------------------

def test_structural_changes_change_the_state_size_as_defined():
    n = lambda sc: len(build(sc).state_names)
    base = PRESET_B
    plus = base.model_copy(update={"units": [*base.units, base.units[1].model_copy(update={"id": "g3", "name": "U3"})]})
    assert n(plus) == n(base) + 2 + 4  # P_v, P_m and four AVR states per unit
    agc = base.model_copy(update={"module": "advanced", "areas": [base.areas[0].model_copy(update={"agc_enabled": True, "Ki": 0.3})]})
    assert n(agc) == n(base) + 1  # integral state z per area
    c_agc = PRESET_C.model_copy(update={"areas": [a.model_copy(update={"agc_enabled": True, "Ki": 0.3}) for a in PRESET_C.areas]})
    assert n(c_agc) == n(PRESET_C) + 2
    with pytest.raises(ValueError):  # the old state cannot be carried into a different layout
        run(plus, 5, 1, 0.02, x0=run(base, 0, 5, 0.02)["X"][-1])


@pytest.mark.parametrize("n1,n2", [(1, 1), (1, 5), (3, 3), (5, 1), (2, 4)])
def test_two_area_with_up_to_six_units(n1, n2):
    sc = two_area(n1, n2)
    m = build(sc)
    assert sum(1 for s in m.state_names if s.endswith(".Pv")) == n1 + n2
    r = service.analyze(sc)
    assert r.stability == "stable"
    beta = [a.D_pu + sum(1 / (u.R_pu_own * 1000 / u.rating_mva) for u in sc.units if u.area_id == a.id) for a in sc.areas]
    w = -0.06 / sum(beta)
    ss = r.steady_state
    assert [a.w_pu for a in ss.areas] == pytest.approx([w, w], rel=1e-9)
    # area 2 exports the response it supplies: ΔP12 = −β2·w·S_B (MW, flow 1 → 2 positive)
    assert ss.p12_mw == pytest.approx(beta[1] * w * 1000, rel=1e-9)
    assert ss.balance_residual_mw == pytest.approx(0, abs=1e-8)


# --- analytical vs numerical over many configurations ------------------------------------------------------------

CONFIGS = [("1A", k) for k in range(1, 7)] + [("2A", k) for k in [(1, 1), (2, 2), (3, 3)]] + [("2A-AGC", (2, 1))]


@pytest.mark.parametrize("kind,k", CONFIGS)
def test_final_value_theorem_matches_the_simulated_end(kind, k):
    if kind == "1A":
        sc = Scenario(id="v", title="v", module="fundamentals", source="test", base_mva=1000,
                      areas=[Area(id="a1", name="A", D_pu=0.9, load0_mw=600)], units=[unit(i) for i in range(k)],
                      events=[LoadStep(t_s=0, area_id="a1", dP_mw=40)])
    else:
        sc = two_area(*k, agc=kind.endswith("AGC"), steps=((("a1", 40), ("a2", -15)),))
    a = service.analyze(sc)
    assert a.stability == "stable"
    sim = service.simulate(sc, 0, 400, 0.05, include_states=False)
    s = {x.name: x.values for x in sim.series}
    for area in a.steady_state.areas:
        assert s[f"df_hz.{area.area_id}"][-1] == pytest.approx(area.df_hz, abs=1e-6)
    for u in a.steady_state.units:
        assert s[f"dPm_mw.{u.unit_id}"][-1] == pytest.approx(u.dP_mw, abs=1e-4)
    # reported poles are the eigenvalues of the LFC block
    eig = np.linalg.eigvals(build(sc).A_lfc)
    rep = np.array([complex(re, im) for re, im in a.poles])
    assert len(rep) == len(eig)
    assert np.allclose(np.sort_complex(rep), np.sort_complex(eig), atol=1e-8)


def test_superposition_of_two_load_steps():
    one = PRESET_B.model_copy(update={"events": [LoadStep(t_s=0, area_id="a1", dP_mw=50)]})
    two = PRESET_B.model_copy(update={"events": [LoadStep(t_s=2.5, area_id="a1", dP_mw=-20)]})
    both = PRESET_B.model_copy(update={"events": [*one.events, *two.events]})
    X = lambda sc: run(sc, 0, 15, 0.02)["X"]
    assert np.allclose(X(one) + X(two), X(both), atol=1e-12)


# --- extreme but valid inputs -----------------------------------------------------------------------------------

@pytest.mark.parametrize("over", [
    {"H_s": 30.0}, {"H_s": 0.1}, {"Tg_s": 10.0}, {"Tt_s": 20.0}, {"R_pu_own": 1.0}, {"Tg_s": 0.001, "Tt_s": 0.001},
    {"rating_mva": 2000.0, "p_max_mw": 2000.0},
])
def test_extreme_valid_parameters_give_finite_classified_results(over):
    sc = PRESET_A.model_copy(update={"units": [PRESET_A.units[0].model_copy(update=over)]})
    a = service.analyze(sc)
    assert a.stability in {"stable", "marginal", "unstable", "indeterminate"}
    assert np.all(np.isfinite(np.array(a.poles)))
    sim = service.simulate(sc, 0, 30, 0.02, include_states=False)
    for s in sim.series:
        assert np.all(np.isfinite(s.values))


def test_three_stability_classes_through_the_api():
    sc = client.get("/api/scenarios/A").json()
    classes = {}
    for label, R, D in [("stable", 0.05, 0.8), ("unstable", 0.01, 0.8)]:
        body = {**sc, "units": [{**sc["units"][0], "R_pu_own": R}], "areas": [{**sc["areas"][0], "D_pu": D}]}
        classes[label] = client.post("/api/analyze", json=body).json()["stability"]
    off = {**sc, "units": [{**sc["units"][0], "primary_control": False}], "areas": [{**sc["areas"][0], "D_pu": 0}]}
    classes["marginal"] = client.post("/api/analyze", json=off).json()["stability"]
    assert classes == {"stable": "stable", "unstable": "unstable", "marginal": "marginal"}


# --- invalid input is rejected, never silently fixed --------------------------------------------------------------

@pytest.mark.parametrize("path,value", [
    (("units", 0, "R_pu_own"), 0), (("units", 0, "H_s"), -1), (("units", 0, "Tg_s"), 0), (("base_mva",), 0),
    (("areas", 0, "D_pu"), -0.1), (("units", 0, "p0_mw"), 5000), (("units", 0, "area_id"), "nowhere"),
])
def test_invalid_scenarios_return_422(path, value):
    sc = client.get("/api/scenarios/A").json()
    node = sc
    for p in path[:-1]:
        node = node[p]
    node[path[-1]] = value
    assert client.post("/api/analyze", json=sc).status_code == 422


def test_invalid_simulation_requests_return_422():
    sc = client.get("/api/scenarios/A").json()
    for extra in [{"duration_s": 601}, {"dt_s": 0.0001}, {"duration_s": 0}, {"t0_s": -1}]:
        assert client.post("/api/simulate", json={"scenario": sc, **extra}).status_code == 422
    seven = {**sc, "units": [{**sc["units"][0], "id": f"g{i}"} for i in range(7)]}
    assert client.post("/api/analyze", json=seven).status_code == 422
