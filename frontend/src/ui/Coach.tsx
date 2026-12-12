/* Guided first run (v1.2 trial): three small, non-blocking cards for a first visit. 0: offer Example A on 01 Setup;
   1: press Run on 02 Run (moves on by itself when the run settles, or with Next); 2: read what happened. Skipping or finishing stores "gridlab.tour" = "done"; ?notour
   hides it; the Guide button in the top bar starts it again from card 0. It only loads a preset and changes page through the same store actions the buttons use. */
import { useEffect } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";

export function Coach() {
  const step = useLab((s) => s.tourStep);
  const setStep = useLab((s) => s.setTourStep);
  const route = useLab((s) => s.route);
  const phase = useLab((s) => s.phase);
  const go = useLab((s) => s.go);
  const setCustom = useLab((s) => s.setCustom);
  const done = useSim((s) => s.lastRunDone);
  const loadPreset = useSim((s) => s.loadPreset);
  useEffect(() => {
    if (step === 1 && done) setStep(2);
  }, [step, done, setStep]);
  if (phase !== "lab" || step < 0) return null;
  const skip = <button className="linkbtn" onClick={() => setStep(-1)}>Skip the tour</button>;
  if (step === 0 && route === "setup") {
    return (
      <aside className="coach" aria-label="First run">
        <p className="coach__k">New here? One run first</p>
        <p>Example A is a single power station. When you press Run, a 50 MW load switches on and you watch the station hold the frequency.</p>
        <div className="coach__row">
          <button className="btn" onClick={() => { setCustom(false); loadPreset("A"); go("run"); setStep(1); }}>Show me</button>
          {skip}
        </div>
      </aside>
    );
  }
  if (step === 1 && route === "run") {
    return (
      <aside className="coach coach--run" aria-label="First run, step 2 of 3">
        <p className="coach__k">2 / 3 · Press Run</p>
        <p>Press <b>Run</b> in the bar at the bottom. Watch the frequency in the top bar dip and recover, the generator's rpm and MW, and the yellow dots carrying power to the loads. While it runs, <b>Load change → Apply now</b> (bottom right) switches on more load, like the worked examples's examples.</p>
        <div className="coach__row">
          <button className="btn" onClick={() => setStep(2)}>Next</button>
          {skip}
        </div>
      </aside>
    );
  }
  if (step === 2 && route === "run") {
    return (
      <aside className="coach coach--run" aria-label="First run, step 3 of 3">
        <p className="coach__k">3 / 3 · What happened</p>
        <p>The load took more power than the turbine gave, so the rotor slowed and the frequency fell. The governor saw the drop and opened the steam valve; the load also eased off a little at the lower frequency. Supply and demand balance again, but slightly below 60 Hz: droop control alone leaves that small error. The sentence at the bottom gives the numbers.</p>
        <p>Next: scroll down for the graphs, or pause and open <b>Change values</b> (tab on the right edge) to try your own.</p>
        <div className="coach__row"><button className="btn" onClick={() => setStep(-1)}>Got it</button></div>
      </aside>
    );
  }
  return null;
}
