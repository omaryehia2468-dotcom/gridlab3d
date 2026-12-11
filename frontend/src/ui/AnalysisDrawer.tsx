/* Result panels: metrics, response charts, stability and calculations. In v1.0 they were tabs of a drawer over the
   station; in v1.1 the 03 Results page (pages/ResultsPage.tsx) houses them. Their content is unchanged. */
import { useMemo, type ReactNode } from "react";
import { useLab } from "../state/store";
import { useSim, CHUNK, type Samples } from "../sim/store";
import { useLive } from "../sim/live";
import { TimeChart, type ChartSeries } from "../analysis/TimeChart";
import { Steps } from "../analysis/Steps";
import { RouthTable } from "../analysis/RouthTable";
import { RootLocusPlot } from "../analysis/RootLocusPlot";
import { Tex } from "../analysis/Tex";
import { rich } from "./Rich";

const DASH = [undefined, "6 4", "2 3", "10 3 2 3", "1 4", "14 4"];

function sers(s: Samples, keys: { key: string; label: string; dash?: string; weight?: number }[], ghost = false): ChartSeries[] {
  return keys.filter((k) => s.series[k.key]).map((k) => ({ ...k, key: (ghost ? "base:" : "") + k.key, t: s.t, v: s.series[k.key], ghost, label: ghost ? `${k.label} (baseline)` : k.label }));
}

const f = (v: number | null | undefined, d = 3) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(d));

export function Metrics() {
  const a = useSim((s) => s.analysis);
  const sc = useSim((s) => s.scenario);
  if (!a) return null;
  const m = a.metrics;
  const evs = sc.events ?? [];
  const freqDist = evs.some((e) => e.kind === "unit_trip" || ((e.kind === "load_step" || e.kind === "ref_step") && e.dP_mw !== 0)) || sc.units.some((u) => (u.dPref_pu ?? 0) !== 0);
  const avrDist = evs.some((e) => (e.kind === "vref_step" || e.kind === "v_disturbance") && e.dV_pu !== 0);
  return (
    <dl className="metrics">
      {!freqDist && (
        <div className="metrics__grp metrics__grp--note">
          <dt className="metrics__area">Frequency</dt>
          <dd className="metric__sub">No load step or speed-changer step in this experiment, so the frequency stays at {sc.f0_hz} Hz and there is nothing to settle.</dd>
        </div>
      )}
      {avrDist && (
        <div className="metrics__grp metrics__grp--units">
          <dt className="metrics__area">Terminal voltage, steady state (provisional AVR)</dt>
          {sc.units.map((u) => {
            const st = a.avr_stability[u.id];
            const dv = a.steady_state.avr_vt_pu?.[u.id];
            return (
              <div key={u.id} className="contrib">
                <span className="contrib__n">{u.name}</span>
                <span className="contrib__bar" aria-hidden />
                <span className="contrib__v">{u.avr?.enabled === false ? "AVR feedback off" : st !== "stable" ? `none: AVR loop ${st}` : dv == null ? "—" : rich(`V_t = ${(1 + dv).toFixed(4)} pu (ΔV_t ${dv >= 0 ? "+" : ""}${dv.toFixed(4)})`)}</span>
              </div>
            );
          })}
        </div>
      )}
      {freqDist && sc.areas.map((ar) => (
        <div key={ar.id} className="metrics__grp">
          {sc.areas.length > 1 && <dt className="metrics__area">{ar.name}</dt>}
          <div className="metric"><dt>Nadir</dt><dd>{f(m[`${ar.id}.nadir_hz`], 3)} <small>Hz</small></dd><dd className="metric__sub">{a.stability === "stable" ? "at" : "lowest before the stop, at"} {f(m[`${ar.id}.t_nadir_s`], 2)} s</dd></div>
          <div className="metric"><dt>Overshoot</dt><dd>{m[`${ar.id}.overshoot_pct`] == null ? "—" : f(m[`${ar.id}.overshoot_pct`], 1)} <small>%</small></dd><dd className="metric__sub">of the final change</dd></div>
          <div className="metric"><dt>Settling 2 %</dt><dd>{m[`${ar.id}.settling_time_s`] == null ? "undefined" : f(m[`${ar.id}.settling_time_s`], 2)} <small>{m[`${ar.id}.settling_time_s`] == null ? "" : "s"}</small></dd><dd className="metric__sub">{m[`${ar.id}.settling_time_s`] == null ? "does not settle" : "last exit from band"}</dd></div>
          <div className="metric"><dt>Δf<sub>ss</sub></dt><dd>{m[`${ar.id}.df_ss_hz`] == null ? "none" : f(m[`${ar.id}.df_ss_hz`], 4)} <small>{m[`${ar.id}.df_ss_hz`] == null ? "" : "Hz"}</small></dd><dd className="metric__sub">{a.stability === "stable" ? "final value theorem" : `loop is ${a.stability}`}</dd></div>
        </div>
      ))}
      {freqDist && a.steady_state.valid && (
        <div className="metrics__grp metrics__grp--units">
          <dt className="metrics__area">Steady-state contribution</dt>
          {(a.steady_state.units ?? []).map((u) => {
            const name = sc.units.find((x) => x.id === u.unit_id)?.name ?? u.unit_id;
            const max = Math.max(...(a.steady_state.units ?? []).map((x) => Math.abs(x.dP_mw)), 1e-9);
            return (
              <div key={u.unit_id} className="contrib">
                <span className="contrib__n">{name}</span>
                <span className="contrib__bar" aria-hidden><span style={{ width: `${(Math.abs(u.dP_mw) / max) * 100}%` }} /></span>
                <span className="contrib__v">{u.dP_mw >= 0 ? "+" : ""}{u.dP_mw.toFixed(2)} MW{u.over_capability ? " · over capability" : ""}</span>
              </div>
            );
          })}
          {a.steady_state.p12_mw != null && (
            <div className="contrib"><span className="contrib__n">Tie line ΔP₁₂</span><span className="contrib__bar" aria-hidden /><span className="contrib__v">{a.steady_state.p12_mw.toFixed(2)} MW · {a.steady_state.p12_mw < -1e-9 ? "area 2 → area 1" : a.steady_state.p12_mw > 1e-9 ? "area 1 → area 2" : "back to schedule"}</span></div>
          )}
          {(a.steady_state.areas ?? []).map((ar) => ar.load_relief_mw !== 0 && (
            <div key={ar.area_id} className="contrib"><span className="contrib__n">Load relief{sc.areas.length > 1 ? ` · ${sc.areas.find((x) => x.id === ar.area_id)?.name}` : ""}</span><span className="contrib__bar" aria-hidden /><span className="contrib__v">{ar.load_relief_mw.toFixed(3)} MW</span></div>
          ))}
        </div>
      )}
    </dl>
  );
}

