"""Solver-checked challenges (M4). Each goal is a condition evaluated on the solver's analysis of the student's
scenario; no answer is stored. A guard rejects edits that would make the goal trivial (removing the disturbance,
switching a loop off, changing ratings)."""
from __future__ import annotations

from typing import Callable

from app.schemas import AnalysisResult, Challenge, ChallengeCheck, ChallengeResult, Scenario
from app.solvers import service

CHALLENGES: list[Challenge] = [
    Challenge(
        id="nadir", preset_id="A", title="Keep the nadir above 59.5 Hz",
        goal="After the 50 MW load step on preset A, keep the lowest frequency at or above 59.5 Hz while the loop stays stable.",
        hint="A lower droop R gives a stiffer response but moves the loop toward K_crit; more inertia H slows the fall.",
        knobs=["R (droop)", "H (inertia)", "D (load damping)"],
    ),
    Challenge(
        id="kcrit", preset_id="A", title="Locate K_crit",
        goal="Set the droop so that K = 1/R is within 5 % below the critical gain K_crit, with the loop still stable.",
        hint="Read K_crit on the Stability tab (jω crossing), then choose R from K = 1/R.",
        knobs=["R (droop)"],
    ),
    Challenge(
        id="share", preset_id="B", title="Share the 90 MW step equally",
        goal="Make both units of preset B pick up 45 MW (±0.5 MW) of the 90 MW load step by changing droops only.",
        hint="Units share in proportion to 1/R on the common base: R_iB = R_i · S_B / S_i.",
        knobs=["R of Unit 1", "R of Unit 2"],
    ),
    Challenge(
        id="avr", preset_id="S-AVR", title="Tighten the voltage loop",
        goal="For the +0.05 pu reference step, bring the steady-state terminal-voltage error below 5 % of the step while the AVR loop stays stable.",
        hint="The error is 1/(1 + K_A·K_E·K_G·K_R) of the step, but a high K_A destabilises the loop unless the amplifier or exciter is faster.",
        knobs=["K_A", "τ_A", "τ_E"],
    ),
]
_BY_ID = {c.id: c for c in CHALLENGES}


def _load_steps(sc: Scenario) -> float:
    return sum(e.dP_mw for e in sc.events if e.kind == "load_step")


def _guard(sc: Scenario, preset: Scenario, *, ratings=True, avr_step=False) -> list[ChallengeCheck]:
    out = []
    if avr_step:
        dv = sum(e.dV_pu for e in sc.events if e.kind == "vref_step")
        ref = sum(e.dV_pu for e in preset.events if e.kind == "vref_step")
        out.append(ChallengeCheck(label="V_ref step unchanged", value=f"{dv:+.3f} pu", target=f"{ref:+.3f} pu", ok=abs(dv - ref) < 1e-9))
        out.append(ChallengeCheck(label="AVR feedback on", value="on" if all(u.avr.enabled for u in sc.units) else "off",
                                  target="on", ok=all(u.avr.enabled for u in sc.units)))
    else:
        got, ref = _load_steps(sc), _load_steps(preset)
        out.append(ChallengeCheck(label="Load step unchanged", value=f"{got:.1f} MW", target=f"{ref:.1f} MW", ok=abs(got - ref) < 1e-6))
        on = all(u.primary_control for u in sc.units)
        out.append(ChallengeCheck(label="Governor feedback on", value="on" if on else "off", target="on", ok=on))
    if ratings:
        same = [u.id for u in sc.units] == [u.id for u in preset.units] and all(
            abs(a.rating_mva - b.rating_mva) < 1e-9 for a, b in zip(sc.units, preset.units)) and sc.base_mva == preset.base_mva
        out.append(ChallengeCheck(label="Units, ratings and base unchanged", value="same" if same else "changed", target="same", ok=same))
    return out


def _nadir(sc: Scenario, a: AnalysisResult, p: Scenario) -> list[ChallengeCheck]:
    area = sc.areas[0].id
    n = a.metrics.get(f"{area}.nadir_hz")
    return _guard(sc, p) + [
        ChallengeCheck(label="Loop stable", value=a.stability, target="stable", ok=a.stability == "stable"),
        ChallengeCheck(label="Nadir", value="—" if n is None else f"{n:.3f} Hz", target="≥ 59.500 Hz", ok=n is not None and n >= 59.5),
    ]


def _kcrit(sc: Scenario, a: AnalysisResult, p: Scenario) -> list[ChallengeCheck]:
    rl = a.root_locus
    if rl is None or not rl.crossings:
        return _guard(sc, p) + [ChallengeCheck(label="Root locus in K", value="not available", target="single unit, LFC on", ok=False)]
    kc, k = rl.crossings[0].K, rl.K_current
    return _guard(sc, p) + [
        ChallengeCheck(label="Loop stable", value=a.stability, target="stable", ok=a.stability == "stable"),
        ChallengeCheck(label="K = 1/R", value=f"{k:.3f}", target=f"{0.95 * kc:.3f} ≤ K < {kc:.3f} (K_crit {kc:.3f})", ok=0.95 * kc <= k < kc),
    ]


def _share(sc: Scenario, a: AnalysisResult, p: Scenario) -> list[ChallengeCheck]:
    out = _guard(sc, p)
    other = [x for x, y in zip(sc.units, p.units) if (x.H_s, x.Tg_s, x.Tt_s, x.p0_mw) != (y.H_s, y.Tg_s, y.Tt_s, y.p0_mw)]
    d_same = all(abs(x.D_pu - y.D_pu) < 1e-9 for x, y in zip(sc.areas, p.areas))
    out.append(ChallengeCheck(label="Only droops changed", value="yes" if not other and d_same else "other values changed",
                              target="yes", ok=not other and d_same))
    if not a.steady_state.valid:
        return out + [ChallengeCheck(label="Steady state", value=a.steady_state.reason, target="exists", ok=False)]
    for u in a.steady_state.units:
        name = next(x.name for x in sc.units if x.id == u.unit_id)
        out.append(ChallengeCheck(label=f"{name} share", value=f"{u.dP_mw:+.2f} MW", target="+45.00 ± 0.50 MW", ok=abs(u.dP_mw - 45) <= 0.5))
    return out


def _avr(sc: Scenario, a: AnalysisResult, p: Scenario) -> list[ChallengeCheck]:
    u = sc.units[0]
    st = a.avr_stability.get(u.id, "unknown")
    step = sum(e.dV_pu for e in sc.events if e.kind == "vref_step")
    vt = a.steady_state.avr_vt_pu.get(u.id)
    err = None if vt is None or step == 0 else abs(step - vt) / abs(step) * 100
    return _guard(sc, p, avr_step=True) + [
        ChallengeCheck(label="AVR loop stable", value=st, target="stable", ok=st == "stable"),
        ChallengeCheck(label="Steady-state V_t error", value="none (no steady state)" if err is None else f"{err:.2f} % of the step",
                       target="< 5.00 %", ok=err is not None and err < 5),
    ]


_CHECKS: dict[str, Callable[[Scenario, AnalysisResult, Scenario], list[ChallengeCheck]]] = {
    "nadir": _nadir, "kcrit": _kcrit, "share": _share, "avr": _avr}


def check(challenge_id: str, sc: Scenario, presets: list[Scenario]) -> ChallengeResult:
    c = _BY_ID.get(challenge_id)
    if c is None:
        raise KeyError(challenge_id)
    preset = next(p for p in presets if p.id == c.preset_id)
    a = service.analyze(sc)
    checks = _CHECKS[c.id](sc, a, preset)
    return ChallengeResult(challenge_id=c.id, passed=all(x.ok for x in checks), checks=checks)
