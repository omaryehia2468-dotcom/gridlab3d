"""Independent verification of the classroom exercises (lecture PDF pp.10-14, 18-19, 25).

This script does NOT import the GridLab backend. It re-derives every target from the transcribed inputs with
SymPy (exact rational arithmetic) and NumPy, writes the results to backend/tests/targets/class_targets.json,
and compares them with the values stated in docs/spec/CLASSROOM_SCENARIOS.md and in the lecture.

Run:  backend/.venv/Scripts/python scripts/verify_class_exercises.py
Exit code 0 = every comparison within tolerance; 1 = at least one mismatch (printed, never edited away).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import sympy as sp

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backend" / "tests" / "targets" / "class_targets.json"
s, K = sp.symbols("s K")
R_ = sp.Rational
checks: list[tuple[str, float, float, float]] = []  # (name, computed, stated, abs tol)


def check(name: str, computed, stated, tol: float) -> None:
    checks.append((name, float(computed), float(stated), tol))


def routh(coeffs: list[sp.Expr]) -> list[list[sp.Expr]]:
    """Routh array for a polynomial given by descending coefficients (symbolic allowed)."""
    n = len(coeffs)
    rows = [coeffs[0::2], coeffs[1::2]]
    width = len(rows[0])
    rows = [r + [0] * (width - len(r)) for r in rows]
    for _ in range(n - 2):
        a, b = rows[-2], rows[-1]
        new = [sp.simplify((b[0] * a[j + 1] - a[0] * b[j + 1]) / b[0]) for j in range(width - 1)] + [0]
        rows.append(new)
    return rows


# ---------------------------------------------------------------- Example A (isolated station)
H, Tg, Tt, L, f0 = R_(5), R_(1, 5), R_(1, 2), R_(4, 5), 60
ol_den = sp.expand((2 * H * s + L) * (1 + Tg * s) * (1 + Tt * s))
char = sp.Poly(sp.expand(ol_den + K), s)
lead = char.LC()
char_monic = [sp.nsimplify(c / lead) for c in char.all_coeffs()]  # s^3 + 7.08 s^2 + 10.56 s + 0.8 + K
rt = routh(char_monic)
s1_row = sp.simplify(rt[2][0])
K_crit = sp.solve(sp.Eq(s1_row, 0), K)[0]
w_cross = sp.sqrt(char_monic[2])
ol_poles = sorted(float(r) for r in sp.solve(ol_den, s))
centroid = sum(ol_poles) / 3
dKds = sp.diff(-sp.expand(ol_den / lead), s)
bp = sorted(float(r) for r in sp.solve(dKds, s))
# a valid breakaway lies on the real-axis locus segment between -0.08 and -2 with K > 0
Kfun = sp.lambdify(s, -sp.expand(ol_den / lead))
breakaway = [b for b in bp if -2 < b < -0.08 and Kfun(b) > 0]

R_A = R_(1, 20)
T_cl = sp.cancel(((1 + Tg * s) * (1 + Tt * s)) / (ol_den + 1 / R_A))
num_cl, den_cl = sp.fraction(T_cl)
den_poly = sp.Poly(den_cl, s)
num_poly = sp.Poly(num_cl, s)
scale = den_poly.LC()
den_c = [float(c / scale) for c in den_poly.all_coeffs()]
num_c = [float(c / scale) for c in num_poly.all_coeffs()]
dPL = R_(1, 5)
w_ss = sp.limit(s * T_cl * (-dPL / s), s, 0)
poles_cl = np.roots(den_c)

# Partial fractions of dW(s) in Hz with input -0.2*60/s (lecture p.12 / MATLAB p.13)
dW = T_cl * (-dPL * f0) / s
res_A = complex(sp.limit(sp.cancel(dW * s), s, 0))
# simple poles: residue = N(p) / D'(p)
num_full, den_full = (sp.Poly(x, s) for x in sp.fraction(sp.cancel(dW)))
n_c = [complex(c) for c in num_full.all_coeffs()]
d_c = [complex(c) for c in den_full.diff(s).all_coeffs()]
pf = {complex(p): complex(np.polyval(n_c, p) / np.polyval(d_c, p)) for p in poles_cl}
real_pole = min(poles_cl.real)
p_cplx = [p for p in poles_cl if abs(p.imag) > 1e-9 and p.imag > 0][0]
B_res = [v for k, v in pf.items() if abs(k - real_pole) < 1e-6][0].real
k_res = [v for k, v in pf.items() if abs(k - p_cplx) < 1e-6][0]

A_targets = {
    "char_poly_monic": [float(c.subs(K, 0)) for c in char_monic],
    "routh_rows": [[str(sp.nsimplify(e)) for e in row] for row in rt],
    "K_crit": float(K_crit),
    "R_crit_pu": float(1 / K_crit),
    "omega_cross_rad_s": float(w_cross),
    "third_pole_at_K_crit": -float(char_monic[1]),
    "open_loop_poles": ol_poles,
    "asymptote_centroid": centroid,
    "asymptote_angles_deg": [60, 180, 300],
    "dKds_roots": bp,
    "breakaway_valid": breakaway,
    "R_response": float(R_A),
    "cltf_num": num_c,
    "cltf_den": den_c,
    "dPL_pu": float(dPL),
    "w_ss_pu": float(w_ss),
    "df_ss_Hz": float(w_ss * f0),
    "f_ss_Hz": float(f0 + w_ss * f0),
    "closed_loop_poles_R005": [[p.real, p.imag] for p in poles_cl],
    "pf_Hz": {"A": res_A.real, "B": B_res, "k_mag": abs(k_res), "k_angle_deg": float(np.degrees(np.angle(k_res)))},
}
check("A K_crit", K_crit, 73.9648, 1e-4)
check("A R_crit", 1 / K_crit, 0.01352, 1e-5)
check("A omega cross", w_cross, 3.25, 0.01)
check("A centroid", centroid, -2.36, 1e-9)
check("A breakaway", breakaway[0], -0.928, 0.001)
check("A dK/ds rejected root", bp[0], -3.792, 0.001)
check("A cltf den a2", den_c[1], 7.08, 1e-9)
check("A cltf den a0", den_c[3], 20.8, 1e-9)
check("A cltf num s^2", num_c[0], 0.1, 1e-9)
check("A w_ss", w_ss, -0.0096153846, 1e-9)
check("A df Hz (exact)", w_ss * f0, -0.57692308, 1e-7)
check("A f_ss Hz", f0 + w_ss * f0, 59.42307692, 1e-7)
check("A real CL pole (MATLAB)", real_pole, -5.8863, 1e-4)
check("A complex pole re", p_cplx.real, -0.5968, 1e-4)
check("A complex pole im", p_cplx.imag, 1.7825, 1e-4)
check("A residue A (Hz)", res_A.real, -0.5769, 1e-4)
check("A residue B (Hz)", B_res, 0.0225, 1e-4)
check("A |k|", abs(k_res), 0.346, 1e-3)
check("A angle k (deg)", np.degrees(np.angle(k_res)), 36.695, 0.01)

# ---------------------------------------------------------------- Example B (two units, one area)
SB = 1000
units = [{"S": 600, "R_own": R_(6, 100), "P0": 500}, {"S": 500, "R_own": R_(4, 100), "P0": 400}]
for u in units:
    u["R_common"] = u["R_own"] * SB / u["S"]
dPL_B = R_(90, SB)
B_out = {}
for D_case in (R_(0), R_(3, 2)):
    beta = D_case + sum(1 / u["R_common"] for u in units)
    w = -dPL_B / beta
    dP = [-w / u["R_common"] * SB for u in units]
    relief = -(D_case * w) * SB  # load reduction caused by frequency drop, MW
    key = f"D={float(D_case)}"
    B_out[key] = {
        "R_common": [float(u["R_common"]) for u in units],
        "w_ss_pu": float(w), "df_Hz": float(w * f0), "f_Hz": float(f0 + w * f0),
        "dP_MW": [float(x) for x in dP],
        "P_final_MW": [float(u["P0"] + x) for u, x in zip(units, dP)],
        "load_relief_MW": float(relief),
        "actual_load_MW": float(900 + 90 - relief),
        "power_balance_residual_MW": float(sum(dP) - (90 - relief)),
    }
b0, b15 = B_out["D=0.0"], B_out["D=1.5"]
check("B R1 common", b0["R_common"][0], 0.10, 1e-12)
check("B R2 common", b0["R_common"][1], 0.08, 1e-12)
check("B D=0 w", b0["w_ss_pu"], -0.004, 1e-12)
check("B D=0 df", b0["df_Hz"], -0.24, 1e-12)
check("B D=0 dP1", b0["dP_MW"][0], 40, 1e-9)
check("B D=0 dP2", b0["dP_MW"][1], 50, 1e-9)
check("B D=1.5 w", b15["w_ss_pu"], -0.00375, 1e-12)
check("B D=1.5 f", b15["f_Hz"], 59.775, 1e-9)
check("B D=1.5 dP1", b15["dP_MW"][0], 37.5, 1e-9)
check("B D=1.5 dP2", b15["dP_MW"][1], 46.875, 1e-9)
check("B D=1.5 relief", b15["load_relief_MW"], 5.625, 1e-9)
check("B D=1.5 actual load", b15["actual_load_MW"], 984.375, 1e-9)
check("B power balance D=0", b0["power_balance_residual_MW"], 0, 1e-9)
check("B power balance D=1.5", b15["power_balance_residual_MW"], 0, 1e-9)

# ---------------------------------------------------------------- Example C (two areas, primary only, steady state)
a1 = {"R": R_(5, 100), "D": R_(6, 10)}
a2 = {"R": R_(625, 10000), "D": R_(9, 10)}
beta1 = 1 / a1["R"] + a1["D"]
beta2 = 1 / a2["R"] + a2["D"]
dPL1 = R_(1875, 10000)
wC = -dPL1 / (beta1 + beta2)
p12 = -dPL1 - beta1 * wC  # area-1 balance at steady state: dPm1 - dPL1 - D1 w - p12 = 0
p12_alt = beta2 * wC      # area-2 balance: dPm2 - D2 w + p12 = 0 -> p12 = beta2 * w
C_out = {
    "beta": [float(beta1), float(beta2)], "w_ss_pu": float(wC), "f_Hz": float(f0 + wC * f0),
    "dPm_MW": [float(-wC / a1["R"] * SB), float(-wC / a2["R"] * SB)],
    "load_relief_MW": [float(-a1["D"] * wC * SB), float(-a2["D"] * wC * SB)],
    "p12_pu": float(p12), "p12_MW": float(p12 * SB),
    "p12_area2_balance_pu": float(p12_alt),
    "note": "Steady state is independent of Ps (any Ps > 0). Dynamic Ps convention is AMB-12 (open).",
}
check("C beta1", beta1, 20.6, 1e-12)
check("C beta2", beta2, 16.9, 1e-12)
check("C w_ss", wC, -0.005, 1e-12)
check("C f", f0 + wC * f0, 59.7, 1e-9)
check("C dPm1 MW", C_out["dPm_MW"][0], 100, 1e-9)
check("C dPm2 MW", C_out["dPm_MW"][1], 80, 1e-9)
check("C relief1 MW", C_out["load_relief_MW"][0], 3.0, 1e-9)
check("C relief2 MW", C_out["load_relief_MW"][1], 4.5, 1e-9)
check("C p12 MW", p12 * SB, -84.5, 1e-9)
check("C p12 both area balances agree", p12 - p12_alt, 0, 1e-12)

# ---------------------------------------------------------------- report
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"generated_by": "scripts/verify_class_exercises.py",
                           "A": A_targets, "B": B_out, "C": C_out}, indent=2), encoding="utf-8")
bad = 0
for name, got, want, tol in checks:
    ok = abs(got - want) <= tol
    bad += not ok
    print(f"{'OK  ' if ok else 'FAIL'} {name:34s} computed={got:+.8g} stated={want:+.8g} tol={tol:g}")
print(f"\n{len(checks) - bad}/{len(checks)} comparisons within tolerance. Targets written to {OUT.relative_to(ROOT)}")
sys.exit(1 if bad else 0)
