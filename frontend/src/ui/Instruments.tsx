import { useLab } from "../state/store";
import { useSim, valueAt } from "../sim/store";
import { useLive } from "../sim/live";

/** Live top-bar readouts at the playhead. All values are backend samples (interpolated for display). */
export function Instruments() {
  useLive((s) => s.frame);
  const s = useSim.getState();
  const sc = useSim((x) => x.scenario);
  const analysis = useSim((x) => x.analysis);
  const unit = useLab((x) => x.unit);
  const has = s.samples.t.length > 0;
  const v = (k: string) => (has ? valueAt(s.samples, k, s.t) : undefined);
  const u = sc.units[Math.min(unit, sc.units.length - 1)];
  const gen0 = sc.units.reduce((a, x) => a + x.p0_mw, 0);
  const dem0 = sc.areas.reduce((a, x) => a + x.load0_mw, 0);
  const over = has && sc.units.some((x) => (v(`P_mw.${x.id}`) ?? 0) > x.p_max_mw + 1e-6);
  const stab = analysis?.stability ?? "…";
  const blackout = useSim((x) => x.blackoutT != null && x.t >= x.blackoutT - 1e-9);
  return (
    <dl className="instr" aria-label="Live instruments">
      {sc.areas.map((a, i) => {
        const f = v(`f_hz.${a.id}`) ?? sc.f0_hz;
        return (
          <div key={a.id} className="instr__i">
            <dt>{sc.areas.length > 1 ? `f${i + 1}` : "Frequency"}</dt>
            <dd><b>{f.toFixed(3)}</b> Hz</dd>
          </div>
        );
      })}
      <div className="instr__i" title="Provisional independent AVR model of the selected unit; not a solved bus voltage">
        <dt>V<sub>t</sub> {sc.units.length > 1 ? u.name.replace("Unit ", "U") : ""}</dt>
        <dd><b>{(v(`Vt_pu.${u.id}`) ?? 1).toFixed(4)}</b> pu<span className="instr__scope">AVR model</span></dd>
      </div>
      <div className="instr__i">
        <dt>Generation</dt>
        <dd><b>{blackout ? "0.0" : (v("gen_total_mw") ?? gen0).toFixed(1)}</b> MW</dd>
      </div>
      <div className="instr__i">
        <dt>Demand</dt>
        <dd><b>{blackout ? "0.0" : (v("demand_mw") ?? dem0).toFixed(1)}</b> MW</dd>
      </div>
      <div className="instr__i">
        <dt>Loop</dt>
        <dd>{!blackout && <span className={`badge badge--${analysis ? stab : "pending"}`}>{stab}</span>}{blackout && <span className="badge badge--unstable" title="The generator under-frequency protection disconnected the units">blackout</span>}{over && !blackout && <span className="badge badge--warn" title="A unit exceeds its MW capability; the linear model does not saturate">over capability</span>}</dd>
      </div>
    </dl>
  );
}
