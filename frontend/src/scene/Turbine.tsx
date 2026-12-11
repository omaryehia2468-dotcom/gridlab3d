import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { M, latheX, shellProfile, ringX } from "./materials";
import { AXIS_Y, TURBINE } from "./layout";
import { useLab } from "../state/store";
import { reducedMotion } from "./spin";
import { unitSpin, useUnitCtx } from "./unit";

/* Multi-stage axial turbine after the hero video's machine: open front stage disk, staged blade rows
   (one InstancedMesh for every rotating blade, one for every stationary vane), shroud bands, a
   horizontally split casing with joint flanges, studs and ribs, paws, bearing pedestals and shaft. */

interface Stage { x: number; hub: number; tip: number; n: number; chord: number; pitch: number; twist: number }

const { x0, x1 } = TURBINE;
const STAGES: Stage[] = [
  { x: -4.05, hub: 0.34, tip: 1.06, n: 38, chord: 0.2, pitch: 0.75, twist: 0.9 }, // front stage (fan-like)
  ...Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return {
      x: -3.45 + i * 0.36,
      hub: 0.5 - 0.14 * t,
      tip: 1.0 - 0.42 * t,
      n: Math.round(54 + 26 * t),
      chord: 0.13 - 0.04 * t,
      pitch: 0.62 + 0.15 * t,
      twist: 0.45,
    };
  }),
];

/** Casing radius profile along x (outer surface). */
const CASING_OUTER: [number, number][] = [
  [1.42, x0], [1.42, x0 + 0.14], [1.3, x0 + 0.14], [1.3, -3.1], [1.18, -2.75], [1.12, -1.9],
  [1.0, -1.1], [0.9, -0.55], [0.9, x1 - 0.14], [1.02, x1 - 0.14], [1.02, x1],
];
function casingR(x: number) {
  for (let i = 0; i < CASING_OUTER.length - 1; i++) {
    const [r0, a] = CASING_OUTER[i];
    const [r1, b] = CASING_OUTER[i + 1];
    if (x >= a && x <= b) return b === a ? Math.max(r0, r1) : r0 + ((x - a) / (b - a)) * (r1 - r0);
  }
  return 0.9;
}

const RIB_XS = [-3.7, -2.9, -1.9, -0.9];

function bladeGeometry(twist: number) {
  const g = new THREE.BoxGeometry(1, 1, 0.018, 1, 8, 1);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const taper = 1 - 0.38 * v.y;
    const a = v.y * twist;
    const x = v.x * taper;
    p.setXYZ(i, x * Math.cos(a) - v.z * Math.sin(a), v.y, x * Math.sin(a) + v.z * Math.cos(a));
  }
  g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
function bladeMatrix(x: number, theta: number, hub: number, pitch: number, chord: number, span: number) {
  _m.makeTranslation(x, 0, 0);
  _m.multiply(_t.makeRotationX(theta));
  _m.multiply(_t.makeTranslation(0, hub, 0));
  _m.multiply(_t.makeRotationY(pitch));
  _m.multiply(_t.makeScale(chord, span, 1));
  return _m.clone();
}

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, mats: THREE.Matrix4[]) {
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [ref, mats]);
}

