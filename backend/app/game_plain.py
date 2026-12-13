"""Stability game, plain-word rounds (A-44): no table of values to read.

- "What happens if…?": a situation in words; the player picks what the frequency does. The solver runs it and the
  answer is the class of its curve (see `classify`), never a hand-typed result.
- "Fix the station": a run that goes wrong; the player picks one change from a few. The solver runs every change and
  the answer is the one that fixes it.
- Concept quiz: questions on the ideas of the lecture notes (06 Power Systems Control.pdf, page cited on each) and
  the app's own part text. These are facts, not runs: they are listed in docs/game_questions.md for the team to check.
- Spot the part: a part of the 3D station is circled (or named) and the player names it (or clicks it). The names
  and roles come from frontend/src/data/parts.ts, so only the part ids live here.

Every round says what it expects (`expect`), and the tests check that the solver agrees, so the explanation written
next to a round can never contradict the run the player is shown."""
from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Callable

from app.game import PRESETS, sig
from app.scenarios import ADVANCED
from app.schemas import Scenario
from app.solvers import service

DT_S = 0.05
BACK_TOL_HZ = 0.02   # "back at 60 Hz": within 0.02 Hz of nominal at the end of the run
SAME_TOL_HZ = 0.02   # two areas "settle at the same frequency": within 0.02 Hz of each other
ADVANCED_IDS = {s.id for s in ADVANCED}

# What the frequency can do, in words. A round offers a few of these; the solver's curve picks one.
OUTCOMES = {
    "drop_below": "It dips, then settles a little below 60 Hz",
    "drop_back": "It dips, then climbs all the way back to 60 Hz",
    "rise_above": "It rises, then settles a little above 60 Hz",
    "rise_back": "It rises, then comes all the way back to 60 Hz",
    "unstable": "It swings, and the swings keep growing",
    "blackout": "It falls so far that the protection trips: blackout",
    "a2_flat": "Region 2 does not notice: it stays at 60 Hz",
    "a2_same": "Region 2 dips too, and both settle at the same frequency",
    "a2_rise": "Region 2 speeds up while region 1 slows down",
}


def _area_curves(r) -> dict[str, list[float]]:
    return {s.name.split(".", 1)[1]: s.values for s in r.series if s.name.startswith("f_hz.")}


def classify(r, area: str = "a1") -> str:
    """The plain-word class of one run, from the solver's own result."""
    if r.blackout_t_s is not None:
        return "blackout"
    if r.stability != "stable":
        return "unstable"
    f = _area_curves(r)[area]
    drop = (60 - min(f)) >= (max(f) - 60)
    back = abs(f[-1] - 60) <= BACK_TOL_HZ
    if drop:
        return "drop_back" if back else "drop_below"
    return "rise_back" if back else "rise_above"


def classify_region2(r) -> str:
    f = _area_curves(r)
    f1, f2 = f["a1"], f["a2"]
    if max(abs(x - 60) for x in f2) <= BACK_TOL_HZ:
        return "a2_flat"
    if abs(f1[-1] - f2[-1]) <= SAME_TOL_HZ and min(f2) < 60:
        return "a2_same"
    return "a2_rise"


# ---- building scenarios ---------------------------------------------------------------------------------------

Change = Callable[[Scenario], None]


def _all_units(field_: str, v: float) -> Change:
    def f(sc: Scenario) -> None:
        for u in sc.units:
            setattr(u, field_, v)
    return f


def _load_step(mw: float) -> Change:
    def f(sc: Scenario) -> None:
        for e in sc.events:
            if e.kind == "load_step":
                e.dP_mw = mw
    return f


def _ufls(n: int) -> Change:
    def f(sc: Scenario) -> None:
        sc.areas[0].ufls = PRESETS["S-TRIP"].areas[0].model_copy(deep=True).ufls[:n]
    return f


def _agc(ki: float) -> Change:
    def f(sc: Scenario) -> None:
        sc.areas[0].agc_enabled = True
        sc.areas[0].Ki = ki
    return f


def _then(*changes: Change) -> Change:
    def f(sc: Scenario) -> None:
        for c in changes:
            c(sc)
    return f


def _noop(sc: Scenario) -> None:
    return None


