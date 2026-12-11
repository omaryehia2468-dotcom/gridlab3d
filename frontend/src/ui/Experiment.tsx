/* 01 Setup, left column: what to simulate. Two categories:
   - the preset scenarios (lecture examples, then supplemental variations), shown exactly as defined, read-only;
   - "Custom setup", its own category, which starts from the current preset and is the only place to change values.
   Each preset shows its title, a one-line description built only from its own data and its lecture source. */
import { useSim, PRESETS } from "../sim/store";
import { useLab } from "../state/store";
import type { Scenario } from "../api/client";
import { rich } from "./Rich";

const isSupp = (p: { source: string }) => p.source.startsWith("supplemental");
const n = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));

/** "2 units · 1 area · load step +50 MW" from the preset itself. */
export function describe(p: Scenario): string {
  const parts = [`${p.units.length} unit${p.units.length > 1 ? "s" : ""}`, `${p.areas.length} area${p.areas.length > 1 ? "s" : ""}`];
  for (const e of p.events ?? []) {
    if (e.kind === "load_step") parts.push(`load step ${e.dP_mw > 0 ? "+" : ""}${n(e.dP_mw)} MW${p.areas.length > 1 ? ` in ${p.areas.find((a) => a.id === e.area_id)?.name ?? e.area_id}` : ""}`);
    else if (e.kind === "vref_step") parts.push(`voltage reference step ${e.dV_pu > 0 ? "+" : ""}${n(e.dV_pu)} pu`);
    else if (e.kind === "ref_step") parts.push(`set-point step ${e.dP_mw > 0 ? "+" : ""}${n(e.dP_mw)} MW`);
  }
  if (p.areas.some((a) => a.agc_enabled)) parts.push("AGC on");
  return parts.join(" · ");
}

function Item({ p }: { p: Scenario }) {
  const presetId = useSim((s) => s.presetId);
  const loadPreset = useSim((s) => s.loadPreset);
  const custom = useLab((s) => s.custom);
  const setCustom = useLab((s) => s.setCustom);
  const on = presetId === p.id && !custom;
  return (
    <li>
      <button className={`scn${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => { loadPreset(p.id); setCustom(false); }}>
        <span className="scn__id">{p.id}</span>
        <span className="scn__txt">
          <span className="scn__title">{rich(p.title)}</span>
          <span className="scn__desc">{describe(p)}</span>
          <span className="scn__src">{isSupp(p) ? "Illustrative variation" : "Worked example"}</span>
        </span>
      </button>
    </li>
  );
}

export function ScenarioList() {
  const module = useSim((s) => s.scenario.module);
  const preset = useSim((s) => s.preset);
  const custom = useLab((s) => s.custom);
  const setCustom = useLab((s) => s.setCustom);
  const mine = PRESETS.filter((p) => p.module === module);
  const lecture = mine.filter((p) => !isSupp(p));
  const supp = mine.filter(isSupp);
  return (
    <div className="scnlist">
      <h3 className="scnlist__h scnlist__h--first">Worked examples</h3>
      <ul aria-label="Worked examples">{lecture.map((p) => <Item key={p.id} p={p} />)}</ul>
      {supp.length > 0 && (
        <>
          <h3 className="scnlist__h">Supplemental</h3>
          <ul aria-label="Supplemental presets">{supp.map((p) => <Item key={p.id} p={p} />)}</ul>
        </>
      )}
      <h3 className="scnlist__h">Your own setup</h3>
      <ul aria-label="Your own setup">
        <li>
          <button className={`scn scn--custom${custom ? " is-on" : ""}`} aria-pressed={custom} onClick={() => setCustom(true)}>
            <span className="scn__id" aria-hidden>+</span>
            <span className="scn__txt">
              <span className="scn__title">Custom setup</span>
              <span className="scn__desc">Change any value, add or remove units. Starts from {preset.id}: {rich(preset.title)}.</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  );
}
