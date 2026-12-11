/* Part panels shared by the Setup form (ui/ParamForm.tsx) and the Run-step part popover (ui/PartPopover.tsx).
   v1.0 showed all of this in one always-open Inspector; v1.1 splits it: every variable lives in the Setup form, and a
   3D or diagram selection opens a small popover with that part's explanation and its own one or two controls. */
import { rich } from "./Rich";
import { useLab } from "../state/store";
import { useSim, valueAt, MAX_UNITS } from "../sim/store";
import { useLive } from "../sim/live";
import { betaOf, liveEdit, tiePs, unitArea, type EditWrap } from "../sim/params";
import { AREA_SIGNALS } from "../data/parts";
import { Switch } from "./Switch";

const SIG_LABEL: Record<string, string> = { dPv_pu: "ΔP_V", dPm_mw: "ΔP_m", df_hz: "Δf", dPL_mw: "ΔP_L", dVt_pu: "ΔV_t", dPref_pu: "ΔP_ref", ace_pu: "ACE", p12_mw: "ΔP₁₂" };
const SIG_UNIT: Record<string, string> = { dPv_pu: "pu", dPm_mw: "MW", df_hz: "Hz", dPL_mw: "MW", dVt_pu: "pu", dPref_pu: "pu", ace_pu: "pu", p12_mw: "MW" };

/** The part's own backend signal at the playhead. */
export function LiveSignal({ name, unitId, areaId }: { name: string; unitId: string; areaId: string }) {
  useLive((s) => s.frame);
  const s = useSim.getState();
  const key = name === "p12_mw" ? name : `${name}.${AREA_SIGNALS.has(name) ? areaId : unitId}`;
  const v = s.samples.t.length ? valueAt(s.samples, key, s.t) : undefined;
  return (
    <p className="insp-live">
      <span className="insp-live__k">{rich(SIG_LABEL[name] ?? name)}</span>
      <span className="insp-live__v">{v === undefined ? "—" : v.toFixed(Math.abs(v) >= 10 ? 2 : 4)}</span>
      <span className="insp-live__u">{SIG_UNIT[name]}</span>
      <span className="insp-live__t">{v === undefined ? "press Run to see it" : `at t = ${s.t.toFixed(2)} s`}</span>
    </p>
  );
}

/** Unit chips (which unit the per-unit controls edit), plus rating, duplicate and remove when `manage` is set. */
export function UnitBar({ manage = true }: { manage?: boolean }) {
  const sc = useSim((s) => s.scenario);
  const status = useSim((s) => s.status);
  const unit = useLab((s) => s.unit);
  const selectUnit = useLab((s) => s.selectUnit);
  const addUnit = useSim((s) => s.addUnit);
  const removeUnit = useSim((s) => s.removeUnit);
  const setUnit = useSim((s) => s.setUnit);
  const live = status === "playing" || status === "loading";
  const u = sc.units[Math.min(unit, sc.units.length - 1)];
  const sameArea = sc.units.filter((x) => x.area_id === u.area_id).length;
  return (
    <div className="units">
      <div className="units__row" role="tablist" aria-label="Generating units">
        {sc.units.map((x, i) => (
          <button key={x.id} role="tab" aria-selected={i === unit} className={`chip${i === unit ? " chip--on" : ""}`} onClick={() => selectUnit(i)}>
            {x.name}{sc.areas.length > 1 && <span className="units__area"> · {sc.areas.find((a) => a.id === x.area_id)?.name}</span>}
          </button>
        ))}
      </div>
      {manage && (
        <>
          <div className="units__row">
            <label className="units__rating">
              Rating
              <input
                type="number" min={10} max={1000} step={10} value={u.rating_mva} disabled={live}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 10 && v <= 1000) setUnit(unit, { rating_mva: v, p_max_mw: (v * u.p_max_mw) / u.rating_mva }, true); // keeps the machine's MW/MVA ratio: no power factor is assumed
                }}
              />
              MVA
            </label>
            <button className="btn btn--quiet" disabled={live || sc.units.length >= MAX_UNITS} onClick={() => { addUnit(unit); selectUnit(sc.units.length); }}>
              Duplicate {u.name}
            </button>
            <button className="btn btn--quiet" disabled={live || sameArea <= 1} onClick={() => { removeUnit(unit); selectUnit(Math.max(0, unit - 1)); }}>
              Remove
            </button>
          </div>
          <p className="units__note">
            {live ? "Pause the run to add, duplicate or remove units or change ratings (these restart the run at t = 0)." :
              `${sc.units.length} of ${MAX_UNITS} units · ${sc.base_mva} MVA common base · adding or removing a unit restarts the run at t = 0`}
          </p>
        </>
      )}
    </div>
  );
}

/** Primary control (droop feedback) switch of one unit. */
export function PrimarySwitch({ unitIdx, wrap = liveEdit }: { unitIdx: number; wrap?: EditWrap }) {
  const sc = useSim((s) => s.scenario);
  const setUnit = useSim((s) => s.setUnit);
  const { u } = unitArea(sc, unitIdx);
  return (
    <Switch on={u.primary_control ?? true} onChange={(on) => wrap(() => setUnit(sc.units.indexOf(u), { primary_control: on }))}
      label={`Primary control (1/R feedback) · ${u.name}`} note="Off removes the feedback term; it does not set R = 0." />
  );
}

