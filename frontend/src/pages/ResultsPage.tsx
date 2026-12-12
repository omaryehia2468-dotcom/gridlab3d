import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { Calc, Metrics, Stability, useStopReason } from "../ui/AnalysisDrawer";
import { rich } from "../ui/Rich";

/* 03 Analysis: the numbers behind a run. The response graphs and the baseline comparison live under the station on
   02 Run, so this page keeps the results in numbers, the stability tools and the calculations. */
type Tab = "summary" | "stability" | "calc";
const TABS: [Tab, string][] = [["summary", "Results"], ["stability", "Stability"], ["calc", "Calculations"]];
const NO_WARNINGS: string[] = [];
const f = (v: number | null | undefined, d: number) => (v == null || !Number.isFinite(v) ? null : v.toFixed(d));

/** The headline numbers as sentences. Every value is read from the backend's analysis (metrics, steady state).
    Also shown, shortened, on 02 Run when a run finishes. */
export function useSummaryLines(): string[] | null {
  const a = useSim((s) => s.analysis);
  const sc = useSim((s) => s.scenario);
  if (!a) return null;
  const m = a.metrics;
  const evs = sc.events ?? [];
  const trips = evs.flatMap((e) => (e.kind === "unit_trip" ? [e] : []));
  const freqDist = trips.length > 0 || evs.some((e) => (e.kind === "load_step" || e.kind === "ref_step") && e.dP_mw !== 0) || sc.units.some((u) => (u.dPref_pu ?? 0) !== 0);
  const stable = a.stability === "stable";
  const lines: string[] = [];
  // protection (A-41): what tripped, what the relays shed, and whether the area blacked out (all from the solver's run)
  for (const e of trips) {
    const u = sc.units.find((x) => x.id === e.unit_id);
    if (u) lines.push(`${u.name} trips at t = ${e.t_s.toFixed(2)} s: its ${u.p0_mw.toFixed(0)} MW and its inertia are lost at once.`);
  }
  const sheds = (a.response?.triggered_events ?? []).flatMap((e) => (e.kind === "load_shed" ? [e] : []));
  if (sheds.length) {
    const mw = sheds.reduce((x, e) => x + e.dP_mw, 0);
    lines.push(`Under-frequency relays shed ${mw.toFixed(0)} MW in ${sheds.length} stage${sheds.length > 1 ? "s" : ""}, the first at t = ${sheds[0].t_s.toFixed(2)} s, so the remaining units can hold the frequency.`);
  }
  const bt = a.response?.blackout_t_s;
  if (bt != null) {
    lines.push(`Blackout at t = ${bt.toFixed(2)} s: the frequency fell below the generator under-frequency trip and the protection disconnected the units. ${sc.areas.some((x) => (x.ufls ?? []).length) ? "The load shedding was not enough to stop the fall." : "Load shedding is off: turn it on under Loads A · B · C to let relays drop load before this point."}`);
  }
  if (!stable) lines.push(`The frequency control loop is ${a.stability}, so the frequency does not settle and there is no steady state. Change the variables and run again.`);
  if (freqDist) {
    for (const ar of sc.areas) {
      const who = sc.areas.length > 1 ? `In ${ar.name}, the` : "The";
      const nadir = f(m[`${ar.id}.nadir_hz`], 3);
      const tn = f(m[`${ar.id}.t_nadir_s`], 2);
      const dss = m[`${ar.id}.df_ss_hz`];
      const ts = f(m[`${ar.id}.settling_time_s`], 2);
      const fss = a.steady_state.valid ? a.steady_state.areas?.find((x) => x.area_id === ar.id)?.f_hz : undefined;
      if (stable && nadir && dss != null && fss != null) {
        lines.push(`${who} frequency dips to ${nadir} Hz at t = ${tn} s and settles at ${fss.toFixed(3)} Hz, ${Math.abs(dss).toFixed(3)} Hz ${dss < 0 ? "below" : "above"} ${sc.f0_hz} Hz${ts ? `, within ${ts} s (2 % band)` : ""}.`);
      } else if (nadir) {
        lines.push(`${who} lowest frequency before the run stopped was ${nadir} Hz at t = ${tn} s.`);
      }
    }
    if (stable && a.steady_state.valid) {
      const us = a.steady_state.units ?? [];
      if (us.length) {
        const share = us.map((u) => `${sc.units.find((x) => x.id === u.unit_id)?.name ?? u.unit_id} ${u.dP_mw >= 0 ? "+" : ""}${u.dP_mw.toFixed(2)} MW`).join(", ");
        lines.push(`${us.length > 1 ? "The units share the change" : "The unit picks up"}: ${share}.`);
      }
      const p12 = a.steady_state.p12_mw;
      if (p12 != null) lines.push(`The tie-line flow changes by ΔP₁₂ = ${p12.toFixed(2)} MW${Math.abs(p12) > 1e-9 ? ` (${p12 < 0 ? "area 2 sends power to area 1" : "area 1 sends power to area 2"})` : ", back to schedule"}.`);
    }
  } else if (stable) {
    lines.push(`This experiment has no load or set-point step, so the frequency stays at ${sc.f0_hz} Hz.`);
  }
  return lines;
}

function PlainSummary() {
  const a = useSim((s) => s.analysis);
  const lines = useSummaryLines();
  if (!a || !lines) return <p className="resp__empty">Solving…</p>;
  return (
    <div className="summary">
      <p className={`badge badge--${a.stability}`}>LFC loop: <b>{a.stability}</b></p>
      <ul className="summary__lines">{lines.map((l) => <li key={l}>{rich(l)}</li>)}</ul>
    </div>
  );
}

