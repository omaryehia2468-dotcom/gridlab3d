"""Solver correctness beyond the class targets: integration, events, continuation, special cases, limits."""
import numpy as np
import pytest
from scipy.integrate import solve_ivp

from app.scenarios import PRESET_A, PRESET_B, PRESET_C
from app.schemas import Area, AvrParams, LoadStep, RefStep, Scenario, Unit, VoltageDisturbance, VrefStep
from app.solvers import analysis as an
from app.solvers import service
from app.solvers.model import build, input_at
from app.solvers.simulate import outputs, run


def unit(i, area="a1", **kw):
    d = dict(id=f"g{i}", name=f"U{i}", area_id=area, rating_mva=200 + 50 * i, p_max_mw=200 + 50 * i, p0_mw=100,
             R_pu_own=0.04 + 0.005 * i, H_s=4 + 0.5 * i, Tg_s=0.2 + 0.05 * i, Tt_s=0.4 + 0.1 * i)
    d.update(kw)
    return Unit(**d)


def scen(units, areas=None, events=None, module="fundamentals", **kw):
    return Scenario(id="t", title="t", module=module, source="test", base_mva=1000,
                    areas=areas or [Area(id="a1", name="A", D_pu=1.0, load0_mw=500)], units=units,
                    events=events if events is not None else [LoadStep(t_s=0, area_id="a1", dP_mw=50)], **kw)


def test_exact_discretization_matches_solve_ivp():
    sc = PRESET_B.model_copy(update={"events": [LoadStep(t_s=0, area_id="a1", dP_mw=90),
                                                 RefStep(t_s=3.33, unit_id="g2", dP_mw=20)]})
    sim = run(sc, 0, 10, 0.05)
    m = sim["model"]

    def f(t, x):
        return m.A @ x + m.B @ input_at(m, t)

    ref = solve_ivp(f, (0, 10), np.zeros(len(m.state_names)), t_eval=sim["t"], rtol=1e-10, atol=1e-12,
                    max_step=0.01)
    assert np.max(np.abs(ref.y.T - sim["X"])) < 1e-7


def test_final_value_equals_analytic_steady_state():
    r = service.analyze(PRESET_A)
    f = next(s.values for s in service.simulate(PRESET_A, 0, 60, 0.05).series if s.name == "df_hz.a1")
    assert f[-1] == pytest.approx(r.steady_state.areas[0].df_hz, abs=1e-6)


def test_continuation_from_backend_state_is_seamless():
    full = run(PRESET_B, 0, 20, 0.02)
    first = run(PRESET_B, 0, 10, 0.02)
    second = run(PRESET_B, 10, 10, 0.02, x0=first["X"][-1])
    assert np.allclose(second["X"], full["X"][500:], atol=1e-12)


def test_event_inside_a_step_is_split_exactly():
    sc = PRESET_A.model_copy(update={"events": [LoadStep(t_s=1.013, area_id="a1", dP_mw=50)]})
    coarse = run(sc, 0, 5, 0.1)["X"]
    fine = run(sc, 0, 5, 0.001)["X"][::100]
    assert np.allclose(coarse, fine, atol=1e-12)


@pytest.mark.parametrize("n", range(1, 7))
def test_dimensions_one_to_six_units(n):
    sc = scen([unit(i) for i in range(n)])
    m = build(sc)
    assert m.n_lfc == 1 + 2 * n
    assert m.A.shape == (1 + 2 * n + 4 * n,) * 2
    r = service.analyze(sc)
    assert r.stability == "stable"
    beta = 1.0 + sum(1 / (u.R_pu_own * 1000 / u.rating_mva) for u in sc.units)
    assert r.steady_state.areas[0].w_pu == pytest.approx(-0.05 / beta, rel=1e-9)
    assert r.steady_state.balance_residual_mw == pytest.approx(0, abs=1e-8)
    assert len(r.poles) == 1 + 2 * n


def test_power_balance_holds_along_the_trajectory_at_equilibrium():
    sim = run(PRESET_B, 0, 80, 0.05)
    out = {s["name"]: np.array(s["values"]) for s in outputs(sim)}
    gen = out["dPm_mw.g1"] + out["dPm_mw.g2"]
    assert gen[-1] == pytest.approx(90, abs=1e-4)