# Name of a round's run when it is opened in the lab (the stories all start alike, so they are named here).
LAB_TITLES = {
    "factory_on": "a factory switches on", "factory_off": "a factory switches off",
    "factory_agc": "a factory switches on, with AGC", "trip_no_shedding": "a generator trips, no load shedding",
    "trip_shedding": "a generator trips, with load shedding", "two_regions": "a load switches on in region 1",
    "strong_droop": "droop far too aggressive", "slow_governor": "a sluggish governor",
    "no_shedding": "a generator trips, no load shedding", "offset": "frequency settles below 60 Hz",
    "agc_too_fast": "AGC tuned far too eagerly",
}


def build(preset: str, change: Change, title: str) -> Scenario:
    sc = PRESETS[preset].model_copy(deep=True)
    change(sc)
    return sc.model_copy(update={"title": f"Game: {title}"})


def simulate(sc: Scenario, duration: float):
    return service.simulate(sc, duration=duration, dt=DT_S, include_states=False)


def _case(sc: Scenario, r, label: str, desc: str) -> dict:
    curves = _area_curves(r)
    f1 = curves["a1"]
    case = {"label": label, "desc": desc, "t": [round(x, 3) for x in r.t_s], "f_hz": [round(x, 4) for x in f1],
            "nadir_hz": round(min(f1), 3), "end_hz": round(f1[-1], 3), "blackout_t_s": r.blackout_t_s,
            "outcome": classify(r), "scenario": sc.model_dump()}
    if "a2" in curves:
        case["f2_hz"] = [round(x, 4) for x in curves["a2"]]
    return case


# ---- "What happens if…?" --------------------------------------------------------------------------------------

@dataclass(frozen=True)
class WhatIf:
    id: str
    preset: str
    story: str
    question: str
    choices: tuple[str, ...]
    expect: str
    why: str
    change: Change = _noop
    duration: float = 20.0
    region2: bool = False


WHATIFS: dict[str, WhatIf] = {w.id: w for w in [
    WhatIf("factory_on", "A",
           "One power station feeds a town on its own. A big factory switches on all at once.",
           "What happens to the town's frequency?", ("drop_below", "drop_back", "rise_above", "unstable"), "drop_below",
           "The extra power first comes out of the spinning rotor's stored energy, so it slows down and the frequency "
           "falls. The governor then opens the steam valve, but with droop alone it settles a little below 60 Hz: the "
           "droop needs a frequency error to keep the extra power flowing."),
    WhatIf("factory_off", "A",
           "One power station feeds a town on its own. A big factory that was running switches off all at once.",
           "What happens to the town's frequency?", ("drop_below", "rise_above", "rise_back", "unstable"), "rise_above",
           "With less load, the turbine's power is more than the town uses, so the rotor speeds up and the frequency "
           "rises. The governor closes the valve, and with droop alone it settles a little above 60 Hz.",
           change=_load_step(-50.0)),
    WhatIf("factory_agc", "A",
           "One power station feeds a town on its own, and its control centre runs AGC, an integral controller that "
           "keeps adjusting the speed changer. A big factory switches on all at once.",
           "What happens to the town's frequency?", ("drop_below", "drop_back", "unstable", "blackout"), "drop_back",
           "The droop still catches the fall, but the integral controller keeps adding up the frequency error and "
           "moves the speed changer until the error is zero, so the frequency returns to 60 Hz.",
           change=_agc(7.0), duration=40.0),
    WhatIf("trip_no_shedding", "S-TRIP",
           "Three generators share the load. One of them suddenly trips off, and there is no automatic load "
           "shedding.",
           "What happens to the grid's frequency?", ("drop_below", "unstable", "blackout"), "blackout",
           "The two units left cannot pick up the lost power fast enough. The frequency falls past the generators' "
           "under-frequency protection, which disconnects them: a blackout.",
           change=_ufls(0)),
    WhatIf("trip_shedding", "S-TRIP",
           "Three generators share the load. One of them suddenly trips off, and automatic load shedding is "
           "switched on.",
           "What happens to the grid's frequency?", ("drop_below", "unstable", "blackout"), "drop_below",
           "As the frequency falls, the load-shedding relays disconnect blocks of load, so the units left can carry "
           "what remains. The frequency settles below 60 Hz instead of reaching the protection's setting."),
    WhatIf("two_regions", "C",
           "Two regions are joined by a tie line. A big load switches on in region 1 only.",
           "What happens to region 2's frequency?", ("a2_flat", "a2_same", "a2_rise"), "a2_same",
           "The tie line ties the two regions together, so they settle at one common frequency. Region 2's "
           "governors help: power flows over the tie line from region 2 to region 1.",
           region2=True),
]}


