/* Bridges the lecture-notation parameter keys (data/parts.ts) to the scenario sent to the backend. */
import type { ParamKey } from "../data/parts";
import type { Scenario } from "../api/client";
import { commandedLoad, commandedRef, commandedVref, useSim } from "./store";
import { useLive } from "./live";
import { useLab } from "../state/store";

export type Params = Record<ParamKey, number>;

export function unitArea(sc: Scenario, unitIdx: number) {
  const u = sc.units[Math.min(unitIdx, sc.units.length - 1)];
  const ai = sc.areas.findIndex((a) => a.id === u.area_id);
  return { u, a: sc.areas[ai], ai };
}

export function paramsOf(sc: Scenario, unitIdx: number, t: number): Params {
  const { u, a } = unitArea(sc, unitIdx);
  return {
    dPref_pu: commandedRef(sc, u.id, t),
    Tg_s: u.Tg_s,
    Tt_s: u.Tt_s,
    H_s: u.H_s,
    D_pu: a.D_pu,
    dPL_MW: commandedLoad(sc, a.id, t),
    R_pu: u.R_pu_own,
    dVref_pu: commandedVref(sc, u.id, t),
    Ka: u.avr?.Ka ?? 10,
    Ta: u.avr?.Ta ?? 0.1,
    Te: u.avr?.Te ?? 0.4,
    Tv: u.avr?.Tv ?? 1,
    Ki: a.Ki ?? 0,
    B_pu: a.bias_B_pu ?? betaOf(sc, a.id),
    Ps_pu: tiePs(sc),
    X12_pu: sc.tie_lines?.[0]?.X12_pu ?? NaN,
    P12_MW: sc.tie_lines?.[0]?.p12_0_mw ?? 0,
  };
}

/** A part's rows for this scenario: a tie line with a given P_s (the lecture's Example C) has no line data to show. */
export function partParams(keys: ParamKey[], sc: Scenario): ParamKey[] {
  const lineData = sc.tie_lines?.[0]?.X12_pu != null;
  return lineData ? keys : keys.filter((k) => k !== "X12_pu" && k !== "P12_MW");
}

/** The tie line's P_s: the given value, or the solver's value derived from line data (NaN until the analysis of
    this scenario has arrived). Never computed here. */
export function tiePs(sc: Scenario): number {
  const t = sc.tie_lines?.[0];
  if (!t) return NaN;
  if (t.Ps_pu != null) return t.Ps_pu;
  const a = useSim.getState().analysis;
  return a?.tie_line && a.scenario_id === sc.id ? a.tie_line.Ps_pu : NaN;
}

/** Area frequency response characteristic β = D + Σ 1/R_iB on the common base (the default bias B, lecture p.26). */
export function betaOf(sc: Scenario, areaId: string) {
  const a = sc.areas.find((x) => x.id === areaId);
  return (a?.D_pu ?? 0) + sc.units.filter((u) => u.area_id === areaId && (u.primary_control ?? true))
    .reduce((s, u) => s + 1 / ((u.R_pu_own * sc.base_mva) / u.rating_mva), 0);
}

/** Equivalent inertia of the unit's area on the common base (H_eq = Σ H_i S_i / S_B), as used by the solver. */
export function heqOf(sc: Scenario, areaId: string) {
  return sc.units.filter((u) => u.area_id === areaId).reduce((s, u) => s + (u.H_s * u.rating_mva) / sc.base_mva, 0);
}

export function useParams(unitIdx: number): Params {
  useLive((s) => s.frame); // re-evaluate with the playhead (commanded steps are events in time)
  const sc = useSim((s) => s.scenario);
  useSim((s) => s.analysis); // a derived P_s arrives with the analysis
  const t = useSim.getState().t;
  return paramsOf(sc, unitIdx, t);
}

export function useEdited(unitIdx: number): Partial<Record<ParamKey, boolean>> {
  const sc = useSim((s) => s.scenario);
  const pre = useSim((s) => s.preset);
  const { u } = unitArea(sc, unitIdx);
  const pu = pre.units.find((x) => x.id === u.id);
  if (!pu) return { Tg_s: true, Tt_s: true, H_s: true, R_pu: true };
  const now = paramsOf(sc, unitIdx, 0);
  const was = paramsOf(pre, pre.units.indexOf(pu), 0);
  const out: Partial<Record<ParamKey, boolean>> = {};
  (Object.keys(now) as ParamKey[]).forEach((k) => {
    if (Number.isNaN(now[k]) !== Number.isNaN(was[k]) || Math.abs(now[k] - was[k]) > 1e-12) out[k] = true;
  });
  return out;
}

export type EditWrap = (fn: () => void) => void;
/** Direct edit (Run step popover): a live run continues from the playhead, as in v1.0. */
export const liveEdit: EditWrap = (fn) => fn();
/** Setup edits are inputs at t = 0: a previous live run is cleared first, so an edit on 01 Setup never becomes a
    mid-run step. Same store actions, same backend requests; only the time the change applies at differs. */
export const setupEdit: EditWrap = (fn) => {
  const s = useSim.getState();
  // a value changed on a preset (02 Run's value panel) starts a custom setup from that preset
  if (!useLab.getState().custom) useLab.getState().setCustom(true);
  if (s.mode === "live" && s.samples.t.length) s.reset();
  fn();
};

/* Knob drags emit many values; apply the latest one at most every 90 ms so a live run is not flooded with
   re-simulations (each is a backend continuation from the playhead). */
const pending = new Map<string, { v: number; unit: number; timer: ReturnType<typeof setTimeout> }>();
export function setParam(key: ParamKey, v: number, unitIdx: number) {
  const id = `${key}:${unitIdx}`;
  const p = pending.get(id);
  if (p) {
    p.v = v;
    return;
  }
  applyParam(key, v, unitIdx);
  const entry = { v, unit: unitIdx, timer: setTimeout(() => {
    pending.delete(id);
    if (entry.v !== v) applyParam(key, entry.v, unitIdx);
  }, 90) };
  pending.set(id, entry);
}

function applyParam(key: ParamKey, v: number, unitIdx: number) {
  const s = useSim.getState();
  const { u, ai } = unitArea(s.scenario, unitIdx);
  const idx = s.scenario.units.indexOf(u);
  switch (key) {
    case "dPref_pu": return s.setRefPU(idx, v);
    case "dPL_MW": return s.setLoadMW(s.scenario.areas[ai].id, v);
    case "D_pu": return s.setArea(ai, { D_pu: v });
    case "R_pu": return s.setUnit(idx, { R_pu_own: v });
    case "dVref_pu": return s.setVrefPU(idx, v);
    case "Ki": return s.setArea(ai, { Ki: v });
    case "B_pu": return s.setArea(ai, { bias_B_pu: v });
    case "X12_pu": return s.setTie({ X12_pu: v, Ps_pu: null });
    case "P12_MW": return s.setTie({ p12_0_mw: v });
    case "Ps_pu": return; // derived by the solver (or given by the preset); never set directly
    case "Ka": case "Ta": case "Te": case "Tv":
      return s.setUnit(idx, { avr: { ...(u.avr ?? { enabled: true, Ka: 10, Ta: 0.1, Ke: 1, Te: 0.4, Kg: 1, Tv: 1, Ks: 1, Ts: 0.01 }), [key]: v } } as Partial<typeof u>);
    default: return s.setUnit(idx, { [key]: v });
  }
}
