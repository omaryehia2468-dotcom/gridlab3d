/* Experiment + playback state. Every number shown comes from the backend's /api/simulate samples or /api/analyze.
   The browser only plays stored samples back (linear interpolation between 20 ms samples for display) and edits
   the scenario. Live changes continue from the backend's own state at the playhead (docs/ARCHITECTURE.md). */
import { create } from "zustand";
import presetsFile from "../data/presets.generated.json";
import { api, type AnalysisResult, type Scenario, type SimEvent, type SimulationResult, type Unit } from "../api/client";

export const PRESETS = presetsFile.presets as unknown as Scenario[];
export const DT = 0.02;            // sample period requested from the backend (s)
export const CHUNK = 20;           // seconds per request
export const T_MAX = 600;          // longest run kept in memory (s)
export const MAX_UNITS = 6;

export type Status = "idle" | "loading" | "playing" | "paused" | "ended";

export interface Samples {
  t: number[];
  series: Record<string, number[]>;
  states: number[][];
  stateNames: string[];
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const EMPTY: Samples = { t: [], series: {}, states: [], stateNames: [] };

export interface SimState {
  presetId: string;
  preset: Scenario;            // untouched preset (reset target, "edited" markers)
  scenario: Scenario;          // the experiment as configured now
  status: Status;
  t: number;                   // playhead (s)
  speed: number;
  samples: Samples;
  stopReason: string | null;
  error: string | null;
  pending: boolean;
  analysis: AnalysisResult | null;
  analysisError: string | null;
  analysisBusy: boolean;
  baseline: { label: string; samples: Samples; scenario: Scenario } | null;
  /** Time the generator under-frequency protection blacked the area out (backend blackout_t_s), or null. */
  blackoutT: number | null;
  /* live: play chunks and change things at the playhead. The app shows Live only (v1.2 trial). analytical (the
     backend's complete response at once) is kept for the screenshot scripts (scripts/capture_screens.mjs). */
  mode: "live" | "analytical";
  setMode: (m: "live" | "analytical") => void;
  /** The current run has something to read on the Results step: it ended, the analytical response is complete, or a
      live run played past the backend's settling horizon (analysis.response). Cleared when the run restarts. */
  lastRunDone: boolean;

