"""Generated calculation steps (LaTeX for KaTeX). Built only from the scenario's parameters and solver results."""
from __future__ import annotations

import math

import numpy as np
import sympy as sp

from app.solvers import analysis as an
from app.solvers.model import LinearModel


def g(x: float, d: int = 6) -> str:
    if x is None:
        return r"\text{—}"
    if abs(x) < 1e-15:
        return "0"
    return f"{x:.{d}g}"


def cx(z: tuple[float, float], d: int = 5) -> str:
    re, im = z
    if abs(im) < 1e-9:
        return g(re, d)
    return rf"{g(re, d)} {'+' if im > 0 else '-'} j{g(abs(im), d)}"


def _step(group, title, latex, note=""):
    return {"group": group, "title": title, "latex": latex, "note": note}


def protection_steps(full, events, m: LinearModel) -> list[dict]:
    """Trip and load shedding as the power deficit each area sees (A-41)."""
    G = "Trip and load shedding"
    SB = full.base_mva
    out = []
    for a in full.areas:
        trips = [(e, next(u for u in full.units if u.id == e.unit_id)) for e in events if e.kind == "unit_trip"]
        trips = [(e, u) for e, u in trips if u.area_id == a.id]
        sheds = sorted((e for e in events if e.kind == "load_shed" and e.area_id == a.id), key=lambda e: e.t_s)
        steps_mw = sum(e.dP_mw for e in events if e.kind == "load_step" and e.area_id == a.id)
        if not trips and not sheds:
            continue
        for e, u in trips:
            out.append(_step(G, f"{u.name} trips at t = {g(e.t_s)} s",
                             rf"P_{{0,{u.id}}} = {g(u.p0_mw)}\ \text{{MW lost}},\quad "
                             rf"H_a = \sum_{{\text{{online}}}} \dfrac{{H_i S_i}}{{S_B}} = {g(m.H_a[a.id])}\ \text{{s}}",
                             "its inertia and its governor leave the area with it"))
            dp = u.p0_mw / SB
            out.append(_step(G, "Initial rate of change of frequency (RoCoF)",
                             rf"\left.\dfrac{{df}}{{dt}}\right|_{{0^+}} = -\dfrac{{f_0\,\Delta P}}{{2H_a}} = "
                             rf"-\dfrac{{{g(full.f0_hz)}\times{g(dp)}}}{{2\times{g(m.H_a[a.id])}}} = "
                             rf"{g(-full.f0_hz * dp / (2 * m.H_a[a.id]), 4)}\ \text{{Hz/s}}",
                             "just after the trip, before any governor moves; less inertia means a faster fall"))
        for e in sheds:
            stg = a.ufls[e.stage]
            out.append(_step(G, f"Load-shedding stage {e.stage + 1} acts",
                             rf"f < {g(stg.f_hz)}\ \text{{Hz at }} t = {g(e.t_trigger_s, 4)}\ \text{{s}}\ \Rightarrow\ "
                             rf"{g(e.dP_mw)}\ \text{{MW shed at }} t = {g(e.t_s, 4)}\ \text{{s}}",
                             f"relay and breaker delay {g(stg.delay_s)} s"))
        lost = sum(u.p0_mw for _, u in trips)
        shed = sum(e.dP_mw for e in sheds)
        terms = [rf"{g(lost)}\ (\text{{trip}})"] if lost else []
        if steps_mw:
            terms.append(rf"{g(steps_mw)}\ (\text{{load steps}})")
        if shed:
            terms.append(rf"-\,{g(shed)}\ (\text{{shed}})")
        out.append(_step(G, f"Net power deficit ({a.name})",
                         rf"\Delta P = {' + '.join(terms).replace('+ -', '-')} = {g(lost + steps_mw - shed)}\ \text{{MW}}"
                         rf" = {g((lost + steps_mw - shed) / SB)}\ \text{{pu}}",
                         "the steady-state steps below treat it as the area's load change"))
    return out


