"""'Explain this run': the run described in plain words.

Every number comes from the solver (service.analyze). The facts are formatted here, once; the explanation is then
written either by a fixed template (always available, offline) or, when a Gemini API key is configured, by Google
Gemini, which only rewords the facts. A Gemini text is accepted only if every number in it appears in the facts;
otherwise, or on any error, timeout or rate limit, the template text is returned with the reason (A-42).
Only simulation numbers are sent: no names, accounts or other personal data.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from app.schemas import Scenario
from app.solvers import service

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"
DEFAULT_MODEL = "gemini-3.6-flash"  # free tier (ai.google.dev pricing, read 12 Dec 2026); GEMINI_MODEL overrides
TIMEOUT_S = 45
MAX_CHARS = 2400

SYSTEM = (
    "You explain a power-system simulation to an undergraduate student of power-system control (load frequency "
    "control and voltage regulation). You receive FACTS computed by a verified solver. Rules: use only the numbers "
    "in FACTS, written exactly as given, with their units; never compute, estimate, round or invent a number; do "
    "not use digits for anything else (write words such as 'two' or 'second'). Explain what happened and why, "
    "linking it to droop, inertia, load damping, AGC or protection where the facts mention them. Plain text, two or "
    "three short paragraphs, 90 to 170 words, no headings, no lists, no markdown.")


def _key() -> str | None:
    """GEMINI_API_KEY from the environment (Vercel: project settings), else from backend/.env (git-ignored)."""
    k = os.environ.get("GEMINI_API_KEY")
    if k:
        return k.strip()
    env = Path(__file__).resolve().parents[1] / ".env"
    if env.is_file():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("GEMINI_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"') or None
    return None


def model_name() -> str:
    return os.environ.get("GEMINI_MODEL", DEFAULT_MODEL)


def ai_available() -> bool:
    return _key() is not None


def _f(x: float, d: int) -> str:
    v = round(x, d)
    if v == 0:
        v = 0.0
    return f"{v:.{d}f}"


def _signed(x: float, d: int) -> str:
    s = _f(x, d)
    return s if s.startswith("-") else "+" + s


def facts(sc: Scenario) -> list[str]:
    """The run's results as short sentences; every number in them comes from the solver."""
    an = service.analyze(sc)
    full_events = list(sc.events) + list(an.response.triggered_events)
    unit = {u.id: u for u in sc.units}
    area_no = {a.id: i + 1 for i, a in enumerate(sc.areas)}
    two = len(sc.areas) > 1
    where = (lambda aid: f" in area {area_no[aid]}") if two else (lambda aid: "")
    nu, na = len(sc.units), len(sc.areas)
    out = [f"Scenario: {sc.title}. {nu} generating unit{'s' if nu > 1 else ''}, {na} area{'s' if na > 1 else ''}, "
           f"nominal frequency {_f(sc.f0_hz, 0)} Hz, base {_f(sc.base_mva, 0)} MVA."]
    for a in sc.areas:
        if a.agc_enabled:
            out.append(f"AGC (integral control of the area control error) is on{where(a.id)}.")
    for e in sc.events:
        if e.kind == "load_step":
            out.append(f"Disturbance: the load changes by {_signed(e.dP_mw, 1)} MW{where(e.area_id)} at t = {_f(e.t_s, 2)} s.")
        elif e.kind == "ref_step":
            out.append(f"Disturbance: the speed changer of {unit[e.unit_id].name} steps by {_signed(e.dP_mw, 1)} MW at t = {_f(e.t_s, 2)} s.")
        elif e.kind == "vref_step":
            out.append(f"Disturbance: the AVR reference of {unit[e.unit_id].name} steps by {_signed(e.dV_pu, 3)} pu at t = {_f(e.t_s, 2)} s (provisional AVR model).")
        elif e.kind == "unit_trip":
            u = unit[e.unit_id]
            out.append(f"{u.name} ({_f(u.p0_mw, 0)} MW) trips at t = {_f(e.t_s, 2)} s: its breaker opens and its output is lost.")
    sheds = [e for e in full_events if e.kind == "load_shed"]
    if sheds:
        for e in sheds:
            out.append(f"Under-frequency load shedding: stage {e.stage + 1} disconnects {_f(e.dP_mw, 0)} MW{where(e.area_id)} at t = {_f(e.t_s, 2)} s.")
        out.append(f"In total {_f(sum(e.dP_mw for e in sheds), 0)} MW of load is shed (illustrative protection settings).")
    if an.response.blackout_t_s is not None:
        out.append(f"The frequency falls below the generator under-frequency trip setting: blackout at t = {_f(an.response.blackout_t_s, 2)} s; every unit disconnects.")

    stab = an.stability
    if an.response.blackout_t_s is None:  # after a blackout there is no loop left to classify
        out.append(f"The frequency loop is {stab}.")
    rl = an.root_locus
    if rl is not None and rl.crossings and len(sc.units) == 1 and len(sc.areas) == 1:
        Kc = rl.crossings[0].K
        out.append(f"Routh test: stable while K = 1/R is below K_crit = {_f(Kc, 2)}; now K = {_f(rl.K_current, 2)}, "
                   f"so R must stay above {_f(1 / Kc, 4)} pu.")
    ss = an.steady_state
    m = an.metrics
    if stab == "stable" and an.response.blackout_t_s is None:
        for a in sc.areas:
            p = a.id + "."
            if m.get(p + "nadir_hz") is not None and m.get(p + "t_nadir_s") is not None:
                word = "lowest" if (m.get(p + "peak_df_hz") or 0) < 0 else "highest"
                out.append(f"Frequency{where(a.id)}: {word} value {_f(m[p + 'nadir_hz'], 2)} Hz at t = {_f(m[p + 't_nadir_s'], 2)} s.")
            if m.get(p + "settling_time_s") is not None:
                out.append(f"It settles within 2 % after {_f(m[p + 'settling_time_s'], 1)} s.")
    if ss.valid:
        for x in ss.areas:
            a = next(a for a in sc.areas if a.id == x.area_id)
            if a.agc_enabled:
                out.append(f"Steady state{where(a.id)}: AGC returns the frequency to {_f(x.f_hz, 2)} Hz (Δf = {_f(x.df_hz, 3)} Hz).")
            else:
                out.append(f"Steady state{where(a.id)}: {_f(x.f_hz, 2)} Hz, a frequency error Δf = {_f(x.df_hz, 3)} Hz; "
                           f"area frequency response β = {_f(x.beta_pu, 2)} pu (load damping plus the sum of 1/R).")
            if abs(x.load_relief_mw) >= 0.05:
                out.append(f"Load damping{where(a.id)} relieves {_f(x.load_relief_mw, 1)} MW as the frequency falls.")
        if len(ss.units) > 1:
            shares = ", ".join(f"{unit[u.unit_id].name} {_signed(u.dP_mw, 1)} MW (R = {_f(unit[u.unit_id].R_pu_own, 3)} pu on its own base)" for u in ss.units)
            if not two and not any(a.agc_enabled for a in sc.areas):
                out.append(f"Each unit's change in output: {shares}; primary control shares the change in proportion to 1/R on a common base.")
            else:
                out.append(f"Each unit's change in output: {shares}.")
        if ss.p12_mw is not None and two:
            out.append(f"Tie line: the flow from area 1 to area 2 changes by {_f(ss.p12_mw, 1)} MW (negative means area 2 exports to area 1).")
    elif not ss.valid and ss.reason and an.response.blackout_t_s is None and stab == "stable":
        out.append(f"No steady state: {ss.reason.rstrip('.')}.")
    if an.response.stopped and an.response.stop_reason and an.response.blackout_t_s is None:
        out.append(f"The run stopped: {an.response.stop_reason.rstrip('.')}.")
    out += _why(sc, an, sheds)
    return out


