"""Analytical tools: stability classification, Routh–Hurwitz, root locus, transfer functions, steady state, metrics.

Everything is computed from the scenario's parameters. Classroom answers live only in tests/targets (written by
scripts/verify_class_exercises.py) and are never read here.
"""
from __future__ import annotations

import math

import numpy as np
import sympy as sp
from scipy.optimize import linear_sum_assignment

from app.solvers.model import LinearModel, input_at

# ---------------------------------------------------------------------------------------------- stability


def classify(eigs: np.ndarray, tol: float | None = None) -> str:
    """stable: all Re < −tol; unstable: any Re > tol; marginal: distinct poles on the axis; indeterminate:
    repeated poles on the axis (multiplicity cannot be resolved numerically)."""
    eigs = np.asarray(eigs, dtype=complex)
    if eigs.size == 0:
        return "stable"
    scale = max(1.0, float(np.max(np.abs(eigs))))
    tol = 1e-7 * scale if tol is None else tol
    if np.any(eigs.real > tol):
        return "unstable"
    axis = eigs[np.abs(eigs.real) <= tol]
    if axis.size == 0:
        return "stable"
    for i in range(axis.size):
        for j in range(i + 1, axis.size):
            if abs(axis[i] - axis[j]) <= 1e-5 * scale:
                return "indeterminate"
    return "marginal"


def pairs(z) -> list[tuple[float, float]]:
    z = np.asarray(z, dtype=complex)
    order = np.lexsort((-z.imag, z.real))
    return [(float(z[i].real), float(z[i].imag)) for i in order]


def char_poly(A: np.ndarray) -> np.ndarray:
    return np.real_if_close(np.poly(A)).real if A.size else np.array([1.0])


# ---------------------------------------------------------------------------------------------- Routh


def routh(coeffs, eps: float = 1e-6) -> dict:
    """Numeric Routh array. Handles a zero first element (ε replacement, flagged) and an all-zero row
    (replaced by the derivative of the auxiliary polynomial formed from the row above, flagged)."""
    c = np.trim_zeros(np.asarray(coeffs, dtype=float), "f")
    n = len(c) - 1
    width = n // 2 + 1
    tol = 1e-12 * max(1.0, float(np.max(np.abs(c))))
    rows = [np.zeros(width), np.zeros(width)]
    rows[0][: len(c[0::2])] = c[0::2]
    rows[1][: len(c[1::2])] = c[1::2]
    special: list[str] = []
    for i in range(1, n + 1):
        if i >= 2:
            a, b = rows[i - 2], rows[i - 1]
            new = np.zeros(width)
            for j in range(width - 1):
                new[j] = (b[0] * a[j + 1] - a[0] * b[j + 1]) / b[0]
            rows.append(new)
        r = rows[i]
        power = n - i
        if np.all(np.abs(r) <= tol) and power >= 0:
            above = rows[i - 1]
            p = power + 1
            deriv = np.zeros(width)
            for j in range(width):
                if p - 2 * j - 1 < 0:
                    break
                deriv[j] = above[j] * (p - 2 * j)
            rows[i] = deriv
            aux_terms = " + ".join(f"{above[j]:.6g}·s^{p - 2 * j}" for j in range(width) if p - 2 * j >= 0)
            special.append(f"row s^{power} was all zeros: replaced by d/ds of the auxiliary polynomial "
                           f"{aux_terms} (roots symmetric about the origin; poles on the jω axis are possible)")
        if abs(rows[i][0]) <= tol and i < n:
            rows[i][0] = eps
            special.append(f"zero first element in row s^{power}: replaced by ε = {eps:g} to continue")
    first = [float(r[0]) for r in rows[: n + 1]]
    signs = np.sign([f if abs(f) > tol else 0.0 for f in first])
    signs = signs[signs != 0]
    changes = int(np.sum(signs[1:] != signs[:-1])) if signs.size > 1 else 0
    return {"powers": list(range(n, -1, -1)), "rows": [list(map(float, r)) for r in rows[: n + 1]],
            "first_column": first, "sign_changes": changes, "special": special}


