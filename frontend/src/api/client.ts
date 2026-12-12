/* Typed access to the backend (the only numerical authority). Types are generated from the OpenAPI export. */
import type { components } from "./schema";

type S = components["schemas"];
export type Scenario = S["Scenario"];
export type Unit = S["Unit"];
export type Area = S["Area"];
export type SimEvent = Scenario["events"] extends (infer E)[] | undefined ? E : never;
export type SimulationResult = S["SimulationResult"];
export type AnalysisResult = S["AnalysisResult"];
export type CalcStep = S["CalcStep"];
export type RootLocus = S["RootLocus"];
export type Challenge = S["Challenge"];
export type ChallengeResult = S["ChallengeResult"];

/* Stability game (A-43, A-44): one round; every run is the solver's and "answer" is its verdict (or, for the concept
   quiz and "spot the part", the fact the round asks about). */
export type GameMode = "single" | "pair" | "whatif" | "versus" | "fix" | "quiz" | "part";
export interface GameChoice { id: string; label: string }
export interface GameCase {
  label: string; outcome: string; t: number[]; f_hz: number[]; f2_hz?: number[]; nadir_hz: number; end_hz: number;
  blackout_t_s: number | null; scenario: Scenario;
  // numbers rounds (A-43)
  knob?: string; value?: string; context?: { name: string; value: string }[]; what?: string; stopped?: string | null;
  // plain rounds (A-44)
  desc?: string; fixed?: boolean;
}
export interface GameRound {
  id: string; kind: "learn" | "random" | "story" | "mix"; mode: GameMode;
  question: string; choices: GameChoice[]; answer: string | null; why?: string; cases?: GameCase[];
  story?: string; results?: Record<string, GameCase>; goal?: string; region2?: boolean; source?: string;
  task?: "name" | "find"; part?: string;
  knob?: string; knob_name?: string; preset?: string; preset_title?: string;
  index?: number; total?: number; level?: number; seed?: number;
}
export type GameRequest =
  | { kind: "learn" | "story"; index: number }
  | { kind: "random"; level: number; seed: number }
  | { kind: "mix"; level: number; seed: number; avoid: string[] };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j);
    } catch {
      /* keep status text */
    }
    throw new ApiError(r.status, msg);
  }
  return (await r.json()) as T;
}

export const api = {
  analyze: (sc: Scenario, signal?: AbortSignal) => post<AnalysisResult>("/api/analyze", sc, signal),
  simulate: (req: { scenario: Scenario; t0_s: number; duration_s: number; dt_s: number; x0?: number[] | null }, signal?: AbortSignal) =>
    post<SimulationResult>("/api/simulate", { include_states: true, ...req }, signal),
  challenges: async () => {
    const r = await fetch("/api/challenges");
    if (!r.ok) throw new ApiError(r.status, r.statusText);
    return (await r.json()) as Challenge[];
  },
  checkChallenge: (challenge_id: string, scenario: Scenario, signal?: AbortSignal) =>
    post<ChallengeResult>("/api/challenge/check", { challenge_id, scenario }, signal),
  gameRound: (req: GameRequest, signal?: AbortSignal) =>
    post<GameRound>("/api/game/round", req, signal),
  health: async () => (await fetch("/api/health")).json() as Promise<{ status: string; version: string; advanced_enabled: boolean; explainer?: string }>,
  /** The run in plain words (A-42): solver facts, worded by Gemini when the server has a key, else by a template. */
  explain: (scenario: Scenario, use_ai = true, signal?: AbortSignal) =>
    post<{ text: string; source: "gemini" | "template"; note: string; model?: string; facts: string[]; template: string }>(
      "/api/explain", { scenario, use_ai }, signal),
};
