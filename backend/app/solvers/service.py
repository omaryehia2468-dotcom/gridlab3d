"""Composes model, simulation and analysis into the API results (SimulationResult, AnalysisResult)."""
from __future__ import annotations

import numpy as np
import sympy as sp

import math

from app.schemas import AnalysisResult, LoadStep, Scenario, SimulationResult, TieOperatingPoint, tie_operating_point
from app.solvers import analysis as an
from app.solvers import steps as st
from app.solvers.model import LinearModel, build
from app.solvers.simulate import outputs, run


# readable names for the illustrative-field list (the raw field names would be read as subscripts on screen)
FIELD_NAMES = {"p0_mw": "initial output P0", "H_s": "inertia H", "Tg_s": "governor time constant", "Tt_s":
               "turbine time constant", "p_max_mw": "capability P max", "rating_mva": "rating", "R_pu_own": "droop R"}


def _warnings(m: LinearModel) -> list[str]:
    sc = m.sc
    w = list(m.notes)
    for u in sc.units:
        if u.illustrative:
            w.append(f"{u.name}: illustrative values for {', '.join(FIELD_NAMES.get(x, x) for x in u.illustrative)} (illustrative)")
        if not u.primary_control:
            w.append(f"{u.name}: governor feedback off (the 1/R term is removed, not R = 0)")
    if len(sc.areas) == 2 and not sc.tie_lines[0].verified:
        w.append("Tie-line transient scaling is unverified: steady-state values are convention-independent; "
                 "transients depend on the selected convention.")
    return w


def avr_info(m: LinearModel) -> tuple[dict, dict]:
    stab, poles = {}, {}
    for u in m.sc.units:
        e = np.linalg.eigvals(m.avr_block(u.id))
        poles[u.id] = an.pairs(e)
        stab[u.id] = an.classify(e)
    return stab, poles


def simulate(sc: Scenario, t0=0.0, duration=20.0, dt=0.02, x0=None, include_states=True) -> SimulationResult:
    m = build(sc)
    sim = run(sc, t0, duration, dt, x0, m)
    eig = np.linalg.eigvals(m.A_lfc)
    a_stab, _ = avr_info(m)
    warnings = _warnings(m)
    if sim["stopped"]:
        warnings.append(sim["stop_reason"])
    return SimulationResult(
        scenario_id=sc.id, t_s=sim["t"].tolist(), series=outputs(sim), state_names=m.state_names,
        states=sim["X"].tolist() if include_states else [], stopped=sim["stopped"], stop_reason=sim["stop_reason"],
        poles=an.pairs(eig), stability=an.classify(eig), avr_stability=a_stab, warnings=warnings,
        assumptions=sc.assumptions, triggered_events=sim["triggered"], blackout_t_s=sim["blackout_t"])


def _protected(sc: Scenario) -> bool:
    return any(e.kind in ("unit_trip", "load_shed") for e in sc.events) or \
        any(a.ufls or a.uf_trip_hz is not None for a in sc.areas)


def after_events(sc: Scenario, events) -> Scenario:
    """The system as it stands after its trips and load shedding (A-41): tripped units removed, each trip replaced by a
    load step equal to the lost dispatch P_0, each shed by a negative load step, protection settings cleared. Its
    poles, steady state and calculations are those of the post-event system; its final values equal the full run's."""
    gone = {e.unit_id for e in events if e.kind == "unit_trip"}
    p0 = {u.id: (u.p0_mw, u.area_id) for u in sc.units}
    evs = []
    for e in events:
        if e.kind == "unit_trip":
            evs.append(LoadStep(t_s=e.t_s, area_id=p0[e.unit_id][1], dP_mw=p0[e.unit_id][0]))
        elif e.kind == "load_shed":
            evs.append(LoadStep(t_s=e.t_s, area_id=e.area_id, dP_mw=-e.dP_mw))
        elif getattr(e, "unit_id", None) not in gone:
            evs.append(e)
    return sc.model_copy(update={
        "units": [u for u in sc.units if u.id not in gone],
        "areas": [a.model_copy(update={"ufls": [], "uf_trip_hz": None}) for a in sc.areas],
        "events": evs,
    })


