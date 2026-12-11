"""Exact time response of the linear model between events (zero-order hold on piecewise-constant inputs).

x(t+h) = Φ(h) x(t) + Γ(h) u,  [Φ Γ; 0 I] = expm([A B; 0 0] h).  Events with absolute times split a step where they
fall inside it. No numerical integration error accumulates; solve_ivp is used only as an independent check in tests.

A run stops (and says why) when the state leaves the region where the linear small-signal model means anything.
Values are never clipped.
"""
from __future__ import annotations

import numpy as np
from scipy.linalg import expm

from app.schemas import Scenario, tie_operating_point
from app.solvers.model import LinearModel, build, input_at

W_LIMIT_PU = 0.10    # |Δω| > 10 % of nominal speed (6 Hz at 60 Hz): far outside the small-signal model
P_LIMIT_PU = 10.0    # |ΔP| > 10 pu on S_B
V_LIMIT_PU = 1.0     # |ΔV| > 1 pu in the provisional AVR model
V0_PU = 1.0          # nominal terminal voltage used to display absolute V_t (A-16)


def phi_gamma(A: np.ndarray, B: np.ndarray, h: float) -> tuple[np.ndarray, np.ndarray]:
    n, m = B.shape
    M = np.zeros((n + m, n + m))
    M[:n, :n] = A * h
    M[:n, n:] = B * h
    E = expm(M)
    return E[:n, :n], E[:n, n:]


def _limit_breach(model: LinearModel, x: np.ndarray) -> str | None:
    sc = model.sc
    for a in sc.areas:
        w = x[model.ix[f"{a.id}.w"]]
        if abs(w) > W_LIMIT_PU:
            return (f"{a.name}: |Δf| reached {abs(w) * sc.f0_hz:.2f} Hz (> {W_LIMIT_PU * 100:.0f} % of nominal). "
                    "The linear small-signal model is not valid this far from the operating point, so the run was stopped.")
    lfc = np.abs(x[: model.n_lfc])
    if np.any(lfc > P_LIMIT_PU):
        name = model.state_names[int(np.argmax(lfc))]
        return f"{name} exceeded {P_LIMIT_PU:g} pu on the {sc.base_mva:g} MVA base; the run was stopped (no clipping)."
    avr = np.abs(x[model.n_lfc:])
    if avr.size and np.any(avr > V_LIMIT_PU):
        name = model.state_names[model.n_lfc + int(np.argmax(avr))]
        return f"{name} exceeded {V_LIMIT_PU:g} pu in the AVR model; the run was stopped (no clipping)."
    return None


def run(sc: Scenario, t0: float = 0.0, duration: float = 20.0, dt: float = 0.02,
        x0: list[float] | np.ndarray | None = None, model: LinearModel | None = None) -> dict:
    m = model or build(sc)
    n = len(m.state_names)
    x = np.zeros(n) if x0 is None else np.asarray(x0, dtype=float).copy()
    if x.shape != (n,):
        raise ValueError(f"x0 has length {x.shape[0]}, model has {n} states")
    if not np.all(np.isfinite(x)):
        raise ValueError("x0 must be finite")
    N = max(1, int(round(duration / dt)))
    ts = t0 + dt * np.arange(N + 1)
    Phi, Gam = phi_gamma(m.A, m.B, dt)
    ev_t = sorted({e.t_s for e in sc.events if t0 + 1e-9 < e.t_s < ts[-1] + 1e-9})
    X = np.zeros((N + 1, n))
    U = np.zeros((N + 1, len(m.input_names)))
    X[0] = x
    U[0] = input_at(m, ts[0])
    stop_reason = _limit_breach(m, x)
    last = 0
    if stop_reason is None:
        for k in range(N):
            ta, tb = ts[k], ts[k + 1]
            inner = [te for te in ev_t if ta + 1e-9 < te < tb - 1e-9]
            if not inner:
                x = Phi @ x + Gam @ U[k]
            else:
                cur = ta
                for te in inner + [tb]:
                    P, G = phi_gamma(m.A, m.B, te - cur)
                    x = P @ x + G @ input_at(m, cur)
                    cur = te
            X[k + 1] = x
            U[k + 1] = input_at(m, tb)
            last = k + 1
            stop_reason = _limit_breach(m, x)
            if stop_reason:
                stop_reason = f"t = {tb:.2f} s: " + stop_reason
                break
    X, U, ts = X[: last + 1], U[: last + 1], ts[: last + 1]
    return {"model": m, "t": ts, "X": X, "U": U, "stopped": stop_reason is not None, "stop_reason": stop_reason}


