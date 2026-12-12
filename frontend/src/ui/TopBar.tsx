import { useEffect, useState } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { api } from "../api/client";
import { StepBar } from "./StepBar";

export function TopBar() {
  const replayIntro = useLab((s) => s.replayIntro);
  const module = useSim((s) => s.scenario.module);
  const loadPreset = useSim((s) => s.loadPreset);
  const select = useLab((s) => s.select);
  const setTourStep = useLab((s) => s.setTourStep);
  const goStep = useLab((s) => s.go);
  const route = useLab((s) => s.route);
  // the guided first run (three cards, ui/Coach) from its first card, at any time
  const guide = () => { goStep("setup"); setTourStep(0); };
  // the backend decides whether Advanced is unlocked (GRIDLAB_ADVANCED; unlocked after the M5 gate)
  // null while the first answer is pending, so "locked" never flashes while a cold server starts; a failed check is
  // retried a few times (a cold start can fail the first request) before Advanced is shown as locked
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true, timer = 0;
    const check = (left: number) =>
      api.health().then(
        (h) => alive && setUnlocked(!!h.advanced_enabled),
        () => { if (!alive) return; if (left > 0) timer = window.setTimeout(() => check(left - 1), 1500); else setUnlocked(false); },
      );
    check(4);
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  const go = (m: "fundamentals" | "advanced") => {
    if (m === module) return;
    select(null);
    loadPreset(m === "advanced" ? "C" : "A");
  };
  return (
    <header className="topbar">
      <button className="wordmark" onClick={replayIntro} title="Replay intro" aria-label="GridLab 3D, replay intro">
        GRIDLAB <i>3D</i>
      </button>
      <nav className="modes" aria-label="Module">
        <button className={`mode${module === "fundamentals" ? " is-on" : ""}`} aria-current={module === "fundamentals" ? "page" : undefined} onClick={() => go("fundamentals")}>Fundamentals</button>
        {unlocked ? (
          <button className={`mode${module === "advanced" ? " is-on" : ""}`} aria-current={module === "advanced" ? "page" : undefined} onClick={() => go("advanced")}
            title="AGC, two-area interconnection, ACE">Advanced</button>
        ) : unlocked === null ? (
          <button className="mode" disabled aria-disabled="true" aria-busy="true" title="Checking the solver…">Advanced</button>
        ) : (
          <button className="mode" disabled aria-disabled="true" title="Advanced (AGC, two-area, ACE) is locked on this backend (GRIDLAB_ADVANCED=false)">
            Advanced <span className="mode__lock">locked</span>
          </button>
        )}
      </nav>
      <StepBar />
      <div className="topbar__tools">
        <button className={`btn btn--quiet${route === "game" ? " is-on" : ""}`} onClick={() => goStep("game")} title="Stable or not? Guess, then watch the solver's answer">Game</button>
        <button className="btn btn--quiet" onClick={guide} title="Guide me through the app: one example run in three short steps">Guide</button>
        <button className="btn btn--quiet" onClick={replayIntro} title="Replay the intro">Intro</button>
      </div>
    </header>
  );
}