@dataclass(frozen=True)
class Versus:
    """Two runs side by side; the player picks the one that matches the question."""
    id: str
    preset: str
    question: str
    a: tuple[str, Change]
    b: tuple[str, Change]
    metric: str               # "deeper" (lower lowest point), "lights" (no blackout), "back" (ends at 60 Hz)
    expect: str               # "A" or "B"
    why: str
    duration: float = 20.0


VERSUS: dict[str, Versus] = {v.id: v for v in [
    Versus("heavy_light", "A", "Two power stations, each feeding a town on its own, are identical except for their rotors. The same big "
           "factory switches on in both towns. Whose frequency falls further?",
           ("A heavy rotor: lots of stored energy (high inertia)", _all_units("H_s", 10.0)),
           ("A light rotor: little stored energy (low inertia)", _all_units("H_s", 2.0)),
           "deeper", "B",
           "Inertia is the energy stored in the spinning rotor. With less of it, the rotor slows down faster, so the "
           "frequency falls further before the governor can catch it."),
    Versus("shedding", "S-TRIP", "Two grids, each with three generators sharing the load. In both, one generator suddenly trips off. Which "
           "grid keeps the lights on?",
           ("No automatic load shedding", _ufls(0)),
           ("Automatic load shedding switched on", _noop),
           "lights", "B",
           "Load shedding disconnects some load as the frequency falls, so the remaining generators can hold the "
           "rest. Without it the frequency reaches the generators' protection setting."),
    Versus("droop_or_agc", "A", "Two identical power stations, each feeding a town on its own, are controlled in different ways. The same "
           "big factory switches on in both towns. Whose frequency ends back at exactly 60 Hz?",
           ("Droop only", _noop),
           ("Droop plus AGC (integral control)", _agc(7.0)),
           "back", "B",
           "Droop alone leaves a steady frequency error. The integral controller of AGC keeps acting as long as any "
           "error remains, which is why it is also called reset action.",
           duration=40.0),
]}


def _metric(v: Versus, cases: list[dict]) -> str:
    if v.metric == "deeper":
        return min(cases, key=lambda c: c["nadir_hz"])["label"]
    if v.metric == "lights":
        ok = [c for c in cases if c["outcome"] != "blackout"]
    else:  # back
        ok = [c for c in cases if c["outcome"] in ("drop_back", "rise_back")]
    return ok[0]["label"] if len(ok) == 1 else ""


def whatif_round(wid: str) -> dict:
    if wid in WHATIFS:
        w = WHATIFS[wid]
        sc = build(w.preset, w.change, LAB_TITLES[w.id])
        r = simulate(sc, w.duration)
        case = _case(sc, r, "", w.story)
        answer = classify_region2(r) if w.region2 else case["outcome"]
        return {"mode": "whatif", "id": f"whatif:{w.id}", "story": w.story, "question": w.question,
                "choices": [{"id": c, "label": OUTCOMES[c]} for c in w.choices], "answer": answer, "why": w.why,
                "cases": [case], "region2": w.region2}
    v = VERSUS[wid]
    cases = []
    for label, (desc, change) in zip("AB", (v.a, v.b)):
        sc = build(v.preset, change, desc)
        cases.append(_case(sc, simulate(sc, v.duration), label, desc))
    setup, _, ask = v.question.rpartition(". ")   # the situation goes above, the question itself below
    return {"mode": "versus", "id": f"versus:{v.id}", "story": setup + "." if setup else "",
            "question": ask if setup else v.question,
            "choices": [{"id": c["label"], "label": c["desc"]} for c in cases], "answer": _metric(v, cases),
            "why": v.why, "cases": cases}


# ---- "Fix the station" ----------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Fix:
    id: str
    preset: str
    story: str
    broken: Change
    goal: str                 # "stable", "lights" (no blackout) or "back" (ends at 60 Hz)
    actions: tuple[tuple[str, str, Change], ...]   # (id, words, change applied on top of the broken run)
    expect: str
    why: str
    duration: float = 20.0