def routh_symbolic(den_coeffs: list[sp.Expr], K: sp.Symbol) -> list[list[sp.Expr]]:
    """Routh rows of den(s) + K (constant-term gain, single-unit LFC) with exact rationals."""
    c = list(den_coeffs)
    c[-1] = c[-1] + K
    n = len(c) - 1
    width = n // 2 + 1
    r0 = c[0::2] + [sp.Integer(0)] * (width - len(c[0::2]))
    r1 = c[1::2] + [sp.Integer(0)] * (width - len(c[1::2]))
    rows = [r0, r1]
    for _ in range(2, n + 1):
        a, b = rows[-2], rows[-1]
        new = [sp.simplify((b[0] * a[j + 1] - a[0] * b[j + 1]) / b[0]) for j in range(width - 1)] + [sp.Integer(0)]
        rows.append(new)
    return [[sp.expand(e) for e in r] for r in rows]


def exact(x: float) -> sp.Rational:
    return sp.Rational(repr(float(x))).limit_denominator(10**9)


# ---------------------------------------------------------------------------------------------- root locus


def root_locus(N: np.ndarray, Dn: np.ndarray, K_current: float, parameter: str, parameter_latex: str,
               samples: int = 240) -> dict:
    """Root locus of Dn(s) + K N(s) = 0 for K ≥ 0."""
    N = np.trim_zeros(np.asarray(N, float), "f")
    Dn = np.trim_zeros(np.asarray(Dn, float), "f")
    poles, zeros = np.roots(Dn), np.roots(N) if len(N) > 1 else np.array([])
    nm = len(poles) - len(zeros)
    centroid = float((poles.sum() - zeros.sum()).real / nm) if nm > 0 else None
    angles = [float((2 * q + 1) * 180 / nm) for q in range(nm)] if nm > 0 else []

    def K_of(s):
        return -np.polyval(Dn, s) / np.polyval(N, s)

    # breakaway / break-in: N Dn' − Dn N' = 0, valid where K(s) is real and positive
    dpoly = np.polysub(np.polymul(N, np.polyder(Dn)), np.polymul(Dn, np.polyder(N)))
    cand = np.roots(np.trim_zeros(dpoly, "f")) if len(np.trim_zeros(dpoly, "f")) > 1 else np.array([])
    brk, rej = [], []
    for s in cand:
        if abs(s.imag) > 1e-7 * max(1, abs(s)):
            continue
        k = K_of(s.real)
        (brk if (np.isfinite(k) and k.real > 0) else rej).append((float(s.real), float(np.real(k))))

    # jω crossings: Dn(jω) + K N(jω) = 0 with K real > 0  ⇔  Im(Dn(jω)·conj(N(jω))) = 0
    def poly_jw(p):
        # returns real and imaginary polynomials in ω of p(jω)
        deg = len(p) - 1
        re, im = np.zeros(deg + 1), np.zeros(deg + 1)
        for i, c in enumerate(p):
            k = deg - i
            j = [1, 1j, -1, -1j][k % 4]
            if j.real:
                re[i] = c * j.real
            else:
                im[i] = c * j.imag
        return re, im

    dr, di = poly_jw(Dn)
    nr, ni = poly_jw(N)
    imag = np.polysub(np.polymul(di, nr), np.polymul(dr, ni))
    crossings = []
    imag_t = np.trim_zeros(imag, "f")
    if len(imag_t) > 1:
        for w in np.roots(imag_t):
            if abs(w.imag) < 1e-7 and w.real > 1e-9:
                k = K_of(1j * w.real)
                if abs(k.imag) < 1e-6 * max(1, abs(k)) and k.real > 0:
                    crossings.append((float(w.real), float(k.real)))
    # K = 0 with a pole at the origin is not a crossing
    crossings = sorted({(round(w, 12), round(k, 12)) for w, k in crossings}, key=lambda t: t[1])

    # stable intervals between critical K values
    crit = sorted({0.0} | {k for _, k in crossings})
    edges = crit + [None]
    intervals = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        mid = (lo * 2 + 1) if hi is None else (lo + hi) / 2
        if hi is None and lo == 0:
            mid = 1.0
        stable = classify(np.roots(np.polyadd(Dn, mid * N))) == "stable"
        if stable:
            if intervals and intervals[-1][1] == lo:
                intervals[-1] = (intervals[-1][0], hi)
            else:
                intervals.append((lo, hi))

    k_top = max([K_current] + [k for _, k in crossings] + [b[1] for b in brk] + [1e-6])
    Ks = np.concatenate([[0.0], np.geomspace(max(k_top, 1e-6) * 1e-4, k_top * 3, samples - 1)])
    prev = None
    traj = []
    for k in Ks:
        r = np.roots(np.polyadd(Dn, k * N))
        if prev is not None and len(r) == len(prev):
            cost = np.abs(prev[:, None] - r[None, :])
            _, col = linear_sum_assignment(cost)
            r = r[col]
        traj.append(r)
        prev = r
    traj = np.array(traj)
    branches = [[(float(z.real), float(z.imag)) for z in traj[:, b]] for b in range(traj.shape[1])]
    return {
        "parameter": parameter, "parameter_latex": parameter_latex, "K_current": float(K_current),
        "ol_poles": pairs(poles), "ol_zeros": pairs(zeros), "centroid": centroid, "asymptote_angles_deg": angles,
        "breakaway": [{"re": s, "im": 0.0, "K": k} for s, k in sorted(brk)],
        "breakaway_rejected": [s for s, _ in sorted(rej)],
        "crossings": [{"re": 0.0, "im": w, "K": k} for w, k in crossings],
        "stable_intervals": intervals, "K_samples": Ks.tolist(), "branches": branches,
        "current_poles": pairs(np.roots(np.polyadd(Dn, K_current * N))),
    }


