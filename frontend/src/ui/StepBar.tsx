import { useLab, ROUTES, type Route } from "../state/store";
import { useSim } from "../sim/store";

const LABEL: Record<Route, string> = { setup: "Setup", run: "Run", results: "Analysis", learn: "Learn" };
const HINT: Record<Route, string> = {
  setup: "Choose a scenario and change the variables",
  run: "Watch the station respond",
  results: "Results in numbers, stability and step-by-step calculations",
  learn: "Worked examples, challenges and block diagrams",
};

/** 01 Setup → 02 Run → 03 Analysis → 04 Learn. Every step is always reachable; the order is the suggested path. */
export function StepBar() {
  const route = useLab((s) => s.route);
  const go = useLab((s) => s.go);
  const fresh = useSim((s) => s.lastRunDone);
  return (
    <nav className="stepbar" aria-label="Lab steps">
      <ol>
        {ROUTES.map((r, i) => (
          <li key={r}>
            <button className={`stepbar__b${route === r ? " is-on" : ""}`} aria-current={route === r ? "step" : undefined} onClick={() => go(r)} title={HINT[r]}>
              <span className="stepbar__no">0{i + 1}</span>
              <span className="stepbar__l">{LABEL[r]}</span>
              {r === "results" && fresh && route !== "results" && <span className="stepbar__dot" aria-label="(new analysis)" />}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
