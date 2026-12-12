"""Stability game (A-43): guess whether a run stays stable, and which of two runs does. Every answer is the solver's:
a round is a class preset with one value changed, run by service.simulate; the browser only shows the samples.
The difficulty of a random round is its distance from the stability limit, which is found by bisection on the
solver's own verdict (for the droop of preset A it lands on 1/K_crit of the Routh test)."""
from __future__ import annotations

import math
import random
from dataclasses import dataclass
from functools import lru_cache
from typing import Callable

from app.scenarios import ADVANCED, FUNDAMENTALS
from app.schemas import Scenario
from app.solvers import service

PRESETS = {s.id: s for s in FUNDAMENTALS + ADVANCED}
DURATION_S, DT_S = 20.0, 0.05
# random rounds: how far the value sits from the limit, as a factor (level 1 far, level 3 close)
LEVEL_FACTOR = {1: (1.6, 2.4), 2: (1.22, 1.45), 3: (1.05, 1.15)}


def sig(v: float, n: int = 3) -> str:
    """v with n significant digits, without trailing zeros (0.0135, 20, 1.5)."""
    if v == 0:
        return "0"
    d = max(0, n - 1 - math.floor(math.log10(abs(v))))
    return f"{round(v, d):.{d}f}".rstrip("0").rstrip(".") if d else f"{round(v):.0f}"


@dataclass(frozen=True)
class Knob:
    id: str
    preset: str
    name: str                 # what the player sees, e.g. "Droop R"
    unit: str
    lo: float                 # search range of the limit (inside the schema's bounds)
    hi: float
    apply: Callable[[Scenario, float], None]
    setup: Callable[[Scenario], None]       # fixed changes to the preset that every round of this knob uses
    why: str                  # the physics, one sentence; the solver supplies the numbers around it
    bad: str                  # "unstable" or "blackout": what lies past the limit
    advanced: bool = False
    discrete: bool = False    # stage counts: used by the fixed series only, no limit search


def _u(field: str):
    def f(sc: Scenario, v: float) -> None:
        setattr(sc.units[0], field, v)
    return f


def _r(r: float):
    def f(sc: Scenario) -> None:
        sc.units[0].R_pu_own = r
    return f


def _all_h(sc: Scenario, v: float) -> None:
    for u in sc.units:
        u.H_s = v


def _stages(sc: Scenario, v: float) -> None:
    sc.areas[0].ufls = sc.areas[0].ufls[:int(v)]


def _one_stage(sc: Scenario) -> None:
    sc.areas[0].ufls = sc.areas[0].ufls[:1]


def _none(sc: Scenario) -> None:
    return None


def _ki(sc: Scenario, v: float) -> None:
    sc.areas[0].Ki = v


KNOBS: dict[str, Knob] = {k.id: k for k in [
    Knob("droop", "A", "Droop R", "pu", 0.002, 0.5, _u("R_pu_own"), _none,
         "A smaller droop R makes the governor push harder for the same frequency error; past the limit each swing "
         "overshoots more than the last.", "unstable"),
    Knob("governor", "A", "Governor time constant τ_g", "s", 0.02, 8.0, _u("Tg_s"), _r(0.02),
         "A slower governor acts late, so its correction arrives out of step with the swing and pushes it further.",
         "unstable"),
    Knob("inertia", "A", "Inertia H", "s", 0.3, 29.0, _u("H_s"), _r(0.016),
         "Less inertia lets the frequency move faster than the governor and turbine can follow.", "unstable"),
    Knob("agc", "A-AGC", "AGC gain K_I", "", 0.5, 500.0, _ki, _none,
         "A larger AGC gain integrates the frequency error faster and overcorrects it.", "unstable", advanced=True),
    Knob("trip", "S-TRIP", "Inertia H of every unit", "s", 0.5, 29.0, _all_h, _one_stage,
         "After the trip, less inertia lets the frequency fall faster than one load-shedding stage and the governors "
         "can stop it.", "blackout"),
    Knob("stages", "S-TRIP", "Load-shedding stages in service", "", 0, 3, _stages, _none,
         "Each load-shedding stage disconnects load as the frequency falls, so the remaining units have less to "
         "carry.", "blackout", discrete=True),
]}


def _scenario(k: Knob, v: float) -> Scenario:
    sc = PRESETS[k.preset].model_copy(deep=True)
    k.setup(sc)
    k.apply(sc, v)
    return sc.model_copy(update={"title": f"Game: {PRESETS[k.preset].title}, {k.name} = {_fmt(k, v)}"})


