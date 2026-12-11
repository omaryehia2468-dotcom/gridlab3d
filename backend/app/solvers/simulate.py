"""Exact time response of the linear model between events (zero-order hold on piecewise-constant inputs).

x(t+h) = Φ(h) x(t) + Γ(h) u,  [Φ Γ; 0 I] = expm([A B; 0 0] h).  Events with absolute times split a step where they
fall inside it. No numerical integration error accumulates; solve_ivp is used only as an independent check in tests.

A run stops (and says why) when the state leaves the region where the linear small-signal model means anything.
Values are never clipped.
"""
from __future__ import annotations

import numpy as np
from scipy.linalg import expm

from app.schemas import LoadShed, Scenario, tie_operating_point
from app.solvers.model import LinearModel, build, input_at, participation, tripped_at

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
    """Exact ZOH response over [t0, t0 + duration].

    Protection (A-41) acts on the sampled frequency: when an area's frequency is below a load-shedding stage's pick-up
    at a sample, the crossing time is interpolated within that 0.02 s sample and the stage's load is disconnected
    delay_s later (a LoadShed event, returned in "triggered"). Below the generator under-frequency trip the area
    blacks out and the run stops. A unit trip switches to the model with that unit decoupled; the state vector stays."""
    m = model or build(sc)
    n = len(m.state_names)
    x = np.zeros(n) if x0 is None else np.asarray(x0, dtype=float).copy()
    if x.shape != (n,):
        raise ValueError(f"x0 has length {x.shape[0]}, model has {n} states")
    if not np.all(np.isfinite(x)):
        raise ValueError("x0 must be finite")
    N = max(1, int(round(duration / dt)))
    ts = t0 + dt * np.arange(N + 1)
    events = list(sc.events)
    triggered: list = []
    cache: dict[frozenset, tuple[LinearModel, np.ndarray, np.ndarray]] = {}

    def model_for(t: float) -> tuple[LinearModel, np.ndarray, np.ndarray]:
        key = tripped_at(events, t)
        if key not in cache:
            mk = m if not key else build(sc, key)
            cache[key] = (mk, *phi_gamma(mk.A, mk.B, dt))
        return cache[key]

    def shed_done(area_id: str, stage: int) -> bool:
        return any(e.kind == "load_shed" and e.area_id == area_id and e.stage == stage for e in events)

    protected = any(a.ufls or a.uf_trip_hz is not None for a in sc.areas)
    X = np.zeros((N + 1, n))
    U = np.zeros((N + 1, len(m.input_names)))
    X[0] = x
    U[0] = input_at(m, ts[0], events=events)
    stop_reason = _limit_breach(m, x)
    blackout_t = None
    last = 0
    if stop_reason is None:
        for k in range(N):
            ta, tb = ts[k], ts[k + 1]
            inner = sorted({e.t_s for e in events if ta + 1e-9 < e.t_s < tb - 1e-9})
            mk, Phi, Gam = model_for(ta)
            x_prev = x
            if not inner and tripped_at(events, tb) == tripped_at(events, ta):
                x = Phi @ x + Gam @ input_at(mk, ta, events=events)
            else:
                cur = ta
                for te in inner + [tb]:
                    mc = model_for(cur)[0]
                    P, G = phi_gamma(mc.A, mc.B, te - cur)
                    x = P @ x + G @ input_at(mc, cur, events=events)
                    cur = te
            X[k + 1] = x
            last = k + 1
            stop_reason = _limit_breach(m, x)
            if stop_reason:
                U[k + 1] = input_at(m, tb, events=events)
                stop_reason = f"t = {tb:.2f} s: " + stop_reason
                break
            if protected:
                for a in sc.areas:
                    i = m.ix[f"{a.id}.w"]
                    fa, fb = sc.f0_hz * (1 + x_prev[i]), sc.f0_hz * (1 + x[i])
                    for j, stg in enumerate(a.ufls):
                        if fb < stg.f_hz and not shed_done(a.id, j):
                            tc = ta if fa <= stg.f_hz else ta + (tb - ta) * (fa - stg.f_hz) / (fa - fb)
                            ev = LoadShed(t_s=max(tc + stg.delay_s, tb), area_id=a.id, dP_mw=stg.shed_mw, stage=j,
                                          t_trigger_s=tc)
                            events.append(ev)
                            triggered.append(ev)
                    if a.uf_trip_hz is not None and fb < a.uf_trip_hz and blackout_t is None:
                        blackout_t = float(tb)
                        stop_reason = (f"t = {tb:.2f} s: blackout. The frequency in {a.name} fell to {fb:.2f} Hz, "
                                       f"below the generator under-frequency trip at {a.uf_trip_hz:g} Hz, so the "
                                       "protection disconnected the units.")
                if blackout_t is not None:
                    U[k + 1] = input_at(m, tb, events=events)
                    break
            U[k + 1] = input_at(m, tb, events=events)
    X, U, ts = X[: last + 1], U[: last + 1], ts[: last + 1]
    return {"model": m, "t": ts, "X": X, "U": U, "stopped": stop_reason is not None, "stop_reason": stop_reason,
            "events": events, "triggered": triggered, "blackout_t": blackout_t}


