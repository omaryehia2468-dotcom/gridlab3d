"""Area-indexed data contracts shared by the API and (via OpenAPI) the frontend.

Designed for one or two areas and at most six units in total from the start (spec Rev. 3), even though
Milestone 1 only serves the single-area Fundamentals presets. Units: power in MW / MVA at the boundary,
per-unit internally on the scenario's base S_B; time constants in seconds; frequency in Hz.
"""
from __future__ import annotations

import math
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_UNITS = 6
MAX_AREAS = 2


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("*", mode="after")
    @classmethod
    def _finite(cls, v):
        if isinstance(v, float) and not math.isfinite(v):
            raise ValueError("value must be finite")
        return v


class AvrParams(_Strict):
    """Provisional standard small-signal AVR (amplifier, exciter, generator field, sensor). See ASSUMPTIONS A-07.

    Defaults are the candidate values in MATHEMATICAL_MODELS.md (textbook example values, Saadat ch. 12),
    adopted only after their poles were verified in tests/test_avr.py."""
    enabled: bool = Field(default=True, description="Voltage feedback closed (False removes the sensor feedback term)")
    Ka: float = Field(default=10.0, gt=0, le=1000)
    Ta: float = Field(default=0.1, gt=0, le=10)
    Ke: float = Field(default=1.0, gt=0, le=100)
    Te: float = Field(default=0.4, gt=0, le=10)
    Kg: float = Field(default=1.0, gt=0, le=10)
    Tv: float = Field(default=1.0, gt=0, le=20)
    Ks: float = Field(default=1.0, gt=0, le=10)
    Ts: float = Field(default=0.01, gt=0, le=5)


class Unit(_Strict):
    id: str = Field(min_length=1)
    name: str
    area_id: str
    rating_mva: float = Field(gt=0, le=2000, description="Unit apparent-power rating S (MVA)")
    p_max_mw: float = Field(gt=0, description="Mechanical capability (MW), distinct from MVA rating")
    p0_mw: float = Field(ge=0, description="Initial dispatch (MW)")
    R_pu_own: float = Field(gt=0, le=1, description="Droop on the unit's own MVA base (pu)")
    H_s: float = Field(gt=0, le=30, description="Inertia constant on own base (s)")
    Tg_s: float = Field(gt=0, le=10)
    Tt_s: float = Field(gt=0, le=20)
    dPref_pu: float = 0.0
    primary_control: bool = True
    participation: float | None = Field(default=None, ge=0, le=1,
                                        description="AGC participation factor in its area; None = proportional to rating")
    avr: AvrParams = Field(default_factory=AvrParams)
    illustrative: list[str] = Field(default_factory=list, description="Fields that are illustrative, not from a source")

    @model_validator(mode="after")
    def _dispatch(self):
        if self.p0_mw > self.p_max_mw:
            raise ValueError(f"unit {self.id}: initial dispatch exceeds p_max_mw")
        return self


class UflsStage(_Strict):
    """One under-frequency load-shedding stage: when the area frequency falls below f_hz, a relay disconnects
    shed_mw of load after delay_s (relay and breaker time). Settings are illustrative (ASSUMPTIONS A-41)."""
    f_hz: float = Field(gt=0, description="Pick-up frequency (Hz)")
    shed_mw: float = Field(gt=0, description="Load disconnected by this stage (MW)")
    delay_s: float = Field(default=0.1, ge=0, le=5, description="Relay plus breaker time (s)")


class Area(_Strict):
    id: str
    name: str
    D_pu: float = Field(ge=0, le=10, description="Load damping L ≡ D, pu power / pu frequency on S_B")
    load0_mw: float = Field(ge=0)
    agc_enabled: bool = False
    Ki: float = Field(default=0.0, ge=0)
    bias_B_pu: float | None = None
    ufls: list[UflsStage] = Field(default_factory=list, max_length=6,
                                  description="Under-frequency load-shedding stages, highest pick-up first")
    uf_trip_hz: float | None = Field(default=None, gt=0, description=(
        "Generator under-frequency protection: below this frequency every unit in the area disconnects (blackout). "
        "None = not modelled"))