def _why(sc: Scenario, an, sheds) -> list[str]:
    """Qualitative reasons (no numbers), so the template explains as well as reports."""
    w: list[str] = []
    trip = any(e.kind == "unit_trip" for e in sc.events)
    agc = any(a.agc_enabled for a in sc.areas)
    if an.stability == "unstable":
        w.append("Why: with a small droop R the governor loop gain K = 1/R is high; because the governor and turbine "
                 "respond with a delay, each correction overshoots more than the last, so the oscillation grows.")
    elif an.response.blackout_t_s is not None:
        w.append("Why: losing a unit leaves a generation deficit; without load shedding the governors cannot recover "
                 "the frequency fast enough, so it keeps falling until the generator protection disconnects the units.")
    elif trip:
        w.append("Why: losing a unit is a sudden generation deficit; until the governors respond, only the remaining "
                 "inertia limits how fast the frequency falls." + (" Shedding load restores the balance before the "
                 "generator protection has to act." if sheds else ""))
    if an.stability == "stable" and an.response.blackout_t_s is None:
        if agc:
            w.append("Why it returns to nominal: AGC keeps integrating the area control error ACE = ΔP_tie + B·Δf until "
                     "it is zero, so each area again covers its own load change and the frequency error disappears.")
        elif any(e.kind in ("load_step", "unit_trip") for e in sc.events):
            w.append("Why it dips and then settles: right after the change the units' output is unchanged, so the rotors "
                     "slow down and give up kinetic energy; the governors then raise the output through droop, and the "
                     "load draws a little less as the frequency falls. Droop alone leaves a steady error, Δf = −ΔP/β.")
    return w


