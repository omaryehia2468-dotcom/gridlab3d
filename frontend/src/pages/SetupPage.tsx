import { useEffect } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { ScenarioList } from "../ui/Experiment";
import { ParamForm } from "../ui/ParamForm";
import { rich } from "../ui/Rich";

/** 01 Setup: choose what to simulate (left), see its station and values (right), then go to the lab.
    A preset scenario is shown read-only; values change only in the "Custom setup" category. */
export function SetupPage() {
  const go = useLab((s) => s.go);
  const custom = useLab((s) => s.custom);
  const setCustom = useLab((s) => s.setCustom);
  const preset = useSim((s) => s.preset);
  const hasRun = useSim((s) => s.samples.t.length > 0 && s.mode === "live");
  // Setup is for configuring: a playing run is paused here (it can be resumed on 02 Run)
  useEffect(() => {
    const s = useSim.getState();
    if (s.status === "playing" || s.status === "loading") s.pause();
  }, []);
  return (
    <div className="page page--setup">
      <section className="page__col page__col--scn" aria-labelledby="scn-h">
        <header className="page__head">
          <span className="no">N°01</span>
          <h2 id="scn-h">Choose a scenario</h2>
        </header>
        <ScenarioList />
      </section>
      <section className="page__col page__col--form" aria-labelledby="var-h">
        <header className="page__head">
          <span className="no">N°02</span>
          <h2 id="var-h">{custom ? "Custom setup" : <>{preset.id}: {rich(preset.title)}</>}</h2>
          <span className="page__sub">{custom ? <>Starting from {preset.id}: {rich(preset.title)}</> : "Preset values"}</span>
        </header>
        {!custom && (
          <p className="page__lede">
            This is the station the scenario simulates, with its values. To change any of them, choose{" "}
            <button className="linkbtn" onClick={() => setCustom(true)}>Custom setup</button>.
          </p>
        )}
        {custom && hasRun && <p className="page__note">Changes here apply from t = 0, so the current run is cleared when you change a value. A run kept as a baseline stays.</p>}
        <ParamForm />
      </section>
      <footer className="page__go">
        <button className="btn btn--primary" onClick={() => go("run")}>Go to the lab <span aria-hidden>→</span></button>
      </footer>
    </div>
  );
}