def test_lfc_off_removes_feedback_term_not_R_zero():
    sc = PRESET_A.model_copy(update={"units": [PRESET_A.units[0].model_copy(update={"primary_control": False})]})
    m = build(sc)
    assert m.A[m.ix["g1.Pv"], m.ix["a1.w"]] == 0
    r = service.analyze(sc)
    # with feedback off, only damping L arrests the frequency: Δω_ss = −ΔP_L / L
    assert r.steady_state.areas[0].w_pu == pytest.approx(-0.2 / 0.8)
    assert r.steady_state.areas[0].beta_pu == pytest.approx(0.8)


def test_lfc_off_without_damping_is_marginal_and_the_run_stops_with_a_reason():
    sc = PRESET_B.model_copy(update={
        "areas": [Area(id="a1", name="A", D_pu=0.0, load0_mw=900)],
        "units": [u.model_copy(update={"primary_control": False}) for u in PRESET_B.units]})
    r = service.simulate(sc, 0, 60, 0.02)
    assert r.stability == "marginal"
    assert r.stopped and "linear small-signal model is not valid" in r.stop_reason
    f = next(s.values for s in r.series if s.name == "df_hz.a1")
    assert abs(f[-1]) <= 6.1 and abs(f[-1]) > 5.9  # stopped at the bound, not clipped
    a = service.analyze(sc)
    assert a.steady_state.valid is False and a.metrics["a1.settling_time_s"] is None


def test_unstable_droop_is_classified_and_stopped():
    sc = PRESET_A.model_copy(update={"units": [PRESET_A.units[0].model_copy(update={"R_pu_own": 0.01})]})
    r = service.analyze(sc)
    assert r.stability == "unstable"
    assert r.routh.sign_changes == 2
    assert r.steady_state.valid is False
    assert any("stopped" in w for w in r.warnings)


def test_routh_zero_pivot_and_all_zero_row():
    # s^4 + s^3 + 2 s^2 + 2 s + 3: zero first element in row s^2
    rt = an.routh([1, 1, 2, 2, 3])
    assert any("ε" in s for s in rt["special"])
    assert rt["sign_changes"] == 2
    assert int(np.sum(np.roots([1, 1, 2, 2, 3]).real > 0)) == 2
    # (s^2 + 1)(s + 2)(s + 3) = s^4 + 5s^3 + 7s^2 + 5s + 6: all-zero row, poles at ±j
    rt = an.routh(np.polymul([1, 0, 1], np.polymul([1, 2], [1, 3])))
    assert any("all zeros" in s for s in rt["special"])
    assert rt["sign_changes"] == 0


def test_classify_cases():
    assert an.classify(np.array([-1, -2 + 1j, -2 - 1j])) == "stable"
    assert an.classify(np.array([0.1, -1])) == "unstable"
    assert an.classify(np.array([1j, -1j, -3])) == "marginal"
    assert an.classify(np.array([0, 0, -1])) == "indeterminate"


def test_metrics_settling_none_when_not_settled():
    t = np.linspace(0, 10, 101)
    y = -1 + np.exp(-0.05 * t)  # far from settled at t = 10
    assert an.response_metrics(t, y - y[0], -1.0)["settling_time_s"] is None


def test_avr_default_poles_stable_and_steady_state_error():
    sc = PRESET_A.model_copy(update={"events": [VrefStep(t_s=0, unit_id="g1", dV_pu=0.1)]})
    r = service.analyze(sc)
    assert r.avr_stability["g1"] == "stable"
    assert r.steady_state.avr_vt_pu["g1"] == pytest.approx(0.1 * 10 / 11)
    poles = np.array([complex(*p) for p in r.avr_poles["g1"]])
    assert np.all(poles.real < 0)