GOAL_TEXT = {"stable": "stops the frequency's growing swings", "lights": "avoids the blackout",
             "back": "brings the frequency back to exactly 60 Hz"}


def _ok(goal: str, outcome: str) -> bool:
    if goal == "stable":
        return outcome not in ("unstable", "blackout")
    if goal == "lights":
        return outcome != "blackout"
    return outcome in ("drop_back", "rise_back")


FIXES: dict[str, Fix] = {f.id: f for f in [
    Fix("strong_droop", "A",
        "One power station feeds a town on its own. After a big factory switches on, the frequency swings more and more. Someone set the droop far too "
        "aggressive.", _all_units("R_pu_own", 0.012), "stable",
        (("gentler", "Make the droop gentler", _all_units("R_pu_own", 0.05)),
         ("stronger", "Make the droop even more aggressive", _all_units("R_pu_own", 0.008)),
         ("slower_gov", "Make the governor slower", _all_units("Tg_s", 0.6)),
         ("smaller_step", "Switch on only half of the factory", _load_step(25.0))),
        "gentler",
        "A gentler droop means the governor reacts less hard to each swing, so it stops overshooting. A smaller "
        "load step does not help: in this model the swings grow whatever the size of the disturbance."),
    Fix("slow_governor", "A",
        "One power station feeds a town on its own. After a big factory switches on, the frequency swings more and "
        "more. The governor's valve mechanism has become very "
        "sluggish.", _then(_all_units("R_pu_own", 0.02), _all_units("Tg_s", 1.0)), "stable",
        (("faster_gov", "Repair the governor so it is fast again", _all_units("Tg_s", 0.2)),
         ("stronger", "Make the droop more aggressive", _all_units("R_pu_own", 0.012)),
         ("lighter", "Use a lighter rotor", _all_units("H_s", 2.0))),
        "faster_gov",
        "A slow governor corrects late, out of step with the swing, so it pushes the swing further. A fast governor "
        "corrects in time. A more aggressive droop or a lighter rotor makes the swings worse."),
    Fix("no_shedding", "S-TRIP",
        "Three generators share the load, with no automatic load shedding. One of them trips, and the frequency "
        "falls until the protection disconnects everything: a blackout.",
        _ufls(0), "lights",
        (("shedding", "Switch on automatic load shedding", _ufls(3)),
         ("slower_gov", "Make the governors slower", _all_units("Tg_s", 0.6)),
         ("lighter", "Use lighter rotors", _all_units("H_s", 2.0))),
        "shedding",
        "Load shedding disconnects blocks of load as the frequency falls, so the generators left are no longer "
        "overloaded. Slower governors and lighter rotors only let the frequency fall faster."),
    Fix("offset", "A",
        "One power station feeds a town on its own. After a big factory switches on, the frequency settles below 60 Hz "
        "and stays there. The customers want exactly "
        "60 Hz back.", _noop, "back",
        (("agc", "Switch on AGC (an integral controller)", _agc(7.0)),
         ("stronger", "Make the droop a little more aggressive", _all_units("R_pu_own", 0.03)),
         ("heavier", "Use a heavier rotor", _all_units("H_s", 10.0))),
        "agc",
        "Droop alone always leaves a steady error. A more aggressive droop only makes the error smaller, and a "
        "heavier rotor only slows the fall. The integral controller keeps acting until the error is zero.",
        duration=40.0),
    Fix("agc_too_fast", "A",
        "One power station feeds a town on its own. Its control centre's AGC was tuned far too eagerly, and after a "
        "big factory switches on the frequency swings more and more.",
        _agc(40.0), "stable",
        (("calmer", "Turn the AGC gain down", _agc(7.0)),
         ("eager", "Turn the AGC gain up even more", _agc(80.0)),
         ("slower_gov", "Make the governor slower", _all_units("Tg_s", 0.6))),
        "calmer",
        "An integral gain that is too high overcorrects the frequency error again and again; the notes warn that it "
        "must be small enough not to drive the area into a chase."),
]}