/** "Explain this run": the solver's results in plain words. The server words them with Gemini when it has a key and
    accepts the text only if every number in it is one of the solver's; otherwise a fixed template writes it (A-42). */
function Explain() {
  const scenario = useSim((s) => s.scenario);
  type Res = Awaited<ReturnType<typeof api.explain>>;
  // res: what is shown; waiting: Gemini is still rewording (the template is shown meanwhile)
  const [st, setSt] = useState<{ busy: boolean; res?: Res; err?: string; plain?: boolean; waiting?: boolean }>({ busy: false });
  const run = useRef(0);
  useEffect(() => { run.current++; setSt({ busy: false }); }, [scenario]);
  const ask = async () => {
    const id = ++run.current;
    setSt({ busy: true });
    try {
      // the template answers at once; Gemini (free tier, often 20 s) replaces it only once its numbers are checked
      const [plain, health] = await Promise.all([api.explain(scenario, false), api.health().catch(() => null)]);
      if (id !== run.current) return;
      const ai = !!health?.explainer && health.explainer !== "template";
      setSt({ busy: false, res: plain, waiting: ai });
      if (!ai) return;
      const r = await api.explain(scenario, true).catch(() => null);
      if (id !== run.current) return;
      setSt((s) => ({ ...s, waiting: false, res: r && r.source === "gemini" ? r : { ...plain, note: r?.note ?? "Template text: Gemini could not be reached." } }));
    } catch (e) {
      if (id === run.current) setSt({ busy: false, err: e instanceof Error ? e.message : String(e) });
    }
  };
  const r = st.res;
  const text = r && (st.plain ? r.template : r.text);
  return (
    <section className="explain" aria-labelledby="explain-h">
      <div className="explain__head">
        <h3 id="explain-h">In plain words</h3>
        <button className="btn btn--quiet" onClick={ask} disabled={st.busy || st.waiting} aria-busy={st.busy || st.waiting}>
          {st.busy ? "Writing…" : r ? "Explain again" : "Explain this run"}
        </button>
      </div>
      {!r && !st.err && !st.busy && <p className="explain__hint">A short explanation of what happened and why. Every number in it comes from the solver.</p>}
      {st.err && <p className="explain__note" role="alert">Could not get an explanation: {st.err}</p>}
      {text && (
        <>
          <div className="explain__text" aria-live="polite">{text.split(/\n\n+/).map((p) => <p key={p}>{rich(p)}</p>)}</div>
          <p className="explain__note">
            {st.waiting ? <span className="explain__wait">Written by the template (no AI) for now; Google Gemini is rewording it, which can take about 20 s…</span>
              : st.plain ? "Written from the solver's results by a fixed template (no AI)." : r!.note}
            {!st.waiting && r!.source === "gemini" && (
              <> <button className="linkbtn" onClick={() => setSt({ ...st, plain: !st.plain })}>{st.plain ? "Show the AI wording" : "Show the version without AI"}</button></>
            )}
          </p>
        </>
      )}
    </section>
  );
}

/** Keep a run as a dashed baseline on the graphs of 02 Run, then change values and run again to compare. */
export function BaselineBar() {
  const baseline = useSim((s) => s.baseline);
  const has = useSim((s) => s.samples.t.length > 0);
  const save = useSim((s) => s.saveBaseline);
  const clear = useSim((s) => s.clearBaseline);
  return (
    <div className="cmp">
      {baseline ? (
        <>
          <p className="cmp__txt"><b>{baseline.label}</b> ({baseline.scenario.title}) is drawn dashed under the current run.</p>
          <button className="btn btn--quiet" onClick={clear}>Clear baseline</button>
        </>
      ) : (
        <>
          <p className="cmp__txt">To compare two runs, keep this one as a dashed baseline, then change values and run again.</p>
          <button className="btn btn--quiet" onClick={save} disabled={!has} title={has ? "" : "Run the experiment first"}>Keep as baseline</button>
        </>
      )}
    </div>
  );
}

/** 03 Analysis: what the solver found for the current experiment. */
export function ResultsPage() {
  const go = useLab((s) => s.go);
  const preset = useSim((s) => s.preset);
  const has = useSim((s) => s.samples.t.length > 0);
  const warnings = useSim((s) => s.analysis?.warnings ?? NO_WARNINGS);
  const stopReason = useStopReason();
  const [tab, setTab] = useState<Tab>("summary");
  const runAgain = () => {
    const s = useSim.getState();
    go("run");
    if (s.samples.t.length) s.replay();
    else s.play();
  };
  return (
    <div className="page page--results">
      <header className="page__head page__head--bar">
        <span className="no">N°03</span>
        <h2>Analysis</h2>
        <span className="page__sub">Preset {preset.id}: {rich(preset.title)}{has ? "" : " · not run yet"}</span>
        <div className="page__actions">
          <button className="btn btn--quiet" onClick={() => { useLab.getState().setCustom(true); go("setup"); }}><span aria-hidden>←</span> Change variables</button>
          <button className="btn" onClick={runAgain}>Run again</button>
        </div>
      </header>
      {stopReason && <p className="runfoot__stop" role="alert">{rich(stopReason)}</p>}
      <div className="tabs" role="tablist" aria-label="Analysis views">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? " is-on" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="page__body" role="tabpanel">
        {tab === "summary" && (
          <>
            <PlainSummary />
            <Explain />
            <Metrics />
          </>
        )}
        {tab === "stability" && <Stability />}
        {tab === "calc" && <Calc />}
        {warnings.length > 0 && <ul className="drawer__warn">{warnings.map((w) => <li key={w}>{rich(w)}</li>)}</ul>}
      </div>
    </div>
  );
}