def steady_steps(m: LinearModel, ss: dict) -> list[dict]:
    sc = m.sc
    SB, f0 = sc.base_mva, sc.f0_hz
    G = "Steady state"
    out = []
    for u in sc.units:
        if abs(u.rating_mva - SB) > 1e-9:
            out.append(_step(G, f"Droop of {u.name} on the common base",
                             rf"R_{{{u.id},B}} = R_{{{u.id}}}\dfrac{{S_B}}{{S_{{{u.id}}}}} = {g(u.R_pu_own)}"
                             rf"\cdot\dfrac{{{g(SB)}}}{{{g(u.rating_mva)}}} = {g(m.R_B[u.id])}\ \text{{pu}}",
                             ""))
    pl = {a.id: sum(e.dP_mw for e in sc.events if e.kind == "load_step" and e.area_id == a.id) for a in sc.areas}
    pref = {u.id: u.dPref_pu * SB + sum(e.dP_mw for e in sc.events if e.kind == "ref_step" and e.unit_id == u.id)
            for u in sc.units}
    for a in sc.areas:
        on = [u for u in sc.units if u.area_id == a.id and u.primary_control]
        terms = " + ".join(rf"\tfrac{{1}}{{{g(m.R_B[u.id])}}}" for u in on) or "0"
        out.append(_step(G, f"Area frequency response characteristic β ({a.name})",
                         rf"\beta = L + \sum \frac{{1}}{{R_{{iB}}}} = {g(a.D_pu)} + {terms} = {g(m.beta[a.id])}\ \text{{pu}}",
                         "L ≡ D" + ("" if len(on) == len([u for u in sc.units if u.area_id == a.id])
                                                       else "; units with primary control off contribute no 1/R")))
        if abs(pl[a.id]) > 0:
            out.append(_step(G, f"Load step in per unit ({a.name})",
                             rf"\Delta P_L = \dfrac{{{g(pl[a.id])}\ \text{{MW}}}}{{{g(SB)}\ \text{{MVA}}}} = {g(pl[a.id] / SB)}\ \text{{pu}}"))
    if not ss.get("valid"):
        out.append(_step(G, "No steady state", r"\text{" + ss.get("reason", "") + "}"))
        return out
    agc = any(a.agc_enabled for a in sc.areas)
    refs = any(abs(v) > 0 for v in pref.values())
    if len(sc.areas) == 1 and not agc:
        a = sc.areas[0]
        A0 = ss["areas"][0]
        num = rf"-\Delta P_L" + (r" + \sum \Delta P_{ref,i}" if refs else "")
        val = (-pl[a.id] + sum(pref.values())) / SB
        out.append(_step(G, "Steady-state speed deviation",
                         rf"\Delta\omega_{{ss}} = \dfrac{{{num}}}{{\beta}} = \dfrac{{{g(val)}}}{{{g(m.beta[a.id])}}} = {g(A0['w_pu'])}\ \text{{pu}}",
                         "final value theorem; valid because the loop is stable"))
        out.append(_step(G, "Frequency deviation and new frequency",
                         rf"\Delta f = {g(f0)}\times({g(A0['w_pu'])}) = {g(A0['df_hz'])}\ \text{{Hz}},\quad "
                         rf"f = {g(f0)} {'-' if A0['df_hz'] < 0 else '+'} {g(abs(A0['df_hz']))} = {g(A0['f_hz'], 7)}\ \text{{Hz}}"))
    elif len(sc.areas) == 2 and not agc:
        a1, a2 = sc.areas
        A1, A2 = ss["areas"]
        out.append(_step(G, "Common steady-state speed deviation (primary control)",
                         rf"\Delta\omega_{{ss}} = \dfrac{{-(\Delta P_{{L1}} + \Delta P_{{L2}})}}{{\beta_1 + \beta_2}} = "
                         rf"\dfrac{{-({g(pl[a1.id] / SB)} + {g(pl[a2.id] / SB)})}}{{{g(m.beta[a1.id])} + {g(m.beta[a2.id])}}} = {g(A1['w_pu'])}\ \text{{pu}}",
                         "independent of P_s"))
        out.append(_step(G, "Frequency", rf"f = {g(f0)}(1 {'-' if A1['w_pu'] < 0 else '+'} {g(abs(A1['w_pu']))}) ={g(A1['f_hz'], 7)}\ \text{{Hz}}"))
        out.append(_step(G, "Tie-line flow (positive = export 1 → 2)",
                         rf"\Delta P_{{12}} = -\Delta P_{{L1}} - \beta_1\Delta\omega_{{ss}} = -{g(pl[a1.id] / SB)} - "
                         rf"{g(m.beta[a1.id])}({g(A1['w_pu'])}) = {g(ss['p12_mw'] / SB)}\ \text{{pu}} = {g(ss['p12_mw'])}\ \text{{MW}}",
                         ""))
    else:
        out.append(_step(G, "Integral (AGC) action at equilibrium",
                         r"\dot z_a = -K_{I,a}\,ACE_a = 0 \;\Rightarrow\; ACE_a = 0" +
                         (r",\ \Delta\omega_{ss} = 0" if len(sc.areas) == 1 else r",\ \Delta\omega_{1,ss} = \Delta\omega_{2,ss} = 0,\ \Delta P_{12,ss} = 0"),
                         "holds only because the closed loop is stable and unsaturated"))
        for A0 in ss["areas"]:
            out.append(_step(G, f"Solved equilibrium ({A0['area_id']})",
                             rf"\Delta\omega_{{ss}} = {g(A0['w_pu'])}\ \text{{pu}},\ f = {g(A0['f_hz'], 7)}\ \text{{Hz}}",
                             "from A x + B u = 0"))
    for U in ss["units"]:
        u = next(x for x in sc.units if x.id == U["unit_id"])
        if u.primary_control and not agc:
            w = next(A["w_pu"] for A in ss["areas"] if A["area_id"] == u.area_id)
            ref = pref[u.id] / SB
            sym = (r"\Delta P_{ref} " if abs(ref) > 0 else "") + rf"-\dfrac{{\Delta\omega}}{{R_{{{u.id},B}}}}"
            num = (rf"{g(ref)} " if abs(ref) > 0 else "") + rf"-\dfrac{{{g(w)}}}{{{g(m.R_B[u.id])}}}"
            out.append(_step(G, f"Change in generation, {u.name}",
                             rf"\Delta P_{{{u.id}}} = {sym} = {num} = {g(U['dP_mw'] / SB)}\ \text{{pu}} = {g(U['dP_mw'])}\ \text{{MW}}",
                             "" + ("; exceeds capability (linear model has no limit)" if U["over_capability"] else "")))
        else:
            out.append(_step(G, f"Change in generation, {u.name}",
                             rf"\Delta P_{{{u.id}}} = {g(U['dP_mw'])}\ \text{{MW}}",
                             "no primary response (governor feedback off)" if not u.primary_control else "solved equilibrium"))
    for A0, a in zip(ss["areas"], sc.areas):
        if a.D_pu > 0:
            out.append(_step(G, f"Load relief from frequency-sensitive load ({a.name})",
                             rf"-L\,\Delta\omega\,S_B = -{g(a.D_pu)}({g(A0['w_pu'])})({g(SB)}) = {g(A0['load_relief_mw'])}\ \text{{MW}}",
                             ""))
    out.append(_step(G, "Power balance check",
                     rf"\sum\Delta P_m - \Delta P_L - L\Delta\omega = {g(ss['balance_residual_mw'], 3)}\ \text{{MW}}",
                     "should be 0 to rounding"))
    return out