def fix_round(fid: str) -> dict:
    f = FIXES[fid]
    sc = build(f.preset, f.broken, LAB_TITLES[f.id])
    broken = _case(sc, simulate(sc, f.duration), "", "As it is now")
    results = {}
    for aid, words, change in f.actions:
        sca = build(f.preset, _then(f.broken, change), words)
        c = _case(sca, simulate(sca, f.duration), "", words)
        c["fixed"] = _ok(f.goal, c["outcome"])
        results[aid] = c
    good = [aid for aid, c in results.items() if c["fixed"]]
    return {"mode": "fix", "id": f"fix:{f.id}", "story": f.story,
            "question": f"Which change to the station {GOAL_TEXT[f.goal]}?",
            "choices": [{"id": aid, "label": words} for aid, words, _ in f.actions],
            "answer": good[0] if len(good) == 1 else "", "why": f.why, "cases": [broken], "results": results,
            "goal": f.goal}


# ---- Concept quiz (facts: checked by the team, see docs/game_questions.md) -------------------------------------

@dataclass(frozen=True)
class Quiz:
    id: str
    question: str
    choices: tuple[str, ...]  # the first is the right one; the round shuffles them
    why: str
    source: str


NOTES = "lecture notes, 06 Power Systems Control.pdf"
QUIZ: dict[str, Quiz] = {q.id: q for q in [
    Quiz("p_affects", "A change in real (active) power mainly affects which quantity?",
         ("The frequency", "The voltage", "The power factor", "Nothing: frequency is fixed by the clock"),
         "Real power changes mainly move the frequency, while reactive power mainly depends on the voltage "
         "magnitude. That is why the two are controlled separately.", f"{NOTES}, p. 1"),
    Quiz("avr_job", "Which control loop looks after the voltage and the reactive power?",
         ("The AVR (automatic voltage regulator)", "The LFC (load frequency control)", "The AGC integrator",
          "The tie line"),
         "The LFC loop controls real power and frequency; the AVR loop regulates reactive power and voltage "
         "magnitude.", f"{NOTES}, p. 1"),
    Quiz("separate", "Why can the frequency loop and the voltage loop be studied separately?",
         ("The voltage loop is much faster, so its transients die out before they affect the frequency",
          "They use the same controller", "The voltage never changes", "The frequency loop is much faster"),
         "The excitation time constant is much smaller than the prime mover's, so the coupling between LFC and AVR "
         "is negligible.", f"{NOTES}, p. 2"),
    Quiz("lfc_goals", "Which of these is NOT a job of load frequency control?",
         ("Keeping the terminal voltage constant", "Keeping the frequency reasonably uniform",
          "Dividing the load between the generators", "Holding the tie-line exchange to schedule"),
         "The three objectives of LFC are a uniform frequency, dividing the load between generators and controlling "
         "the tie-line interchange schedules. The voltage is the AVR's job.", f"{NOTES}, p. 3"),
    Quiz("first_power", "A load suddenly switches on. Where does the extra power come from in the first instant?",
         ("The kinetic energy stored in the spinning rotors", "The AVR", "The load-shedding relays",
          "Nowhere: the load waits"),
         "The power deficit is first supplied by the kinetic energy of the rotating system. Losing that energy is "
         "what slows the turbine and drops the frequency.", f"{NOTES}, p. 6"),
    Quiz("why_droop", "Governors let the speed drop a little as the load rises (a droop). Why?",
         ("For stable operation", "To save fuel", "To raise the voltage", "Because the speed sensor is slow"),
         "The notes give the reason directly: for stable operation, the governors are designed to permit the speed "
         "to drop as the load increases.", f"{NOTES}, p. 6"),
    Quiz("offset", "With droop control only, where does the frequency end up after a load increase?",
         ("A little below nominal: a steady-state error remains", "Exactly back at nominal",
          "It keeps falling until the protection trips", "Above nominal"),
         "The steady-state deviation is −ΔP_L divided by (L + 1/R): not zero unless something else acts. The "
         "constant speed will not be the set point; there will be an offset.", f"{NOTES}, pp. 9 and 15"),
    Quiz("agc_does", "What does adding an integral controller (AGC) do for frequency?",
         ("It removes the steady-state error and brings the frequency back to nominal",
          "It makes the frequency fall faster", "It replaces the governor", "It controls the voltage"),
         "The integral unit monitors the average error over time and overcomes the offset. Because it returns the "
         "system to its set point, integral action is also called reset action.", f"{NOTES}, p. 15"),
    Quiz("motor_loads", "Which kind of load draws less power when the frequency falls?",
         ("Motor (inductive) loads", "Resistive loads such as heaters", "Neither: no load depends on frequency",
          "Only lighting"),
         "For resistive loads the power does not depend on frequency; motor loads are sensitive to it. That "
         "frequency sensitivity is the load damping L (also written D).", f"{NOTES}, p. 4"),
    Quiz("who_picks_up", "Two generators share a load increase. Which one picks up more of it?",
         ("The one with the smaller droop R (on a common base)", "The one with the larger droop R",
          "They always share it equally", "The one that is further away"),
         "Each unit's change in output is −Δω/R, so a smaller R means a larger share for the same frequency drop. In "
         "the class example the unit with R = 0.08 pu took 50 MW and the one with 0.1 pu took 40 MW.",
         f"{NOTES}, pp. 9 and 13"),
    Quiz("emergency", "During a large disturbance or an emergency, what happens to AGC?",
         ("It is bypassed, and emergency controls are applied", "It works twice as fast",
          "It switches to controlling the voltage", "It shuts down the generators"),
         "AGC assumes the system is stable and a steady state can be reached. In large transient disturbances and "
         "emergencies it is bypassed and other emergency controls take over.", f"{NOTES}, p. 16"),
    Quiz("coherent", "Generators that swing together in unison are called…",
         ("Coherent: they can be treated as one control area", "Synchronous condensers", "Isolated",
          "Interconnected but independent"),
         "A group of closely coupled generators that swing in unison is coherent, so one LFC loop can represent the "
         "whole group: a control area.", f"{NOTES}, p. 17"),
    Quiz("tie_direction", "Which way does extra power flow on the tie line between two areas?",
         ("From the area whose rotor angle moves ahead to the one that falls behind",
          "Always from area 1 to area 2", "From the area with the larger load", "It never changes"),
         "The flow depends on the phase-angle difference: if Δδ₁ > Δδ₂, power flows from area 1 to area 2.",
         f"{NOTES}, p. 18"),
    Quiz("ace", "What does an area's area control error (ACE) combine?",
         ("Its tie-line error and its frequency error", "Its voltage and its current",
          "The load of both areas", "Only the frequency error"),
         "ACE is the tie-line power deviation plus the bias factor times the frequency deviation. Each area drives "
         "its own ACE to zero, so each area absorbs its own load changes.", f"{NOTES}, p. 21"),
    Quiz("ki_size", "How should the AGC integrator gain be chosen?",
         ("Small enough that it does not send the area into a chase", "As large as possible",
          "Exactly equal to the droop R", "It does not matter"),
         "The notes warn that the integrator gain must be chosen small enough not to cause the area to go into a "
         "chase mode. The \"fix the station\" rounds show what happens when it is too large.", f"{NOTES}, p. 21"),
    Quiz("prime_movers", "Which of these is NOT a prime mover?",
         ("A transformer", "A hydraulic turbine at a waterfall", "A steam turbine burning coal or gas",
          "A gas turbine"),
         "A prime mover is the source of mechanical power: hydraulic turbines, steam turbines (coal, gas or nuclear "
         "fuel) and gas turbines. A transformer only changes voltage.", f"{NOTES}, p. 5"),
    Quiz("inertia_app", "What does a larger inertia H do after a disturbance?",
         ("The frequency changes more slowly", "The frequency changes faster", "It removes the steady-state error",
          "It raises the voltage"),
         "Inertia is the energy stored in the spinning rotor. More of it makes the frequency change more slowly "
         "after a disturbance.", "app text (inertia constant H, Change values panel)"),
]}