def _fmt(k: Knob, v: float) -> str:
    s = str(int(v)) if k.discrete else sig(v)
    return f"{s} {k.unit}".strip()


def run(sc: Scenario) -> tuple[str, object]:
    """The solver's verdict for one scenario: blackout if the generator protection acted, else the loop's stability."""
    r = service.simulate(sc, duration=DURATION_S, dt=DT_S, include_states=False)
    return ("blackout" if r.blackout_t_s is not None else r.stability), r


@lru_cache(maxsize=None)
def limit(knob_id: str) -> tuple[float, bool]:
    """(value at the limit, True if larger values are on the good side), by bisection on the solver's verdict."""
    k = KNOBS[knob_id]
    good = lambda v: run(_scenario(k, v))[0] == "stable"
    g_lo, g_hi = good(k.lo), good(k.hi)
    if g_lo == g_hi:
        raise ValueError(f"knob {knob_id}: no limit between {k.lo} and {k.hi}")
    a, b = math.log(k.lo), math.log(k.hi)
    for _ in range(40):
        m = (a + b) / 2
        if good(math.exp(m)) == g_lo:
            a = m
        else:
            b = m
    return math.exp((a + b) / 2), g_hi


def _context(sc: Scenario) -> list[dict]:
    """The values the player reads before guessing, taken from the scenario itself."""
    u, a = sc.units[0], sc.areas[0]
    out = [{"name": "Units", "value": f"{len(sc.units)} × {sig(u.rating_mva)} MVA" if len({x.rating_mva for x in sc.units}) == 1
            else ", ".join(f"{sig(x.rating_mva)}" for x in sc.units) + " MVA"}]
    if len(sc.units) == 1:
        out += [{"name": "Droop R", "value": f"{sig(u.R_pu_own)} pu"}, {"name": "Inertia H", "value": f"{sig(u.H_s)} s"},
                {"name": "Governor τ_g", "value": f"{sig(u.Tg_s)} s"}, {"name": "Turbine τ_t", "value": f"{sig(u.Tt_s)} s"}]
    else:
        out += [{"name": "Droop R", "value": f"{sig(u.R_pu_own)} pu each"}, {"name": "Inertia H", "value": f"{sig(u.H_s)} s each"}]
    out.append({"name": "Load damping D", "value": f"{sig(a.D_pu)} pu"})
    if a.agc_enabled:
        out.append({"name": "AGC gain K_I", "value": sig(a.Ki)})
    for e in sc.events:
        if e.kind == "load_step":
            out.append({"name": "Disturbance", "value": f"load {e.dP_mw:+.0f} MW at t = {sig(e.t_s)} s"})
        elif e.kind == "unit_trip":
            tripped = next(x for x in sc.units if x.id == e.unit_id)
            out.append({"name": "Disturbance", "value": f"{tripped.name} ({sig(tripped.p0_mw)} MW) trips at t = {sig(e.t_s)} s"})
    if any(e.kind == "unit_trip" for e in sc.events):
        out.append({"name": "Load shedding", "value": f"{len(a.ufls)} stage{'s' if len(a.ufls) != 1 else ''} of "
                    f"{sig(a.ufls[0].shed_mw) if a.ufls else 0} MW" if a.ufls else "none"})
        if a.uf_trip_hz:
            out.append({"name": "Generator protection", "value": f"trips below {sig(a.uf_trip_hz)} Hz"})
    return out


_SAME = {"droop": "Droop R", "governor": "Governor τ_g", "inertia": "Inertia H", "agc": "AGC gain K_I", "trip": "Inertia H"}


def _case(k: Knob, v: float, label: str) -> dict:
    sc = _scenario(k, v)
    outcome, r = run(sc)
    f = next(s for s in r.series if s.name.startswith("f_hz."))
    shown = [c for c in _context(sc) if c["name"] != _SAME.get(k.id)]  # the changed value is shown on its own
    case = {"label": label, "knob": k.name, "value": _fmt(k, v), "context": shown, "outcome": outcome,
            "t": [round(x, 3) for x in r.t_s], "f_hz": [round(x, 4) for x in f.values],
            "nadir_hz": round(min(f.values), 3), "end_hz": round(f.values[-1], 3),
            "blackout_t_s": r.blackout_t_s, "stopped": r.stop_reason, "scenario": sc.model_dump()}
    case["what"] = _what(case)
    return case


