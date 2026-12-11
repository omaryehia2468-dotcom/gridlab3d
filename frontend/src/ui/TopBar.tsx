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
  // the backend decides whether Advanced is unlocked (GRIDLAB_ADVANCED; unlocked after the M5 gate)
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => { api.health().then((h) => setUnlocked(!!h.advanced_enabled), () => setUnlocked(false)); }, []);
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
        ) : (
          <button className="mode" disabled aria-disabled="true" title="Advanced (AGC, two-area, ACE) is locked on this backend (GRIDLAB_ADVANCED=false)">
            Advanced <span className="mode__lock">locked</span>
          </button>
        )}
      </nav>
      <StepBar />
      <div className="topbar__tools">
        <button className="btn btn--quiet" onClick={replayIntro} title="Replay the intro">Intro</button>
      </div>
    </header>
  );
}
