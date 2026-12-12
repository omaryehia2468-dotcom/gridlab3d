"""GridLab 3D API: scenario presets, analysis and simulation. The backend is the only numerical authority."""
from __future__ import annotations

import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from typing import Literal

from pydantic import BaseModel, Field

from app.scenarios import ADVANCED, FUNDAMENTALS
from app import challenges, explain, game, game_plain
from app.schemas import AnalysisResult, Challenge, ChallengeRequest, ChallengeResult, Scenario, SimulateRequest, SimulationResult
from app.solvers import service

# Unlocked in M5 after the Advanced tests passed (docs/reviews/M5_review.md); GRIDLAB_ADVANCED=false locks it again.
ADVANCED_ENABLED = os.environ.get("GRIDLAB_ADVANCED", "true").lower() == "true"
VERSION = "1.0.0"

app = FastAPI(title="GridLab 3D API", version=VERSION)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["GET", "POST"], allow_headers=["*"])


def _visible() -> list[Scenario]:
    return FUNDAMENTALS + (ADVANCED if ADVANCED_ENABLED else [])


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": VERSION, "advanced_enabled": ADVANCED_ENABLED, "solver": "linear state space, exact discretization",
            "explainer": explain.model_name() if explain.ai_available() else "template"}


@app.get("/api/scenarios", response_model=list[Scenario])
def scenarios() -> list[Scenario]:
    return _visible()


@app.get("/api/scenarios/{scenario_id}", response_model=Scenario)
def scenario(scenario_id: str) -> Scenario:
    for sc in _visible():
        if sc.id == scenario_id:
            return sc
    raise HTTPException(404, f"scenario {scenario_id!r} not available")


@app.get("/api/schema/simulation-result")
def result_schema() -> dict:
    return SimulationResult.model_json_schema()


def _gate(sc: Scenario) -> None:
    if sc.module == "advanced" and not ADVANCED_ENABLED:
        raise HTTPException(403, "Advanced module is locked (set GRIDLAB_ADVANCED=true once verified)")


@app.post("/api/analyze", response_model=AnalysisResult)
def analyze(sc: Scenario) -> AnalysisResult:
    _gate(sc)
    return service.analyze(sc)


@app.post("/api/simulate", response_model=SimulationResult)
def simulate(req: SimulateRequest) -> SimulationResult:
    _gate(req.scenario)
    try:
        return service.simulate(req.scenario, req.t0_s, req.duration_s, req.dt_s, req.x0, req.include_states)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


class ExplainRequest(BaseModel):
    scenario: Scenario
    use_ai: bool = True


@app.post("/api/explain")
def explain_run(req: ExplainRequest) -> dict:
    """The run in plain words: solver facts, worded by Gemini when a key is set, else by a template (A-42)."""
    _gate(req.scenario)
    return explain.explain(req.scenario, req.use_ai)


class GameRoundRequest(BaseModel):
    kind: Literal["learn", "random", "story", "mix"]
    index: int = 0   # learning (numbers) or story series: which round
    level: int = 1   # random and mix rounds: 1 far from the stability limit, 3 close to it
    seed: int = 0    # random and mix rounds: the same seed gives the same round
    avoid: list[str] = Field(default_factory=list, max_length=200)  # mix: round ids already played


@app.post("/api/game/round")
def game_round(req: GameRoundRequest) -> dict:
    """One round of the stability game (A-43): the solver runs every case; the answer is its verdict."""
    try:
        if req.kind == "learn":
            return game.learn_round(req.index, ADVANCED_ENABLED)
        if req.kind == "story":
            return game_plain.story_round(req.index, ADVANCED_ENABLED)
        if req.kind == "mix":
            kind = game_plain.mix_kind(req.seed)
            if kind != "stability":
                return game_plain.mix_round(kind, req.seed, req.avoid, ADVANCED_ENABLED)
        return game.random_round(req.level, req.seed, ADVANCED_ENABLED)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@app.get("/api/challenges", response_model=list[Challenge])
def challenge_list() -> list[Challenge]:
    return challenges.CHALLENGES


@app.post("/api/challenge/check", response_model=ChallengeResult)
def challenge_check(req: ChallengeRequest) -> ChallengeResult:
    _gate(req.scenario)
    try:
        return challenges.check(req.challenge_id, req.scenario, FUNDAMENTALS)
    except KeyError as e:
        raise HTTPException(404, f"unknown challenge {req.challenge_id}") from e


# Deployment (scripts/deploy): when GRIDLAB_STATIC names the built frontend (frontend/dist), this one server also
# serves the site, so the page and /api share an origin. Mounted last: every /api route above takes precedence.
_STATIC = os.environ.get("GRIDLAB_STATIC")
if _STATIC and os.path.isdir(_STATIC):
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=_STATIC, html=True), name="site")
