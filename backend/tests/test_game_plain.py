"""Stability game, plain-word rounds (A-44): the solver's run agrees with what each round's explanation says, every
fix round has exactly one fix, and the series and mix only offer what the API can serve."""
import pytest
from fastapi.testclient import TestClient

from app import game_plain as g
from app.main import app


@pytest.mark.parametrize("wid", list(g.WHATIFS))
def test_whatif_answer_is_the_solvers_and_matches_the_text(wid):
    w = g.WHATIFS[wid]
    r = g.whatif_round(wid)
    assert r["answer"] == w.expect, f"{wid}: the solver says {r['answer']}, the explanation was written for {w.expect}"
    assert r["answer"] in [c["id"] for c in r["choices"]]
    assert len({c["id"] for c in r["choices"]}) == len(r["choices"])


@pytest.mark.parametrize("vid", list(g.VERSUS))
def test_versus_answer_is_the_solvers(vid):
    r = g.whatif_round(vid)
    assert r["answer"] == g.VERSUS[vid].expect and [c["id"] for c in r["choices"]] == ["A", "B"]


@pytest.mark.parametrize("fid", list(g.FIXES))
def test_fix_round_has_exactly_one_fix(fid):
    f = g.FIXES[fid]
    r = g.fix_round(fid)
    assert not g._ok(f.goal, r["cases"][0]["outcome"]), "the broken run must actually be broken"
    fixed = [a for a, c in r["results"].items() if c["fixed"]]
    assert fixed == [f.expect], f"{fid}: changes that fix it: {fixed}"
    assert r["answer"] == f.expect


def test_classify_reads_the_curve():
    r = g.simulate(g.build("A", g._noop, "t"), 20.0)
    assert g.classify(r) == "drop_below"
    r = g.simulate(g.build("A", g._load_step(-50.0), "t"), 20.0)
    assert g.classify(r) == "rise_above"


def test_quiz_rounds_have_one_right_answer_and_a_source():
    for qid, q in g.QUIZ.items():
        r = g.quiz_round(qid, seed=3)
        assert sorted(c["label"] for c in r["choices"]) == sorted(q.choices)
        right = [c for c in r["choices"] if c["id"] == r["answer"]]
        assert len(right) == 1 and right[0]["label"] == q.choices[0]
        assert q.source and q.why.endswith((".", ")"))


def test_part_rounds():
    r = g.part_round("governor", "name", seed=1)
    assert r["answer"] == "governor" and len(r["choices"]) == 4 and "governor" in [c["id"] for c in r["choices"]]
    assert g.part_round("turbine", "find", 1)["choices"] == []
    with pytest.raises(ValueError):
        g.part_round("teapot", "name", 1)


def test_story_series_without_advanced_has_no_agc_or_two_area_rounds():
    locked = g.story_series(advanced=False)
    assert len(locked) < len(g.story_series(advanced=True))
    for rid in locked:
        assert rid not in ("whatif:factory_agc", "fix:offset", "fix:agc_too_fast", "whatif:two_regions")
    kinds = {rid.split(":")[0] for rid in locked}
    assert kinds == {"whatif", "versus", "fix", "quiz", "part"}


def test_every_story_round_builds():
    for i, rid in enumerate(g.story_series(advanced=True)):
        r = g.story_round(i, advanced=True)
        assert r["answer"] and r["id"] == rid


def test_api_story_and_mix():
    c = TestClient(app)
    r = c.post("/api/game/round", json={"kind": "story", "index": 0})
    assert r.status_code == 200 and r.json()["mode"] == "whatif" and r.json()["total"] >= 14
    kinds = set()
    for seed in range(40):
        j = c.post("/api/game/round", json={"kind": "mix", "seed": seed, "level": 2, "avoid": ["quiz:p_affects"]}).json()
        kinds.add(j["mode"])
        assert j["answer"] and j["id"] != "quiz:p_affects"
    assert {"whatif", "fix", "quiz", "part"} <= kinds and ({"single", "pair"} & kinds)
    assert c.post("/api/game/round", json={"kind": "story", "index": 99}).status_code == 422


def test_rounds_stand_on_their_own():
    """Endless mode shuffles rounds, so no round may lean on the one before ("Same station…"), and every
    question names what it asks about (team request)."""
    texts = [w.story for w in g.WHATIFS.values()] + [f.story for f in g.FIXES.values()]
    texts += [v.question for v in g.VERSUS.values()]
    for t in texts:
        assert not t.lower().startswith("same"), t
        assert "same station" not in t.lower() and "same trip" not in t.lower(), t
    for w in g.WHATIFS.values():
        assert w.question.startswith("What happens to "), w.question
    assert set(g.LAB_TITLES) >= set(g.WHATIFS) | set(g.FIXES)
