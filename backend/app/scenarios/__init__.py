"""Scenario presets as data only (no results stored here). Values transcribed from the lecture; see SOURCE_AUDIT."""
from __future__ import annotations

from app.schemas import Area, LoadStep, Scenario, TieLine, UflsStage, Unit, UnitTrip, VrefStep

PRESET_A = Scenario(
    id="A", title="Isolated power station", module="fundamentals",
    source="06 Power Systems Control.pdf pp.10-14 (printed 10-11)", f0_hz=60, base_mva=250,
    areas=[Area(id="a1", name="Isolated area", D_pu=0.8, load0_mw=150)],
    units=[Unit(id="g1", name="Unit 1", area_id="a1", rating_mva=250, p_max_mw=250, p0_mw=150,
                R_pu_own=0.05, H_s=5, Tg_s=0.2, Tt_s=0.5, illustrative=["p0_mw"])],
    events=[LoadStep(t_s=0, area_id="a1", dP_mw=50)],
    response_units="Hz", assumptions=["A-01", "A-02", "A-03", "A-06", "A-10"],
)

PRESET_B = Scenario(
    id="B", title="Two generators in parallel", module="fundamentals",
    source="06 Power Systems Control.pdf pp.15, 18-19 (printed 12-14)", f0_hz=60, base_mva=1000,
    areas=[Area(id="a1", name="Single area", D_pu=0.0, load0_mw=900)],
    units=[
        Unit(id="g1", name="Unit 1", area_id="a1", rating_mva=600, p_max_mw=600, p0_mw=500,
             R_pu_own=0.06, H_s=5, Tg_s=0.2, Tt_s=0.5, illustrative=["H_s", "Tg_s", "Tt_s", "p_max_mw"]),
        Unit(id="g2", name="Unit 2", area_id="a1", rating_mva=500, p_max_mw=500, p0_mw=400,
             R_pu_own=0.04, H_s=5, Tg_s=0.2, Tt_s=0.5, illustrative=["H_s", "Tg_s", "Tt_s", "p_max_mw"]),
    ],
    events=[LoadStep(t_s=0, area_id="a1", dP_mw=90)],
    assumptions=["A-01", "A-04", "A-05", "A-06"],
)
# Part (b) of example B: same data with D = 1.5
PRESET_B_D15 = PRESET_B.model_copy(update={
    "id": "B-D1.5", "title": "Two generators in parallel, L = 1.5",
    "areas": [Area(id="a1", name="Single area", D_pu=1.5, load0_mw=900)],
})

PRESET_C = Scenario(
    id="C", title="Two-area interconnection, primary control", module="advanced",
    source="06 Power Systems Control.pdf p.25 (printed 20)", f0_hz=60, base_mva=1000,
    areas=[Area(id="a1", name="Area 1", D_pu=0.6, load0_mw=0), Area(id="a2", name="Area 2", D_pu=0.9, load0_mw=0)],
    units=[
        Unit(id="g1", name="Area 1 equivalent", area_id="a1", rating_mva=1000, p_max_mw=1000, p0_mw=0,
             R_pu_own=0.05, H_s=5, Tg_s=0.2, Tt_s=0.5),
        Unit(id="g2", name="Area 2 equivalent", area_id="a2", rating_mva=1000, p_max_mw=1000, p0_mw=0,
             R_pu_own=0.0625, H_s=4, Tg_s=0.3, Tt_s=0.6),
    ],
    tie_lines=[TieLine(from_area="a1", to_area="a2", Ps_pu=2.0)],
    events=[LoadStep(t_s=0, area_id="a1", dP_mw=187.5)],
    assumptions=["A-01", "A-06", "A-08"],
)

# ---- Supplemental presets (M4). Not lecture examples: illustrative variations of preset A, labelled as such. ----
SUPPLEMENTAL = "supplemental (illustrative variation, not a lecture example)"

PRESET_S_UNSTABLE = PRESET_A.model_copy(update={
    "id": "S-LOWR", "title": "Low droop: R = 0.01 pu (unstable)", "source": SUPPLEMENTAL,
    "units": [PRESET_A.units[0].model_copy(update={"R_pu_own": 0.01, "illustrative": ["p0_mw", "R_pu_own"]})],
    "assumptions": ["A-01", "A-02", "A-03", "A-06", "A-10", "A-29"],
})