def single_unit_steps(m: LinearModel, tf: dict, rl: dict | None, poles, symbolic_rows, latex_rows) -> list[dict]:
    sc = m.sc
    u = sc.units[0]
    a = sc.areas[0]
    G = "Dynamics"
    H, D, R = m.H_a[a.id], a.D_pu, m.R_B[u.id]
    out = [
        _step(G, "Open-loop transfer function",
              rf"KG(s)H(s) = \dfrac{{K}}{{(2Hs + L)(1 + \tau_g s)(1 + \tau_T s)}} = "
              rf"\dfrac{{K}}{{({g(2 * H)}s + {g(D)})(1 + {g(u.Tg_s)}s)(1 + {g(u.Tt_s)}s)}},\quad K = \tfrac{{1}}{{R}}",
              ""),
        _step(G, "Closed-loop transfer function with −ΔP_L as input",
              rf"T(s) = \dfrac{{\Delta\Omega(s)}}{{-\Delta P_L(s)}} = " + tf["latex"], ""),
    ]
    Dn = np.polymul([2 * H, D], np.polymul([u.Tg_s, 1], [u.Tt_s, 1]))
    out.append(_step(G, "Characteristic equation",
                     rf"1 + KG(s)H(s) = 0 \;\Rightarrow\; {_poly(Dn)} + K = 0", ""))
    if latex_rows:
        n = len(latex_rows) - 1
        body = r" \\ ".join(rf"s^{{{n - i}}} & " + " & ".join(r) for i, r in enumerate(latex_rows))
        out.append(_step(G, "Routh–Hurwitz array in K",
                         r"\begin{array}{c|" + "c" * len(latex_rows[0]) + "}" + body + r"\end{array}", ""))
    if rl and rl["crossings"]:
        kc = rl["crossings"][0]
        out.append(_step(G, "Stability limit",
                         rf"K < K_{{crit}} = {g(kc['K'])} \;\Rightarrow\; R_B > \dfrac{{1}}{{{g(kc['K'])}}} = {g(1 / kc['K'])}\ \text{{pu}},"
                         rf"\quad \omega_{{cross}} = {g(kc['im'])}\ \text{{rad/s}}",
                         "jω crossing from the auxiliary equation"))
    out.append(_step(G, f"Closed-loop poles at R = {g(R)} pu (K = {g(1 / R)})",
                     ",\\ ".join(rf"s_{{{i + 1}}} = {cx(p)}" for i, p in enumerate(poles)), "eigenvalues of A"))
    pl = sum(e.dP_mw for e in sc.events if e.kind == "load_step") / sc.base_mva
    if abs(pl) > 0:
        f0 = sc.f0_hz
        num = np.asarray(tf["num"]) * (-pl * f0)
        den = np.polymul(tf["den"], [1, 0])
        r = np.roots(den)
        if len(np.unique(np.round(r, 8))) == len(r):
            dd = np.polyder(den)
            res = {complex(p): complex(np.polyval(num, p) / np.polyval(dd, p)) for p in r}
            terms, parts = [], []
            for p, k in sorted(res.items(), key=lambda t: (abs(t[0].imag) > 1e-9, t[0].real)):
                if abs(p.imag) < 1e-9:
                    if abs(p) < 1e-12:
                        terms.append(g(k.real, 5))
                        parts.append(rf"A = {g(k.real, 5)}")
                    else:
                        terms.append(rf"{g(k.real, 5)}e^{{{g(p.real, 5)}t}}")
                        parts.append(rf"k_{{{g(p.real, 4)}}} = {g(k.real, 5)}")
                elif p.imag > 0:
                    mag, ang = abs(k), np.degrees(np.angle(k))
                    terms.append(rf"{g(2 * mag, 5)}e^{{{g(p.real, 5)}t}}\cos({g(p.imag, 5)}t {'+' if ang >= 0 else '-'} {g(abs(ang), 5)}^\circ)")
                    parts.append(rf"k = {g(mag, 5)}\angle {g(ang, 5)}^\circ")
            out.append(_step(G, "Partial fractions of Δf(s) in Hz (input −ΔP_L·f0/s)",
                             r",\ ".join(parts), "residues k = N(p)/D′(p)"))
            out.append(_step(G, "Time response", r"\Delta f(t) = " + " + ".join(terms).replace("+ -", "- ") + r"\ \text{Hz}",
                             "inverse Laplace transform"))
        else:
            out.append(_step(G, "Partial fractions", r"\text{repeated poles: residues not shown}",
                             "repeated roots need higher-order terms; the time response is still exact (state space)"))
    return out


