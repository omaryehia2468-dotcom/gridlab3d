"""Linear state-space model of 1–2 area load-frequency control with 1–6 units, plus independent AVR loops.

Equations (docs/spec/MATHEMATICAL_MODELS.md; lecture pp.3–9, 21, 23, 27). All quantities are deviations in pu on
the scenario's common base S_B; w = Δf/f0.

  Tg_i dPv_i/dt = Pref_i − Pv_i − w_a/R_iB          (term removed when the unit's primary control is off)
  Tt_i dPm_i/dt = Pv_i − Pm_i
  2H_a dw_a/dt  = ΣPm_i − PL_a − D_a w_a ∓ p12       (− for area 1, + for area 2; p12 > 0 = export 1 → 2)
  R_iB = R_i S_B / S_i,  H_a = Σ H_i S_i / S_B
  AGC (lecture p.21, A-09):  dz_a/dt = −Ki_a ACE_a,  Pref_i += α_i z_a,  ACE_a = w_a (single area)
  Two-area AGC (pp.26–27):    ACE1 = p12 + B1 w1,  ACE2 = −p12 + B2 w2,  B_i = β_i unless given
  Tie line (p.23, AMB-12):    dp12/dt = c (w1 − w2),  c = Ps ("lecture_pu_speed") or Ps·2πf0 ("physical_per_rad")

AVR per unit (provisional, A-07), states (Va, Vf, Vt, Vs):
  Ta dVa = Ka (Vref − Vs) − Va;  Te dVf = Ke Va − Vf;  Tv dVt = Kg (Vf − Vd) − Vt;  Ts dVs = Ks Vt − Vs
The LFC and AVR blocks are decoupled (lecture p.2), so A is block diagonal.

Generator trip (A-41): the state vector is kept, so a run can continue across the trip. A tripped unit is decoupled:
its ΔP_m no longer enters the area's swing equation, its inertia leaves H_a, its governor loses the speed, AGC and
reference inputs (so its own states decay to zero, unseen), and its pre-trip output P_0 appears as a step in the area's
power balance (input_at). β and the AGC participation factors cover the units still online.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from app.schemas import Scenario, tie_operating_point

AVR_STATES = ("Va", "Vf", "Vt", "Vs")


@dataclass
class LinearModel:
    sc: Scenario
    A: np.ndarray
    B: np.ndarray
    state_names: list[str]
    input_names: list[str]
    n_lfc: int
    ix: dict[str, int]          # state name → index
    iu: dict[str, int]          # input name → index
    R_B: dict[str, float]       # unit id → droop on common base
    H_a: dict[str, float]       # area id → equivalent inertia on common base
    beta: dict[str, float]      # area id → D + Σ1/R_iB (units with primary control on)
    bias: dict[str, float]      # area id → frequency bias B used in ACE
    alpha: dict[str, float]     # unit id → AGC participation factor within its area
    tie_coeff: float | None     # c in dp12/dt = c (w1 − w2)
    notes: list[str] = field(default_factory=list)

    @property
    def A_lfc(self) -> np.ndarray:
        return self.A[: self.n_lfc, : self.n_lfc]

    def avr_block(self, unit_id: str) -> np.ndarray:
        i = self.ix[f"{unit_id}.Va"]
        return self.A[i : i + 4, i : i + 4]


def participation(sc: Scenario, tripped: frozenset[str] = frozenset()) -> dict[str, float]:
    """Normalised AGC participation per area. Explicit factors are normalised; missing ones follow ratings.
    Tripped units take no part (factor 0)."""
    out: dict[str, float] = {u: 0.0 for u in tripped}
    for a in sc.areas:
        units = [u for u in sc.units if u.area_id == a.id and u.id not in tripped]
        if all(u.participation is not None for u in units) and sum(u.participation for u in units) > 0:
            raw = {u.id: float(u.participation) for u in units}
        else:
            raw = {u.id: u.rating_mva for u in units}
        tot = sum(raw.values())
        out.update({k: v / tot for k, v in raw.items()})
    return out


def build(sc: Scenario, tripped: frozenset[str] = frozenset()) -> LinearModel:
    SB = sc.base_mva
    areas = [a.id for a in sc.areas]
    two = len(areas) == 2
    names: list[str] = []
    for a in sc.areas:
        names.append(f"{a.id}.w")
    for u in sc.units:
        names += [f"{u.id}.Pv", f"{u.id}.Pm"]
    for a in sc.areas:
        if a.agc_enabled:
            names.append(f"{a.id}.z")
    if two:
        names.append("p12")
    n_lfc = len(names)
    for u in sc.units:
        names += [f"{u.id}.{s}" for s in AVR_STATES]
    ix = {n: i for i, n in enumerate(names)}

    inputs = [f"{a}.PL" for a in areas] + [f"{u.id}.Pref" for u in sc.units]
    inputs += [f"{u.id}.Vref" for u in sc.units] + [f"{u.id}.Vd" for u in sc.units]
    iu = {n: i for i, n in enumerate(inputs)}

    n, m = len(names), len(inputs)
    A = np.zeros((n, n))
    B = np.zeros((n, m))

    R_B = {u.id: u.R_pu_own * SB / u.rating_mva for u in sc.units}
    online = [u for u in sc.units if u.id not in tripped]
    H_a = {a: sum(u.H_s * u.rating_mva / SB for u in online if u.area_id == a) for a in areas}
    D = {a.id: a.D_pu for a in sc.areas}
    beta = {a: D[a] + sum(1 / R_B[u.id] for u in online if u.area_id == a and u.primary_control) for a in areas}
    bias = {a.id: (a.bias_B_pu if a.bias_B_pu is not None else beta[a.id]) for a in sc.areas}
    alpha = participation(sc, tripped)

    tie_coeff = None
    notes: list[str] = []
    if two:
        t = sc.tie_lines[0]
        w0 = 2 * math.pi * sc.f0_hz
        Ps, d0, _ = tie_operating_point(t, SB)
        if d0 is not None:
            notes.append(f"P_s = |E1||E2|/X12·cos δ12,0 = {Ps:.6g} pu (X12 = {t.X12_pu:g} pu, "
                         f"P12,0 = {t.p12_0_mw:g} MW, δ12,0 = {math.degrees(d0):.4g}°; |E| = 1 pu assumed)")
        tie_coeff = Ps if t.convention == "lecture_pu_speed" else Ps * w0
        notes.append(f"tie-line convention {t.convention}: dp12/dt = {tie_coeff:.6g}·(w1 − w2)"
                     + ("" if t.verified else " (transient scaling unverified)"))

    for u in sc.units:
        pv, pm, w = ix[f"{u.id}.Pv"], ix[f"{u.id}.Pm"], ix[f"{u.area_id}.w"]
        off = u.id in tripped
        A[pv, pv] = -1 / u.Tg_s
        if u.primary_control and not off:
            A[pv, w] = -1 / (R_B[u.id] * u.Tg_s)
        if not off:
            B[pv, iu[f"{u.id}.Pref"]] = 1 / u.Tg_s
        area = next(a for a in sc.areas if a.id == u.area_id)
        if area.agc_enabled and not off:
            A[pv, ix[f"{area.id}.z"]] = alpha[u.id] / u.Tg_s
        A[pm, pv] = 1 / u.Tt_s
        A[pm, pm] = -1 / u.Tt_s

    for k, a in enumerate(sc.areas):
        w = ix[f"{a.id}.w"]
        M = 2 * H_a[a.id]
        for u in online:
            if u.area_id == a.id:
                A[w, ix[f"{u.id}.Pm"]] = 1 / M
        A[w, w] = -a.D_pu / M
        B[w, iu[f"{a.id}.PL"]] = -1 / M
        if two:
            A[w, ix["p12"]] = (-1 if k == 0 else 1) / M
        if a.agc_enabled:
            z = ix[f"{a.id}.z"]
            if two:
                # ACE1 = p12 + B1 w1 ; ACE2 = −p12 + B2 w2
                A[z, w] = -a.Ki * bias[a.id]
                A[z, ix["p12"]] = -a.Ki * (1 if k == 0 else -1)
            else:
                A[z, w] = -a.Ki
    if two:
        p = ix["p12"]
        A[p, ix[f"{areas[0]}.w"]] = tie_coeff
        A[p, ix[f"{areas[1]}.w"]] = -tie_coeff

    for u in sc.units:
        v = u.avr
        va, vf, vt, vs = (ix[f"{u.id}.{s}"] for s in AVR_STATES)
        A[va, va] = -1 / v.Ta
        if v.enabled:
            A[va, vs] = -v.Ka / v.Ta
        B[va, iu[f"{u.id}.Vref"]] = v.Ka / v.Ta
        A[vf, va] = v.Ke / v.Te
        A[vf, vf] = -1 / v.Te
        A[vt, vf] = v.Kg / v.Tv
        A[vt, vt] = -1 / v.Tv
        B[vt, iu[f"{u.id}.Vd"]] = -v.Kg / v.Tv
        A[vs, vt] = v.Ks / v.Ts
        A[vs, vs] = -1 / v.Ts

    return LinearModel(sc, A, B, names, inputs, n_lfc, ix, iu, R_B, H_a, beta, bias, alpha, tie_coeff, notes)


def tripped_at(events, t: float, tol: float = 1e-9) -> frozenset[str]:
    """Units whose breaker has opened by time t."""
    return frozenset(e.unit_id for e in events if e.kind == "unit_trip" and e.t_s <= t + tol)


def input_at(model: LinearModel, t: float, tol: float = 1e-9, events=None) -> np.ndarray:
    """Input vector at time t: the sum of all events with t_e ≤ t (plus each unit's constant dPref_pu)."""
    sc = model.sc
    u = np.zeros(len(model.input_names))
    for un in sc.units:
        u[model.iu[f"{un.id}.Pref"]] += un.dPref_pu
    for e in (sc.events if events is None else events):
        if e.t_s <= t + tol:
            u += event_vector(model, e)
    return u


def event_vector(model: LinearModel, e) -> np.ndarray:
    u = np.zeros(len(model.input_names))
    SB = model.sc.base_mva
    if e.kind == "load_step":
        u[model.iu[f"{e.area_id}.PL"]] = e.dP_mw / SB
    elif e.kind == "ref_step":
        u[model.iu[f"{e.unit_id}.Pref"]] = e.dP_mw / SB
    elif e.kind == "vref_step":
        u[model.iu[f"{e.unit_id}.Vref"]] = e.dV_pu
    elif e.kind == "v_disturbance":
        u[model.iu[f"{e.unit_id}.Vd"]] = e.dV_pu
    elif e.kind == "unit_trip":
        # the lost pre-trip dispatch appears as a power deficit in the area; the lost ΔP_m follows from the
        # decoupled column of A (build with tripped)
        un = next(x for x in model.sc.units if x.id == e.unit_id)
        u[model.iu[f"{un.area_id}.PL"]] = un.p0_mw / SB
    elif e.kind == "load_shed":
        u[model.iu[f"{e.area_id}.PL"]] = -e.dP_mw / SB
    return u