export function Response({ empty }: { empty?: ReactNode } = {}) {
  useLive((s) => s.frame);
  const samples = useSim((s) => s.samples);
  const baseline = useSim((s) => s.baseline);
  const sc = useSim((s) => s.scenario);
  const a = useSim((s) => s.analysis);
  const seek = useSim((s) => s.seek);
  const unit = useLab((s) => s.unit);
  const t = useSim.getState().t;
  const end = samples.t.length ? samples.t[samples.t.length - 1] : 0;
  const tMax = Math.max(CHUNK, Math.ceil(Math.max(end, baseline ? baseline.samples.t[baseline.samples.t.length - 1] : 0) / 5) * 5);
  const u = sc.units[Math.min(unit, sc.units.length - 1)];

  const fKeys = sc.areas.map((ar, i) => ({ key: `f_hz.${ar.id}`, label: sc.areas.length > 1 ? `f${i + 1}` : "f", dash: DASH[i] }));
  const pKeys = sc.units.map((x, i) => ({ key: `dPm_mw.${x.id}`, label: `ΔP_m ${x.name.replace("Unit ", "U")}`, dash: DASH[i], weight: x.id === u.id ? 2.2 : 1.3 }));
  const vKeys = [{ key: `Vt_pu.${u.id}`, label: `V_t ${u.name.replace("Unit ", "U")}` }];
  const fSeries = useMemo(() => [...sers(samples, fKeys), ...(baseline ? sers(baseline.samples, fKeys, true) : [])], [samples, baseline, sc]); // eslint-disable-line react-hooks/exhaustive-deps
  const pSeries = useMemo(() => [...sers(samples, pKeys), ...(baseline ? sers(baseline.samples, pKeys.slice(0, 1), true) : [])], [samples, baseline, sc, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const vSeries = useMemo(() => sers(samples, vKeys), [samples, sc, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const two = sc.areas.length > 1;
  const agc = sc.areas.some((x) => x.agc_enabled);
  const conv = sc.tie_lines?.[0]?.convention === "physical_per_rad" ? "physical Pₛ·ωₛ" : "Pₛ/s as drawn";
  const tieKeys = [{ key: "p12_mw", label: "ΔP₁₂" }];
  const aceKeys = sc.areas.filter((x) => x.agc_enabled).map((x, i) => ({ key: `ace_pu.${x.id}`, label: two ? `ACE${sc.areas.indexOf(x) + 1}` : "ACE", dash: DASH[i] }));
  const tieSeries = useMemo(() => [...sers(samples, tieKeys), ...(baseline ? sers(baseline.samples, tieKeys, true) : [])], [samples, baseline, sc]); // eslint-disable-line react-hooks/exhaustive-deps
  const aceSeries = useMemo(() => sers(samples, aceKeys), [samples, sc]); // eslint-disable-line react-hooks/exhaustive-deps
  const p12ss = a?.steady_state.valid ? a.steady_state.p12_mw ?? null : null;
  const fss = a?.steady_state.valid ? a.steady_state.areas![0].f_hz : null;

  return (
    <div className="resp">
      <TimeChart title="Frequency" unit="Hz" series={fSeries} t={t} tMax={tMax} onSeek={seek} reference={fss} refLabel={fss != null ? `f_ss ${fss.toFixed(4)} Hz` : undefined} />
      <TimeChart title="Mechanical power change" unit="MW" series={pSeries} t={t} tMax={tMax} onSeek={seek} />
      {two && <TimeChart title={`Tie-line flow (${conv}; transient unverified)`} unit="MW" series={tieSeries} t={t} tMax={tMax} onSeek={seek} reference={p12ss} refLabel={p12ss != null ? `ΔP₁₂,ss ${p12ss.toFixed(2)} MW` : undefined} />}
      {agc && <TimeChart title="Area control error" unit="pu" series={aceSeries} t={t} tMax={tMax} onSeek={seek} reference={0} refLabel="ACE → 0" />}
      <TimeChart title="Terminal voltage (provisional AVR)" unit="pu" series={vSeries} t={t} tMax={tMax} onSeek={seek} />
      {!samples.t.length && (empty ?? <p className="resp__empty">Press <b>Run</b>: the backend solves the experiment and the station, diagram and charts play its samples.</p>)}
    </div>
  );
}

export function Stability() {
  const a = useSim((s) => s.analysis);
  const err = useSim((s) => s.analysisError);
  if (err) return <p className="resp__empty">Analysis failed: {err}</p>;
  if (!a) return <p className="resp__empty">Solving…</p>;
  const tfs = a.transfer_functions;
  return (
    <div className="stab">
      <div className="stab__col">
        <p className={`badge badge--${a.stability}`}>LFC loop: <b>{a.stability}</b></p>
        {tfs.map((tf) => (
          <div key={tf.name} className="stab__tf">
            <span className="stab__tfl">{rich(tf.label)}</span>
            <Tex block>{tf.latex}</Tex>
            {tf.note && <span className="step__note">{rich(tf.note)}</span>}
          </div>
        ))}
        <RouthTable routh={a.routh} />
        <p className="stab__poles">
          Poles: {a.poles.map((p) => `${p[0].toFixed(4)}${Math.abs(p[1]) > 1e-9 ? ` ${p[1] >= 0 ? "+" : "−"} j${Math.abs(p[1]).toFixed(4)}` : ""}`).join(" · ")}
          {a.eig_condition != null && a.eig_condition > 1e6 && <span className="routh__special">eigenvector condition {a.eig_condition.toExponential(1)}: poles are sensitive to rounding</span>}
        </p>
      </div>
      <div className="stab__col">
        <RootLocusPlot rl={a.root_locus} poles={a.poles} />
        {a.root_locus && (
          <ul className="stab__facts">
            {a.root_locus.centroid != null && <li>Asymptotes at {a.root_locus.asymptote_angles_deg.map((x) => `${x.toFixed(0)}°`).join(", ")} from σ<sub>a</sub> = {a.root_locus.centroid.toFixed(4)}</li>}
            {a.root_locus.breakaway.map((b) => <li key={b.re}>Breakaway at s = {b.re.toFixed(4)} (K = {b.K.toFixed(4)})</li>)}
            {a.root_locus.breakaway_rejected.map((b) => <li key={b}>dK/ds = 0 at s = {b.toFixed(4)} rejected: K would be negative (not on the locus)</li>)}
            {a.root_locus.crossings.map((c) => <li key={c.K}>jω crossing at ω = {c.im.toFixed(4)} rad/s for K = {c.K.toFixed(4)}</li>)}
            <li>Stable for {a.root_locus.stable_intervals.map(([lo, hi]) => `${lo.toFixed(3)} < K < ${hi == null ? "∞" : hi.toFixed(4)}`).join(" and ") || "no K > 0"}; now K = {a.root_locus.K_current.toFixed(4)}</li>
          </ul>
        )}
      </div>
    </div>
  );
}

export function Calc() {
  const a = useSim((s) => s.analysis);
  if (!a) return <p className="resp__empty">Solving…</p>;
  return <Steps steps={a.steps} />;
}

/** The solver's stop note, shown once the playhead reaches it (not when the chunk that contains it arrives). */
export function useStopReason() {
  useLive((s) => s.frame);
  const raw = useSim((s) => s.stopReason);
  const { t, samples } = useSim.getState();
  return raw && samples.t.length && t >= samples.t[samples.t.length - 1] - 0.05 ? raw : null;
}
