"""Solver regression against the independent class targets (scripts/verify_class_exercises.py → class_targets.json).

The solver never reads class_targets.json; only these tests do.
"""
import json
from pathlib import Path

import numpy as np
import pytest
import sympy as sp

from app.scenarios import PRESET_A, PRESET_B, PRESET_B_D15, PRESET_C
from app.schemas import Area
from app.solvers import service

T = json.loads((Path(__file__).parent / "targets" / "class_targets.json").read_text())
TA, TB, TC = T["A"], T["B"], T["C"]


@pytest.fixture(scope="module")
def ra():
    return service.analyze(PRESET_A)


def test_A_steady_state_matches_target(ra):
    a = ra.steady_state.areas[0]
    assert a.w_pu == pytest.approx(TA["w_ss_pu"], rel=1e-9)
    assert a.df_hz == pytest.approx(TA["df_ss_Hz"], rel=1e-9)
    assert a.f_hz == pytest.approx(TA["f_ss_Hz"], rel=1e-12)


def test_A_closed_loop_poles_match_target(ra):
    key = lambda z: (z.real, z.imag)  # noqa: E731
    got = sorted((complex(*p) for p in ra.poles), key=key)
    want = sorted((complex(*p) for p in TA["closed_loop_poles_R005"]), key=key)
    assert np.allclose(got, want, atol=1e-9)
    assert ra.char_poly == pytest.approx(TA["cltf_den"], rel=1e-9)
    tl = next(t for t in ra.transfer_functions if t.name == "T_load")
    assert tl.num == pytest.approx(TA["cltf_num"]) and tl.den == pytest.approx(TA["cltf_den"])


def test_A_routh_boundary_matches_target(ra):
    K = sp.Symbol("K")
    for got_row, want_row in zip(ra.routh.symbolic_rows, TA["routh_rows"]):
        for g, w in zip(got_row, want_row):
            assert sp.simplify(sp.sympify(g, locals={"K": K}) - sp.sympify(w, locals={"K": K})) == 0
    rl = ra.root_locus
    assert rl.crossings[0].K == pytest.approx(TA["K_crit"], abs=1e-9)
    assert rl.crossings[0].im == pytest.approx(TA["omega_cross_rad_s"], rel=1e-9)
    assert rl.stable_intervals[0][1] == pytest.approx(TA["K_crit"], abs=1e-9)


def test_A_root_locus_geometry(ra):
    rl = ra.root_locus
    assert sorted(p[0] for p in rl.ol_poles) == pytest.approx(sorted(TA["open_loop_poles"]))
    assert rl.centroid == pytest.approx(TA["asymptote_centroid"])
    assert sorted(rl.asymptote_angles_deg) == pytest.approx(TA["asymptote_angles_deg"])
    assert [b.re for b in rl.breakaway] == pytest.approx(TA["breakaway_valid"])
    rejected = set(np.round(TA["dKds_roots"], 9)) - set(np.round(TA["breakaway_valid"], 9))
    assert rl.breakaway_rejected == pytest.approx(sorted(rejected))


def test_A_partial_fractions_in_hz(ra):
    pf = next(s for s in ra.steps if s.title.startswith("Partial fractions"))
    want = TA["pf_Hz"]
    for v in (want["A"], want["B"], want["k_mag"], want["k_angle_deg"]):
        assert f"{v:.5g}" in pf.latex


@pytest.mark.parametrize("sc,key", [(PRESET_B, "D=0.0"), (PRESET_B_D15, "D=1.5")])
def test_B_load_sharing_matches_target(sc, key):
    r = service.analyze(sc)
    t = TB[key]
    a = r.steady_state.areas[0]
    assert a.w_pu == pytest.approx(t["w_ss_pu"], rel=1e-9)
    assert a.f_hz == pytest.approx(t["f_Hz"], rel=1e-12)
    assert [u.dP_mw for u in r.steady_state.units] == pytest.approx(t["dP_MW"], rel=1e-9)
    assert [u.P_mw for u in r.steady_state.units] == pytest.approx(t["P_final_MW"], rel=1e-9)
    assert [u.R_common_pu for u in r.steady_state.units] == pytest.approx(t["R_common"])
    assert a.load_relief_mw == pytest.approx(t["load_relief_MW"], abs=1e-9)
    assert r.steady_state.balance_residual_mw == pytest.approx(0, abs=1e-9)


@pytest.mark.parametrize("conv", ["lecture_pu_speed", "physical_per_rad"])
def test_C_steady_state_matches_target_for_either_convention(conv):
    sc = PRESET_C.model_copy(update={"tie_lines": [PRESET_C.tie_lines[0].model_copy(update={"convention": conv})]})
    r = service.analyze(sc)
    assert r.stability == "stable"
    assert [a.beta_pu for a in r.steady_state.areas] == pytest.approx(TC["beta"])
    assert all(a.f_hz == pytest.approx(TC["f_Hz"], rel=1e-12) for a in r.steady_state.areas)
    assert [u.dP_mw for u in r.steady_state.units] == pytest.approx(TC["dPm_MW"], rel=1e-9)
    assert [a.load_relief_mw for a in r.steady_state.areas] == pytest.approx(TC["load_relief_MW"], rel=1e-9)
    assert r.steady_state.p12_mw == pytest.approx(TC["p12_MW"], rel=1e-9)


def test_base_invariance():
    """Re-express example A on a 1000 MVA base: D scales with the base; Hz and MW must not change."""
    a = service.analyze(PRESET_A)
    sc = PRESET_A.model_copy(update={
        "base_mva": 1000.0, "areas": [Area(id="a1", name="Isolated area", D_pu=0.8 * 250 / 1000, load0_mw=150)]})
    b = service.analyze(sc)
    assert b.steady_state.areas[0].f_hz == pytest.approx(a.steady_state.areas[0].f_hz, rel=1e-12)
    assert b.steady_state.units[0].dP_mw == pytest.approx(a.steady_state.units[0].dP_mw, rel=1e-9)
    assert np.allclose(sorted(np.array(b.poles)[:, 0]), sorted(np.array(a.poles)[:, 0]), atol=1e-9)
    fa = next(s.values for s in a.response.series if s.name == "f_hz.a1")
    fb = next(s.values for s in b.response.series if s.name == "f_hz.a1")
    assert np.allclose(fa, fb, atol=1e-9)
