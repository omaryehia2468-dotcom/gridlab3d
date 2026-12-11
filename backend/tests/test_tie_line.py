"""P_s derived from line data (lecture pp.22–23, ASSUMPTIONS A-37)."""
import math

import pytest
from pydantic import ValidationError

from app.scenarios import PRESET_C
from app.schemas import Scenario, tie_operating_point
from app.solvers.service import analyze


def _with_tie(**tie):
    data = PRESET_C.model_dump()
    data["tie_lines"] = [{"from_area": "a1", "to_area": "a2", **tie}]
    return Scenario.model_validate(data)


def test_preset_keeps_given_ps():
    Ps, d0, pmax = tie_operating_point(PRESET_C.tie_lines[0], PRESET_C.base_mva)
    assert Ps == 2.0 and d0 is None and pmax is None


def test_zero_flow_gives_e1e2_over_x():
    sc = _with_tie(X12_pu=0.5)
    Ps, d0, pmax = tie_operating_point(sc.tie_lines[0], sc.base_mva)
    assert Ps == pytest.approx(2.0, abs=1e-12)  # same P_s as the lecture's Example C
    assert d0 == 0.0
    assert pmax == pytest.approx(2.0 * sc.base_mva)


def test_scheduled_flow_lowers_ps():
    sc = _with_tie(X12_pu=0.5, p12_0_mw=0.5 * PRESET_C.base_mva)  # sin δ = 0.5 · 0.5 / 1 = 0.25
    Ps, d0, _ = tie_operating_point(sc.tie_lines[0], sc.base_mva)
    assert d0 == pytest.approx(math.asin(0.25))
    assert Ps == pytest.approx(2.0 * math.cos(math.asin(0.25)))


def test_flow_sign_does_not_change_ps():
    a = _with_tie(X12_pu=0.4, p12_0_mw=300)
    b = _with_tie(X12_pu=0.4, p12_0_mw=-300)
    pa, da, _ = tie_operating_point(a.tie_lines[0], a.base_mva)
    pb, db, _ = tie_operating_point(b.tie_lines[0], b.base_mva)
    assert pa == pytest.approx(pb) and da == pytest.approx(-db)


def test_flow_beyond_limit_rejected():
    with pytest.raises(ValidationError, match="steady-state limit"):
        _with_tie(X12_pu=0.5, p12_0_mw=2.0 * PRESET_C.base_mva)


@pytest.mark.parametrize("tie", [{}, {"Ps_pu": 2.0, "X12_pu": 0.5}, {"Ps_pu": 2.0, "p12_0_mw": 10.0}])
def test_inconsistent_tie_data_rejected(tie):
    with pytest.raises(ValidationError):
        _with_tie(**tie)


def test_derived_ps_reaches_the_solver():
    given = analyze(PRESET_C)
    derived = analyze(_with_tie(X12_pu=0.5))
    assert derived.tie_line.derived and not given.tie_line.derived
    assert derived.tie_line.Ps_pu == pytest.approx(given.tie_line.Ps_pu)
    assert [c for p in derived.poles for c in p] == pytest.approx([c for p in given.poles for c in p])
    assert any(s.title == "Synchronising coefficient P_s" for s in derived.steps)
    assert not any(s.title == "Synchronising coefficient P_s" for s in given.steps)


def test_display_series_follow_the_states():
    """speed_rpm, p12_total_mw and d12_deg (02 Run readings) are fixed transforms of the solver's own states."""
    from app.solvers.service import simulate
    sc = _with_tie(X12_pu=0.5, p12_0_mw=500.0)
    r = simulate(sc, 0.0, 10.0, 0.05, include_states=False)
    S = {s.name: s.values for s in r.series}
    Ps, d0, _ = tie_operating_point(sc.tie_lines[0], sc.base_mva)
    for k in range(0, len(r.t_s), 37):
        assert S["speed_rpm.a1"][k] == pytest.approx(60.0 * sc.f0_hz * (1 + S["w_pu.a1"][k]))
        assert S["p12_total_mw"][k] == pytest.approx(500.0 + S["p12_mw"][k])
        assert S["d12_deg"][k] == pytest.approx(math.degrees(d0 + S["p12_mw"][k] / sc.base_mva / Ps))
    assert S["speed_rpm.a1"][0] == pytest.approx(3600.0)