def _poly(c) -> str:
    return an.tf_latex([1], c).split("}{", 1)[1][:-1]


def numeric_dynamics_steps(m: LinearModel, cp, poles, rt: dict, stability: str) -> list[dict]:
    G = "Dynamics"
    n = len(cp) - 1
    out = [
        _step(G, f"Characteristic polynomial (order {n}, from the state matrix)",
              r"\det(sI - A) = " + _poly(cp), "multi-unit or multi-area system: numeric, eigenvalues are the primary check"),
        _step(G, "Closed-loop poles", ",\\ ".join(rf"{cx(p)}" for p in poles)),
        _step(G, "Routh–Hurwitz (numeric)",
              rf"\text{{first column: }} " + ",\\ ".join(g(v, 4) for v in rt["first_column"]) +
              rf"\quad\Rightarrow\quad {rt['sign_changes']}\ \text{{sign change(s)}}",
              "; ".join(rt["special"]) or "number of sign changes = number of right-half-plane poles"),
        _step(G, "Classification", rf"\text{{{stability}}}"),
    ]
    return out


def avr_steps(m: LinearModel, unit_id: str, poles, stability: str, vt_ss: float | None) -> list[dict]:
    u = next(x for x in m.sc.units if x.id == unit_id)
    v = u.avr
    G = f"AVR ({u.name}, provisional)"
    KL = v.Ka * v.Ke * v.Kg * v.Ks
    out = [
        _step(G, "Open-loop transfer function",
              rf"KG(s)H(s) = \dfrac{{K_A K_E K_G K_R}}{{(1+\tau_A s)(1+\tau_E s)(1+\tau_G s)(1+\tau_R s)}} = "
              rf"\dfrac{{{g(KL)}}}{{(1+{g(v.Ta)}s)(1+{g(v.Te)}s)(1+{g(v.Tv)}s)(1+{g(v.Ts)}s)}}",
              "standard small-signal AVR model (textbook form, provisional)"),
    ]
    if v.enabled:
        out.append(_step(G, "Steady-state terminal voltage for a unit step in V_ref",
                         rf"\Delta V_{{t,ss}} = \dfrac{{K_A K_E K_G}}{{1 + K_A K_E K_G K_R}} = \dfrac{{{g(v.Ka * v.Ke * v.Kg)}}}{{1 + {g(KL)}}} = "
                         rf"{g(v.Ka * v.Ke * v.Kg / (1 + KL))}\ \text{{pu/pu}}", "final value theorem; type-0 loop leaves an error"))
    out.append(_step(G, "Poles", ",\\ ".join(cx(p) for p in poles) + rf"\quad(\text{{{stability}}})"))
    if vt_ss is not None:
        out.append(_step(G, "Steady-state ΔV_t for the applied steps", rf"\Delta V_t = {g(vt_ss)}\ \text{{pu}}"))
    return out