SYNC_RPM_PER_HZ = 60.0  # n_s = 120 f / poles with two poles (A-39): 3600 rpm at 60 Hz


def outputs(sim: dict) -> list[dict]:
    """Named physical series (MW, Hz, pu) computed from the states and inputs."""
    m: LinearModel = sim["model"]
    sc = m.sc
    X, U, SB, f0 = sim["X"], sim["U"], sc.base_mva, sc.f0_hz
    out: list[dict] = []

    def add(name, unit, vals):
        out.append({"name": name, "unit": unit, "values": np.asarray(vals, dtype=float).tolist()})

    gen = np.zeros(len(X))
    demand = np.zeros(len(X))
    for a in sc.areas:
        w = X[:, m.ix[f"{a.id}.w"]]
        pl = U[:, m.iu[f"{a.id}.PL"]]
        add(f"f_hz.{a.id}", "Hz", f0 * (1 + w))
        add(f"df_hz.{a.id}", "Hz", f0 * w)
        add(f"w_pu.{a.id}", "pu", w)
        add(f"speed_rpm.{a.id}", "rpm", SYNC_RPM_PER_HZ * f0 * (1 + w))  # two-pole machine, A-39
        add(f"dPL_mw.{a.id}", "MW", pl * SB)
        relief = -a.D_pu * w * SB
        add(f"relief_mw.{a.id}", "MW", relief)
        add(f"demand_mw.{a.id}", "MW", a.load0_mw + pl * SB - relief)
        demand += a.load0_mw + pl * SB - relief
        if a.agc_enabled or len(sc.areas) == 2:
            if len(sc.areas) == 2:
                p12 = X[:, m.ix["p12"]]
                ace = (p12 if a.id == sc.areas[0].id else -p12) + m.bias[a.id] * w
            else:
                ace = w
            add(f"ace_pu.{a.id}", "pu", ace)
    for u in sc.units:
        pm = X[:, m.ix[f"{u.id}.Pm"]]
        pv = X[:, m.ix[f"{u.id}.Pv"]]
        pref = U[:, m.iu[f"{u.id}.Pref"]].copy()
        area = next(a for a in sc.areas if a.id == u.area_id)
        if area.agc_enabled:
            pref = pref + m.alpha[u.id] * X[:, m.ix[f"{area.id}.z"]]
        add(f"dPm_mw.{u.id}", "MW", pm * SB)
        add(f"P_mw.{u.id}", "MW", u.p0_mw + pm * SB)
        add(f"dPv_pu.{u.id}", "pu", pv)
        add(f"dPref_pu.{u.id}", "pu", pref)
        gen += u.p0_mw + pm * SB
        vt = X[:, m.ix[f"{u.id}.Vt"]]
        add(f"dVt_pu.{u.id}", "pu", vt)
        add(f"Vt_pu.{u.id}", "pu", V0_PU + vt)
        add(f"dVref_pu.{u.id}", "pu", U[:, m.iu[f"{u.id}.Vref"]])
        add(f"dVf_pu.{u.id}", "pu", X[:, m.ix[f"{u.id}.Vf"]])
    if len(sc.areas) == 2:
        p12 = X[:, m.ix["p12"]]
        t = sc.tie_lines[0]
        Ps, d0, _ = tie_operating_point(t, SB)
        add("p12_mw", "MW", p12 * SB)
        # actual flow = scheduled + deviation; Example C gives no schedule, so its scheduled flow is 0 (A-37)
        add("p12_total_mw", "MW", t.p12_0_mw + p12 * SB)
        # lecture p.23: ΔP12 = P_s·Δδ12, so the tie angle is δ12,0 + ΔP12/P_s (rad); same under both conventions
        add("d12_deg", "deg", np.degrees((d0 or 0.0) + p12 / Ps))
    add("gen_total_mw", "MW", gen)
    add("demand_mw", "MW", demand)
    return out