def quiz_round(qid: str, seed: int) -> dict:
    q = QUIZ[qid]
    order = list(range(len(q.choices)))
    random.Random(f"{qid}:{seed}").shuffle(order)
    return {"mode": "quiz", "id": f"quiz:{q.id}", "question": q.question,
            "choices": [{"id": str(i), "label": q.choices[i]} for i in order], "answer": "0", "why": q.why,
            "source": q.source}


# ---- Spot the part ---------------------------------------------------------------------------------------------

PARTS = ("speedChanger", "governor", "turbine", "rotor", "load", "droop", "exciter", "coupling")


def part_round(part: str, task: str, seed: int) -> dict:
    """task "name": the part is circled, pick its name. task "find": the name is given, click it in 3D."""
    if part not in PARTS or task not in ("name", "find"):
        raise ValueError(f"no part round {part}/{task}")
    rng = random.Random(f"{part}:{task}:{seed}")
    others = rng.sample([p for p in PARTS if p != part], 3)
    choices = others + [part]
    rng.shuffle(choices)
    return {"mode": "part", "id": f"part:{task}:{part}", "task": task, "part": part,
            "question": "Which part is circled?" if task == "name" else "Click this part in the station:",
            "choices": [{"id": p, "label": p} for p in choices] if task == "name" else [], "answer": part}