  loadPreset: (id: string) => void;
  resetToPreset: () => void;
  setUnit: (idx: number, patch: Partial<Unit>, structural?: boolean) => void;
  setArea: (idx: number, patch: Partial<Scenario["areas"][number]>) => void;
  /** AGC on/off adds or removes the integral state, so it restarts the run (paused only), like a structural edit. */
  setAgc: (idx: number, on: boolean) => void;
  setTie: (patch: Partial<NonNullable<Scenario["tie_lines"]>[number]>) => void;
  setLoadMW: (areaId: string, totalMW: number) => void;
  /** Mid-run disturbance (02 Run): a load step of dMW at the playhead, like the lecture examples' steps. The run keeps
      its history up to the playhead and continues from the backend state there. */
  disturbLoad: (areaId: string, dMW: number) => void;
  setRefPU: (unitIdx: number, totalPU: number) => void;
  setVrefPU: (unitIdx: number, totalPU: number) => void;
  /** Mid-run generator trip at the playhead (02 Run): the unit's breaker opens; the backend decouples it (A-41). */
  tripUnit: (unitId: string) => void;
  /** Under-frequency load shedding on or off for an area (restarts the run, like a structural edit). */
  setUfls: (areaIdx: number, on: boolean) => void;
  setAllLfc: (on: boolean) => void;
  setAllAvr: (on: boolean) => void;
  addUnit: (copyFrom?: number) => void;
  removeUnit: (idx: number) => void;
  play: () => void;
  pause: () => void;
  reset: () => void;
  replay: () => void;
  seek: (t: number) => void;
  setSpeed: (s: number) => void;
  saveBaseline: () => void;
  clearBaseline: () => void;
}

let inflight: AbortController | null = null;
let reqId = 0;

/** Sample index at or before t (samples are uniform at DT from samples.t[0]). */
export function indexAt(s: Samples, t: number): number {
  if (!s.t.length) return -1;
  const k = Math.floor((t - s.t[0]) / DT + 1e-6);
  return Math.max(0, Math.min(s.t.length - 1, k));
}

/** Display value at time t: linear interpolation between two backend samples. */
export function valueAt(s: Samples, name: string, t: number): number | undefined {
  const v = s.series[name];
  if (!v || !s.t.length) return undefined;
  const k = indexAt(s, t);
  if (k >= v.length - 1) return v[v.length - 1];
  const a = (t - s.t[k]) / DT;
  return v[k] + (v[k + 1] - v[k]) * Math.max(0, Math.min(1, a));
}

/** Commanded totals at time t (sum of events up to t). */
export function commandedLoad(sc: Scenario, areaId: string, t: number): number {
  return (sc.events ?? []).reduce((a, e) => (e.kind === "load_step" && e.area_id === areaId && e.t_s <= t + 1e-9 ? a + e.dP_mw : a), 0);
}
export function commandedRef(sc: Scenario, unitId: string, t: number): number {
  const u = sc.units.find((x) => x.id === unitId);
  const base = (u?.dPref_pu ?? 0) * sc.base_mva;
  return (sc.events ?? []).reduce((a, e) => (e.kind === "ref_step" && e.unit_id === unitId && e.t_s <= t + 1e-9 ? a + e.dP_mw : a), base) / sc.base_mva;
}
export function commandedVref(sc: Scenario, unitId: string, t: number): number {
  return (sc.events ?? []).reduce((a, e) => (e.kind === "vref_step" && e.unit_id === unitId && e.t_s <= t + 1e-9 ? a + e.dV_pu : a), 0);
}

function append(a: Samples, r: { t_s: number[]; series: { name: string; values: number[] }[]; states?: number[][]; state_names: string[] }, skipFirst: boolean): Samples {
  const off = skipFirst ? 1 : 0;
  const series: Record<string, number[]> = {};
  for (const s of r.series) series[s.name] = (a.series[s.name] ?? []).concat(s.values.slice(off));
  return { t: a.t.concat(r.t_s.slice(off)), series, states: a.states.concat((r.states ?? []).slice(off)), stateNames: r.state_names };
}

function truncate(a: Samples, k: number): Samples {
  const series: Record<string, number[]> = {};
  for (const [n, v] of Object.entries(a.series)) series[n] = v.slice(0, k + 1);
  return { t: a.t.slice(0, k + 1), series, states: a.states.slice(0, k + 1), stateNames: a.stateNames };
}

/** A unit can trip if it is still online and another unit of its area stays online. */
export function canTrip(sc: Scenario, unitId: string): boolean {
  const u = sc.units.find((x) => x.id === unitId);
  if (!u) return false;
  const off = new Set((sc.events ?? []).flatMap((e) => (e.kind === "unit_trip" ? [e.unit_id] : [])));
  return !off.has(unitId) && sc.units.some((x) => x.area_id === u.area_id && x.id !== unitId && !off.has(x.id));
}

/** Distribute the area's initial load over its units in proportion to rating (balanced, feasible dispatch). */
function rebalance(sc: Scenario): Scenario {
  for (const a of sc.areas) {
    const us = sc.units.filter((u) => u.area_id === a.id);
    const tot = us.reduce((s, u) => s + u.rating_mva, 0);
    for (const u of us) u.p0_mw = Math.min(u.p_max_mw, (a.load0_mw * u.rating_mva) / tot);
  }
  return sc;
}

const initial = PRESETS.find((p) => p.id === "A")!;

/** Same event, by kind, time and target. */
const sameEvent = (a: SimEvent, b: SimEvent) =>
  a.kind === b.kind && Math.abs(a.t_s - b.t_s) < 1e-9 &&
  ("unit_id" in a ? "unit_id" in b && a.unit_id === b.unit_id : "area_id" in b && a.area_id === (b as { area_id: string }).area_id);

/** Events that survive a restart or a change at time tk: everything up to tk, the preset's own scheduled events
    (such as S-TRIP's trip at t = 1 s), and relays that had already picked up by tk. Protection events created after
    tk are dropped: the backend creates them again from the new run. */
function keepEvents(sc: Scenario, preset: Scenario, tk: number): SimEvent[] {
  const units = new Set(sc.units.map((u) => u.id));
  return (sc.events ?? []).filter((e) => {
    if ("unit_id" in e && !units.has(e.unit_id)) return false;
    if (e.kind === "load_shed") return e.t_trigger_s <= tk + 1e-9 && tk > 1e-9;
    return e.t_s <= tk + 1e-9 || (preset.events ?? []).some((p) => sameEvent(p, e));
  });
}

/** Add the protection events a backend chunk created (load shedding) to the scenario, once each. */
function withTriggered(sc: Scenario, r: SimulationResult): Scenario {
  const add = (r.triggered_events ?? []).filter((e) => !(sc.events ?? []).some((x) => sameEvent(x, e)));
  return add.length ? { ...sc, events: [...(sc.events ?? []), ...add] } : sc;
}

export const useSim = create<SimState>((set, get) => {
  /** Fetch [t0, t0 + CHUNK] from the backend state x0 and append (or start). Stale requests are cancelled. */
  async function fetchChunk(t0: number, x0: number[] | null, sc: Scenario, base: Samples) {
    inflight?.abort();
    const ctl = new AbortController();
    inflight = ctl;
    const id = ++reqId;
    set({ pending: true, error: null });
    try {
      const dur = Math.min(CHUNK, T_MAX - t0);
      const r = await api.simulate({ scenario: sc, t0_s: t0, duration_s: Math.max(dur, DT), dt_s: DT, x0 }, ctl.signal);
      if (id !== reqId) return;
      const samples = append(base, r, base.t.length > 0);
      set({ samples, pending: false, stopReason: r.stopped ? r.stop_reason ?? "stopped" : get().stopReason,
        scenario: withTriggered(get().scenario, r), blackoutT: r.blackout_t_s ?? get().blackoutT });
      if (get().status === "loading") set({ status: "playing" });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      set({ pending: false, error: (e as Error).message, status: get().status === "loading" ? "idle" : "paused" });
    }
  }

  /** A change at the playhead: keep history up to sample k, drop later events, continue from x(t_k). */
  function changeAtPlayhead(mutate: (sc: Scenario, tk: number) => void) {
    const s = get();
    const sc = clone(s.scenario);
    if (s.mode === "analytical") {
      mutate(sc, 0); // the whole response is re-solved by the analysis request that follows the scenario change
      set({ scenario: sc });
      return;
    }
    if (!s.samples.t.length) {
      mutate(sc, 0);
      set({ scenario: sc });
      return;
    }
    const k = indexAt(s.samples, s.t);
    const tk = s.samples.t[k];
    sc.events = keepEvents(sc, s.preset, tk);
    mutate(sc, tk);
    const kept = truncate(s.samples, k);
    const bt = s.blackoutT != null && s.blackoutT <= tk + 1e-9 ? s.blackoutT : null;
    set({ scenario: sc, samples: kept, stopReason: null, blackoutT: bt, t: tk, status: s.status === "ended" ? "paused" : s.status });
    void fetchChunk(tk, kept.states[k], sc, kept);
  }

  function structural(mutate: (sc: Scenario) => void) {
    const s = get();
    if (s.status === "playing" || s.status === "loading") return; // structural edits only while paused (spec)
    inflight?.abort();
    const sc = clone(s.scenario);
    sc.events = keepEvents(sc, s.preset, 0);
    mutate(sc);
    set({ scenario: sc, samples: EMPTY, t: 0, status: "idle", stopReason: null, blackoutT: null, pending: false, lastRunDone: false });
  }

  function stepEvent(sc: Scenario, tk: number, ev: SimEvent, total: number, current: number) {
    const delta = total - current;
    if (Math.abs(delta) < 1e-12) return;
    const evs = sc.events ?? (sc.events = []);
    const same = evs.find((e) => e.kind === ev.kind && Math.abs(e.t_s - tk) < 1e-9 &&
      ("area_id" in e && "area_id" in ev ? e.area_id === ev.area_id : "unit_id" in e && "unit_id" in ev && e.unit_id === ev.unit_id));
    if (same) {
      if ("dP_mw" in same && "dP_mw" in ev) same.dP_mw += delta * (ev.kind === "ref_step" ? sc.base_mva : 1);
      else if ("dV_pu" in same) same.dV_pu += delta;
    } else {
      if ("dP_mw" in ev) ev.dP_mw = delta * (ev.kind === "ref_step" ? sc.base_mva : 1);
      else if ("dV_pu" in ev) ev.dV_pu = delta;
      ev.t_s = tk;
      evs.push(ev);
    }
    sc.events = evs.filter((e) => ("dP_mw" in e ? Math.abs(e.dP_mw) >= 1e-9 : "dV_pu" in e ? Math.abs(e.dV_pu) >= 1e-12 : true));
  }

  return {
    presetId: initial.id,
    preset: initial,
    scenario: clone(initial),
    status: "idle",
    t: 0,
    speed: 1,
    samples: EMPTY,
    stopReason: null,
    error: null,
    pending: false,
    analysis: null,
    analysisError: null,
    analysisBusy: false,
    baseline: null,
    blackoutT: null,
    lastRunDone: false,

    loadPreset: (id) => {
      const p = PRESETS.find((x) => x.id === id);
      if (!p) return;
      inflight?.abort();
      set({ presetId: id, preset: p, scenario: clone(p), samples: EMPTY, t: 0, status: "idle", stopReason: null, blackoutT: null, error: null, pending: false, lastRunDone: false });
    },
    resetToPreset: () => get().loadPreset(get().presetId),

    setUnit: (idx, patch, isStructural) => {
      if (isStructural) return structural((sc) => Object.assign(sc.units[idx], patch));
      changeAtPlayhead((sc) => Object.assign(sc.units[idx], patch));
    },
    setArea: (idx, patch) => changeAtPlayhead((sc) => Object.assign(sc.areas[idx], patch)),
    setAgc: (idx, on) =>
      structural((sc) => {
        const a = sc.areas[idx];
        a.agc_enabled = on;
        if (on && !(a.Ki ?? 0)) a.Ki = sc.areas.length > 1 ? 0.3 : 7; // gains the solver found stable for C and A
      }),
    setTie: (patch) => changeAtPlayhead((sc) => { if (sc.tie_lines?.[0]) Object.assign(sc.tie_lines[0], patch); }),
    setLoadMW: (areaId, total) =>
      changeAtPlayhead((sc, tk) => stepEvent(sc, tk, { kind: "load_step", t_s: tk, area_id: areaId, dP_mw: 0 }, total, commandedLoad(sc, areaId, tk))),
    disturbLoad: (areaId, d) => {
      const s = get();
      if (!s.samples.t.length || s.stopReason || Math.abs(d) < 1e-9) return;
      const tk = s.samples.t[indexAt(s.samples, s.t)];
      get().setLoadMW(areaId, commandedLoad(s.scenario, areaId, tk) + d);
      set({ lastRunDone: false });
    },
    setRefPU: (i, total) =>
      changeAtPlayhead((sc, tk) => {
        const u = sc.units[i];
        stepEvent(sc, tk, { kind: "ref_step", t_s: tk, unit_id: u.id, dP_mw: 0 }, total, commandedRef(sc, u.id, tk));
      }),
    setVrefPU: (i, total) =>
      changeAtPlayhead((sc, tk) => {
        const u = sc.units[i];
        stepEvent(sc, tk, { kind: "vref_step", t_s: tk, unit_id: u.id, dV_pu: 0 }, total, commandedVref(sc, u.id, tk));
      }),
    tripUnit: (unitId) => {
      const s = get();
      if (!s.samples.t.length || s.stopReason || !canTrip(s.scenario, unitId)) return;
      changeAtPlayhead((sc, tk) => { (sc.events ?? (sc.events = [])).push({ kind: "unit_trip", t_s: tk, unit_id: unitId }); });
      set({ lastRunDone: false });
    },
    setUfls: (idx, on) =>
      structural((sc) => {
        const a = sc.areas[idx];
        const fromPreset = get().preset.areas.find((x) => x.id === a.id)?.ufls ?? [];
        // illustrative default stages (A-41): 59.3 / 59.0 / 58.7 Hz, each 10 % of the area's initial load
        const base = Math.max(a.load0_mw, 100);
        a.ufls = on ? (fromPreset.length ? clone(fromPreset) : [59.3, 59.0, 58.7].map((f) => ({ f_hz: (f * sc.f0_hz) / 60, shed_mw: Math.round(base * 0.1), delay_s: 0.1 }))) : [];
        sc.events = (sc.events ?? []).filter((e) => !(e.kind === "load_shed" && e.area_id === a.id));
      }),
    setAllLfc: (on) => changeAtPlayhead((sc) => sc.units.forEach((u) => (u.primary_control = on))),
    setAllAvr: (on) => changeAtPlayhead((sc) => sc.units.forEach((u) => (u.avr = { ...u.avr!, enabled: on } as Unit["avr"]))),

    addUnit: (copyFrom) =>
      structural((sc) => {
        if (sc.units.length >= MAX_UNITS) return;
        const src = sc.units[copyFrom ?? sc.units.length - 1];
        let n = sc.units.length + 1;
        while (sc.units.some((u) => u.id === `g${n}`)) n++;
        const u: Unit = { ...clone(src), id: `g${n}`, name: `Unit ${n}`, illustrative: Array.from(new Set([...(src.illustrative ?? []), "added unit"])) };
        // keep units grouped by area (the 3D layout puts each area's bays together, scene/unit.tsx)
        let at = sc.units.length;
        for (let i = sc.units.length - 1; i >= 0; i--) if (sc.units[i].area_id === u.area_id) { at = i + 1; break; }
        sc.units.splice(at, 0, u);
        rebalance(sc);
      }),
    removeUnit: (idx) =>
      structural((sc) => {
        const u = sc.units[idx];
        if (!u || sc.units.filter((x) => x.area_id === u.area_id).length <= 1) return;
        sc.units.splice(idx, 1);
        sc.events = (sc.events ?? []).filter((e) => !("unit_id" in e) || e.unit_id !== u.id);
        rebalance(sc);
      }),

    mode: "live",
    setMode: (mode) => {
      inflight?.abort();
      const sc = clone(get().scenario);
      if (mode === "live") sc.events = keepEvents(sc, get().preset, 0);
      set({ mode, scenario: sc, samples: EMPTY, t: 0, status: "idle", stopReason: null, pending: false, lastRunDone: false });
      if (mode === "analytical") applyAnalytical();
    },
    play: () => {
      const s = get();
      if (s.status === "playing" || s.status === "loading") return;
      if (s.mode === "analytical") {
        if (!s.samples.t.length) return;
        const end = s.samples.t[s.samples.t.length - 1];
        set({ status: "playing", t: s.t >= end - 1e-9 ? 0 : s.t }); // animate the solved response
        return;
      }
      if (!s.samples.t.length) {
        set({ status: "loading", t: 0, stopReason: null, blackoutT: null, lastRunDone: false });
        void fetchChunk(0, null, s.scenario, EMPTY);
        return;
      }
      const end = s.samples.t[s.samples.t.length - 1];
      set({ status: "playing", t: s.status === "ended" || s.t >= end - 1e-9 ? (s.stopReason || end >= T_MAX - 1e-9 ? 0 : s.t) : s.t });
    },
    pause: () => set((s) => ({ status: s.status === "playing" || s.status === "loading" ? "paused" : s.status })),
    reset: () => {
      inflight?.abort();
      const sc = clone(get().scenario);
      sc.events = keepEvents(sc, get().preset, 0);
      set({ scenario: sc, samples: EMPTY, t: 0, status: "idle", stopReason: null, blackoutT: null, pending: false, error: null, lastRunDone: false });
      if (get().mode === "analytical") applyAnalytical();
    },
    replay: () => {
      if (!get().samples.t.length) return get().play();
      set({ t: get().samples.t[0], status: "playing" });
    },
    seek: (t) => {
      const s = get();
      if (!s.samples.t.length) return;
      const end = s.samples.t[s.samples.t.length - 1];
      set({ t: Math.max(s.samples.t[0], Math.min(end, t)), status: s.status === "playing" ? "playing" : "paused" });
    },
    setSpeed: (speed) => set({ speed }),
    saveBaseline: () => {
      const s = get();
      if (!s.samples.t.length) return;
      set({ baseline: { label: `Baseline · ${s.presetId}`, samples: s.samples, scenario: clone(s.scenario) } });
    },
    clearBaseline: () => set({ baseline: null }),
  };
});

/** Advance the playhead; prefetch the next chunk before the buffer runs out. Called once per animation frame. */
export function tick(dt: number) {
  const s = useSim.getState();
  if (s.status !== "playing" || !s.samples.t.length) return;
  const end = s.samples.t[s.samples.t.length - 1];
  let t = s.t + dt * s.speed;
  if (t >= end) {
    t = end;
    if (s.stopReason || end >= T_MAX - 1e-9 || s.mode === "analytical") {
      useSim.setState({ t, status: "ended", lastRunDone: true });
      return;
    }
  }
  const rt = s.analysis?.response?.t_s;
  // the settling horizon counts from the last disturbance (a mid-run load step restarts the transient)
  const lastEv = (s.scenario.events ?? []).reduce((m, e) => Math.max(m, e.t_s), 0);
  const horizon = lastEv + (rt && rt.length && s.analysis?.scenario_id === s.scenario.id ? rt[rt.length - 1] : CHUNK);
  useSim.setState(!s.lastRunDone && t >= horizon ? { t, lastRunDone: true } : { t });
  if (!s.pending && !s.stopReason && end < T_MAX - 1e-9 && end - t < 8) {
    const k = s.samples.t.length - 1;
    void prefetch(end, s.samples.states[k]);
  }
}

async function prefetch(t0: number, x0: number[]) {
  const s = useSim.getState();
  inflight?.abort();
  const ctl = new AbortController();
  inflight = ctl;
  const id = ++reqId;
  useSim.setState({ pending: true });
  try {
    const r = await api.simulate({ scenario: s.scenario, t0_s: t0, duration_s: Math.min(CHUNK, T_MAX - t0), dt_s: DT, x0 }, ctl.signal);
    if (id !== reqId) return;
    const cur = useSim.getState();
    useSim.setState({ samples: append(cur.samples, r, true), pending: false, stopReason: r.stopped ? r.stop_reason ?? "stopped" : null,
      scenario: withTriggered(cur.scenario, r), blackoutT: r.blackout_t_s ?? cur.blackoutT });
  } catch (e) {
    if ((e as Error).name !== "AbortError") useSim.setState({ pending: false, error: (e as Error).message });
  }
}

/* Analysis is refreshed whenever the configuration changes (debounced, stale requests cancelled). */
let aCtl: AbortController | null = null;
let aTimer: ReturnType<typeof setTimeout> | null = null;
export function requestAnalysis(sc: Scenario) {
  if (aTimer) clearTimeout(aTimer);
  aTimer = setTimeout(async () => {
    aCtl?.abort();
    const ctl = new AbortController();
    aCtl = ctl;
    useSim.setState({ analysisBusy: true });
    try {
      const a = await api.analyze(sc, ctl.signal);
      if (aCtl === ctl) {
        useSim.setState({ analysis: a, analysisError: null, analysisBusy: false });
        if (useSim.getState().mode === "analytical") applyAnalytical();
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") useSim.setState({ analysisError: (e as Error).message, analysisBusy: false });
    }
  }, 180);
}

/** Analytical mode: the samples are the analysis response (complete, to the settling horizon); playhead at its end. */
function applyAnalytical() {
  const s = useSim.getState();
  const r = s.analysis?.response;
  if (!r || r.scenario_id !== s.scenario.id) return;
  const samples = append(EMPTY, r, false);
  const end = samples.t.length ? samples.t[samples.t.length - 1] : 0;
  useSim.setState({ samples, t: end, status: samples.t.length ? "ended" : "idle", stopReason: r.stopped ? r.stop_reason ?? "stopped" : null, pending: false, lastRunDone: samples.t.length > 0 });
}
