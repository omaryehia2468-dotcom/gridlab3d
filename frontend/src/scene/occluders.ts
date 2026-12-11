import * as THREE from "three";
import { AXIS_Y, AVR_CAB, EXCITER, GEN, LFC_CAB, LOADS, TURBINE } from "./layout";
import { areaSplit, bayZ } from "./unit";

/* Coarse hulls of the large machines, used only to decide whether a 3D label is hidden behind machinery.
   Ray-vs-box tests against ~12 boxes cost microseconds, unlike raycasting the detailed (instanced) meshes. */
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

const caseR = TURBINE.rFront + 0.15;
const BAY_HULLS: THREE.Box3[] = [
  box(TURBINE.x0, TURBINE.x1, 0, AXIS_Y + caseR * 0.15, -caseR, caseR), // lower casing half + pedestals
  box(GEN.x0, GEN.x1, 0, AXIS_Y + GEN.r + 0.1, -GEN.r - 0.15, GEN.r + 0.15),
  box(EXCITER.x0, EXCITER.x1, 0, AXIS_Y + EXCITER.r + 0.1, -EXCITER.r - 0.1, EXCITER.r + 0.1),
  box(AVR_CAB.x - 0.55, AVR_CAB.x + 0.55, 0, 2.0, AVR_CAB.z - 0.3, AVR_CAB.z + 0.3),
];
const SHARED: THREE.Box3[] = [
  box(LFC_CAB.x - 0.55, LFC_CAB.x + 0.55, 0, 2.0, LFC_CAB.z - 0.3, LFC_CAB.z + 0.3),
  ...LOADS.z.map((z) => box(LOADS.x - 0.45, LOADS.x + 0.45, 0, 1.44, z - 0.5, z + 0.5)),
];
// upper casing half: closed on the rotor, or lifted by 1.75 for the cutaway (Turbine.tsx)
const UPPER_CLOSED = box(TURBINE.x0, TURBINE.x1, AXIS_Y, AXIS_Y + caseR, -caseR, caseR);
const UPPER_LIFTED = box(TURBINE.x0, TURBINE.x1, AXIS_Y + 1.75, AXIS_Y + 1.75 + caseR, -caseR, caseR);

/* Hulls repeated per generating-unit bay (scene/unit.tsx); rebuilt when the topology changes. */
const shift = (b: THREE.Box3, dz: number) => b.clone().translate(new THREE.Vector3(0, 0, dz));
let STATIC: THREE.Box3[] = [...BAY_HULLS, ...SHARED];
let UPPER: { closed: THREE.Box3[]; lifted: THREE.Box3[] } = { closed: [UPPER_CLOSED], lifted: [UPPER_LIFTED] };
export function setOccluderBays(n: number) {
  const dzs = Array.from({ length: Math.max(1, n) }, (_, i) => bayZ(i));
  const split = areaSplit();
  const shared = Number.isFinite(split) ? [...SHARED, ...SHARED.map((b) => shift(b, bayZ(split)))] : SHARED; // one cabinet + loads per area
  STATIC = [...dzs.flatMap((dz) => BAY_HULLS.map((b) => shift(b, dz))), ...shared];
  UPPER = { closed: dzs.map((dz) => shift(UPPER_CLOSED, dz)), lifted: dzs.map((dz) => shift(UPPER_LIFTED, dz)) };
}

const ray = new THREE.Ray();
const dir = new THREE.Vector3();
const hit = new THREE.Vector3();

/** True when a machine hull lies between the camera and the label point. Hulls containing the camera or
    the label itself are ignored (close-ups, labels sitting on their own machine). */
export function labelOccluded(cam: THREE.Vector3, label: THREE.Vector3, cutaway: boolean): boolean {
  dir.subVectors(label, cam);
  const d = dir.length();
  if (d < 1e-3) return false;
  ray.set(cam, dir.divideScalar(d));
  const test = (b: THREE.Box3) =>
    !b.containsPoint(cam) && !b.containsPoint(label) && ray.intersectBox(b, hit) !== null && hit.distanceTo(cam) < d - 0.05;
  if ((cutaway ? UPPER.lifted : UPPER.closed).some(test)) return true;
  return STATIC.some(test);
}