# ---------------------------------------------------------------------------------------------- polynomials


def lfc_polys(m: LinearModel, area_id: str) -> tuple[np.ndarray, np.ndarray, list[str]] | None:
    """Loop polynomials of a single-area primary loop: Dn(s) + μ N(s), μ = 1 at the current droops.
    Dn = (2H s + D) Π(1 + Tg s)(1 + Tt s);  N = Σ (1/R_iB) Π_{j≠i}(1 + Tg_j s)(1 + Tt_j s)."""
    sc = m.sc
    area = next(a for a in sc.areas if a.id == area_id)
    units = [u for u in sc.units if u.area_id == area_id]
    on = [u for u in units if u.primary_control]
    if not on:
        return None
    fac = {u.id: np.polymul([u.Tg_s, 1.0], [u.Tt_s, 1.0]) for u in units}
    Pi = np.array([1.0])
    for u in units:
        Pi = np.polymul(Pi, fac[u.id])
    Dn = np.polymul([2 * m.H_a[area_id], area.D_pu], Pi)
    N = np.array([0.0])
    for u in on:
        term = np.array([1.0 / m.R_B[u.id]])
        for v in units:
            if v.id != u.id:
                term = np.polymul(term, fac[v.id])
        N = np.polyadd(N, term)
    return Dn, np.trim_zeros(N, "f"), [u.id for u in on]


def tf_latex(num, den, var="s", digits=5) -> str:
    def poly(c):
        c = np.trim_zeros(np.asarray(c, float), "f")
        deg = len(c) - 1
        terms = []
        for i, a in enumerate(c):
            k = deg - i
            if abs(a) < 1e-14:
                continue
            mag = f"{abs(a):.{digits}g}"
            if k > 0 and abs(abs(a) - 1) < 1e-12:
                mag = ""
            pw = "" if k == 0 else (var if k == 1 else f"{var}^{{{k}}}")
            sign = "-" if a < 0 else "+"
            terms.append((sign, f"{mag}{pw}" if mag or pw else "1"))
        if not terms:
            return "0"
        s = ("-" if terms[0][0] == "-" else "") + terms[0][1]
        for sign, t in terms[1:]:
            s += f" {sign} {t}"
        return s
    return rf"\dfrac{{{poly(num)}}}{{{poly(den)}}}"


def ss_tf(m: LinearModel, inp: str, out: str) -> tuple[np.ndarray, np.ndarray]:
    from scipy.signal import ss2tf
    n = m.n_lfc
    A = m.A_lfc
    B = m.B[:n, m.iu[inp]].reshape(-1, 1)
    C = np.zeros((1, n))
    C[0, m.ix[out]] = 1.0
    num, den = ss2tf(A, B, C, np.zeros((1, 1)))
    num = np.trim_zeros(np.where(np.abs(num[0]) < 1e-12 * np.max(np.abs(num[0]) + 1e-300), 0, num[0]), "f")
    return (num if num.size else np.array([0.0])), den


# ---------------------------------------------------------------------------------------------- steady state