/** AVR feedback switch and the backend's verdict on this unit's AVR loop (poles of its own 4×4 block). */
export function AvrStatus({ unitIdx, wrap = liveEdit }: { unitIdx: number; wrap?: EditWrap }) {
  const sc = useSim((s) => s.scenario);
  const a = useSim((s) => s.analysis);
  const setUnit = useSim((s) => s.setUnit);
  const { u } = unitArea(sc, unitIdx);
  const st = a?.avr_stability?.[u.id];
  const poles = a?.avr_poles?.[u.id] ?? [];
  const on = u.avr?.enabled ?? true;
  return (
    <div className="insp-avr">
      <Switch on={on} onChange={(v) => wrap(() => setUnit(sc.units.indexOf(u), { avr: { ...(u.avr ?? { enabled: true, Ka: 10, Ta: 0.1, Ke: 1, Te: 0.4, Kg: 1, Tv: 1, Ks: 1, Ts: 0.01 }), enabled: v } }))}
        label={`AVR feedback · ${u.name}`} note="Off opens the voltage loop (sensor path removed)." />
      <p className="insp-avr__st">
        AVR loop <span className={`badge badge--${st ?? "pending"}`}>{st ?? "…"}</span>
        {poles.length > 0 && <span className="insp-avr__poles">poles {poles.map((p) => `${p[0].toFixed(2)}${Math.abs(p[1]) > 1e-6 ? `${p[1] >= 0 ? "+" : "−"}j${Math.abs(p[1]).toFixed(2)}` : ""}`).join(" · ")}</span>}
      </p>
    </div>
  );
}

/** AGC switch and bias for the area of the selected unit (M5). Switching AGC restarts the run (paused only). */
export function AgcStatus({ unitIdx }: { unitIdx: number }) {
  const sc = useSim((s) => s.scenario);
  const status = useSim((s) => s.status);
  const setAgc = useSim((s) => s.setAgc);
  const a = useSim((s) => s.analysis);
  const { a: area, ai } = unitArea(sc, unitIdx);
  const running = status === "playing" || status === "loading";
  const beta = betaOf(sc, area.id);
  const ss = a?.steady_state.areas?.find((x) => x.area_id === area.id);
  return (
    <div className="insp-avr">
      <Switch on={!!area.agc_enabled} onChange={(on) => !running && setAgc(ai, on)}
        label={`AGC · ${area.name}`} note={running ? "Pause first: AGC adds an integral state, so the run restarts at t = 0." : "Off leaves primary (droop) control only."} />
      <p className="insp-avr__row">
        {sc.areas.length > 1
          ? <>ACE = ΔP₁₂{ai === 0 ? "" : "₁ (as ΔP₂₁ = −ΔP₁₂)"} + B·ΔΩ · B = {(area.bias_B_pu ?? beta).toFixed(2)} pu {area.bias_B_pu == null && <i>(= β)</i>}</>
          : <>Single area: ACE = ΔΩ</>}
      </p>
      {area.agc_enabled && ss && (
        <p className="insp-avr__row">Steady state: Δf = {ss.df_hz.toFixed(4)} Hz{ss.ace_pu != null ? `, ACE = ${ss.ace_pu.toFixed(4)} pu` : ""}{a?.stability !== "stable" ? ` (loop ${a?.stability})` : ""}</p>
      )}
      {area.agc_enabled && a && a.stability !== "stable" && <p className="insp-avr__row insp-avr__warn">The loop is {a.stability} with K_I = {area.Ki}: lower the gain.</p>}
    </div>
  );
}

/** Tie-line convention (AMB-12, docs/proposals/AMB-12_tie_line_convention.md) and steady-state flow. */
export function TieStatus({ wrap = liveEdit }: { wrap?: EditWrap }) {
  const sc = useSim((s) => s.scenario);
  const setTie0 = useSim((s) => s.setTie);
  const setTie = (p: Parameters<typeof setTie0>[0]) => wrap(() => setTie0(p));
  const a = useSim((s) => s.analysis);
  const t = sc.tie_lines?.[0];
  if (!t) return null;
  const conv = t.convention ?? "lecture_pu_speed";
  const w0 = 2 * Math.PI * sc.f0_hz;
  useSim((s) => s.analysis); // a derived P_s arrives with the analysis
  const ps = tiePs(sc);
  const psT = Number.isNaN(ps) ? "Pₛ" : ps.toFixed(2);
  return (
    <div className="insp-avr">
      <div className="seg seg--wide" role="group" aria-label="Tie-line convention">
        <button className={conv === "lecture_pu_speed" ? "is-on" : ""} aria-pressed={conv === "lecture_pu_speed"} onClick={() => setTie({ convention: "lecture_pu_speed" })}>As drawn: Pₛ/s on pu speed</button>
        <button className={conv === "physical_per_rad" ? "is-on" : ""} aria-pressed={conv === "physical_per_rad"} onClick={() => setTie({ convention: "physical_per_rad" })}>Physical: Pₛ·ωₛ/s</button>
      </div>
      <p className="insp-avr__row">
        dΔP₁₂/dt = {conv === "lecture_pu_speed" ? psT : Number.isNaN(ps) ? `Pₛ × ${w0.toFixed(1)}` : `${psT} × ${w0.toFixed(1)} = ${(ps * w0).toFixed(1)}`} · (Δω₁ − Δω₂)
      </p>
      <p className="insp-avr__row insp-avr__warn">Convention unverified: it changes the transients only. The steady-state flow does not depend on Pₛ.</p>
      {a?.steady_state.valid && a.steady_state.p12_mw != null && (
        <p className="insp-avr__row">Steady-state ΔP₁₂ = {a.steady_state.p12_mw.toFixed(2)} MW ({a.steady_state.p12_mw < 0 ? "area 2 exports to area 1" : a.steady_state.p12_mw > 0 ? "area 1 exports to area 2" : "no change"})</p>
      )}
    </div>
  );
}
