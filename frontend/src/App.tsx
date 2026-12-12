import { useCallback, useEffect, useRef, useState } from "react";
import { Hero } from "./hero/Hero";
import { TopBar } from "./ui/TopBar";
import { DiagramDialog } from "./ui/DiagramDialog";
import { useLab, routeFromHash } from "./state/store";
import { SimDriver } from "./sim/SimDriver";
import { useSim } from "./sim/store";
import { SetupPage } from "./pages/SetupPage";
import { RunPage } from "./pages/RunPage";
import { Coach } from "./ui/Coach";
import { ResultsPage } from "./pages/ResultsPage";
import { LearnPage } from "./pages/LearnPage";
import { GamePage } from "./pages/GamePage";
import type { Route } from "./state/store";

/* v1.1 step-by-step lab: 01 Setup → 02 Run → 03 Analysis → 04 Learn, one page each, under #lab/<step>.
   The route lives in the lab store; the hash follows it (back/forward work) and v1.0 deep links map to a step. */
export function App() {
  const phase = useLab((s) => s.phase);
  const setPhase = useLab((s) => s.setPhase);
  const introNonce = useLab((s) => s.introNonce);
  const route = useLab((s) => s.route);
  const go = useLab((s) => s.go);
  // loading another preset (scenario list, module switch, a worked example) ends a custom setup
  useEffect(() => useSim.subscribe((s, p) => { if (s.presetId !== p.presetId) useLab.getState().setCustom(false); }), []);
  // returning to the intro clears the #lab hash, so a reload also shows the intro again
  useEffect(() => {
    if (introNonce > 0) history.replaceState(null, "", location.pathname + location.search);
  }, [introNonce]);
  const [labReady, setLabReady] = useState(false);
  // deep link / reload straight into the lab: no intro, go to the workspace directly
  const [deep] = useState(() => location.hash.startsWith("#lab"));
  const [entered, setEntered] = useState(deep);
  useEffect(() => {
    if (deep) setPhase("lab");
  }, [deep, setPhase]);

  const enter = useCallback((to: Route = "setup") => {
    setEntered(true);
    setPhase("transition");
    go(to);
  }, [setPhase, go]);

  /* Hash ↔ route. The first write replaces (normalising a v1.0 link such as #lab?view=station to #lab/run, which keeps
     its query so the part and diagram flags survive a reload); later steps push, so the browser's back button
     returns to the previous step. */
  const first = useRef(true);
  useEffect(() => {
    if (!entered || phase === "hero") return;
    const want = `#lab/${route}`;
    const [path, query] = location.hash.split("?");
    if (path !== want) {
      const url = first.current && query ? `${want}?${query}` : want;
      if (first.current) history.replaceState(null, "", url);
      else history.pushState(null, "", url);
    }
    first.current = false;
  }, [route, entered, phase]);
  useEffect(() => {
    const onPop = () => {
      if (location.hash.startsWith("#lab")) go(routeFromHash(location.hash));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [go]);

  // the 3D chunk is fetched while the person is on Setup, so 02 Run opens quickly
  useEffect(() => {
    if (entered) void import("./scene/Lab3D");
  }, [entered]);

  // The intro fades once the page under it is ready: the station's first frames on 02 Run, at once elsewhere.
  const ready = route === "run" ? labReady : true;
  useEffect(() => {
    if (phase !== "transition" || !ready) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setPhase("lab"), reduce ? 0 : 950);
    return () => clearTimeout(t);
  }, [phase, ready, setPhase]);

  useEffect(() => {
    if (route !== "run") setLabReady(false);
    // the canvas measures itself after the page layout settles
    if (phase !== "lab" || route !== "run") return;
    const ping = () => window.dispatchEvent(new Event("resize"));
    const ts = [0, 300, 800].map((ms) => setTimeout(ping, ms));
    return () => ts.forEach(clearTimeout);
  }, [phase, route, labReady]);

  return (
    <>
      {phase !== "lab" && <Hero leaving={phase === "transition" && ready} onEnter={() => enter("setup")} onGame={() => enter("game")} />}
      {entered && (
        <div className={`app${phase === "lab" ? " is-live" : " is-intro"}`} id="lab" aria-hidden={phase === "hero"}>
          <TopBar />
          <main className="pagehost" key={route}>
            {route === "setup" && <SetupPage />}
            {route === "run" && <RunPage onReady={() => setLabReady(true)} />}
            {route === "results" && <ResultsPage />}
            {route === "learn" && <LearnPage />}
            {route === "game" && <GamePage />}
          </main>
          <DiagramDialog />
          <Coach />
          <SimDriver />
        </div>
      )}
    </>
  );
}
