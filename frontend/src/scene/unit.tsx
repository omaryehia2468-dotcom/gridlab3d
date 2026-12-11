import { createContext, useContext } from "react";
import type { PartId } from "../data/parts";
import { ANCHORS } from "./layout";
import { live, spinRate } from "../sim/live";
import { useSim } from "../sim/store";

/* Multi-unit topology (M3). Each generating unit gets its own bay: a turbine-generator train, valve, steam line,
   speed pickup and AVR cabinet, repeated behind the first one at z = −i·BAY. The LFC cabinet, the common bus
   and the loads are shared; feeders from every generator land on the common bus. Not to scale. */
export const BAY = 5.5;
/* Two-area topology (M5): units are kept grouped by area (store), and area 2's bays start after a gap that
   holds the tie line. SPLIT is the index of the first area-2 unit (Infinity for one area); it is updated from
   the store before React renders, so every user of bayZ (anchors, hulls, camera, floor) sees the same layout. */
export const TIE_GAP = 8;
let SPLIT = Infinity;
const splitOf = (units: { area_id: string }[]) => {
  const k = units.findIndex((u) => u.area_id !== units[0]?.area_id);
  return k < 0 ? Infinity : k;
};
SPLIT = splitOf(useSim.getState().scenario.units);
useSim.subscribe((s) => { SPLIT = splitOf(s.scenario.units); });
export const areaSplit = () => SPLIT;
export const bayZ = (i: number) => -i * BAY - (i >= SPLIT ? TIE_GAP : 0);
/** Depth (m) taken by n bays beyond the first, including the tie-line gap. */
export const spanZ = (n: number) => -bayZ(Math.max(0, n - 1));
/** Centre of the tie-line gap, between the last area-1 bay and the first area-2 bay. */
export const tieZ = () => (Number.isFinite(SPLIT) ? (bayZ(SPLIT - 1) + bayZ(SPLIT)) / 2 : 0);

export interface UnitCtx {
  index: number;
  unitId: string;
  areaId: string;
}
export const UnitContext = createContext<UnitCtx | null>(null);
export const useUnitCtx = () => useContext(UnitContext);

/** Parts that exist once per generating unit (the others are shared by the plant). */
export const PER_UNIT: PartId[] = ["turbine", "rotor", "coupling", "exciter", "terminals", "governor", "droop"];

/** Parts that exist once per control area (LFC/AGC cabinet, bus, loads); their anchor follows the area's first bay. */
export const PER_AREA: PartId[] = ["speedChanger", "agc", "bus", "load"];

export function anchorFor(id: PartId, unit: number) {
  const a = ANCHORS[id];
  if (id === "tieLine") {
    const z = tieZ();
    return { ...a, c: [a.c[0], z] as [number, number], focus: [a.focus[0], a.focus[1], z] as [number, number, number] };
  }
  if (PER_AREA.includes(id)) {
    const first = unit >= SPLIT ? SPLIT : 0;
    if (first === 0) return a;
    const dz = bayZ(first);
    return { ...a, c: [a.c[0], a.c[1] + dz] as [number, number], focus: [a.focus[0], a.focus[1], a.focus[2] + dz] as [number, number, number] };
  }
  if (!PER_UNIT.includes(id) || unit === 0) return a;
  const dz = bayZ(unit);
  return { ...a, c: [a.c[0], a.c[1] + dz] as [number, number], focus: [a.focus[0], a.focus[1], a.focus[2] + dz] as [number, number, number] };
}

/** Display rotation rate of a unit's rotor (rad/s), from its area's simulated speed deviation. */
export function unitSpin(ctx: UnitCtx | null) {
  const w = ctx ? live.w[ctx.areaId] ?? 0 : 0;
  if (live.blackout) return spinRate(w) * Math.exp(-(performance.now() - live.blackoutWall) / 2500); // wall-clock coast-down
  if (ctx && live.online[ctx.unitId] === false) {
    // disconnected (A-41): display-only coast-down, the solver no longer models this machine's speed
    const t0 = live.tripT[ctx.unitId] ?? live.t;
    return spinRate(w) * Math.exp(-Math.max(0, live.t - t0) / 2.5);
  }
  return spinRate(w);
}