class TieLine(_Strict):
    """Lossless tie line. P_s is either given (the lecture's Example C states P_s = 2.0) or derived from line data
    (lecture pp.22–23): P12 = |E1||E2|/X12 · sin δ12 and P_s = |E1||E2|/X12 · cos δ12,0, where δ12,0 follows from the
    scheduled flow. Give Ps_pu or X12_pu, not both. |E1| = |E2| = 1 pu by default (ASSUMPTIONS A-37)."""
    from_area: str
    to_area: str
    Ps_pu: float | None = Field(default=None, gt=0, description="Synchronising coefficient, pu on S_B, when given directly")
    X12_pu: float | None = Field(default=None, gt=0, le=10,
                                 description="Total reactance X12 = X1 + X_tie + X2, pu on S_B (line data)")
    p12_0_mw: float = Field(default=0.0, description="Scheduled tie flow, area 1 → area 2, MW (operating point)")
    E1_pu: float = Field(default=1.0, gt=0, le=2, description="|E1|, pu (A-37)")
    E2_pu: float = Field(default=1.0, gt=0, le=2, description="|E2|, pu (A-37)")
    convention: Literal["lecture_pu_speed", "physical_per_rad"] = "lecture_pu_speed"
    verified: bool = False  # AMB-12: dynamics stay disabled until the convention is confirmed


def tie_operating_point(t: TieLine, base_mva: float) -> tuple[float, float | None, float | None]:
    """(P_s in pu, δ12,0 in rad, steady-state limit in MW) of a tie line; the angle and limit are None when P_s is given.
    Lecture pp.22–23: P12 = |E1||E2|/X12 · sin δ12, P_s = ∂P12/∂δ12 at δ12,0 = |E1||E2|/X12 · cos δ12,0."""
    if t.X12_pu is None:
        if t.Ps_pu is None:
            raise ValueError("tie line needs Ps_pu or the line reactance X12_pu")
        if t.p12_0_mw != 0:
            raise ValueError("a scheduled flow p12_0_mw needs the line reactance X12_pu")
        return t.Ps_pu, None, None
    if t.Ps_pu is not None:
        raise ValueError("give Ps_pu or X12_pu, not both: P_s is derived from X12_pu")
    pmax_pu = t.E1_pu * t.E2_pu / t.X12_pu
    s = (t.p12_0_mw / base_mva) / pmax_pu
    if abs(s) >= 1:
        raise ValueError(f"scheduled tie flow {t.p12_0_mw:g} MW is at or beyond the steady-state limit "
                         f"|E1||E2|/X12 = {pmax_pu * base_mva:.6g} MW")
    d0 = math.asin(s)
    return pmax_pu * math.cos(d0), d0, pmax_pu * base_mva


class LoadStep(_Strict):
    kind: Literal["load_step"] = "load_step"
    t_s: float = Field(ge=0)
    area_id: str
    dP_mw: float


class RefStep(_Strict):
    """Speed-changer (load reference) step ΔP_ref, given in MW at the boundary, pu on S_B inside."""
    kind: Literal["ref_step"] = "ref_step"
    t_s: float = Field(ge=0)
    unit_id: str
    dP_mw: float


class VrefStep(_Strict):
    kind: Literal["vref_step"] = "vref_step"
    t_s: float = Field(ge=0)
    unit_id: str
    dV_pu: float = Field(ge=-0.5, le=0.5)


class VoltageDisturbance(_Strict):
    """Illustrative voltage-depressing disturbance ΔV_d (pu), subtracted at the generator-field block input.
    Not a reactive-load or power-flow model (MATHEMATICAL_MODELS, AVR)."""
    kind: Literal["v_disturbance"] = "v_disturbance"
    t_s: float = Field(ge=0)
    unit_id: str
    dV_pu: float = Field(ge=-0.5, le=0.5)


class UnitTrip(_Strict):
    """The unit's breaker opens: its output P_0 + ΔP_m and its inertia leave the area at t_s, and its governor no
    longer acts. Modelled as the same state vector with the unit decoupled (A-41)."""
    kind: Literal["unit_trip"] = "unit_trip"
    t_s: float = Field(ge=0)
    unit_id: str


class LoadShed(_Strict):
    """Load disconnected by an under-frequency load-shedding stage. Created by the solver when the frequency crosses
    the stage's pick-up value (t_trigger_s); returned so a continued run keeps it."""
    kind: Literal["load_shed"] = "load_shed"
    t_s: float = Field(ge=0)
    area_id: str
    dP_mw: float = Field(gt=0, description="Load disconnected (MW)")
    stage: int = Field(ge=0)
    t_trigger_s: float = Field(ge=0)


