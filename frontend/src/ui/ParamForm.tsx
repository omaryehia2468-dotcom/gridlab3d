/* 01 Setup, right column: a figure of the station's components (ui/ComponentMap.tsx); the component picked there
   shows its own variables underneath. For a preset scenario they are read-only (ValueRow). Only in Custom setup
   (lab store `custom`) is each row editable: value with units, a slider, one sentence on what it does, where the
   preset value comes from, a "Changed from preset" chip and a reset. This is the only place values change; 02 Run
   only displays them. Values go through the same setParam() the v1.0 knobs used, so the backend still receives
   exactly the same scenario edits. */
import { useId, useState } from "react";
import { useLab } from "../state/store";
import { useSim, MAX_UNITS } from "../sim/store";
import { betaOf, paramsOf, partParams, setParam, setupEdit, unitArea, useEdited, useParams, type EditWrap } from "../sim/params";
import { KIND_LABEL, PARAMS, PARTS, type ParamKey, type ParamKind, type PartId } from "../data/parts";
import { AgcStatus, AvrStatus, PrimarySwitch, TieStatus, UnitBar } from "./Inspector";
import { Switch } from "./Switch";
import { ComponentMap } from "./ComponentMap";
import { rich } from "./Rich";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step)));
const AREA_KEYS = new Set<ParamKey>(["D_pu", "dPL_MW", "Ki", "B_pu"]);
const NO_SCOPE = new Set<ParamKey>(["X12_pu", "P12_MW", "Ps_pu"]);
const KIND_ORDER: ParamKind[] = ["machine", "network", "setting", "disturbance", "derived"];

/** "Inertia constant" → "inertia constant"; an acronym ("AGC integral gain") keeps its capitals. */
const lower = (t: string) => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));

/** Lecture symbol with its subscript: "ΔP_ref" → ΔP<sub>ref</sub>. */
export function Sym({ s }: { s: string }) {
  const [base, sub] = s.split("_");
  return <span className="sym">{base}{sub && <sub>{sub}</sub>}</span>;
}

/** The value this row had in the loaded preset (null for a unit that was added after loading). */
function presetValue(k: ParamKey, unitIdx: number): number | null {
  const s = useSim.getState();
  const { u } = unitArea(s.scenario, unitIdx);
  const pi = s.preset.units.findIndex((x) => x.id === u.id);
  return pi < 0 ? null : paramsOf(s.preset, pi, 0)[k];
}

