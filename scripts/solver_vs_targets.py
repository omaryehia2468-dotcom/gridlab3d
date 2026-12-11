"""Print a Markdown table: solver output vs the independent class targets (for reviews and the report).
Run: backend/.venv/Scripts/python scripts/solver_vs_targets.py
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.scenarios import PRESET_A, PRESET_B, PRESET_B_D15, PRESET_C  # noqa: E402
from app.solvers import service  # noqa: E402

T = json.loads((ROOT / "backend/tests/targets/class_targets.json").read_text())
rows = []


def row(case, qty, solver, target, lecture):
    err = abs(solver - target)
    rows.append(f"| {case} | {qty} | {solver:.6g} | {target:.6g} | {lecture} | {err:.1e} |")


a = service.analyze(PRESET_A)
A = a.steady_state.areas[0]
row("A", "Δω_ss (pu)", A.w_pu, T["A"]["w_ss_pu"], "−0.0096")
row("A", "f_ss (Hz)", A.f_hz, T["A"]["f_ss_Hz"], "59.424")
row("A", "K_crit", a.root_locus.crossings[0].K, T["A"]["K_crit"], "73.965")
row("A", "ω at jω crossing (rad/s)", a.root_locus.crossings[0].im, T["A"]["omega_cross_rad_s"], "3.25")
row("A", "breakaway (s)", a.root_locus.breakaway[0].re, T["A"]["breakaway_valid"][0], "−0.928")
row("A", "centroid", a.root_locus.centroid, T["A"]["asymptote_centroid"], "−2.36")
p = sorted(a.poles)
row("A", "real CL pole", p[0][0], T["A"]["closed_loop_poles_R005"][0][0], "−5.8863 (MATLAB)")
row("A", "complex CL pole, Re", p[1][0], T["A"]["closed_loop_poles_R005"][1][0], "−0.5968")
row("A", "complex CL pole, |Im|", abs(p[1][1]), abs(T["A"]["closed_loop_poles_R005"][1][1]), "1.7825")
for sc, key, lec in [(PRESET_B, "D=0.0", ("59.76", "40", "50", "0")), (PRESET_B_D15, "D=1.5", ("59.775", "37.5", "46.875", "5.625"))]:
    r = service.analyze(sc)
    t = T["B"][key]
    row(f"B ({key})", "f (Hz)", r.steady_state.areas[0].f_hz, t["f_Hz"], lec[0])
    row(f"B ({key})", "ΔP₁ (MW)", r.steady_state.units[0].dP_mw, t["dP_MW"][0], lec[1])
    row(f"B ({key})", "ΔP₂ (MW)", r.steady_state.units[1].dP_mw, t["dP_MW"][1], lec[2])
    row(f"B ({key})", "load relief (MW)", r.steady_state.areas[0].load_relief_mw, t["load_relief_MW"], lec[3])
c = service.analyze(PRESET_C)
row("C", "β₁ (pu)", c.steady_state.areas[0].beta_pu, T["C"]["beta"][0], "20.6")
row("C", "β₂ (pu)", c.steady_state.areas[1].beta_pu, T["C"]["beta"][1], "16.9")
row("C", "f (Hz)", c.steady_state.areas[0].f_hz, T["C"]["f_Hz"], "59.7")
row("C", "ΔP_m1 (MW)", c.steady_state.units[0].dP_mw, T["C"]["dPm_MW"][0], "100")
row("C", "ΔP_m2 (MW)", c.steady_state.units[1].dP_mw, T["C"]["dPm_MW"][1], "80")
row("C", "relief area 1 (MW)", c.steady_state.areas[0].load_relief_mw, T["C"]["load_relief_MW"][0], "3")
row("C", "relief area 2 (MW)", c.steady_state.areas[1].load_relief_mw, T["C"]["load_relief_MW"][1], "4.5")
row("C", "ΔP₁₂ (MW)", c.steady_state.p12_mw, T["C"]["p12_MW"], "−84.5")
print("| Case | Quantity | Solver | Independent target | Lecture (as written) | abs. diff |")
print("|---|---|---|---|---|---|")
print("\n".join(rows))