def symbolic_latex(rows) -> list[list[str]]:
    return [[sp.latex(e) for e in r] for r in rows]


def tie_steps(m: LinearModel) -> list[dict]:
    """P_s from line data (lecture pp.22–23), only when the scenario gives X12 instead of P_s."""
    from app.schemas import tie_operating_point
    sc = m.sc
    if len(sc.areas) < 2:
        return []
    t = sc.tie_lines[0]
    Ps, d0, pmax = tie_operating_point(t, sc.base_mva)
    if d0 is None:
        return []
    G = "Dynamics"
    E = rf"{g(t.E1_pu)}\cdot{g(t.E2_pu)}"
    p0 = t.p12_0_mw / sc.base_mva
    return [
        _step(G, "Initial tie-line angle δ₁₂,₀ from the scheduled flow",
              rf"\delta_{{12,0}} = \sin^{{-1}}\!\frac{{P_{{12,0}} X_{{12}}}}{{|E_1||E_2|}} = "
              rf"\sin^{{-1}}\!\frac{{{g(p0)}\cdot{g(t.X12_pu)}}}{{{E}}} = {g(math.degrees(d0), 5)}^\circ",
              f": P12 = |E1||E2|/X12 · sin δ12; P12,0 = {g(t.p12_0_mw)} MW on {g(sc.base_mva)} MVA; "
              f"|E1| = |E2| = 1 pu unless given; limit {g(pmax, 5)} MW"),
        _step(G, "Synchronising coefficient P_s",
              rf"P_s = \frac{{|E_1||E_2|}}{{X_{{12}}}}\cos\delta_{{12,0}} = \frac{{{E}}}{{{g(t.X12_pu)}}}"
              rf"\cos({g(math.degrees(d0), 5)}^\circ) = {g(Ps)}\ \text{{pu}}", ""),
    ]