SYNC_RPM_PER_HZ = 60.0  # n_s = 120 f / poles with two poles (A-39): 3600 rpm at 60 Hz


def outputs(sim: dict) -> list[dict]:
    """Named physical series (MW, Hz, pu) computed from the states and inputs."""
    m: LinearModel = sim["model"]
    sc = m.sc
    X, U, SB, f0 = sim["X"], sim["U"], sc.base_mva, sc.f0_hz
    t = np.asarray(sim["t"], dtype=float)
    events = sim.get("events", sc.events)
    out: list[dict] = []

    def summed(kind: str, area_id: str) -> np.ndarray:
        evs = [e for e in events if e.kind == kind and e.area_id == area_id]
        return np.array([sum(e.dP_mw for e in evs if e.t_s <= tk + 1e-9) for tk in t])

    trip_t = {e.unit_id: e.t_s for e in events if e.kind == "unit_trip"}
    keys = [tripped_at(events, tk) for tk in t]
    alphas = {k: participation(sc, k) for k in set(keys)}

    def add(name, unit, vals):
        out.append({"name": name, "unit": unit, "values": np.asarray(vals, dtype=float).tolist()})

    gen = np.zeros(len(X))
    demand = np.zeros(len(X))
    for a in sc.areas:
        w = X[:, m.ix[f"{a.id}.w"]]
        # the load the consumers draw: commanded steps minus what the protection shed (a trip is not a load change)
        shed = summed("load_shed", a.id)
        dpl = summed("load_step", a.id) - shed
        add(f"f_hz.{a.id}", "Hz", f0 * (1 + w))
        add(f"df_hz.{a.id}", "Hz", f0 * w)
        add(f"w_pu.{a.id}", "pu", w)
        add(f"speed_rpm.{a.id}", "rpm", SYNC_RPM_PER_HZ * f0 * (1 + w))  # two-pole machine, A-39
        add(f"dPL_mw.{a.id}", "MW", dpl)
        if a.ufls:
            add(f"shed_mw.{a.id}", "MW", shed)
        relief = -a.D_pu * w * SB
        add(f"relief_mw.{a.id}", "MW", relief)
        add(f"demand_mw.{a.id}", "MW", a.load0_mw + dpl - relief)
        demand += a.load0_mw + dpl - relief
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
            pref = pref + np.array([alphas[k][u.id] for k in keys]) * X[:, m.ix[f"{area.id}.z"]]
        on = t < trip_t[u.id] - 1e-9 if u.id in trip_t else np.ones(len(t), dtype=bool)
        P = np.where(on, u.p0_mw + pm * SB, 0.0)
        add(f"dPm_mw.{u.id}", "MW", P - u.p0_mw)
        add(f"P_mw.{u.id}", "MW", P)
        add(f"dPv_pu.{u.id}", "pu", np.where(on, pv, 0.0))
        add(f"dPref_pu.{u.id}", "pu", pref)
        if trip_t:
            add(f"online.{u.id}", "", on.astype(float))
        gen += P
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