# ---- the series and the random mix -----------------------------------------------------------------------------

def _advanced_ok(rid: str, advanced: bool) -> bool:
    kind, _, key = rid.partition(":")
    preset = None
    if kind == "whatif":
        w = WHATIFS.get(key) or VERSUS.get(key)
        preset = w.preset
        uses_agc = key in ("factory_agc", "droop_or_agc")
    elif kind == "fix":
        f = FIXES[key]
        preset = f.preset
        uses_agc = key in ("offset", "agc_too_fast")
    else:
        return True
    return advanced or (preset not in ADVANCED_IDS and not uses_agc)


# The story series: plain rounds only, easy to hard, each kind several times. (The numbers series is game.LEARN.)
STORY: list[str] = [
    "whatif:factory_on", "quiz:first_power", "part:name:governor", "whatif:factory_off", "quiz:why_droop",
    "versus:heavy_light", "fix:strong_droop", "part:find:turbine", "quiz:offset", "whatif:factory_agc",
    "fix:offset", "whatif:trip_no_shedding", "versus:shedding", "quiz:avr_job", "part:name:exciter",
    "whatif:two_regions", "fix:agc_too_fast", "quiz:lfc_goals",
]


def _rid_ok(rid: str, advanced: bool) -> bool:
    kind, _, rest = rid.partition(":")
    if kind == "versus":
        rid = f"whatif:{rest}"
    return _advanced_ok(rid, advanced)


def story_series(advanced: bool) -> list[str]:
    return [r for r in STORY if _rid_ok(r, advanced)]


def make(rid: str, seed: int = 0) -> dict:
    kind, _, rest = rid.partition(":")
    if kind in ("whatif", "versus"):
        return whatif_round(rest)
    if kind == "fix":
        return fix_round(rest)
    if kind == "quiz":
        return quiz_round(rest, seed)
    if kind == "part":
        task, _, part = rest.partition(":")
        return part_round(part, task, seed)
    raise ValueError(f"unknown round {rid}")


def story_round(index: int, advanced: bool) -> dict:
    series = story_series(advanced)
    if not 0 <= index < len(series):
        raise ValueError(f"the story series has rounds 0 to {len(series) - 1}")
    return {**make(series[index], seed=index), "kind": "story", "index": index, "total": len(series)}


def all_ids(advanced: bool) -> dict[str, list[str]]:
    return {
        "whatif": [r for r in [f"whatif:{k}" for k in WHATIFS] + [f"versus:{k}" for k in VERSUS] if _rid_ok(r, advanced)],
        "fix": [r for r in [f"fix:{k}" for k in FIXES] if _rid_ok(r, advanced)],
        "quiz": [f"quiz:{k}" for k in QUIZ],
        "part": [f"part:{t}:{p}" for p in PARTS for t in ("name", "find")],
    }


# share of each kind in the endless mix ("stability" is game.random_round, the only kind with levels)
MIX = (("stability", 0.35), ("whatif", 0.2), ("fix", 0.15), ("quiz", 0.2), ("part", 0.1))


def mix_kind(seed: int) -> str:
    x = random.Random(f"mix:{seed}").random()
    for kind, share in MIX:
        if x < share:
            return kind
        x -= share
    return MIX[-1][0]


def mix_round(kind: str, seed: int, avoid: list[str], advanced: bool) -> dict:
    pool = all_ids(advanced)[kind]
    fresh = [r for r in pool if r not in set(avoid)] or pool
    rid = random.Random(f"pick:{seed}").choice(fresh)
    return {**make(rid, seed), "kind": "mix", "seed": seed}