export function Turbine() {
  const rotor = useRef<THREE.Group>(null);
  const upper = useRef<THREE.Group>(null);
  const blades = useRef<THREE.InstancedMesh>(null);
  const vanes = useRef<THREE.InstancedMesh>(null);
  const studs = useRef<THREE.InstancedMesh>(null);
  const holes = useRef<THREE.InstancedMesh>(null);
  const cutaway = useLab((s) => s.cutaway);

  const geo = useMemo(() => {
    const shell = shellProfile(CASING_OUTER, 0.07);
    const drum: [number, number][] = [[0.18, x0 - 0.1], [0.3, x0 - 0.1], [0.3, -4.12], [0.36, -4.0], [0.5, -3.6]];
    STAGES.slice(1).forEach((s) => drum.push([s.hub, s.x]));
    drum.push([0.34, -0.25], [0.24, -0.1], [0.24, x1 + 0.4], [0.18, x1 + 0.4]);
    // flange outline in the joint plane (x, z) following the casing radius
    const xs = Array.from({ length: 40 }, (_, i) => x0 + ((x1 - x0) * i) / 39);
    const shape = new THREE.Shape();
    shape.moveTo(xs[0], casingR(xs[0]) - 0.04);
    xs.forEach((x) => shape.lineTo(x, casingR(Math.min(x1, x + 0.0001)) + 0.16));
    [...xs].reverse().forEach((x) => shape.lineTo(x, casingR(Math.min(x1, x + 0.0001)) - 0.04));
    const flange = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false, steps: 1 });
    flange.rotateX(Math.PI / 2); // shape y → z, extrusion → −y
    return {
      lower: latheX(shell, 96, 0, Math.PI),
      upper: latheX(shell, 96, Math.PI, Math.PI),
      drum: latheX(drum, 64),
      noseCone: latheX([[0.001, x0 - 0.42], [0.12, x0 - 0.36], [0.24, x0 - 0.22], [0.3, x0 - 0.1], [0.001, x0 - 0.1]], 48),
      frontDisk: ringX(0.96, 1.18, -4.2, -3.9, 96),
      frontRim: ringX(1.16, 1.22, -4.3, -3.8, 96),
      blade0: bladeGeometry(STAGES[0].twist),
      blade: bladeGeometry(0.45),
      flange,
      ribsLower: RIB_XS.map((x) => ringX(casingR(x) - 0.02, casingR(x) + 0.09, x - 0.05, x + 0.05, 64, 0, Math.PI)),
      ribsUpper: RIB_XS.map((x) => ringX(casingR(x) - 0.02, casingR(x) + 0.09, x - 0.05, x + 0.05, 64, Math.PI, Math.PI)),
      bands: STAGES.slice(1).filter((_, i) => i % 3 === 1).map((s) => ringX(s.tip, s.tip + 0.025, s.x - 0.06, s.x + 0.06, 72)),
      stud: new THREE.CylinderGeometry(0.032, 0.032, 0.2, 10),
      hole: new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8),
    };
  }, []);

  const frontBladeMats = useMemo(() => {
    const s = STAGES[0];
    return Array.from({ length: s.n }, (_, i) => bladeMatrix(s.x, (i / s.n) * Math.PI * 2, s.hub, s.pitch, s.chord, s.tip - s.hub));
  }, []);
  const bladeMats = useMemo(
    () =>
      STAGES.slice(1).flatMap((s) =>
        Array.from({ length: s.n }, (_, i) => bladeMatrix(s.x, (i / s.n) * Math.PI * 2, s.hub, s.pitch, s.chord, s.tip - s.hub)),
      ),
    [],
  );
  // stationary vanes between rotor rows, lower half only (upper half lifts away with the casing)
  const vaneMats = useMemo(
    () =>
      STAGES.slice(1, -1).flatMap((s, k) => {
        const nx = STAGES[k + 2];
        const x = (s.x + nx.x) / 2;
        const n = Math.round(s.n * 0.9);
        const out: THREE.Matrix4[] = [];
        for (let i = 0; i < n; i++) {
          const th = (i / n) * Math.PI * 2;
          if (Math.cos(th) > -0.02) continue; // keep y < 0
          out.push(bladeMatrix(x, th, s.tip + 0.02, -s.pitch, s.chord * 0.85, -(s.tip - s.hub) * 0.92));
        }
        return out;
      }),
    [],
  );
  const studMats = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    for (let x = x0 + 0.12; x < x1 - 0.05; x += 0.26) {
      const z = casingR(x) + 0.08;
      for (const sz of [1, -1]) out.push(new THREE.Matrix4().makeTranslation(x, 0.1, sz * z));
    }
    return out;
  }, []);
  const holeMats = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const n = 44;
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      const m = new THREE.Matrix4().makeTranslation(-4.05, Math.cos(th) * 1.07, Math.sin(th) * 1.07);
      m.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
      out.push(m);
    }
    return out;
  }, []);

  useInstances(blades, bladeMats);
  useInstances(vanes, vaneMats);
  useInstances(studs, studMats);
  useInstances(holes, holeMats);
  const frontBlades = useRef<THREE.InstancedMesh>(null);
  useInstances(frontBlades, frontBladeMats);

  const reduce = useMemo(reducedMotion, []);
  const ctx = useUnitCtx();
  useFrame((_, dt) => {
    if (rotor.current && !reduce) rotor.current.rotation.x += dt * unitSpin(ctx);
    if (upper.current) {
      const target = cutaway ? 1.75 : 0;
      upper.current.position.y = reduce ? target : THREE.MathUtils.damp(upper.current.position.y, target, 3.2, dt);
    }
  });

  return (
    <group position={[0, AXIS_Y, 0]}>
      {/* rotating assembly */}
      <group ref={rotor}>
        <mesh geometry={geo.drum} material={M.steel} castShadow />
        <mesh geometry={geo.noseCone} material={M.steel} />
        <mesh geometry={geo.frontDisk} material={M.steelDark} castShadow />
        <mesh geometry={geo.frontRim} material={M.bronze} />
        <instancedMesh ref={holes} args={[geo.hole, M.rubber, holeMats.length]} />
        <instancedMesh ref={frontBlades} args={[geo.blade0, M.blade, frontBladeMats.length]} castShadow />
        <instancedMesh ref={blades} args={[geo.blade, M.blade, bladeMats.length]} castShadow />
        {geo.bands.map((g, i) => (
          <mesh key={i} geometry={g} material={M.bronze} />
        ))}
      </group>

      {/* stationary: lower casing, vanes, flanges, studs, ribs */}
      <mesh geometry={geo.lower} material={M.casing} castShadow receiveShadow />
      <instancedMesh ref={vanes} args={[geo.blade, M.vane, vaneMats.length]} />
      <mesh geometry={geo.flange} material={M.casing} position={[0, 0.0, 0]} castShadow />
      <mesh geometry={geo.flange} material={M.casing} scale={[1, 1, -1]} castShadow />
      <instancedMesh ref={studs} args={[geo.stud, M.bronze, studMats.length]} />
      {geo.ribsLower.map((g, i) => (
        <mesh key={i} geometry={g} material={M.casing} castShadow />
      ))}

      {/* upper casing half: lifts for the cutaway (matches the hero video's final frame) */}
      <group ref={upper} position={[0, 1.75, 0]}>
        <mesh geometry={geo.upper} material={M.casing} castShadow />
        <mesh geometry={geo.flange} material={M.casing} position={[0, 0.07, 0]} />
        <mesh geometry={geo.flange} material={M.casing} position={[0, 0.07, 0]} scale={[1, 1, -1]} />
        {geo.ribsUpper.map((g, i) => (
          <mesh key={i} geometry={g} material={M.casing} castShadow />
        ))}
        {[-3.6, -2.4, -1.2, -0.2].map((x) => (
          <mesh key={x} position={[x, casingR(x) + 0.06, 0]} material={M.casing}>
            <cylinderGeometry args={[0.09, 0.11, 0.18, 16]} />
          </mesh>
        ))}
      </group>

      {/* paws at the joint and support columns down to the skid */}
      {[x0 + 0.35, x1 - 0.3].flatMap((x) =>
        [1, -1].map((sz) => (
          <group key={`${x}${sz}`} position={[x, 0, sz * (casingR(x) + 0.22)]}>
            <mesh material={M.casing} position={[0, -0.04, 0]} castShadow>
              <boxGeometry args={[0.36, 0.1, 0.34]} />
            </mesh>
            <mesh material={M.skid} position={[0, -(AXIS_Y - 0.25) / 2 - 0.05, 0]} castShadow>
              <boxGeometry args={[0.3, AXIS_Y - 0.35, 0.28]} />
            </mesh>
          </group>
        )),
      )}

      {/* bearing pedestals */}
      {[x0 - 0.3, x1 + 0.12].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh material={M.skid} position={[0, -(AXIS_Y - 0.25) / 2 - 0.1, 0]} castShadow>
            <boxGeometry args={[0.34, AXIS_Y - 0.45, 0.9]} />
          </mesh>
          <mesh material={M.bronze} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.3, 0.3, 0.3, 32]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