Event = Annotated[Union[LoadStep, RefStep, VrefStep, VoltageDisturbance, UnitTrip, LoadShed],
                  Field(discriminator="kind")]


class Scenario(_Strict):
    id: str
    title: str
    module: Literal["fundamentals", "advanced"]
    source: str = Field(description="Lecture page reference or 'supplemental'")
    f0_hz: Literal[50, 60] = 60
    base_mva: float = Field(gt=0)
    areas: list[Area] = Field(min_length=1, max_length=MAX_AREAS)
    units: list[Unit] = Field(min_length=1, max_length=MAX_UNITS)
    tie_lines: list[TieLine] = Field(default_factory=list)
    events: list[Event] = Field(default_factory=list)
    response_units: Literal["pu", "Hz"] = "pu"
    assumptions: list[str] = Field(default_factory=list, description="IDs from docs/ASSUMPTIONS.md")

    @model_validator(mode="after")
    def _topology(self):
        area_ids = [a.id for a in self.areas]
        if len(set(area_ids)) != len(area_ids):
            raise ValueError("duplicate area id")
        unit_ids = [u.id for u in self.units]
        if len(set(unit_ids)) != len(unit_ids):
            raise ValueError("duplicate unit id")
        for u in self.units:
            if u.area_id not in area_ids:
                raise ValueError(f"unit {u.id} references unknown area {u.area_id}")
        for a in area_ids:
            if not any(u.area_id == a for u in self.units):
                raise ValueError(f"area {a} has no units")
        if len(self.areas) == 2 and len(self.tie_lines) != 1:
            raise ValueError("two areas need exactly one tie line")
        if len(self.areas) == 1 and self.tie_lines:
            raise ValueError("an isolated area cannot have a tie line")
        for t in self.tie_lines:
            if {t.from_area, t.to_area} != set(area_ids):
                raise ValueError("tie line must connect the two areas")
            tie_operating_point(t, self.base_mva)  # raises on missing or inconsistent line data
        for e in self.events:
            if isinstance(e, (LoadStep, LoadShed)):
                if e.area_id not in area_ids:
                    raise ValueError(f"event references unknown area {e.area_id}")
            elif e.unit_id not in unit_ids:
                raise ValueError(f"event references unknown unit {e.unit_id}")
        trips = [e.unit_id for e in self.events if isinstance(e, UnitTrip)]
        if len(set(trips)) != len(trips):
            raise ValueError("a unit can trip only once")
        for a in self.areas:
            online = [u for u in self.units if u.area_id == a.id and u.id not in trips]
            if not online:
                raise ValueError(f"{a.name}: tripping every unit leaves the area without generation")
            for s in a.ufls:
                if not s.f_hz < self.f0_hz:
                    raise ValueError(f"{a.name}: a load-shedding stage must pick up below {self.f0_hz} Hz")
                if a.uf_trip_hz is not None and not s.f_hz > a.uf_trip_hz:
                    raise ValueError(f"{a.name}: load shedding must act above the generator under-frequency trip")
            if a.uf_trip_hz is not None and not a.uf_trip_hz < self.f0_hz:
                raise ValueError(f"{a.name}: the generator under-frequency trip must be below {self.f0_hz} Hz")
        for e in self.events:
            if isinstance(e, LoadShed):
                area = next(a for a in self.areas if a.id == e.area_id)
                if e.stage >= len(area.ufls):
                    raise ValueError(f"load_shed event references stage {e.stage} that {area.name} does not have")
        if self.module == "fundamentals" and (len(self.areas) > 1 or any(a.agc_enabled for a in self.areas)):
            raise ValueError("fundamentals scenarios are single-area, primary control only")
        return self


class Series(_Strict):
    name: str
    unit: str
    values: list[float]


class CalcStep(_Strict):
    """One generated calculation step. `latex` is rendered with KaTeX; built from the inputs, never stored answers."""
    group: str
    title: str
    latex: str
    note: str = ""


