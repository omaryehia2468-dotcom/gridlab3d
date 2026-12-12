"""Stability game (A-43): every answer is the solver's verdict, the limits agree with the Routh test, and a random
round sits on the side of the limit its level asks for."""
import math

import pytest
from fastapi.testclient import TestClient

from app import game
from app.main import app
from app.scenarios import ADVANCED, FUNDAMENTALS
from app.solvers import service

P = {s.id: s for s in FUNDAMENTALS + ADVANCED}
client = TestClient(app)


def test_droop_limit_is_the_routh_limit():
    """Bisection on the solver's verdict lands on R = 1/K_crit from the root locus of preset A."""
    lim, up_good = game.limit("droop")
    k_crit = service.analyze(P["A"]).root_locus.crossings[0].K
    assert up_good and lim == pytest.approx(1 / k_crit, rel=1e-3)


@pytest.mark.parametrize("knob", ["droop", "governor", "inertia", "agc", "trip"])
def test_each_side_of_every_limit(knob):
    lim, up_good = game.limit(knob)
    k = game.KNOBS[knob]
    good, bad = (lim * 1.1, lim / 1.1) if up_good else (lim / 1.1, lim * 1.1)
    assert game.run(game._scenario(k, good))[0] == "stable"
    assert game.run(game._scenario(k, bad))[0] == k.bad


def test_learning_series_answers_are_the_solvers():
    series = game.learn_series(advanced=True)
    outcomes = set()
    for i in range(len(series)):
        r = game.learn_round(i, advanced=True)
        for c in r["cases"]:
            assert c["outcome"] == game.run(game._scenario(game.KNOBS[r["knob"]], float(c["value"].split()[0])))[0]
            assert len(c["t"]) == len(c["f_hz"]) > 10
            outcomes.add(c["outcome"])
        if r["mode"] == "single":
            assert r["answer"] == r["cases"][0]["outcome"] and r["answer"] in [c["id"] for c in r["choices"]]
        else:
            stable = [c["label"] for c in r["cases"] if c["outcome"] == "stable"]
            assert stable == [r["answer"]]
    assert outcomes == {"stable", "unstable", "blackout"}
    # the first round is the class example A itself
    assert game.learn_round(0, True)["cases"][0]["value"] == "0.05 pu"


def test_learning_series_without_advanced_has_no_agc():
    assert all(not game.KNOBS[k].advanced for k, _ in game.learn_series(advanced=False))


@pytest.mark.parametrize("level", [1, 2, 3])
def test_random_rounds_sit_on_the_intended_side(level):
    lo, hi = game.LEVEL_FACTOR[level]
    for seed in range(12):
        r = game.random_round(level, seed, advanced=True)
        lim, up_good = game.limit(r["knob"])
        for c in r["cases"]:
            v = float(c["value"].split()[0])
            ratio = max(v, lim) / min(v, lim)
            assert lo * 0.97 <= ratio <= hi * 1.03  # rounding to 3 significant digits moves it a little
            on_good_side = (v > lim) == up_good
            assert c["outcome"] == ("stable" if on_good_side else game.KNOBS[r["knob"]].bad)
        if r["mode"] == "pair":
            assert sorted(c["outcome"] == "stable" for c in r["cases"]) == [False, True]


def test_same_seed_same_round():
    a, b = game.random_round(2, 7, True), game.random_round(2, 7, True)
    assert [c["value"] for c in a["cases"]] == [c["value"] for c in b["cases"]]


def test_api_round_and_errors():
    r = client.post("/api/game/round", json={"kind": "learn", "index": 1})
    assert r.status_code == 200 and r.json()["answer"] == "unstable" and r.json()["total"] >= 9
    sc = r.json()["cases"][0]["scenario"]
    assert client.post("/api/analyze", json=sc).json()["stability"] == "unstable"  # Open in the lab: same verdict
    assert client.post("/api/game/round", json={"kind": "learn", "index": 99}).status_code == 422
    r = client.post("/api/game/round", json={"kind": "random", "level": 3, "seed": 4})
    assert r.status_code == 200 and r.json()["level"] == 3
    assert not math.isnan(r.json()["cases"][0]["nadir_hz"])
