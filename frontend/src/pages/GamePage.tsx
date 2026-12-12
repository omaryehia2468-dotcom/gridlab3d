/* Stability game (A-43, A-44). Three ways to play:
   - "Your first shift": a fixed series in plain words, no values to read (what happens if…, which one…, fix the
     station, concept quiz, spot the part);
   - "Endless": all kinds mixed, with levels for the stability rounds;
   - "Numbers challenge": the original series, where each round changes one value of a class example.
   Every run and every answer comes from the backend (POST /api/game/round); this page only compares the guess with
   it, keeps the score and gives a rank at the end. The game has its own look (tokens.css, .page--game). */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type GameCase, type GameChoice, type GameRequest, type GameRound, type Scenario } from "../api/client";
import { TimeChart, type ChartSeries } from "../analysis/TimeChart";
import { PARTS, type PartId } from "../data/parts";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { rich } from "../ui/Rich";

const Lab3D = lazy(() => import("../scene/Lab3D").then((m) => ({ default: m.Lab3D })));

type Play = "story" | "endless" | "numbers";
type Mode = "menu" | Play | "done";
const LEVEL_TEXT: Record<number, string> = { 1: "warm-up", 2: "tricky", 3: "expert" };
const WORD: Record<string, string> = { stable: "Stable", unstable: "Unstable", blackout: "Blackout", marginal: "On the limit" };
const DRAW_MS = 2600;
const STEP_UP = 3; // right answers in a row that move an endless game up a level
const TILE = ["A", "B", "C", "D", "E"];

const MODES: { id: Play; no: string; title: string; text: string; tag?: string }[] = [
  { id: "story", no: "01", title: "Your first shift", tag: "Start here",
    text: "A night in the control room, in plain words: what happens if a factory switches on, which station keeps the lights on, how to rescue a failing grid, and which part is which." },
  { id: "endless", no: "02", title: "Endless", text: `Every kind of round, mixed and never-ending. ${STEP_UP} right in a row moves you up a level; a miss moves you back. Finish whenever you like.` },
  { id: "numbers", no: "03", title: "Numbers challenge", tag: "For experts",
    text: "The class examples with one value changed: read the droop, inertia or gain and call it stable or not." },
];

/** A rank from the share of right answers. */
function rankOf(right: number, total: number) {
  const k = total ? right / total : 0;
  if (k >= 0.9) return { title: "Chief dispatcher", line: "The grid is safe in your hands." };
  if (k >= 0.7) return { title: "Grid controller", line: "Steady hands on the controls." };
  if (k >= 0.45) return { title: "Control-room operator", line: "You keep the lights on most nights." };
  return { title: "Trainee operator", line: "Every operator starts here. Play again and climb." };
}

interface Best { right: number; total: number; title: string }
const bestKey = (m: Play) => `gridlab.game.best.${m}`;
function readBest(m: Play): Best | null {
  try { return JSON.parse(localStorage.getItem(bestKey(m)) ?? "null"); } catch { return null; }
}
/** Keeps the better of the stored and the new result (share right first, then the number right); true if new. */
function saveBest(m: Play, b: Best): boolean {
  const old = readBest(m);
  const k = (x: Best) => x.right / Math.max(1, x.total);
  const better = !old || k(b) > k(old) || (k(b) === k(old) && b.right > old.right);
  if (better) try { localStorage.setItem(bestKey(m), JSON.stringify(b)); } catch { /* private mode */ }
  return better;
}

const seed = () => Math.floor(Math.random() * 1e9);