def test_avr_high_gain_is_unstable_and_feedback_off_is_open_loop():
    hi = PRESET_A.units[0].model_copy(update={"avr": AvrParams(Ka=200)})
    r = service.analyze(PRESET_A.model_copy(update={"units": [hi]}))
    assert r.avr_stability["g1"] == "unstable"
    off = PRESET_A.units[0].model_copy(update={"avr": AvrParams(enabled=False)})
    sc = PRESET_A.model_copy(update={"units": [off], "events": [VrefStep(t_s=0, unit_id="g1", dV_pu=0.01)]})
    r = service.analyze(sc)
    assert r.steady_state.avr_vt_pu["g1"] == pytest.approx(0.01 * 10)  # Ka·Ke·Kg, no feedback


def test_voltage_disturbance_sign():
    sc = PRESET_A.model_copy(update={"events": [VoltageDisturbance(t_s=0, unit_id="g1", dV_pu=0.05)]})
    r = service.analyze(sc)
    assert r.steady_state.avr_vt_pu["g1"] == pytest.approx(-0.05 / 11)  # depresses V_t, feedback recovers 10/11


def test_avr_is_decoupled_from_frequency():
    a = service.simulate(PRESET_A, 0, 5, 0.05)
    b = service.simulate(PRESET_A.model_copy(update={"events": PRESET_A.events + [VrefStep(t_s=1, unit_id="g1", dV_pu=0.05)]}), 0, 5, 0.05)
    fa = next(s.values for s in a.series if s.name == "f_hz.a1")
    fb = next(s.values for s in b.series if s.name == "f_hz.a1")
    assert fa == fb


def test_invalid_x0_rejected():
    with pytest.raises(ValueError):
        run(PRESET_A, 0, 1, 0.1, x0=[0.0, 1.0])
    with pytest.raises(ValueError):
        run(PRESET_A, 0, 1, 0.1, x0=[float("nan")] * len(build(PRESET_A).state_names))


def test_single_area_agc_restores_frequency():
    sc = PRESET_B.model_copy(update={"module": "advanced", "areas": [Area(id="a1", name="A", D_pu=1.5, load0_mw=900,
                                                                         agc_enabled=True, Ki=0.3)]})
    r = service.analyze(sc)
    assert r.stability == "stable"
    assert r.steady_state.areas[0].w_pu == pytest.approx(0, abs=1e-12)
    # integral action takes up the whole load step, shared by participation (proportional to rating)
    dP = [u.dP_mw for u in r.steady_state.units]
    assert sum(dP) == pytest.approx(90)
    assert dP[0] / dP[1] == pytest.approx(600 / 500)


def test_two_area_signs_and_interchange_conservation():
    r = service.simulate(PRESET_C, 0, 30, 0.02)
    s = {x.name: np.array(x.values) for x in r.series}
    # load in area 1 → area 1 imports early: p12 < 0
    assert s["p12_mw"][100] < 0
    m = build(PRESET_C)
    X = np.array(r.states)
    # dp12/dt = c(w1 − w2): integrate numerically and compare
    c = m.tie_coeff
    integ = np.concatenate([[0], np.cumsum(0.5 * (X[1:, 0] - X[1:, 1] + X[:-1, 0] - X[:-1, 1]) * 0.02)]) * c
    assert np.allclose(integ * 1000, s["p12_mw"], atol=5e-3)  # trapezoid rule error at dt = 0.02 s


def test_two_area_tie_line_bias_agc_returns_to_schedule():
    areas = [a.model_copy(update={"agc_enabled": True, "Ki": 0.3}) for a in PRESET_C.areas]
    sc = PRESET_C.model_copy(update={"areas": areas})
    r = service.analyze(sc)
    assert r.stability == "stable"
    ss = r.steady_state
    assert all(abs(a.w_pu) < 1e-12 and abs(a.ace_pu) < 1e-12 for a in ss.areas)
    assert ss.p12_mw == pytest.approx(0, abs=1e-9)
    assert [u.dP_mw for u in ss.units] == pytest.approx([187.5, 0.0], abs=1e-9)


def test_tie_convention_scales_coefficient_by_omega_base():
    phys = PRESET_C.model_copy(update={"tie_lines": [PRESET_C.tie_lines[0].model_copy(update={"convention": "physical_per_rad"})]})
    assert build(phys).tie_coeff == pytest.approx(2.0 * 2 * np.pi * 60)
    assert build(PRESET_C).tie_coeff == pytest.approx(2.0)