class SimulateRequest(_Strict):
    """Simulate [t0, t0 + duration]. Events carry absolute times; inputs at t0 are the sum of all events with
    t ≤ t0, so a continuation only needs the backend's own state x0 at t0 (see docs/ARCHITECTURE.md)."""
    scenario: Scenario
    t0_s: float = Field(default=0.0, ge=0)
    duration_s: float = Field(default=20.0, gt=0, le=600)
    dt_s: float = Field(default=0.02, ge=0.001, le=1.0)
    x0: list[float] | None = None
    include_states: bool = True


Stability = Literal["stable", "marginal", "unstable", "indeterminate"]


class SimulationResult(_Strict):
    scenario_id: str
    t_s: list[float]
    series: list[Series]
    state_names: list[str]
    states: list[list[float]] = Field(default_factory=list, description="State vector per sample (for continuation)")
    stopped: bool = False
    stop_reason: str | None = None
    poles: list[tuple[float, float]]
    stability: Stability
    avr_stability: dict[str, Stability] = Field(default_factory=dict)
    warnings: list[str]
    assumptions: list[str]
    triggered_events: list[Event] = Field(default_factory=list, description=(
        "Events the protection created during this request (load shedding); add them to the scenario to continue"))
    blackout_t_s: float | None = Field(default=None, description="Time the generator under-frequency protection acted")


class TransferFunction(_Strict):
    name: str
    label: str
    latex: str
    num: list[float]
    den: list[float]
    note: str = ""


class RouthTable(_Strict):
    powers: list[int]
    rows: list[list[float]]
    first_column: list[float]
    sign_changes: int
    special: list[str]
    symbolic_rows: list[list[str]] | None = None
    symbolic_latex: list[list[str]] | None = None


class RootLocusPoint(_Strict):
    re: float
    im: float
    K: float


class RootLocus(_Strict):
    parameter: str
    parameter_latex: str
    K_current: float
    ol_poles: list[tuple[float, float]]
    ol_zeros: list[tuple[float, float]]
    centroid: float | None
    asymptote_angles_deg: list[float]
    breakaway: list[RootLocusPoint]
    breakaway_rejected: list[float]
    crossings: list[RootLocusPoint]
    stable_intervals: list[tuple[float, float | None]]
    K_samples: list[float]
    branches: list[list[tuple[float, float]]]
    current_poles: list[tuple[float, float]]


class AreaSteadyState(_Strict):
    area_id: str
    beta_pu: float
    w_pu: float
    df_hz: float
    f_hz: float
    load_relief_mw: float
    ace_pu: float | None = None


class UnitSteadyState(_Strict):
    unit_id: str
    R_common_pu: float
    dP_mw: float
    P_mw: float
    over_capability: bool


class SteadyState(_Strict):
    valid: bool
    reason: str = ""
    areas: list[AreaSteadyState] = Field(default_factory=list)
    units: list[UnitSteadyState] = Field(default_factory=list)
    p12_mw: float | None = None
    balance_residual_mw: float | None = None
    avr_vt_pu: dict[str, float] = Field(default_factory=dict)


class TieOperatingPoint(_Strict):
    """The tie line's synchronising coefficient as the solver uses it, and where it came from."""
    Ps_pu: float
    derived: bool
    delta0_deg: float | None = None
    p12_max_mw: float | None = None


class AnalysisResult(_Strict):
    scenario_id: str
    module: str
    stability: Stability
    poles: list[tuple[float, float]]
    char_poly: list[float]
    eig_condition: float | None = Field(description="Condition number of the eigenvector matrix (None if defective)")
    avr_stability: dict[str, Stability]
    avr_poles: dict[str, list[tuple[float, float]]]
    transfer_functions: list[TransferFunction]
    routh: RouthTable
    root_locus: RootLocus | None
    steady_state: SteadyState
    metrics: dict[str, float | None]
    steps: list[CalcStep]
    response: SimulationResult
    warnings: list[str]
    tie_line: TieOperatingPoint | None = None


class Challenge(_Strict):
    id: str
    preset_id: str
    title: str
    goal: str
    hint: str
    knobs: list[str]


class ChallengeCheck(_Strict):
    label: str
    value: str
    target: str
    ok: bool


class ChallengeRequest(_Strict):
    challenge_id: str
    scenario: Scenario


class ChallengeResult(_Strict):
    challenge_id: str
    passed: bool
    checks: list[ChallengeCheck]