export function GamePage() {
  const go = useLab((s) => s.go);
  const [mode, setMode] = useState<Mode>("menu");
  const [played, setPlayed] = useState<Play>("story");
  const [round, setRound] = useState<GameRound | null>(null);
  const [next, setNext] = useState<Promise<GameRound> | null>(null);
  const [guess, setGuess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0, streak: 0, best: 0 });
  const [level, setLevel] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [newBest, setNewBest] = useState(false);

  const request = useCallback((m: Play, index: number, lvl: number, avoid: string[]): GameRequest =>
    m === "story" ? { kind: "story", index } : m === "numbers" ? { kind: "learn", index }
      : { kind: "mix", level: lvl, seed: seed(), avoid }, []);

  const show = useCallback(async (p: Promise<GameRound>) => {
    setBusy(true); setErr(null);
    try {
      const r = await p;
      // the guess is cleared with the new round, never before: the answered round must not come back unanswered
      setGuess(null);
      setRound(r);
      setSeen((s) => [...s.slice(-60), r.id]);
      if (r.total) setTotal(r.total);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const start = (m: Play) => {
    setMode(m); setPlayed(m); setGuess(null); setScore({ right: 0, total: 0, streak: 0, best: 0 }); setLevel(1); setRound(null); setNext(null);
    setTotal(null); setSeen([]); setNewBest(false);
    void show(api.gameRound(request(m, 0, 1, [])));
  };

  const finish = () => {
    const r = rankOf(score.right, score.total);
    setNewBest(score.total > 0 && saveBest(played, { right: score.right, total: score.total, title: r.title }));
    setMode("done"); setRound(null); setNext(null);
  };

  const answer = useCallback((g: string) => {
    if (!round || guess || mode === "menu" || mode === "done") return;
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
    if (mode !== "endless" && total !== null && idx >= total) setNext(null);
    else {
      const p = api.gameRound(request(mode, idx, lvl, [...seen, round.id]));
      p.catch(() => undefined);
      setNext(p);
    }
  }, [round, guess, mode, score.streak, level, total, request, seen]);

  const advance = () => {
    if (mode !== "endless" && !next) { finish(); return; }
    if (next) void show(next);
  };

  const openInLab = (sc: Scenario) => {
    const sim = useSim.getState();
    sim.loadPreset(sc.id);
    useSim.setState({ scenario: structuredClone(sc) });
    useLab.getState().setCustom(true);
    go("run");
  };
  const showPart = (p: PartId) => { useLab.getState().select(p, 0); go("run"); };

  const playing = mode === "story" || mode === "endless" || mode === "numbers";
  const rank = rankOf(score.right, score.total);
  return (
    <div className="page page--game">
      <header className="game__head">
        <div>
          <span className="game__kicker">GridLab arcade</span>
          <h2 className="game__title">Stable or not?</h2>
        </div>
        <div className="game__headbtns">
          {mode !== "menu" && <button className="btn game__ghost" onClick={() => { setMode("menu"); setRound(null); }}>Menu</button>}
          <button className="btn game__ghost" onClick={() => go("setup")}>Go to the lab <span aria-hidden>→</span></button>
        </div>
      </header>

      {mode === "menu" && (
        <section className="game__menu">
          <p className="game__lede">You run the control room. Guess what the grid does, then watch the solver play it out.
            The app never makes up an answer: every run is the solver's.</p>
          <div className="game__modes">
            {MODES.map((m) => {
              const b = readBest(m.id);
              return (
                <button key={m.id} className={`game__mode game__mode--${m.id}`} onClick={() => start(m.id)}>
                  <span className="game__modeno">{m.no}</span>
                  {m.tag && <span className="game__tag">{m.tag}</span>}
                  <b>{m.title}</b>
                  <span>{m.text}</span>
                  <span className="game__best">{b ? <>Best: {b.title} · {b.right}/{b.total}</> : "Not played yet"}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {mode === "done" && (
        <section className="game__end" aria-live="polite">
          <span className="game__kicker">{played === "story" ? "Shift complete" : played === "numbers" ? "Challenge complete" : "Game over"}</span>
          <p className="game__rank">{rank.title}</p>
          <p className="game__rankline">{rank.line}</p>
          <div className="game__stats">
            <div><b>{score.right}/{score.total}</b><span>right</span></div>
            <div><b>{score.total ? Math.round((100 * score.right) / score.total) : 0}%</b><span>accuracy</span></div>
            <div><b>{score.best}</b><span>best streak</span></div>
          </div>
          {newBest && <p className="game__newbest">New personal best for this mode!</p>}
          <div className="game__endbtns">
            <button className="btn btn--primary game__big" onClick={() => start(played)}>Play again</button>
            <button className="btn game__ghost" onClick={() => setMode("menu")}>Other modes</button>
            <button className="btn game__ghost" onClick={() => go("setup")}>Go to the lab <span aria-hidden>→</span></button>
          </div>
        </section>
      )}

      {playing && (
        <>
          <div className="game__hud" aria-live="polite">
            {mode === "endless"
              ? <span className="game__chip">Level {level} · {LEVEL_TEXT[level]}</span>
              : <span className="game__chip">Round {(round?.index ?? 0) + 1}{total ? ` / ${total}` : ""}</span>}
            <span className="game__chip">Score <b>{score.right}</b></span>
            <span className={`game__chip${score.streak >= 2 ? " is-hot" : ""}`}>Streak {score.streak}</span>
            {mode !== "endless" && total ? <Progress n={total} at={(round?.index ?? 0) + (guess ? 1 : 0)} /> : null}
            {mode === "endless" && score.total > 0 && <button className="btn game__ghost game__finish" onClick={finish}>Finish and see my rank</button>}
          </div>
          {err && <p className="game__err" role="alert">Could not get a round: {err} <button className="linkbtn" onClick={() => void show(api.gameRound(request(mode, round?.index ?? 0, level, seen)))}>Try again</button></p>}
          {busy && !round && <p className="game__wait">Asking the solver for a round…</p>}
          {round && <Round key={`${round.id}-${round.index ?? round.seed}`} round={round} guess={guess} busy={busy}
            onGuess={answer} onNext={advance} onOpen={openInLab} onPart={showPart} last={mode !== "endless" && !next && !!guess} />}
        </>
      )}
    </div>
  );
}

function Progress({ n, at }: { n: number; at: number }) {
  return (
    <span className="game__progress" role="img" aria-label={`${at} of ${n} rounds done`}>
      {Array.from({ length: n }, (_, i) => <i key={i} className={i < at ? "is-done" : ""} />)}
    </span>
  );
}

/* ---- one round ------------------------------------------------------------------------------------------------ */

const KIND: Record<string, string> = {
  single: "Read the numbers", pair: "Read the numbers", whatif: "What happens if…?", versus: "Which one?",
  fix: "Fix the station", quiz: "Quiz", part: "Spot the part",
};

const partName = (id: string): ReactNode => (id in PARTS ? rich(PARTS[id as PartId].name) : id);

function Round({ round, guess, busy, onGuess, onNext, onOpen, onPart, last }: {
  round: GameRound; guess: string | null; busy: boolean; last: boolean;
  onGuess: (g: string) => void; onNext: () => void; onOpen: (sc: Scenario) => void; onPart: (p: PartId) => void;
}) {
  const right = guess !== null && guess === round.answer;
  const verdict = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (guess) verdict.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [guess]);
  const m = round.mode;
  const cases = round.cases ?? [];
  const label = (id: string | null) => round.choices.find((c) => c.id === id)?.label ?? id ?? "";

  let correct: ReactNode;
  if (m === "single") correct = <>The solver says: <b>{WORD[round.answer ?? ""]}</b>.</>;
  else if (m === "pair") correct = <>Case <b>{round.answer}</b> {cases.some((c) => c.outcome === "blackout") ? "keeps the lights on" : "stays stable"}.</>;
  else if (m === "versus") correct = <>The answer is <b>{round.answer}</b>: {label(round.answer)}.</>;
  else if (m === "part") correct = <>That is the <b>{partName(round.answer ?? "")}</b>.</>;
  else correct = <>The answer: <b>{label(round.answer)}</b>.</>;

  const part = round.part && round.part in PARTS ? PARTS[round.part as PartId] : null;
  return (
    <section className={`game__round game__round--${m}`}>
      <span className="game__kind">{KIND[m]}</span>
      {round.story && <p className="game__story">{round.story}</p>}
      <p className="game__q">{m === "part" && round.task === "find" ? <>Click the <mark>{partName(round.part ?? "")}</mark> in the station.</> : round.question}</p>
      {(m === "single" || m === "pair") && <p className="game__from">From {round.preset}: {rich(round.preset_title ?? "")}. Changed: <b>{rich(round.knob_name ?? "")}</b>.</p>}

      {(m === "single" || m === "pair") && (
        <div className={`game__cases${m === "pair" ? " is-pair" : ""}`}>
          {cases.map((c) => <NumbersCase key={c.label || "one"} c={c} pair={m === "pair"} revealed={!!guess} picked={guess === c.label}
            onPick={m === "pair" && !guess ? () => onGuess(c.label) : undefined} />)}
        </div>
      )}

      {m === "fix" && cases[0] && !guess && (
        <div className="game__now">
          <span className="game__nowlabel">What happens now</span>
          <Chart cases={[{ c: cases[0], name: "As it is now" }]} />
        </div>
      )}

      {m === "part" && <PartStage round={round} guess={guess} onGuess={onGuess} />}

      {!guess && m !== "pair" && !(m === "part" && round.task === "find") && (
        <div className={`game__tiles${m === "versus" ? " is-two" : ""}`} role="group" aria-label="Your answer">
          {round.choices.map((ch, i) => (
            <button key={ch.id} className={`game__tile game__tile--${i % 4}`} onClick={() => onGuess(ch.id)} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="game__tilekey">{m === "versus" ? ch.id : TILE[i]}</span>
              <span>{m === "part" ? partName(ch.id) : m === "single" ? WORD[ch.id] ?? ch.label : ch.label}</span>
            </button>
          ))}
        </div>
      )}
      {!guess && m === "pair" && <p className="game__hint">Click the case you think {cases.some((c) => c.context?.some((x) => x.name === "Load shedding")) ? "keeps the lights on" : "stays stable"}.</p>}

      {guess && (
        <>
          <div ref={verdict} className={`game__verdict${right ? " is-right" : " is-wrong"}`} role="status">
            <span className="game__verdictword">{right ? "Right!" : "Not this time"}</span>
            <span>{correct}</span>
          </div>
          {(m === "single" || m === "pair" || m === "whatif" || m === "versus") && cases.length > 0 && <Chart cases={chartCases(round)} />}
          {m === "fix" && <FixResults round={round} guess={guess} />}
          {part && <p className="game__why">{rich(part.role)} {part.effect ? rich(part.effect) : null}</p>}
          {round.why && <p className="game__why">{rich(round.why)}</p>}
          {round.source && <p className="game__source">Source: {round.source}</p>}
          <div className="game__after">
            <button className="btn btn--primary game__big" onClick={onNext} disabled={busy}>{busy ? "Loading…" : last ? "See my rank" : "Next round"} <span aria-hidden>→</span></button>
            {part && <button className="btn game__ghost" onClick={() => onPart(round.part as PartId)}>See it in the lab</button>}
            {openable(round, guess).map(({ c, name }) => (
              <button key={name} className="btn game__ghost" onClick={() => onOpen(c.scenario)} title="Load this run into 02 Run as a custom setup and watch the 3D station">
                Open {name} in the lab
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** The runs drawn after the guess, with the names shown in the chart's legend. */
function chartCases(round: GameRound): { c: GameCase; name: string }[] {
  const cases = round.cases ?? [];
  if (round.mode === "whatif") return cases.map((c) => ({ c, name: round.region2 ? "Region 1" : "Frequency" }));
  if (round.mode === "versus") return cases.map((c) => ({ c, name: `${c.label}: ${c.desc}` }));
  return cases.map((c) => ({ c, name: c.label ? `${c.label}: ${c.knob} = ${c.value}` : `${c.knob} = ${c.value}` }));
}

function openable(round: GameRound, guess: string): { c: GameCase; name: string }[] {
  if (round.mode === "quiz" || round.mode === "part") return [];
  if (round.mode === "fix") {
    const out: { c: GameCase; name: string }[] = [];
    if (round.results?.[guess]) out.push({ c: round.results[guess], name: "your change" });
    if (round.answer && round.answer !== guess && round.results?.[round.answer]) out.push({ c: round.results[round.answer], name: "the fix" });
    return out;
  }
  return (round.cases ?? []).map((c) => ({ c, name: c.label ? c.label : "this run" }));
}

function FixResults({ round, guess }: { round: GameRound; guess: string }) {
  const res = round.results ?? {};
  const broken = round.cases?.[0];
  const name = (id: string) => round.choices.find((c) => c.id === id)?.label ?? id;
  const shown: { c: GameCase; name: string; ghost?: boolean }[] = [];
  if (broken) shown.push({ c: broken, name: "Before", ghost: true });
  if (res[guess]) shown.push({ c: res[guess], name: `Your change: ${name(guess)}` });
  if (round.answer && round.answer !== guess && res[round.answer]) shown.push({ c: res[round.answer], name: `The fix: ${name(round.answer)}` });
  return (
    <>
      <Chart cases={shown} />
      <ul className="game__fixlist">
        {round.choices.map((ch: GameChoice) => (
          <li key={ch.id} className={res[ch.id]?.fixed ? "is-ok" : "is-no"}>
            <span aria-hidden>{res[ch.id]?.fixed ? "✓" : "✕"}</span> {ch.label}
            <em>{res[ch.id]?.fixed ? "fixes it" : "does not fix it"}</em>
          </li>
        ))}
      </ul>
    </>
  );
}

function NumbersCase({ c, pair, revealed, picked, onPick }: { c: GameCase; pair: boolean; revealed: boolean; picked: boolean; onPick?: () => void }) {
  const body = (
    <>
      {pair && <span className="game__label">{c.label}</span>}
      <span className="game__knob">{rich(c.knob ?? "")} = <b>{rich(c.value ?? "")}</b></span>
      <dl className="game__ctx">
        {(c.context ?? []).map((x) => <div key={x.name}><dt>{rich(x.name)}</dt><dd>{rich(x.value)}</dd></div>)}
      </dl>
      {revealed && <p className="game__out"><span className={`game__badge is-${c.outcome}`}>{WORD[c.outcome] ?? c.outcome}</span> {c.what}</p>}
    </>
  );
  const cls = `game__case${picked ? " is-picked" : ""}${revealed ? ` is-${c.outcome}` : ""}`;
  return onPick ? <button className={cls} onClick={onPick}>{body}</button> : <div className={cls}>{body}</div>;
}

/** The solver's frequency, drawn over DRAW_MS (at once with reduced motion). */
function Chart({ cases }: { cases: { c: GameCase; name: string; ghost?: boolean }[] }) {
  const tMax = Math.max(...cases.map(({ c }) => c.t[c.t.length - 1] ?? 0));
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
  const series = useMemo(() => {
    const dashes = [undefined, "7 4", "2 3"];
    const out: ChartSeries[] = [];
    cases.forEach(({ c, name, ghost }, i) => {
      out.push({ key: `${i}`, label: name, t: c.t, v: c.f_hz, dash: dashes[i % 3], ghost });
      if (c.f2_hz) out.push({ key: `${i}-2`, label: "Region 2", t: c.t, v: c.f2_hz, dash: "7 4" });
    });
    return out;
  }, [cases]);
  return (
    <div className="game__chart">
      <TimeChart title="Frequency" unit="Hz" series={series} t={t} tMax={tMax} reference={60} refLabel="60 Hz" />
    </div>
  );
}

/* ---- spot the part: the real 3D station with the names hidden -------------------------------------------------- */

function PartStage({ round, guess, onGuess }: { round: GameRound; guess: string | null; onGuess: (g: string) => void }) {
  const part = round.part as PartId;
  const find = round.task === "find";
  const selected = useLab((s) => s.selected);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const lab = useLab.getState();
    lab.setQuizParts(true);
    lab.select(find ? null : part, 0);
    setArmed(true);
    return () => { useLab.getState().setQuizParts(false); useLab.getState().select(null); };
  }, [part, find]);
  // "find": the first machine the player clicks is the guess
  useEffect(() => {
    if (armed && find && !guess && selected) onGuess(selected);
  }, [armed, find, guess, selected, onGuess]);
  // after the guess the names come back and the right part is circled
  useEffect(() => {
    if (!guess) return;
    useLab.getState().setQuizParts(false);
    useLab.getState().select(part, 0);
  }, [guess, part]);
  return (
    <div className={`game__stage${find && !guess ? " is-find" : ""}${!find && !guess ? " is-locked" : ""}`}>
      <Suspense fallback={<div className="stage stage--loading">Loading the station…</div>}>
        <Lab3D view="station" />
      </Suspense>
      {find && !guess && <span className="game__stagehint">Drag to look around · click a machine</span>}
    </div>
  );
}