def analyze(sc: Scenario) -> AnalysisResult:
    full = sc
    pre_response = None
    post_note = None
    if _protected(sc):
        # run the full scenario first: the load shedding it triggers belongs to the post-event system
        m0, m1 = build(sc), build(after_events(sc, sc.events))
        T0 = max(an.horizon(np.linalg.eigvals(m0.A_lfc)), an.horizon(np.linalg.eigvals(m1.A_lfc)))
        last = max([e.t_s for e in sc.events] + [0.0])
        T0 = min(600.0, T0 + last)
        pre_response = simulate(sc, 0.0, T0, 0.02 if T0 <= 60 else 0.05 if T0 <= 150 else 0.1, include_states=False)
        evs = list(sc.events) + list(pre_response.triggered_events)
        sc = after_events(sc, evs)
        parts = [f"{u.name} tripped at t = {e.t_s:g} s" for e in evs if e.kind == "unit_trip"
                 for u in full.units if u.id == e.unit_id]
        shed = sum(e.dP_mw for e in evs if e.kind == "load_shed")
        if shed:
            parts.append(f"{shed:g} MW of load was shed by under-frequency relays")
        if parts:
            post_note = ("Poles, Routh table, transfer functions, steady state and calculation steps describe the system "
                         "after the protection acted: " + "; ".join(parts) + ". The response is the full run.")
    m = build(sc)
    A = m.A_lfc
    eig = np.linalg.eigvals(A)
    stability = an.classify(eig)
    poles = an.pairs(eig)
    cp = an.char_poly(A)
    rt = an.routh(cp)
    a_stab, a_poles = avr_info(m)
    ss = an.steady_state(m, stability)
    if pre_response is not None and pre_response.blackout_t_s is not None:
        ss = {"valid": False, "reason": f"blackout at t = {pre_response.blackout_t_s:.2f} s (generator under-frequency "
                                        "protection); there is no operating point to reach"}
    warnings = _warnings(m)
    if post_note:
        warnings.insert(0, post_note)
    steps: list[dict] = st.steady_steps(m, ss)
    if post_note:
        steps = st.protection_steps(full, evs, m) + steps
    tfs: list[dict] = []
    rl = None
    single = len(sc.areas) == 1 and not sc.areas[0].agc_enabled
    one_unit = single and len(sc.units) == 1 and sc.units[0].primary_control
    area0 = sc.areas[0].id

    if one_unit:
        u = sc.units[0]
        a = sc.areas[0]
        H, D, R = m.H_a[a.id], a.D_pu, m.R_B[u.id]
        G = np.polymul([u.Tg_s, 1], [u.Tt_s, 1])
        Dn = np.polymul([2 * H, D], G)
        den = np.polyadd(Dn, [1 / R])
        tfs.append({"name": "T_load", "label": "ΔΩ(s)/(−ΔP_L(s))", "latex": an.tf_latex(G, den), "num": G.tolist(),
                    "den": den.tolist(), "note": "ΔΩ/ΔP_L is the negative of this"})
        tfs.append({"name": "T_ref", "label": "ΔΩ(s)/ΔP_ref(s)", "latex": an.tf_latex([1], den), "num": [1.0],
                    "den": den.tolist(), "note": "same denominator"})
        tfs.append({"name": "OLTF", "label": "KG(s)H(s), K = 1/R", "latex": an.tf_latex([1 / R], Dn),
                    "num": [1 / R], "den": Dn.tolist(), "note": "loop gain at the current droop"})
        rl = an.root_locus(np.array([1.0]), Dn, 1 / R, "K = 1/R (common base)", r"K = 1/R")
        K = sp.Symbol("K")
        coeffs = [an.exact(c) for c in Dn]
        srows = an.routh_symbolic(coeffs, K)
        rt["symbolic_rows"] = [[str(e) for e in r] for r in srows]
        rt["symbolic_latex"] = st.symbolic_latex(srows)
        steps += st.single_unit_steps(m, tfs[0], rl, poles, srows, rt["symbolic_latex"])
    else:
        if single:
            polys = an.lfc_polys(m, area0)
            if polys is not None:
                Dn, N, _ = polys
                rl = an.root_locus(N, Dn, 1.0, "μ, common multiplier on every 1/R_iB (μ = 1 now)",
                                   r"\mu\ (\text{all } 1/R_{iB}\ \text{scaled})")
        num, den = an.ss_tf(m, f"{area0}.PL", f"{area0}.w")
        tfs.append({"name": "G_load", "label": "ΔΩ₁(s)/ΔP_L1(s)", "latex": an.tf_latex(num, den),
                    "num": num.tolist(), "den": den.tolist(),
                    "note": "numeric, from the state-space model (no pole–zero cancellation applied)"})
        steps += st.tie_steps(m) + st.numeric_dynamics_steps(m, cp, poles, rt, stability)

    for u in sc.units:
        vt = ss.get("avr_vt_pu", {}).get(u.id) if a_stab[u.id] == "stable" else None
        steps += st.avr_steps(m, u.id, a_poles[u.id], a_stab[u.id], vt)

    # preview response over a horizon long enough to settle
    if pre_response is not None:
        response, T = pre_response, pre_response.t_s[-1] if pre_response.t_s else 0.0
        T = float(round(T, 6)) if not pre_response.stopped else T0
    else:
        T = an.horizon(np.concatenate([eig] + [np.linalg.eigvals(m.avr_block(u.id)) for u in sc.units]))
        dt = 0.02 if T <= 60 else 0.05 if T <= 150 else 0.1
        response = simulate(sc, 0.0, T, dt, include_states=False)
    metrics: dict[str, float | None] = {}
    t = np.asarray(response.t_s)
    ser = {s.name: np.asarray(s.values) for s in response.series}
    for A0 in sc.areas:
        y_ss = None
        if ss.get("valid"):
            y_ss = next(x["df_hz"] for x in ss["areas"] if x["area_id"] == A0.id)
        mt = an.response_metrics(t, ser[f"df_hz.{A0.id}"], y_ss if not response.stopped else None)
        p = f"{A0.id}."
        metrics[p + "nadir_hz"] = sc.f0_hz + mt["peak_dev"]
        metrics[p + "peak_df_hz"] = mt["peak_dev"]
        metrics[p + "t_nadir_s"] = mt["t_peak_s"]
        metrics[p + "overshoot_pct"] = mt["overshoot_pct"]
        metrics[p + "settling_time_s"] = mt["settling_time_s"]
        metrics[p + "df_ss_hz"] = y_ss
    for u in full.units:
        vt_ss = ss.get("avr_vt_pu", {}).get(u.id) if ss.get("valid") else None
        if a_stab.get(u.id) != "stable":
            vt_ss = None
        mt = an.response_metrics(t, ser[f"dVt_pu.{u.id}"], vt_ss if not response.stopped else None)
        metrics[f"{u.id}.vt_peak_pu"] = mt["peak_dev"]
        metrics[f"{u.id}.vt_overshoot_pct"] = mt["overshoot_pct"]
        metrics[f"{u.id}.vt_settling_time_s"] = mt["settling_time_s"]
    metrics["horizon_s"] = T
    if response.stopped and response.stop_reason not in warnings:
        warnings.append(response.stop_reason)

    tie = None
    if sc.tie_lines:
        Ps, d0, pmax = tie_operating_point(sc.tie_lines[0], sc.base_mva)
        tie = TieOperatingPoint(Ps_pu=Ps, derived=d0 is not None, delta0_deg=None if d0 is None else math.degrees(d0),
                                p12_max_mw=pmax)
    return AnalysisResult(
        tie_line=tie, scenario_id=sc.id, module=sc.module, stability=stability, poles=poles, char_poly=cp.tolist(),
        eig_condition=an.eig_condition(A), avr_stability=a_stab, avr_poles=a_poles, transfer_functions=tfs,
        routh=rt, root_locus=rl, steady_state=ss, metrics=metrics, steps=steps, response=response, warnings=warnings)
