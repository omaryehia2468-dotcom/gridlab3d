"""Independent targets (scripts/verify_class_exercises.py) vs. lecture values and preset inputs.

These tests check the *targets* and the *preset data*. They do not exercise a solver (none exists in M1).
"""
import json
from pathlib import Path

import pytest

from app.scenarios import PRESET_A, PRESET_B, PRESET_B_D15, PRESET_C

T = json.loads((Path(__file__).parent / "targets" / "class_targets.json").read_text(encoding="utf-8"))
approx = pytest.approx


def test_preset_a_inputs_match_lecture_p10():
    u, a = PRESET_A.units[0], PRESET_A.areas[0]
    assert (u.H_s, u.Tg_s, u.Tt_s, u.R_pu_own, a.D_pu) == (5, 0.2, 0.5, 0.05, 0.8)
    assert PRESET_A.events[0].dP_mw / PRESET_A.base_mva == approx(T["A"]["dPL_pu"])


def test_preset_a_targets():
    A = T["A"]
    assert A["char_poly_monic"] == approx([1, 7.08, 10.56, 0.8])
    assert A["K_crit"] == approx(73.9648, abs=1e-6)
    assert A["omega_cross_rad_s"] == approx(10.56 ** 0.5)
    assert A["breakaway_valid"] == approx([-0.928358], abs=1e-5)
    assert A["f_ss_Hz"] == approx(59.42307692, abs=1e-7)
    assert A["pf_Hz"]["k_angle_deg"] == approx(36.695, abs=0.01)


def test_preset_b_inputs_and_targets():
    assert [u.rating_mva for u in PRESET_B.units] == [600, 500]
    assert [u.R_pu_own for u in PRESET_B.units] == [0.06, 0.04]
    assert PRESET_B.areas[0].D_pu == 0 and PRESET_B_D15.areas[0].D_pu == 1.5
    b0, b15 = T["B"]["D=0.0"], T["B"]["D=1.5"]
    assert b0["P_final_MW"] == approx([540, 450])
    assert b15["P_final_MW"] == approx([537.5, 446.875])
    assert b15["actual_load_MW"] == approx(984.375)


def test_preset_c_inputs_and_targets():
    a1, a2 = PRESET_C.areas
    g1, g2 = PRESET_C.units
    assert (g1.R_pu_own, a1.D_pu, g1.H_s, g2.R_pu_own, a2.D_pu, g2.H_s) == (0.05, 0.6, 5, 0.0625, 0.9, 4)
    C = T["C"]
    assert C["f_Hz"] == approx(59.7)
    assert C["p12_MW"] == approx(-84.5)
