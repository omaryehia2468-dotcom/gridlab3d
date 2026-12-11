"""Generator trip, under-frequency load shedding and blackout (A-41)."""
import numpy as np
import pytest

from app.scenarios import PRESET_S_TRIP
from app.schemas import Scenario
from app.solvers import service
from app.solvers.service import after_events

SB = 1000.0


def ser(r, name):
    return np.asarray(next(s.values for s in r.series if s.name == name))


def unprotected(sc: Scenario) -> Scenario:
    return sc.model_copy(update={"areas": [a.model_copy(update={"ufls": [], "uf_trip_hz": None}) for a in sc.areas]})


def test_trip_equals_unit_removed_plus_load_step():
    """Before the trip nothing moves; after it the full model must match the model without the unit and with a
    load step equal to the lost dispatch, sample for sample."""
    sc = unprotected(PRESET_S_TRIP)
    full = service.simulate(sc, 0, 30, 0.02)
    eq = service.simulate(after_events(sc, sc.events), 0, 30, 0.02)
    # (demand differs by design: the stand-in shows the trip as a load step, the full run does not)
    for name in ("f_hz.a1", "P_mw.g1", "P_mw.g2"):
        assert np.max(np.abs(ser(full, name) - ser(eq, name))) < 1e-9, name
    after = np.asarray(full.t_s) >= 1.0 - 1e-9   # before the trip the stand-in has no Unit 3
    assert np.max(np.abs(ser(full, "gen_total_mw")[after] - ser(eq, "gen_total_mw")[after])) < 1e-9
    assert np.all(ser(full, "P_mw.g3")[np.asarray(full.t_s) >= 1.0 - 1e-9] == 0)
    assert ser(full, "P_mw.g3")[0] == 500


def test_trip_steady_state_by_hand():
    sc = unprotected(PRESET_S_TRIP)
    beta = 1.0 + 2 * (400 / (0.05 * SB))          # D + Σ 1/R_iB of the two units still online = 17
    f_hand = 60 * (1 - (500 / SB) / beta)
    r = service.simulate(sc, 0, 60, 0.02)
    assert ser(r, "f_hz.a1")[-1] == pytest.approx(f_hand, abs=1e-6)
    a = service.analyze(sc)
    assert a.steady_state.areas[0].f_hz == pytest.approx(f_hand, abs=1e-9)


def test_initial_rocof():
    """Just after the trip df/dt = −f0 ΔP / (2 H_a), H_a = Σ H_i S_i / S_B of the units still online = 4 s."""
    sc = unprotected(PRESET_S_TRIP)
    r = service.simulate(sc, 0, 2, 0.001)
    t, f = np.asarray(r.t_s), ser(r, "f_hz.a1")
    k = int(np.searchsorted(t, 1.0 - 1e-9))
    rocof = (f[k + 1] - f[k]) / (t[k + 1] - t[k])
    assert rocof == pytest.approx(-60 * 0.5 / (2 * 4), rel=2e-3)


def test_load_shedding_stages_and_final_value():
    r = service.simulate(PRESET_S_TRIP, 0, 40, 0.02)
    sheds = r.triggered_events
    assert [e.stage for e in sheds] == [0, 1, 2]
    assert all(e.t_s == pytest.approx(e.t_trigger_s + 0.1) for e in sheds)
    f = ser(r, "f_hz.a1")
    t = np.asarray(r.t_s)
    for e, fp in zip(sheds, (59.3, 59.0, 58.7)):
        # pick-up interpolated inside the sample where f first fell below the setting
        k = int(np.searchsorted(t, e.t_trigger_s))
        assert f[k - 1] >= fp > f[k]
    assert not r.stopped and r.blackout_t_s is None
    assert ser(r, "shed_mw.a1")[-1] == 300
    assert f[-1] == pytest.approx(60 * (1 - 0.2 / 17), abs=1e-4)
    assert f.min() > 57.5


def test_without_shedding_the_grid_blacks_out():
    sc = PRESET_S_TRIP.model_copy(update={"areas": [PRESET_S_TRIP.areas[0].model_copy(update={"ufls": []})]})
    r = service.simulate(sc, 0, 40, 0.02)
    assert r.stopped and r.blackout_t_s is not None and "blackout" in r.stop_reason
    assert ser(r, "f_hz.a1")[-1] < 57.5
    a = service.analyze(sc)
    assert not a.steady_state.valid and "blackout" in a.steady_state.reason


def test_continuation_across_shedding_matches_one_run():
    one = service.simulate(PRESET_S_TRIP, 0, 20, 0.02)
    first = service.simulate(PRESET_S_TRIP, 0, 1.3, 0.02)
    sc2 = PRESET_S_TRIP.model_copy(update={"events": list(PRESET_S_TRIP.events) + list(first.triggered_events)})
    second = service.simulate(sc2, 1.3, 18.7, 0.02, x0=first.states[-1])
    f = np.concatenate([ser(first, "f_hz.a1"), ser(second, "f_hz.a1")[1:]])
    assert len(f) == len(one.t_s)
    assert np.max(np.abs(f - ser(one, "f_hz.a1"))) < 1e-6
    assert [e.stage for e in first.triggered_events + second.triggered_events] == [0, 1, 2]


def test_agc_restores_60_hz_after_trip():
    a0 = PRESET_S_TRIP.areas[0]
    sc = PRESET_S_TRIP.model_copy(update={"module": "advanced", "areas": [a0.model_copy(update={"agc_enabled": True, "Ki": 7.0})]})
    r = service.simulate(sc, 0, 120, 0.02)
    shed = ser(r, "shed_mw.a1")[-1]
    assert ser(r, "f_hz.a1")[-1] == pytest.approx(60, abs=1e-3)
    assert ser(r, "P_mw.g1")[-1] + ser(r, "P_mw.g2")[-1] == pytest.approx(1000 - shed, abs=0.5)


def test_validation():
    d = PRESET_S_TRIP.model_dump()
    d["events"] = [{"kind": "unit_trip", "t_s": 1, "unit_id": u} for u in ("g1", "g2", "g3")]
    with pytest.raises(ValueError, match="without generation"):
        Scenario.model_validate(d)
    d = PRESET_S_TRIP.model_dump()
    d["events"] = [{"kind": "unit_trip", "t_s": 1, "unit_id": "g3"}, {"kind": "unit_trip", "t_s": 2, "unit_id": "g3"}]
    with pytest.raises(ValueError):
        Scenario.model_validate(d)
    d = PRESET_S_TRIP.model_dump()
    d["areas"][0]["ufls"][0]["f_hz"] = 60.5
    with pytest.raises(ValueError):
        Scenario.model_validate(d)


def test_presets_without_protection_unchanged():
    from app.scenarios import PRESET_A
    r = service.simulate(PRESET_A, 0, 20, 0.02)
    assert r.triggered_events == [] and r.blackout_t_s is None
    assert not any(s.name.startswith(("online.", "shed_mw.")) for s in r.series)
