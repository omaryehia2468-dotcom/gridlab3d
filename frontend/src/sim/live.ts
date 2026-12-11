/* Per-frame view of the playhead for the 3D scene (read in useFrame, no React re-render), plus a 15 Hz store for
   instruments and charts. Values are backend samples interpolated for display only. */
import { create } from "zustand";
import { useSim, valueAt } from "./store";

export const live = {
  t: 0,
  running: false,
  w: {} as Record<string, number>,     // area → Δω (pu)
  pv: {} as Record<string, number>,    // unit → ΔP_v (pu)
  pm: {} as Record<string, number>,    // unit → ΔP_m (MW)
  dvt: {} as Record<string, number>,   // unit → ΔV_t (pu)
  pl: {} as Record<string, number>,    // area → ΔP_L (MW)
  p12: 0,
  // 02 Run readings: solver outputs, not display mappings
  rpm: {} as Record<string, number>,   // area → shaft speed (rpm, two-pole)
  dem: {} as Record<string, number>,   // area → demand incl. load relief (MW)
  P: {} as Record<string, number>,     // unit → electrical/mechanical output P_m (MW)
  p12tot: 0,                           // tie flow, scheduled + deviation (MW, + = area 1 → 2)
  d12: 0,                              // tie angle δ12 (deg); the change from schedule when P_s is given
  // protection (A-41): breaker state per unit, load blocks shed per area, blackout
  online: {} as Record<string, boolean>,
  tripT: {} as Record<string, number>, // unit → trip time (s), for the coast-down of the display rotor
  shedBlocks: {} as Record<string, number>,
  shedMw: {} as Record<string, number>,
  blackout: false,
  blackoutWall: 0,                     // performance.now() when the blackout was first shown (display coast-down)
};

export function refreshLive() {
  const s = useSim.getState();
  const has = s.samples.t.length > 0;
  live.t = s.t;
  live.running = s.status === "playing";
  for (const a of s.scenario.areas) {
    live.w[a.id] = has ? valueAt(s.samples, `w_pu.${a.id}`, s.t) ?? 0 : 0;
    live.pl[a.id] = has ? valueAt(s.samples, `dPL_mw.${a.id}`, s.t) ?? 0 : 0;
    live.rpm[a.id] = has ? valueAt(s.samples, `speed_rpm.${a.id}`, s.t) ?? 60 * s.scenario.f0_hz : 60 * s.scenario.f0_hz;
    live.dem[a.id] = has ? valueAt(s.samples, `demand_mw.${a.id}`, s.t) ?? a.load0_mw : a.load0_mw;
  }
  for (const u of s.scenario.units) {
    live.pv[u.id] = has ? valueAt(s.samples, `dPv_pu.${u.id}`, s.t) ?? 0 : 0;
    live.pm[u.id] = has ? valueAt(s.samples, `dPm_mw.${u.id}`, s.t) ?? 0 : 0;
    live.dvt[u.id] = has ? valueAt(s.samples, `dVt_pu.${u.id}`, s.t) ?? 0 : 0;
    live.P[u.id] = has ? valueAt(s.samples, `P_mw.${u.id}`, s.t) ?? u.p0_mw : u.p0_mw;
  }
  const evs = s.scenario.events ?? [];
  const bo = s.blackoutT != null && s.t >= s.blackoutT - 1e-9;
  if (bo && !live.blackout) live.blackoutWall = performance.now();
  live.blackout = bo;
  for (const u of s.scenario.units) {
    const trip = evs.find((e) => e.kind === "unit_trip" && e.unit_id === u.id);
    live.online[u.id] = !live.blackout && !(has && trip && s.t >= trip.t_s - 1e-9);
    if (trip) live.tripT[u.id] = trip.t_s; else delete live.tripT[u.id];
  }
  for (const a of s.scenario.areas) {
    const shed = has ? evs.filter((e) => e.kind === "load_shed" && e.area_id === a.id && s.t >= e.t_s - 1e-9) : [];
    live.shedBlocks[a.id] = shed.length;
    live.shedMw[a.id] = shed.reduce((m, e) => m + ("dP_mw" in e ? e.dP_mw : 0), 0);
  }
  live.p12 = has ? valueAt(s.samples, "p12_mw", s.t) ?? 0 : 0;
  const t0 = s.scenario.tie_lines?.[0];
  live.p12tot = has ? valueAt(s.samples, "p12_total_mw", s.t) ?? 0 : t0?.p12_0_mw ?? 0;
  live.d12 = has ? valueAt(s.samples, "d12_deg", s.t) ?? 0 : 0;
}

/** Throttled playhead for React UI (instruments, charts, diagram values). */
export const useLive = create<{ t: number; frame: number }>(() => ({ t: 0, frame: 0 }));

/* Display-only rotor speed: 0.85 rad/s × e^(30·Δω). A 60 Hz two-pole rotor turns at 3600 rpm and cannot be shown
   literally; the exponential keeps the direction physical and exaggerates small deviations. The frequency
   readout, not the animation, is the measurement. */
export const DISPLAY_SPIN = 0.85;
export const SPIN_GAIN = 30;
export const spinRate = (w: number) => DISPLAY_SPIN * Math.exp(SPIN_GAIN * w);