def steady_state(m: LinearModel, stability: str) -> dict:
    sc = m.sc
    SB, f0 = sc.base_mva, sc.f0_hz
    if stability != "stable":
        return {"valid": False, "reason": f"no steady state: the closed loop is {stability}"}
    u = input_at(m, max([e.t_s for e in sc.events] + [0.0]))
    try:
        x = -np.linalg.solve(m.A, m.B @ u)
    except np.linalg.LinAlgError:
        return {"valid": False, "reason": "state matrix is singular"}
    areas, units = [], []
    for a in sc.areas:
        w = float(x[m.ix[f"{a.id}.w"]])
        ace = None
        if len(sc.areas) == 2:
            p12 = float(x[m.ix["p12"]])
            ace = (p12 if a.id == sc.areas[0].id else -p12) + m.bias[a.id] * w
        elif a.agc_enabled:
            ace = w
        areas.append({"area_id": a.id, "beta_pu": m.beta[a.id], "w_pu": w, "df_hz": w * f0, "f_hz": f0 * (1 + w),
                      "load_relief_mw": -a.D_pu * w * SB, "ace_pu": ace})
    for un in sc.units:
        dP = float(x[m.ix[f"{un.id}.Pm"]]) * SB
        units.append({"unit_id": un.id, "R_common_pu": m.R_B[un.id], "dP_mw": dP, "P_mw": un.p0_mw + dP,
                      "over_capability": un.p0_mw + dP > un.p_max_mw + 1e-9 or un.p0_mw + dP < -1e-9})
    resid = 0.0
    for a in sc.areas:
        gen = sum(x[m.ix[f"{un.id}.Pm"]] for un in sc.units if un.area_id == a.id)
        resid += gen - u[m.iu[f"{a.id}.PL"]] - a.D_pu * x[m.ix[f"{a.id}.w"]]
    # a V_t steady state exists only where that unit's AVR loop is stable (the AVR does not feed the LFC states)
    vt = {un.id: float(x[m.ix[f"{un.id}.Vt"]]) for un in sc.units
          if classify(np.linalg.eigvals(m.avr_block(un.id))) == "stable"}
    return {"valid": True, "areas": areas, "units": units,
            "p12_mw": float(x[m.ix["p12"]]) * SB if len(sc.areas) == 2 else None,
            "balance_residual_mw": float(resid) * SB, "avr_vt_pu": vt}


# ---------------------------------------------------------------------------------------------- metrics


def response_metrics(t: np.ndarray, y: np.ndarray, y_ss: float | None, band: float = 0.02) -> dict:
    """Nadir/peak deviation, overshoot and 2 % settling time of a deviation signal y(t) starting at y(0).
    Settling time is None when the run never enters and stays in the band (or no steady state exists)."""
    y = np.asarray(y, float)
    t = np.asarray(t, float)
    y0 = y[0]
    k = int(np.argmax(np.abs(y - y0)))
    out = {"peak_dev": float(y[k] - y0), "t_peak_s": float(t[k]), "overshoot_pct": None, "settling_time_s": None,
           "final_value": y_ss}
    if y_ss is None:
        return out
    if np.max(np.abs(y - y0)) < 1e-12 and abs(y_ss - y0) < 1e-12:
        out["peak_dev"] = 0.0
        return out  # flat signal: no step applied, metrics are undefined
    change = y_ss - y0
    if abs(change) > 1e-12:
        over = (y[k] - y_ss) / change
        out["overshoot_pct"] = float(max(0.0, over) * 100) if np.sign(y[k] - y0) == np.sign(change) else 0.0
        tol = band * abs(change)
    else:
        tol = band * abs(y[k] - y0) if abs(y[k] - y0) > 0 else 1e-12
    outside = np.where(np.abs(y - y_ss) > tol)[0]
    if outside.size == 0:
        out["settling_time_s"] = float(t[0])
    elif outside[-1] < len(y) - 1:
        out["settling_time_s"] = float(t[outside[-1] + 1])
    return out


def horizon(eigs: np.ndarray, lo: float = 20.0, hi: float = 300.0) -> float:
    """Simulation length long enough to show settling: 8 time constants of the slowest stable mode."""
    re = np.asarray(eigs, complex).real
    re = re[re < -1e-9]
    if re.size == 0:
        return lo
    return float(min(hi, max(lo, 8.0 / np.min(np.abs(re)))))


def eig_condition(A: np.ndarray) -> float | None:
    try:
        _, V = np.linalg.eig(A)
        c = float(np.linalg.cond(V))
        return c if math.isfinite(c) and c < 1e300 else None
    except np.linalg.LinAlgError:
        return None