export function ParamRow({ k, unitIdx, compact = false, onEdit = setupEdit }: { k: ParamKey; unitIdx: number; compact?: boolean; onEdit?: EditWrap }) {
  const id = useId();
  const spec = PARAMS[k];
  const params = useParams(unitIdx);
  const edited = !!useEdited(unitIdx)[k];
  const sc = useSim((s) => s.scenario);
  const { u, a } = unitArea(sc, unitIdx);
  const [text, setText] = useState<string | null>(null);
  const d = decimals(spec.step);
  const value = params[k];
  const snap = (v: number) => Number(clamp(Math.round(v / spec.step) * spec.step, spec.min, spec.max).toFixed(d));
  const set = (v: number) => onEdit(() => setParam(k, snap(v), unitIdx));
  const pv = edited ? presetValue(k, unitIdx) : null;
  const scope = NO_SCOPE.has(k) ? null : AREA_KEYS.has(k) ? (sc.areas.length > 1 ? a.name : null) : sc.units.length > 1 ? u.name : null;
  return (
    <div className={`prow${edited ? " is-edited" : ""}${compact ? " prow--compact" : ""}`}>
      <div className="prow__head">
        <label className="prow__name" htmlFor={`${id}-r`}>
          <Sym s={spec.symbol} />, {lower(spec.label)}
          {scope && <span className="prow__scope"> · {scope}</span>}
        </label>
        {edited && <span className="chip chip--edit">Changed from preset</span>}
        <span className="prow__val">
          <input
            type="number" inputMode="decimal" min={spec.min} max={spec.max} step={spec.step}
            aria-label={`${spec.label} value`}
            value={text ?? value.toFixed(d)}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              const v = Number(text);
              if (text !== null && text.trim() !== "" && Number.isFinite(v)) set(v);
              setText(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <span className="prow__unit">{spec.unit}</span>
        </span>
      </div>
      <input
        id={`${id}-r`} className="prow__slider" type="range"
        min={spec.min} max={spec.max} step={spec.step} value={clamp(value, spec.min, spec.max)}
        onChange={(e) => set(Number(e.target.value))}
        aria-valuetext={`${value.toFixed(d)} ${spec.unit}`}
      />
      <p className="prow__help">
        {rich(spec.help)}
        {!compact && <span className="prow__src"> Preset value: {rich(spec.source)}.</span>}
        {edited && pv != null && !Number.isNaN(pv) && (
          <button className="linkbtn prow__reset" onClick={() => onEdit(() => setParam(k, pv, unitIdx))}>
            Reset to {pv.toFixed(d)}{spec.unit ? ` ${spec.unit}` : ""}
          </button>
        )}
      </p>
    </div>
  );
}

/** Read-only form of a row (preset scenarios on 01 Setup): symbol, name, value, what it does, where it comes from. */
export function ValueRow({ k, unitIdx, note }: { k: ParamKey; unitIdx: number; note?: string }) {
  const spec = PARAMS[k];
  const params = useParams(unitIdx);
  const sc = useSim((s) => s.scenario);
  const { u, a } = unitArea(sc, unitIdx);
  const scope = NO_SCOPE.has(k) ? null : AREA_KEYS.has(k) ? (sc.areas.length > 1 ? a.name : null) : sc.units.length > 1 ? u.name : null;
  const v = params[k];
  return (
    <div className="prow prow--ro">
      <div className="prow__head">
        <span className="prow__name">
          <Sym s={spec.symbol} />, {lower(spec.label)}
          {scope && <span className="prow__scope"> · {scope}</span>}
        </span>
        <span className="prow__val prow__val--ro">{Number.isNaN(v) ? "…" : v.toFixed(decimals(spec.step))}<span className="prow__unit">{spec.unit}</span></span>
      </div>
      <p className="prow__help">{rich(spec.help)}<span className="prow__src"> Value: {rich(note ?? spec.source)}.</span></p>
    </div>
  );
}

/** A part's rows under "Machine data", "Network data", "Settings", "Disturbance" and "Derived" headings, so it is
    clear which values the machine fixes and which ones the operator chooses. `locked` rows are shown read-only. */
function Rows({ keys, unitIdx, editable, locked = new Map() }: { keys: ParamKey[]; unitIdx: number; editable: boolean; locked?: Map<ParamKey, string> }) {
  const groups = KIND_ORDER.map((kind) => [kind, keys.filter((k) => PARAMS[k].kind === kind)] as const).filter(([, ks]) => ks.length);
  return (
    <>
      {groups.map(([kind, ks]) => (
        <div className="pgroup" key={kind}>
          <h4 className="pgroup__h">{KIND_LABEL[kind].title}</h4>
          {groups.length > 1 || kind !== "setting" ? <p className="pgroup__note">{KIND_LABEL[kind].note}</p> : null}
          <div className="fsec__rows">
            {ks.map((k) => editable && kind !== "derived" && !locked.has(k)
              ? <ParamRow key={k} k={k} unitIdx={unitIdx} />
              : <ValueRow key={k} k={k} unitIdx={unitIdx} note={locked.get(k)} />)}
          </div>
        </div>
      ))}
    </>
  );
}

/** Under-frequency protection of an area (A-41): load-shedding stages and the generator under-frequency trip. */
function Protection({ areaIdx, editable }: { areaIdx: number; editable: boolean }) {
  const sc = useSim((s) => s.scenario);
  const setUfls = useSim((s) => s.setUfls);
  const status = useSim((s) => s.status);
  const a = sc.areas[areaIdx];
  if (!a) return null;
  const stages = a.ufls ?? [];
  const on = stages.length > 0;
  const list = stages.map((x) => `${x.f_hz} Hz → ${x.shed_mw} MW`).join(" · ");
  const trip = a.uf_trip_hz != null ? ` Generator under-frequency trip: ${a.uf_trip_hz} Hz (blackout below it).` : "";
  const note = on ? `Stages: ${list}, each after ${stages[0].delay_s ?? 0.1} s.${trip} Illustrative settings.` : `No load is shed when the frequency falls.${trip}`;
  if (!editable) return <><OnOff label={`Under-frequency load shedding · ${a.name}`} on={on} /><p className="fsec__note">{note}</p></>;
  return (
    <Switch on={on} label={`Under-frequency load shedding · ${a.name}`} note={note}
      onChange={(v) => status !== "loading" && setupEdit(() => setUfls(areaIdx, v))} />
  );
}

/** A controller's on/off state as text (preset view; the switch itself is only in Custom setup). */
function OnOff({ label, on }: { label: string; on: boolean }) {
  return <p className="onoff">{label}: <b className={on ? "onoff__on" : "onoff__off"}>{on ? "on" : "off"}</b></p>;
}

const MAP_PARTS: PartId[] =["speedChanger", "governor", "turbine", "rotor", "load", "droop", "exciter", "agc", "tieLine"];

/** The selected component's own variables and switches. */
function ComponentPanel({ id, editable }: { id: PartId; editable: boolean }) {
  const unit = useLab((s) => s.unit);
  const sc = useSim((s) => s.scenario);
  const status = useSim((s) => s.status);
  const setAllLfc = useSim((s) => s.setAllLfc);
  const setAllAvr = useSim((s) => s.setAllAvr);
  const setAgc = useSim((s) => s.setAgc);
  const setArea = useSim((s) => s.setArea);
  const setTie = useSim((s) => s.setTie);
  const analysis = useSim((s) => s.analysis); // the derived P_s and δ₁₂,₀ arrive with the analysis
  const part = PARTS[id];
  const { u, a, ai } = unitArea(sc, unit);
  const multi = sc.units.length > 1;
  const twoAreas = sc.areas.length > 1;
  const running = status === "playing" || status === "loading";
  const lfc = sc.units.every((x) => x.primary_control ?? true);
  const lfcSome = sc.units.some((x) => x.primary_control ?? true);
  const avr = sc.units.every((x) => x.avr?.enabled ?? true);
  const agc = sc.areas.every((x) => x.agc_enabled);
  const agcSome = sc.areas.some((x) => x.agc_enabled);
  const scope = part.perUnit ? (multi ? u.name : null) : id === "tieLine" ? null : twoAreas ? a.name : null;
  const tie = sc.tie_lines?.[0];
  const lineData = tie?.X12_pu != null;
  // a tie line with a given P_s (the lecture's Example C) shows P_s only; with line data, X₁₂ and the flow set P_s
  const keys = partParams(part.params, sc);
  const bLocked = a.bias_B_pu == null;
  const locked = new Map<ParamKey, string>(bLocked ? [["B_pu", "B = β = D + Σ1/R_iB of this area; turn on the override to set another value"]] : []);
  const analysisError = useSim((s) => s.analysisError);
  const busy = useSim((s) => s.analysisBusy);
  // the solver's operating point, hidden while a new analysis is pending or when it rejected the line data
  const op = !busy && !analysisError && analysis?.tie_line && analysis.scenario_id === sc.id ? analysis.tie_line : null;
  const tieError = id === "tieLine" && analysisError ? (/"msg":"(?:Value error, )?([^"]+)"/.exec(analysisError)?.[1] ?? analysisError) : null;
  return (
    <section className="cpanel" aria-labelledby="cpanel-h" aria-live="polite">
      <header className="fsec__head">
        <span className="no">N°{part.no}</span>
        <h3 id="cpanel-h">{part.name}</h3>
        {scope && <span className="prow__scope">{scope}</span>}
      </header>
      <p className="fsec__note">{rich(part.role)}</p>
      {id === "exciter" && <p className="fsec__note">The AVR is a provisional textbook model: its constants are typical textbook values.</p>}
      {!editable && (
        <>
          {(id === "droop" || id === "governor") && <OnOff label={`Primary control (1/R feedback) · ${u.name}`} on={u.primary_control ?? true} />}
          {id === "exciter" && <OnOff label={`AVR feedback · ${u.name}`} on={u.avr?.enabled ?? true} />}
          {id === "agc" && <OnOff label={`AGC · ${a.name}`} on={!!a.agc_enabled} />}
          <Rows keys={keys} unitIdx={unit} editable={false} locked={locked} />
          {id === "tieLine" && lineData && op?.delta0_deg != null && (
            <p className="fsec__note">Operating angle δ₁₂,₀ = {op.delta0_deg.toFixed(2)}° · steady-state limit {op.p12_max_mw?.toFixed(0)} MW.</p>
          )}
          {id === "tieLine" && sc.tie_lines?.[0] && (
            <p className="fsec__note">
              Convention: {(sc.tie_lines[0].convention ?? "lecture_pu_speed") === "lecture_pu_speed" ? "as drawn, Pₛ/s on pu speed" : "physical, Pₛ·ωₛ/s"}.
              Unverified: it changes the transients only.
            </p>
          )}
          {id === "load" && twoAreas && <p className="fsec__note">Each area has its own load step: pick a unit of the other area above to see that area's step.</p>}
          {id === "load" && <Protection areaIdx={ai} editable={false} />}
        </>
      )}
      {editable && (
        <>
          {id === "agc" && (
            <>
              <AgcStatus unitIdx={unit} />
              {twoAreas && (
                <Switch on={agc} onChange={(v) => !running && sc.areas.forEach((_, i) => setAgc(i, v))} label={`AGC in both areas${!agc && agcSome ? " (mixed)" : ""}`}
                  note="Gains are illustrative values." />
              )}
            </>
          )}
          {id === "tieLine" && tie && (
            <Switch on={lineData} label="Derive Pₛ from the line"
              note={lineData ? "Pₛ = |E₁||E₂|/X₁₂ · cos δ₁₂,₀ with |E₁| = |E₂| = 1 pu. Off returns to a given Pₛ."
                : "Off: Pₛ is given, as in Example C. On: enter the line reactance and scheduled flow; it starts at X₁₂ = 1/Pₛ, the same Pₛ at zero flow."}
              onChange={(on) => setupEdit(() => {
                const ps = Number.isNaN(paramsOf(sc, unit, 0).Ps_pu) ? 2 : paramsOf(sc, unit, 0).Ps_pu;
                setTie(on ? { Ps_pu: null, X12_pu: Number((1 / ps).toFixed(2)), p12_0_mw: 0 } : { Ps_pu: Number(ps.toFixed(2)), X12_pu: null, p12_0_mw: 0 });
              })} />
          )}
          {id === "agc" && (
            <Switch on={!bLocked} label={`Override B · ${a.name}`}
              note="The recommended setting is B = β. Off keeps B equal to β as the droops and damping change."
              onChange={(on) => setupEdit(() => setArea(ai, { bias_B_pu: on ? Number(betaOf(sc, a.id).toFixed(2)) : undefined }))} />
          )}
          <Rows keys={keys} unitIdx={unit} editable locked={locked} />
          {(id === "droop" || id === "governor") && (
            <div className="pform__switches">
              <PrimarySwitch unitIdx={unit} wrap={setupEdit} />
              {multi && <Switch on={lfc} onChange={(v) => setupEdit(() => setAllLfc(v))} label={`Primary control for every unit${!lfc && lfcSome ? " (mixed)" : ""}`} />}
            </div>
          )}
          {id === "exciter" && (
            <div className="pform__switches">
              <AvrStatus unitIdx={unit} wrap={setupEdit} />
              {multi && <Switch on={avr} onChange={(v) => setupEdit(() => setAllAvr(v))} label="AVR for every unit" />}
            </div>
          )}
          {tieError && <p className="fsec__note insp-avr__warn" role="alert">The solver rejected these values: {tieError}.</p>}
          {id === "tieLine" && lineData && op?.delta0_deg != null && (
            <p className="fsec__note">Operating angle δ₁₂,₀ = {op.delta0_deg.toFixed(2)}° · steady-state limit {op.p12_max_mw?.toFixed(0)} MW · Pₛ = {op.Ps_pu.toFixed(4)} pu (solver).</p>
          )}
          {id === "tieLine" && <TieStatus wrap={setupEdit} />}
          {id === "load" && twoAreas && <p className="fsec__note">Each area has its own load step: pick a unit of the other area above to edit that area's step.</p>}
          {id === "load" && <Protection areaIdx={ai} editable />}
        </>
      )}
    </section>
  );
}

/** `run`: the same form in 02 Run's value panel. There every value is editable while the run is not playing (a
    change restarts the run at t = 0, and a preset becomes a custom setup); while it plays the values are locked and
    only the load-change control (RunPage) acts on the running system. */
export function ParamForm({ run = false }: { run?: boolean }) {
  const unit = useLab((s) => s.unit);
  const selected = useLab((s) => s.selected);
  const select = useLab((s) => s.select);
  const custom = useLab((s) => s.custom);
  const status = useSim((s) => s.status);
  const playing = status === "playing" || status === "loading";
  const hasRun = useSim((s) => s.samples.t.length > 0);
  const editable = run ? !playing : custom;
  const sc = useSim((s) => s.scenario);
  const preset = useSim((s) => s.preset);
  const resetToPreset = useSim((s) => s.resetToPreset);
  const u = sc.units[Math.min(unit, sc.units.length - 1)];
  const anyEdited = JSON.stringify(sc) !== JSON.stringify(preset);
  const avail = MAP_PARTS.filter((id) => (id !== "agc" || sc.module === "advanced") && (id !== "tieLine" || (sc.tie_lines?.length ?? 0) > 0));
  // nothing picked yet (or a part without variables, such as the shaft): start with the disturbance
  const current: PartId = selected && avail.includes(selected) ? selected : "load";
  return (
    <div className="pform">
      <div className="pform__top">
        {sc.units.length > 1 ? (
          <div className="pform__unit">
            <span className="pform__k">Values shown for</span>
            <UnitBar manage={false} />
          </div>
        ) : <span className="pform__k">{u.name} · {sc.base_mva} MVA base · {sc.f0_hz} Hz</span>}
        {editable && anyEdited && <button className="btn btn--quiet" onClick={resetToPreset}>Start again from {preset.id}</button>}
      </div>
      {run && playing && <p className="pform__lock" role="status">Values are locked while the run plays. Pause to change them (the run then restarts at t = 0). To disturb the running system, use <b>Load change</b> in the bar below.</p>}
      {run && !playing && hasRun && <p className="pform__lock">Changing a value restarts the run at t = 0{custom ? "" : " and starts a custom setup from this preset"}.</p>}
      <ComponentMap current={current} onPick={(id) => select(id)} />
      <p className="pform__hint">
        {editable ? "Click a component to change its values." : "Click a component to see its values."}
        {editable && <> <span className="pform__mark" aria-hidden /> marks a component you changed.</>}
      </p>
      <ComponentPanel id={current} editable={editable} />
      {editable && (
        <details className="pform__more">
          <summary>Units · {sc.units.length} of {MAX_UNITS} · add, duplicate, remove or change ratings</summary>
          <UnitBar />
        </details>
      )}
    </div>
  );
}