def _what(c: dict) -> str:
    if c["outcome"] == "blackout":
        return (f"The frequency fell to the generator protection's setting at t = {sig(c['blackout_t_s'])} s and the "
                "units disconnected: a blackout.")
    if c["outcome"] == "unstable":
        if c["stopped"]:
            return ("The swings grew on every cycle until the run was stopped: the frequency left the range where the "
                    "linear model holds (10 % of nominal).")
        return "The swings grow on every cycle and keep growing: nothing brings the frequency back."
    if c["outcome"] == "marginal":
        return "The swings neither grow nor die out: the loop sits on its stability limit."
    return f"The swings die out; the lowest frequency is {sig(c['nadir_hz'], 4)} Hz and it settles near {sig(c['end_hz'], 4)} Hz."


def _why(k: Knob, cases: list[dict]) -> str:
    text = k.why
    if not k.discrete:
        lim, up_good = limit(k.id)
        good_side = "above" if up_good else "below"
        text += (f" The solver's limit for this setup is {k.name} = {sig(lim)} {k.unit}".rstrip() +
                 f": stable {good_side} it.")
    return text


def _choices(k: Knob) -> list[dict]:
    ids = ["stable", "unstable", "blackout"] if k.bad == "blackout" else ["stable", "unstable"]
    return [{"id": i, "label": i.capitalize()} for i in ids]


def _round(k: Knob, values: list[float], **extra) -> dict:
    cases = [_case(k, v, "AB"[i] if len(values) > 1 else "") for i, v in enumerate(values)]
    rnd = {"mode": "single" if len(cases) == 1 else "pair", "id": f"numbers:{k.id}", "knob": k.id, "knob_name": k.name, "preset": k.preset,
           "preset_title": PRESETS[k.preset].title, "cases": cases, "why": _why(k, cases), "choices": _choices(k), **extra}
    if len(cases) == 1:
        rnd["question"] = "Will this run stay stable?" if k.bad == "unstable" else "What happens after the trip?"
        rnd["answer"] = cases[0]["outcome"]
    else:
        good = [i for i, c in enumerate(cases) if c["outcome"] == "stable"]
        rnd["question"] = ("Which one stays stable?" if k.bad == "unstable" else "Which one keeps the lights on?")
        rnd["answer"] = cases[good[0]]["label"] if len(good) == 1 else None
        rnd["choices"] = [{"id": c["label"], "label": c["label"]} for c in cases]
    return rnd


# The fixed learning series: easy to hard, every knob once. The values are choices of the series; every answer is
# the solver's, computed when the round is asked for.
LEARN: list[tuple[str, list[float]]] = [
    ("droop", [0.05]), ("droop", [0.01]), ("droop", [0.02, 0.012]),
    ("governor", [1.0]), ("inertia", [2.0]), ("inertia", [3.0, 6.0]),
    ("stages", [3]), ("stages", [0]), ("stages", [0, 1]),
    ("agc", [40.0]),
]


def learn_series(advanced: bool) -> list[tuple[str, list[float]]]:
    return [r for r in LEARN if advanced or not KNOBS[r[0]].advanced]


def learn_round(index: int, advanced: bool) -> dict:
    series = learn_series(advanced)
    if not 0 <= index < len(series):
        raise ValueError(f"the learning series has rounds 0 to {len(series) - 1}")
    knob, values = series[index]
    return _round(KNOBS[knob], values, kind="learn", index=index, total=len(series))


def random_round(level: int, seed: int, advanced: bool) -> dict:
    """A round at a distance from the limit set by the level; for a pair, one value on each side of the limit."""
    level = min(3, max(1, level))
    rng = random.Random(seed)
    knobs = [k for k in KNOBS.values() if not k.discrete and (advanced or not k.advanced)]
    k = rng.choice(knobs)
    lim, up_good = limit(k.id)
    lo, hi = LEVEL_FACTOR[level]
    pair = rng.random() < 0.4
    for _ in range(12):
        fac = [rng.uniform(lo, hi) for _ in range(2)]
        good_v = lim * fac[0] if up_good else lim / fac[0]
        bad_v = lim / fac[1] if up_good else lim * fac[1]
        good_v, bad_v = (min(max(x, k.lo), k.hi) for x in (good_v, bad_v))
        good_v, bad_v = float(sig(good_v)), float(sig(bad_v))
        if pair:
            values = [good_v, bad_v] if rng.random() < 0.5 else [bad_v, good_v]
            rnd = _round(k, values, kind="random", level=level, seed=seed)
            if rnd["answer"] is not None:  # exactly one of the two is stable, as the question says
                return rnd
        else:
            rnd = _round(k, [good_v if rng.random() < 0.5 else bad_v], kind="random", level=level, seed=seed)
            return rnd
    return random_round(level - 1, seed + 1, advanced) if level > 1 else _round(k, [good_v], kind="random", level=level, seed=seed)