PRESET_S_AVR = PRESET_A.model_copy(update={
    "id": "S-AVR", "title": "AVR reference step, +0.05 pu", "source": SUPPLEMENTAL,
    "events": [VrefStep(t_s=0, unit_id="g1", dV_pu=0.05)],
    "assumptions": ["A-07", "A-29"],
})

PRESET_S_4U = Scenario(
    id="S-4U", title="Four 250 MVA units sharing a load step", module="fundamentals", source=SUPPLEMENTAL,
    f0_hz=60, base_mva=1000,
    areas=[Area(id="a1", name="Single area", D_pu=0.8, load0_mw=600)],
    units=[Unit(id=f"g{i}", name=f"Unit {i}", area_id="a1", rating_mva=250, p_max_mw=250, p0_mw=150,
                R_pu_own=r, H_s=5, Tg_s=0.2, Tt_s=0.5, illustrative=["p0_mw", "R_pu_own", "rating_mva"])
           for i, r in zip(range(1, 5), (0.04, 0.05, 0.05, 0.06))],
    events=[LoadStep(t_s=0, area_id="a1", dP_mw=100)],
    response_units="Hz", assumptions=["A-01", "A-06", "A-29"],
)

# ---- v1.5: generator trip with under-frequency protection (A-41). Settings and machine data are illustrative. ----
PRESET_S_TRIP = Scenario(
    id="S-TRIP", title="Generator trip and load shedding", module="fundamentals",
    source="supplemental (illustrative: the course gives no protection settings)", f0_hz=60, base_mva=1000,
    areas=[Area(id="a1", name="Single area", D_pu=1.0, load0_mw=1000,
                ufls=[UflsStage(f_hz=59.3, shed_mw=100), UflsStage(f_hz=59.0, shed_mw=100),
                      UflsStage(f_hz=58.7, shed_mw=100)],
                uf_trip_hz=57.5)],
    units=[
        Unit(id="g1", name="Unit 1", area_id="a1", rating_mva=400, p_max_mw=380, p0_mw=250, R_pu_own=0.05, H_s=5,
             Tg_s=0.2, Tt_s=0.5, illustrative=["rating_mva", "p_max_mw", "p0_mw", "H_s", "Tg_s", "Tt_s"]),
        Unit(id="g2", name="Unit 2", area_id="a1", rating_mva=400, p_max_mw=380, p0_mw=250, R_pu_own=0.05, H_s=5,
             Tg_s=0.2, Tt_s=0.5, illustrative=["rating_mva", "p_max_mw", "p0_mw", "H_s", "Tg_s", "Tt_s"]),
        Unit(id="g3", name="Unit 3", area_id="a1", rating_mva=600, p_max_mw=570, p0_mw=500, R_pu_own=0.05, H_s=5,
             Tg_s=0.2, Tt_s=0.5, illustrative=["rating_mva", "p_max_mw", "p0_mw", "H_s", "Tg_s", "Tt_s"]),
    ],
    events=[UnitTrip(t_s=1.0, unit_id="g3")],
    response_units="Hz", assumptions=["A-29", "A-41"],
)

FUNDAMENTALS = [PRESET_A, PRESET_B, PRESET_B_D15, PRESET_S_UNSTABLE, PRESET_S_AVR, PRESET_S_4U, PRESET_S_TRIP]
# ---- Advanced supplemental presets (M5). The lecture gives no K_I values; these gains are illustrative and the
# solver confirms each loop is stable (tests). ----
PRESET_A_AGC = PRESET_A.model_copy(update={
    "id": "A-AGC", "title": "Isolated station with AGC (K_I = 7)", "module": "advanced",
    "source": "supplemental: preset A with the integral loop of lecture p.21 (printed 16); K_I illustrative",
    "areas": [PRESET_A.areas[0].model_copy(update={"agc_enabled": True, "Ki": 7.0})],
    "assumptions": ["A-01", "A-02", "A-09", "A-33"],
})

PRESET_C_AGC = PRESET_C.model_copy(update={
    "id": "C-AGC", "title": "Two areas with tie-line bias AGC (K_I = 0.3)",
    "source": "supplemental: Example C with the AGC of lecture pp.26-27 (printed 21-22); K_I illustrative, B_i = β_i",
    "areas": [a.model_copy(update={"agc_enabled": True, "Ki": 0.3}) for a in PRESET_C.areas],
    "assumptions": ["A-01", "A-06", "A-08", "A-09", "A-33"],
})

ADVANCED = [PRESET_C, PRESET_C_AGC, PRESET_A_AGC]
