/* Station layout constants (metres-ish, not to scale). Order follows the class physical diagram: steam → valve → turbine → coupling → generator
   (field, terminals a b c) → V_t bus → loads; sensors feed the AVR and LFC. */
export const AXIS_Y = 1.6;
export const TURBINE = { x0: -4.45, x1: 0.35, rFront: 1.28, rBack: 0.86 };
export const COUPLING = { x0: 0.55, x1: 1.05 };
export const GEN = { x0: 1.3, x1: 5.0, r: 1.18 };
export const EXCITER = { x0: 5.45, x1: 6.35, r: 0.5 };
export const VALVE = { x: -6.4, z: 1.7 };
export const BUS = { x: 8.6, z: -2.6 };
export const LOADS = { x: 11.2, z: [-4.2, -2.6, -1.0] as const };
export const LFC_CAB = { x: -7.6, z: -2.4 };
export const AVR_CAB = { x: 7.4, z: 2.2 };
export const FREQ_SENSOR = { x: 6.75, z: 0.9 };

import type { PartId } from "../data/parts";

/** Anchor for each selectable part: ellipse centre on the floor, its radii, and label height. */
export const ANCHORS: Record<PartId, { c: [number, number]; r: [number, number]; h: number; focus: [number, number, number]; dist: number }> = {
  speedChanger: { c: [LFC_CAB.x, LFC_CAB.z], r: [1.1, 0.9], h: 2.7, focus: [LFC_CAB.x, 1.1, LFC_CAB.z], dist: 10 },
  governor: { c: [VALVE.x, VALVE.z], r: [1.2, 1.0], h: 3.0, focus: [VALVE.x, 1.2, VALVE.z], dist: 10 },
  turbine: { c: [-2.05, 0], r: [3.0, 1.8], h: 4.2, focus: [-2.05, 1.5, 0], dist: 14 },
  rotor: { c: [3.15, 0], r: [2.4, 1.6], h: 3.4, focus: [3.15, 1.5, 0], dist: 12.5 },
  load: { c: [LOADS.x, -2.6], r: [1.3, 2.6], h: 2.6, focus: [LOADS.x, 1, -2.6], dist: 12 },
  droop: { c: [FREQ_SENSOR.x - 0.05, FREQ_SENSOR.z - 0.12], r: [0.6, 0.6], h: 2.6, focus: [FREQ_SENSOR.x, 1.4, 0.6], dist: 8 },
  coupling: { c: [0.8, 0], r: [0.6, 0.8], h: 2.8, focus: [0.8, 1.6, 0], dist: 7.5 },
  exciter: { c: [5.9, 0.7], r: [1.1, 1.6], h: 2.8, focus: [6.2, 1.4, 0.8], dist: 10 },
  terminals: { c: [3.2, -1.2], r: [1.0, 0.6], h: 3.9, focus: [3.2, 2.8, -0.9], dist: 8.5 },
  bus: { c: [BUS.x, BUS.z], r: [1.0, 1.4], h: 4.2, focus: [BUS.x, 2.2, BUS.z], dist: 10 },
  agc: { c: [LFC_CAB.x, LFC_CAB.z], r: [1.1, 0.9], h: 2.7, focus: [LFC_CAB.x, 1.1, LFC_CAB.z], dist: 10 },
  tieLine: { c: [BUS.x, 0], r: [1.2, 3.0], h: 5.4, focus: [BUS.x, 3, 0], dist: 16 }, // z follows the gap (unit.tsx anchorFor)
};
