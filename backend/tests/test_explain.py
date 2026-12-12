"""'Explain this run' (A-42): the facts come from the solver, Gemini may only reword them, and the template is
always there. No test calls the network: Gemini is replaced by a stand-in function."""
import urllib.error

import pytest
from fastapi.testclient import TestClient

from app import explain
from app.main import app
from app.scenarios import ADVANCED, FUNDAMENTALS

P = {s.id: s for s in FUNDAMENTALS + ADVANCED}
client = TestClient(app)


@pytest.fixture(autouse=True)
def no_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(explain, "_key", lambda: None)
    explain._cache.clear()


def with_key(monkeypatch):
    monkeypatch.setattr(explain, "_key", lambda: "test-key")


def test_facts_carry_the_solver_numbers():
    a = explain.facts(P["A"])
    joined = " ".join(a)
    for s in ("59.42 Hz", "59.11 Hz", "K_crit = 73.96", "0.0135 pu", "+50.0 MW", "β = 20.80"):
        assert s in joined, s
    b = " ".join(explain.facts(P["B"]))
    assert "Unit 1 +40.0 MW" in b and "Unit 2 +50.0 MW" in b and "in proportion to 1/R" in b
    t = " ".join(explain.facts(P["S-TRIP"]))
    assert "58.47 Hz" in t and "300 MW of load is shed" in t and "stage 3" in t


def test_blackout_and_unstable_are_explained_without_a_steady_state():
    t = P["S-TRIP"]
    off = t.model_copy(update={"areas": [t.areas[0].model_copy(update={"ufls": []})]})
    fs = " ".join(explain.facts(off))
    assert "blackout at t = 1.88 s" in fs and "loop is stable" not in fs and "Steady state" not in fs
    u = " ".join(explain.facts(P["S-LOWR"]))
    assert "unstable" in u and "Steady state" not in u and "R must stay above 0.0135 pu" in u


def test_template_without_a_key():
    r = client.post("/api/explain", json={"scenario": P["A"].model_dump()}).json()
    assert r["source"] == "template" and "no Gemini API key" in r["note"]
    assert "59.42 Hz" in r["text"] and "Why it dips" in r["text"]
    assert client.get("/api/health").json()["explainer"] == "template"


def test_numbers_guard():
    fs = ["Steady state: 59.42 Hz, Δf = -0.577 Hz.", "K_crit = 73.96."]
    assert explain.numbers_ok("It settles at 59.42 Hz, a drop of 0.577 Hz, below 73.96.", fs) == (True, [])
    ok, bad = explain.numbers_ok("It settles at 59.4 Hz after about 7 s.", fs)
    assert not ok and bad == ["59.4", "7"]


def test_gemini_text_accepted_when_its_numbers_are_the_solvers(monkeypatch):
    with_key(monkeypatch)
    seen = {}

    def fake(fs, key):
        seen["facts"], seen["key"] = fs, key
        return "After the **50.0 MW** step the frequency dips to 59.11 Hz and settles at 59.42 Hz, because droop leaves an error."

    r = explain.explain(P["A"], call=fake)
    assert r["source"] == "gemini" and r["model"] == explain.model_name()
    assert "**" not in r["text"] and "59.42 Hz" in r["text"]
    assert seen["key"] == "test-key" and seen["facts"] == r["facts"]
    # only solver facts are sent: no names of people, no accounts
    assert all("@" not in f for f in seen["facts"])


def test_gemini_text_with_an_invented_number_is_rejected(monkeypatch):
    with_key(monkeypatch)
    r = explain.explain(P["A"], call=lambda fs, key: "The frequency settles at 59.4 Hz after about 7 seconds.")
    assert r["source"] == "template" and "59.4" in r["note"] and r["text"] == r["template"]


@pytest.mark.parametrize("err, words", [
    (urllib.error.HTTPError("u", 429, "quota", {}, None), "quota is used up"),
    (urllib.error.HTTPError("u", 500, "x", {}, None), "HTTP 500"),
    (TimeoutError(), "could not be reached"),
])
def test_gemini_failures_fall_back_to_the_template(monkeypatch, err, words):
    with_key(monkeypatch)

    def boom(fs, key):
        raise err

    r = explain.explain(P["B"], call=boom)
    assert r["source"] == "template" and words in r["note"] and "59.76 Hz" in r["text"]


def test_no_ai_when_not_asked(monkeypatch):
    with_key(monkeypatch)
    r = explain.explain(P["A"], use_ai=False, call=lambda fs, key: pytest.fail("Gemini must not be called"))
    assert r["source"] == "template" and "no AI" in r["note"]


def test_gemini_text_cut_off_mid_sentence_is_rejected(monkeypatch):
    """The live bug of 12 Dec 2026: Gemini's reply ended after one clause, its few numbers all correct."""
    with_key(monkeypatch)
    r = explain.explain(P["A"], call=lambda fs, key: "In a single area with 1 generating unit at 60 Hz on a base of 250 MVA, a")
    assert r["source"] == "template" and "mid-sentence" in r["note"]
    assert r["text"] == r["template"]


def test_gemini_stopping_early_falls_back_to_the_template(monkeypatch):
    with_key(monkeypatch)
    reply = {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": "The frequency dips to 59.11 Hz."}]}}]}
    monkeypatch.setattr(explain, "_post", lambda url, body, headers: reply)
    r = explain.explain(P["A"])
    assert r["source"] == "template" and "cut off" in r["note"]