def template_text(fs: list[str]) -> str:
    """The no-AI explanation: the facts as short paragraphs."""
    why = [f for f in fs if f.startswith("Why")]
    setup = [f for f in fs if f not in why and (f.startswith(("Scenario", "AGC", "Disturbance", "Under-frequency", "In total", "The frequency falls")) or " trips at " in f)]
    rest = [f for f in fs if f not in setup and f not in why]
    return "\n\n".join(p for p in (" ".join(setup), " ".join(rest), " ".join(why)) if p).replace("= -", "= −").replace(" -", " −")


_NUM = re.compile(r"\d+(?:\.\d+)?")


def numbers_ok(text: str, fs: list[str]) -> tuple[bool, list[str]]:
    """Every number in the text must appear, as written, in the facts (signs and word-numbers aside)."""
    allowed = set(_NUM.findall(" ".join(fs)))
    bad = [n for n in _NUM.findall(text) if n not in allowed]
    return not bad, bad


class GeminiCutOff(Exception):
    """Gemini stopped before finishing its answer (finishReason other than STOP)."""


def _post(url: str, body: dict, headers: dict) -> dict:
    """POST JSON; logs (never the key) when the reply starts and ends, so a slow call shows where the time goes."""
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json", **headers})
    name = url.rsplit("/", 1)[-1]
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            t1 = time.monotonic()
            raw = r.read()
    except urllib.error.HTTPError as e:  # status and Google's message, never the key
        print(f"explain: {name} HTTP {e.code} after {time.monotonic() - t0:.1f} s: {e.read()[:300]!r}", file=sys.stderr)
        raise
    except Exception as e:
        print(f"explain: {name} {type(e).__name__} after {time.monotonic() - t0:.1f} s", file=sys.stderr)
        raise
    print(f"explain: {name} headers after {t1 - t0:.1f} s, body after {time.monotonic() - t0:.1f} s, "
          f"{len(raw)} bytes", file=sys.stderr)
    return json.loads(raw.decode("utf-8"))


def _gemini(fs: list[str], key: str) -> str:
    """Gemini's generateContent: system instruction plus the facts; low thinking, as the task only rewords."""
    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": "FACTS:\n- " + "\n- ".join(fs) + "\n\nExplain this run."}]}],
        # the thinking tokens count against this limit too: 800 left room for only a sentence of the answer
        "generationConfig": {"maxOutputTokens": 4096, "thinkingConfig": {"thinkingLevel": "low"}},
    }
    data = _post(f"{GEMINI_BASE}/models/{model_name()}:generateContent", body, {"x-goog-api-key": key})
    cand = (data.get("candidates") or [{}])[0]
    if cand.get("finishReason", "STOP") != "STOP":  # MAX_TOKENS, SAFETY, ...: the answer is not complete
        print(f"explain: Gemini stopped early ({cand.get('finishReason')})", file=sys.stderr)
        raise GeminiCutOff(cand.get("finishReason"))
    parts = cand.get("content", {}).get("parts", [])
    return "\n\n".join(p["text"].strip() for p in parts if p.get("text") and not p.get("thought"))


_cache: dict[str, dict] = {}


def explain(sc: Scenario, use_ai: bool = True, call=_gemini) -> dict:
    fs = facts(sc)
    base = {"facts": fs, "template": template_text(fs)}
    key = _key() if use_ai else None
    if not key:
        return {**base, "text": base["template"], "source": "template",
                "note": "Written from the solver's results by a fixed template (no AI)." if use_ai is False else
                        "Written from the solver's results by a fixed template: no Gemini API key is set on this server."}
    h = hashlib.sha256(("\n".join(fs) + model_name()).encode("utf-8")).hexdigest()
    if h in _cache:
        return _cache[h]
    try:
        text = re.sub(r"[*#_`]+", "", call(fs, key)).strip()
    except GeminiCutOff:
        return {**base, "text": base["template"], "source": "template",
                "note": "Template text: Gemini's answer was cut off before the end."}
    except urllib.error.HTTPError as e:
        why = "the free Gemini quota is used up for now" if e.code == 429 else f"Gemini answered HTTP {e.code}"
        return {**base, "text": base["template"], "source": "template", "note": f"Template text: {why}."}
    except Exception as e:  # network down, timeout, unexpected reply: the template still explains the run
        return {**base, "text": base["template"], "source": "template",
                "note": f"Template text: Gemini could not be reached ({type(e).__name__})."}
    ok, bad = numbers_ok(text, fs)
    finished = text.rstrip().endswith((".", "!", "?", ")"))  # a cut-off reply ends mid-sentence
    if not text or len(text) > MAX_CHARS or not ok or not finished:
        why = (f"it used numbers the solver did not give ({', '.join(bad[:4])})" if bad else
               "its answer stopped mid-sentence" if text and not finished else "its answer was empty or too long")
        return {**base, "text": base["template"], "source": "template", "note": f"Template text: Gemini's answer was rejected because {why}."}
    res = {**base, "text": text, "source": "gemini", "model": model_name(),
           "note": f"Worded by Google {model_name()}; every number in it was checked against the solver's results."}
    _cache[h] = res
    return res
