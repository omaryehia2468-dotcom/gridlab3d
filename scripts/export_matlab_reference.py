"""Export the GridLab 3D solver's results for the MATLAB cross-check (matlab/gridlab_verify.m).

For each preset it writes the preset data, the steady state, the closed-loop poles, the critical gain (one-unit
presets), the time-response metrics and the simulated time series to matlab/gridlab_reference.json.
MATLAB rebuilds every model on its own from block diagrams (Control System Toolbox) and compares.

Usage: backend/.venv/Scripts/python.exe scripts/export_matlab_reference.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.scenarios import ADVANCED, FUNDAMENTALS  # noqa: E402
from app.solvers import service  # noqa: E402

# preset id -> simulated horizon (s); long enough for each response to settle
CASES = {"A": 20.0, "B": 20.0, "B-D1.5": 20.0, "C": 30.0, "C-AGC": 120.0, "A-AGC": 30.0, "S-AVR": 10.0}
DT = 0.01
KEEP = ("f_hz.", "dPm_mw.", "p12_mw", "ace_pu.", "Vt_pu.")


def main() -> None:
    presets = {p.id: p for p in FUNDAMENTALS + ADVANCED}
    out = {"generated_by": "scripts/export_matlab_reference.py", "dt_s": DT, "cases": {}}
    for pid, horizon in CASES.items():
        sc = presets[pid]
        a = service.analyze(sc)
        sim = service.simulate(sc, duration=horizon, dt=DT, include_states=False)
        ss = a.steady_state
        case = {
            "id": pid,
            "title": sc.title,
            "scenario": sc.model_dump(mode="json"),
            "stability": a.stability,
            "poles": [[re, im] for re, im in a.poles],
            "K_crit": (a.root_locus.crossings[0].K if a.root_locus and a.root_locus.crossings else None),
            "omega_cross": (a.root_locus.crossings[0].im if a.root_locus and a.root_locus.crossings else None),
            "steady": {
                "valid": ss.valid,
                "areas": {x.area_id: {"w_pu": x.w_pu, "f_hz": x.f_hz, "relief_mw": x.load_relief_mw} for x in ss.areas},
                "units": {x.unit_id: {"dP_mw": x.dP_mw} for x in ss.units},
                "p12_mw": ss.p12_mw,
                "avr_vt_pu": ss.avr_vt_pu,
            },
            "metrics": a.metrics,
            "avr_poles": {k: [[re, im] for re, im in v] for k, v in service.avr_info(service.build(sc))[1].items()},
            "t_s": sim.t_s,
            "series": {s.name: s.values for s in sim.series if s.name.startswith(KEEP)},
        }
        out["cases"][pid] = case
    dst = ROOT / "matlab" / "gridlab_reference.json"
    dst.parent.mkdir(exist_ok=True)
    dst.write_text(json.dumps(out), encoding="utf-8")
    print(f"{len(out['cases'])} cases -> {dst.relative_to(ROOT)} ({dst.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
