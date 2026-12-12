/* Stability game (A-43): "Stable or not?". A round is a class preset with one value changed; the player guesses,
   then the frequency the solver computed draws itself and the verdict appears. Every answer comes from the backend
   (POST /api/game/round); this page only compares the guess with it and keeps the score for the session. */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type GameCase, type GameRound, type Scenario } from "../api/client";
import { TimeChart, type ChartSeries } from "../analysis/TimeChart";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { rich } from "../ui/Rich";

type Mode = "menu" | "learn" | "endless" | "done";
const LEVEL_TEXT: Record<number, string> = { 1: "far from the limit", 2: "nearer the limit", 3: "close to the limit" };
const WORD: Record<string, string> = { stable: "Stable", unstable: "Unstable", blackout: "Blackout", marginal: "On the limit" };
const DRAW_MS = 2600;
const STEP_UP = 3; // correct answers in a row that move an endless game to the next level

const seed = () => Math.floor(Math.random() * 1e9);

export function GamePage() {
  const go = useLab((s) => s.go);
  const [mode, setMode] = useState<Mode>("menu");
  const [round, setRound] = useState<GameRound | null>(null);
  const [next, setNext] = useState<Promise<GameRound> | null>(null);
  const [guess, setGuess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0, streak: 0, best: 0 });
  const [level, setLevel] = useState(1);
  const [total, setTotal] = useState<number | null>(null);

  const fetchRound = useCallback((m: Mode, index: number, lvl: number) =>
    api.gameRound(m === "learn" ? { kind: "learn", index } : { kind: "random", level: lvl, seed: seed() }), []);

  const show = useCallback(async (p: Promise<GameRound>) => {
    setBusy(true); setErr(null); setGuess(null);
    try {
      const r = await p;
      setRound(r);
      if (r.total) setTotal(r.total);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const start = (m: "learn" | "endless") => {
    setMode(m); setScore({ right: 0, total: 0, streak: 0, best: 0 }); setLevel(1); setRound(null); setNext(null);
    void show(fetchRound(m, 0, 1));
  };

  const answer = (g: string) => {
    if (!round || guess) return;
    setGuess(g);
    const ok = g === round.answer;
    const streak = ok ? score.streak + 1 : 0;
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1, streak, best: Math.max(s.best, streak) }));
    let lvl = level;
    if (mode === "endless") {
      lvl = ok ? (streak % STEP_UP === 0 ? Math.min(3, level + 1) : level) : Math.max(1, level - 1);
      setLevel(lvl);
    }
    // the next round is asked for while the player reads this one
    const idx = (round.index ?? 0) + 1;
    if (mode === "learn" && total !== null && idx >= total) setNext(null);
    else {
      const p = fetchRound(mode, idx, lvl);
      p.catch(() => undefined);
      setNext(p);
    }
  };

  const advance = () => {
    if (mode === "learn" && !next) { setMode("done"); setRound(null); return; }
    if (next) void show(next);
  };

  const openInLab = (sc: Scenario) => {
    const sim = useSim.getState();
    sim.loadPreset(sc.id);
    useSim.setState({ scenario: structuredClone(sc) });
    useLab.getState().setCustom(true);
    go("run");
  };

  return (
    <div className="page page--game">
      <header className="page__head page__head--bar">
        <span className="no">Game</span>
        <h2>Stable or not?</h2>
        <span className="page__sub">Guess, then watch the solver's answer</span>
        <div className="page__actions">
          {mode !== "menu" && <button className="btn btn--quiet" onClick={() => { setMode("menu"); setRound(null); }}>Menu</button>}
          <button className="btn btn--quiet" onClick={() => go("setup")}>Go to the lab <span aria-hidden>→</span></button>
        </div>
      </header>

      {mode === "menu" && (
        <section className="game__menu">
          <p className="game__lede">Each round changes one value of a class example: the droop, the governor's speed, the inertia,
            the AGC gain or the load shedding after a generator trip. Guess what happens, then the frequency the solver computed draws
            itself. Nothing is guessed by the app: every answer is the solver's.</p>
          <div className="game__modes">
            <button className="game__mode" onClick={() => start("learn")}>
              <span className="no">01</span><b>Learning series</b>
              <span>The same rounds for everyone, easy to hard: every value once, including a blackout.</span>
            </button>
            <button className="game__mode" onClick={() => start("endless")}>
              <span className="no">02</span><b>Endless</b>
              <span>New rounds every time. {STEP_UP} right in a row moves you a level closer to the stability limit; a miss moves you back.</span>
            </button>
          </div>
        </section>
      )}

      {mode === "done" && (
        <section className="game__menu">
          <p className="game__verdict is-right">Series complete: {score.right} of {score.total} right.</p>
          <div className="game__modes">
            <button className="game__mode" onClick={() => start("endless")}><b>Play endless</b><span>New rounds, with levels.</span></button>
            <button className="game__mode" onClick={() => start("learn")}><b>Again</b><span>The learning series from the start.</span></button>
          </div>
        </section>
      )}

      {(mode === "learn" || mode === "endless") && (
        <>
          <div className="game__bar" aria-live="polite">
            <span>{mode === "learn" ? <>Round {(round?.index ?? 0) + 1}{total ? ` of ${total}` : ""}</> : <>Level {level} · {LEVEL_TEXT[level]}</>}</span>
            <span>Score <b>{score.right}</b> / {score.total}</span>
            <span>Streak {score.streak}{score.best > 1 ? ` · best ${score.best}` : ""}</span>
          </div>
          {err && <p className="explain__note" role="alert">Could not get a round: {err} <button className="linkbtn" onClick={() => void show(fetchRound(mode, round?.index ?? 0, level))}>Try again</button></p>}
          {busy && !round && <p className="game__wait">Asking the solver for a round…</p>}
          {round && <Round key={`${round.kind}-${round.index ?? round.seed}`} round={round} guess={guess} busy={busy}
            onGuess={answer} onNext={advance} onOpen={openInLab} last={mode === "learn" && !next && !!guess} />}
        </>
      )}
    </div>
  );
}

