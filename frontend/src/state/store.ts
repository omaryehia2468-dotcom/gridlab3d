import { create } from "zustand";
import type { PartId } from "../data/parts";

export type Phase = "hero" | "transition" | "lab";

interface LabState {
  phase: Phase;
  setPhase: (p: Phase) => void;
  selected: PartId | null;
  hovered: PartId | null;
  select: (id: PartId | null, unit?: number) => void;
  hover: (id: PartId | null, unit?: number) => void;
  hoveredUnit: number;
  cutaway: boolean;
  setCutaway: (v: boolean) => void;
  numeric: boolean;
  setNumeric: (v: boolean) => void;
  loop: "lfc" | "avr";       // which block diagram the diagram panel shows
  setLoop: (l: "lfc" | "avr") => void;
  unit: number;               // index of the selected generating unit (parts that exist once per unit)
  selectUnit: (i: number) => void;
  viewNonce: number;          // bump to reset the camera
  resetView: () => void;
  analysisOpen: boolean;
  setAnalysisOpen: (v: boolean) => void;
  diagramOpen: boolean;        // classroom (expanded / fullscreen) diagram view
  introNonce: number;          // bump to return to the cinematic intro (camera snaps back to its composition)
  replayIntro: () => void;
  setDiagramOpen: (v: boolean) => void;
  route: Route;                // the step page shown under #lab/<route> (v1.1 step-by-step layout)
  go: (r: Route) => void;
  /* 01 Setup has two categories: a preset scenario (shown read-only, exactly as in the lecture) or a custom setup
     (starts from the current preset and is the only place where values can be changed). Loading a preset ends it. */
  custom: boolean;
  setCustom: (v: boolean) => void;
  runSheet: "none" | "diagram" | "values"; // 02 Run side panel
  setRunSheet: (v: "none" | "diagram" | "values") => void;
  readings: boolean;           // 02 Run: live solver readings on the machines (rpm, MW, tie angle)
  setReadings: (v: boolean) => void;
  flow: boolean;               // 02 Run: moving dots on feeders, load drops and tie line, speed ∝ MW
  setFlow: (v: boolean) => void;
  tourStep: number;            // guided first run: 0 offer, 1 press Run, 2 read the result, -1 done
  setTourStep: (n: number) => void;
  valueTags: boolean;          // 02 Run: each machine's values shown on top of it (display only)
  setValueTags: (v: boolean) => void;
  sound: boolean;              // 02 Run: turbine hum whose pitch follows the solver frequency (display only, sim/sound.ts)
  setSound: (v: boolean) => void;
  quizParts: boolean;          // game "spot the part": the 3D scene hides part names and value tags
  setQuizParts: (v: boolean) => void;
}

export type Step = "setup" | "run" | "results" | "learn";
export const ROUTES: Step[] = ["setup", "run", "results", "learn"];
/* the four lab steps, plus the stability game (#lab/game), which the intro and the top bar open; it is not a step */
export type Route = Step | "game";
const ALL_ROUTES: Route[] = [...ROUTES, "game"];

/* Shareable lab state in the URL (presentation deep links, reproducible review screenshots):
   #lab/run?part=turbine&cutaway=1&values=1&diagram=1. The v1.0 links (#lab?view=station, #lab?part=…, #lab?diagram=1)
   have no route segment; they open the Run step, where the station, the selected part and the diagram live. */
const q = new URLSearchParams(typeof location !== "undefined" ? location.hash.split("?")[1] ?? location.search : "");
export function routeFromHash(hash: string): Route {
  const m = /^#lab\/(\w+)/.exec(hash);
  if (m && (ALL_ROUTES as string[]).includes(m[1])) return m[1] as Route;
  const p = new URLSearchParams(hash.split("?")[1] ?? "");
  return p.has("view") || p.has("part") || p.has("diagram") ? "run" : "setup";
}
const PART_IDS = ["speedChanger", "governor", "turbine", "rotor", "load", "droop", "coupling", "exciter", "terminals", "bus"];
const initialPart = (PART_IDS.includes(q.get("part") ?? "") ? q.get("part") : null) as PartId | null;
export const INITIAL_VIEW: "hero" | "station" = q.get("view") === "station" ? "station" : "hero";

export const useLab = create<LabState>((set) => ({
  phase: "hero",
  setPhase: (phase) => set({ phase }),
  selected: initialPart,
  hovered: null,
  select: (selected, unit) =>
    set((s) => ({
      selected,
      unit: unit ?? s.unit,
      // the diagram panel follows the loop of the selected part
      loop: selected === "exciter" || selected === "terminals" ? "avr" : selected && selected !== "bus" && selected !== "coupling" ? "lfc" : s.loop,
    })),
  loop: initialPart === "exciter" || initialPart === "terminals" ? "avr" : "lfc",
  setLoop: (loop) => set({ loop }),
  hover: (hovered, unit) => set({ hovered, hoveredUnit: unit ?? 0 }),
  hoveredUnit: 0,
  cutaway: q.get("cutaway") === "1", // off by default (team: on 02 Run the open casings looked busy while running)
  setCutaway: (cutaway) => set({ cutaway }),
  numeric: q.get("values") === "1",
  setNumeric: (numeric) => set({ numeric }),
  unit: 0,
  selectUnit: (unit) => set({ unit }),
  viewNonce: 0,
  resetView: () => set((s) => ({ viewNonce: s.viewNonce + 1, selected: null })),
  analysisOpen: false,
  setAnalysisOpen: (analysisOpen) => set({ analysisOpen }),
  diagramOpen: q.get("diagram") === "1",
  setDiagramOpen: (diagramOpen) => set({ diagramOpen }),
  introNonce: 0,
  replayIntro: () =>
    set((s) => ({ phase: "hero", selected: null, hovered: null, viewNonce: 0, diagramOpen: false, introNonce: s.introNonce + 1, route: "setup" })),
  route: typeof location !== "undefined" ? routeFromHash(location.hash) : "setup",
  go: (route) => set((s) => (s.route === route ? s : { route, hovered: null })),
  custom: false,
  setCustom: (custom) => set({ custom }),
  runSheet: "none", // 02 Run opens with the side panel closed; its tabs on the right edge open it (team request, v1.5)
  setRunSheet: (runSheet) => set({ runSheet }),
  readings: true,
  setReadings: (readings) => set({ readings }),
  flow: false, // off by default: moving dots made the running station look jittery
  setFlow: (flow) => set({ flow }),
  tourStep: typeof localStorage !== "undefined" && (localStorage.getItem("gridlab.tour") === "done" || /[?&]notour/.test(location.search)) ? -1 : 0,
  setTourStep: (tourStep) => {
    if (tourStep < 0) try { localStorage.setItem("gridlab.tour", "done"); } catch { /* private mode */ }
    set({ tourStep });
  },
  valueTags: false, // off by default; the Values switch on 02 Run shows them
  setValueTags: (valueTags) => set({ valueTags }),
  sound: false, // off by default: audio starts only when the user switches it on
  setSound: (sound) => set({ sound }),
  quizParts: false,
  setQuizParts: (quizParts) => set({ quizParts }),
}));