function Round({ round, guess, busy, onGuess, onNext, onOpen, last }: {
  round: GameRound; guess: string | null; busy: boolean; last: boolean;
  onGuess: (g: string) => void; onNext: () => void; onOpen: (sc: Scenario) => void;
}) {
  const pair = round.mode === "pair";
  const right = guess !== null && guess === round.answer;
  const verdict = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (guess) verdict.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [guess]);
  const correct = pair ? `${round.answer} stays ${round.choices.includes("blackout") ? "on" : "stable"}` : WORD[round.answer ?? ""];
  return (
    <section className="game__round">
      <p className="game__q">{round.question}</p>
      <p className="game__from">From {round.preset}: {rich(round.preset_title)}. Changed: <b>{rich(round.knob_name)}</b>.</p>
      <div className={`game__cases${pair ? " is-pair" : ""}`}>
        {round.cases.map((c) => (
          <Case key={c.label || "one"} c={c} pair={pair} revealed={!!guess} picked={guess === c.label}
            onPick={pair && !guess ? () => onGuess(c.label) : undefined} />
        ))}
      </div>
      {!guess && !pair && (
        <div className="game__choices" role="group" aria-label="Your guess">
          {round.choices.map((ch) => (
            <button key={ch} className={`btn game__choice game__choice--${ch}`} onClick={() => onGuess(ch)}>{WORD[ch]}</button>
          ))}
        </div>
      )}
      {!guess && pair && <p className="game__hint">Click the case you think {round.choices.includes("blackout") ? "keeps the lights on" : "stays stable"}.</p>}
      {guess && (
        <>
          <p ref={verdict} className={`game__verdict${right ? " is-right" : " is-wrong"}`} role="status">
            {right ? "Right!" : "Not this time."} {pair ? `Case ${correct}.` : `The solver says: ${correct}.`}
          </p>
          <Reveal round={round} />
          <p className="game__why">{rich(round.why)}</p>
          <div className="game__after">
            <button className="btn btn--primary" onClick={onNext} disabled={busy}>{busy ? "Loading…" : last ? "See your score" : "Next round"} <span aria-hidden>→</span></button>
            {round.cases.map((c) => (
              <button key={c.label || "one"} className="btn btn--quiet" onClick={() => onOpen(c.scenario)}
                title="Load this case into 02 Run as a custom setup and watch the 3D station">
                Open {c.label ? `${c.label} ` : ""}in the lab
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Case({ c, pair, revealed, picked, onPick }: { c: GameCase; pair: boolean; revealed: boolean; picked: boolean; onPick?: () => void }) {
  const body = (
    <>
      {pair && <span className="game__label">{c.label}</span>}
      <span className="game__knob">{rich(c.knob)} = <b>{rich(c.value)}</b></span>
      <dl className="game__ctx">
        {c.context.map((x) => <div key={x.name}><dt>{rich(x.name)}</dt><dd>{rich(x.value)}</dd></div>)}
      </dl>
      {revealed && <p className="game__out"><span className={`badge badge--${c.outcome === "blackout" ? "unstable" : c.outcome}`}>{WORD[c.outcome] ?? c.outcome}</span> {c.what}</p>}
    </>
  );
  const cls = `game__case${picked ? " is-picked" : ""}${revealed ? ` is-${c.outcome}` : ""}`;
  return onPick ? <button className={cls} onClick={onPick}>{body}</button> : <div className={cls}>{body}</div>;
}

/** The solver's frequency, drawn over DRAW_MS (at once with reduced motion); both cases on one chart for a pair. */
function Reveal({ round }: { round: GameRound }) {
  const tMax = Math.max(...round.cases.map((c) => c.t[c.t.length - 1] ?? 0));
  const [t, setT] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setT(tMax); return; }
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / DRAW_MS);
      setT(k * tMax);
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [tMax]);
  const series: ChartSeries[] = round.cases.map((c, i) => ({
    key: c.label || "f", label: c.label ? `${c.label}: ${c.knob} = ${c.value}` : `${c.knob} = ${c.value}`,
    t: c.t, v: c.f_hz, dash: i === 1 ? "6 4" : undefined,
  }));
  return (
    <div className="game__chart">
      <TimeChart title="Frequency" unit="Hz" series={series} t={t} tMax={tMax} reference={60} refLabel="60 Hz" />
    </div>
  );
}
