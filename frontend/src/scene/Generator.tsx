import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { M, latheX, ringX } from "./materials";
import { AXIS_Y, COUPLING, EXCITER, GEN } from "./layout";
import { useLab } from "../state/store";
import { reducedMotion } from "./spin";
import { unitSpin, useUnitCtx } from "./unit";
import { Selectable } from "./Selectable";

/* Synchronous generator, visibly different from the turbine: ribbed cylindrical stator frame with
   domed end shields, laminated stator core with copper winding bars, salient air gap, round rotor with
   field-winding slots and retaining rings, slip rings + exciter, and three bushings (a, b, c).
   Cutaway removes the quadrant facing the default camera (phi 1.5π–2π = +y, +z). */

const CUT_START = 0;
const CUT_LEN = Math.PI * 1.5;

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, mats: THREE.Matrix4[]) {
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.count = mats.length;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [ref, mats]);
}

/** Positions on a circle around X; y = r cos θ, z = r sin θ. In the cut quadrant when y>0 and z>0. */
const inCut = (th: number) => Math.cos(th) > 0 && Math.sin(th) > 0;

export function Generator() {
  const cutaway = useLab((s) => s.cutaway);
  const rotor = useRef<THREE.Group>(null);
  const bars = useRef<THREE.InstancedMesh>(null);
  const slots = useRef<THREE.InstancedMesh>(null);
  const len = GEN.x1 - GEN.x0;
  const cx = (GEN.x0 + GEN.x1) / 2;

  const geo = useMemo(() => {
    const frameProfile: [number, number][] = [
      [0.3, GEN.x0 - 0.35], [0.62, GEN.x0 - 0.3], [0.98, GEN.x0 - 0.12], [GEN.r, GEN.x0 + 0.05],
      [GEN.r, GEN.x1 - 0.05], [0.98, GEN.x1 + 0.12], [0.62, GEN.x1 + 0.3], [0.3, GEN.x1 + 0.35],
    ];
    const mk = (start: number, length: number) => ({
      frame: latheX(frameProfile, 96, start, length),
      core: ringX(0.62, 1.05, GEN.x0 + 0.18, GEN.x1 - 0.18, 96, start, length),
      ribs: [0.55, 1.85, 3.15].map((d) => ringX(GEN.r - 0.01, GEN.r + 0.07, GEN.x0 + d, GEN.x0 + d + 0.08, 96, start, length)),
      // lamination grooves on the cut faces read as a stack of thin rings
      lam: Array.from({ length: 16 }, (_, i) => {
        const x = GEN.x0 + 0.3 + (i * (len - 0.6)) / 15;
        return ringX(0.63, 1.04, x - 0.012, x + 0.012, 96, start, length);
      }),
    });
    return {
      full: mk(0, Math.PI * 2),
      cut: mk(CUT_START, CUT_LEN),
      rotorBody: latheX([[0.001, GEN.x0 + 0.1], [0.56, GEN.x0 + 0.1], [0.56, GEN.x1 - 0.1], [0.001, GEN.x1 - 0.1]], 64),
      retaining: [GEN.x0 + 0.1, GEN.x1 - 0.42].map((x) => ringX(0.5, 0.6, x, x + 0.32, 64)),
      shaft: latheX([[0.16, COUPLING.x0 - 0.05], [0.2, COUPLING.x0 - 0.05], [0.2, EXCITER.x1 + 0.3], [0.16, EXCITER.x1 + 0.3]], 48),
      couplingHub: ringX(0.2, 0.42, COUPLING.x0, COUPLING.x0 + 0.18, 48),
      couplingHub2: ringX(0.2, 0.42, COUPLING.x1 - 0.18, COUPLING.x1, 48),
      slipRings: [5.12, 5.22, 5.32].map((x) => ringX(0.2, 0.3, x, x + 0.06, 48)),
      exciter: latheX([[0.22, EXCITER.x0], [EXCITER.r, EXCITER.x0 + 0.06], [EXCITER.r, EXCITER.x1 - 0.06], [0.22, EXCITER.x1]], 64),
      exciterRibs: [0.2, 0.45, 0.7].map((d) => ringX(EXCITER.r - 0.01, EXCITER.r + 0.04, EXCITER.x0 + d, EXCITER.x0 + d + 0.05, 64)),
      bar: new THREE.BoxGeometry(len - 0.25, 0.07, 0.045),
      slot: new THREE.BoxGeometry(len - 0.5, 0.05, 0.06),
      bushing: latheX(
        // porcelain sheds, axial = up after rotation below
        [[0.001, 0], [0.13, 0], [0.13, 0.08], ...Array.from({ length: 5 }, (_, i) => [[0.2, 0.12 + i * 0.1], [0.1, 0.17 + i * 0.1]] as [number, number][]).flat(), [0.08, 0.68], [0.001, 0.7]],
        32,
      ),
    };
  }, [len]);

  const barMats = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const n = 42;
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      if (cutaway && inCut(th)) continue;
      const m = new THREE.Matrix4().makeTranslation(cx, Math.cos(th) * 0.68, Math.sin(th) * 0.68);
      m.multiply(new THREE.Matrix4().makeRotationX(-th));
      out.push(m);
    }
    return out;
  }, [cutaway, cx]);
  const slotMats = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const n = 20;
    for (let i = 0; i < n; i++) {
      if (i % 5 === 0) continue; // pole faces
      const th = (i / n) * Math.PI * 2;
      const m = new THREE.Matrix4().makeTranslation(cx, Math.cos(th) * 0.545, Math.sin(th) * 0.545);
      m.multiply(new THREE.Matrix4().makeRotationX(-th));
      out.push(m);
    }
    return out;
  }, [cx]);
  useInstances(bars, barMats);
  useInstances(slots, slotMats);

  const reduce = useMemo(reducedMotion, []);
  const ctx = useUnitCtx();
  useFrame((_, dt) => {
    if (rotor.current && !reduce) rotor.current.rotation.x += dt * unitSpin(ctx);
  });

  const shell = cutaway ? geo.cut : geo.full;
  return (
    <group position={[0, AXIS_Y, 0]}>
      <Selectable id="rotor">
        {/* stator */}
        <mesh geometry={shell.frame} material={M.genFrame} castShadow receiveShadow />
        {shell.ribs.map((g, i) => (
          <mesh key={i} geometry={g} material={M.paint} castShadow />
        ))}
        <mesh geometry={shell.core} material={M.lamination} />
        {cutaway && shell.lam.map((g, i) => <mesh key={i} geometry={g} material={M.casingInner} />)}
        <instancedMesh ref={bars} args={[geo.bar, M.copper, 42]} />
        {/* rotor */}
        <group ref={rotor}>
          <mesh geometry={geo.rotorBody} material={M.steelDark} castShadow />
          <instancedMesh ref={slots} args={[geo.slot, M.copper, slotMats.length]} />
          {geo.retaining.map((g, i) => (
            <mesh key={i} geometry={g} material={M.steel} />
          ))}
          <mesh geometry={geo.shaft} material={M.steel} />
        </group>
        {/* stator feet */}
        {[GEN.x0 + 0.5, GEN.x1 - 0.5].flatMap((x) =>
          [1, -1].map((sz) => (
            <mesh key={`${x}${sz}`} material={M.skid} position={[x, -(AXIS_Y - 0.25) / 2 - 0.2, sz * 0.82]} castShadow>
              <boxGeometry args={[0.42, AXIS_Y - 0.65, 0.34]} />
            </mesh>
          )),
        )}
      </Selectable>

      <Selectable id="coupling">
        <mesh geometry={geo.couplingHub} material={M.steel} castShadow />
        <mesh geometry={geo.couplingHub2} material={M.steel} castShadow />
        <mesh material={M.steelDark} rotation={[0, 0, Math.PI / 2]} position={[(COUPLING.x0 + COUPLING.x1) / 2, 0, 0]}>
          <cylinderGeometry args={[0.3, 0.3, COUPLING.x1 - COUPLING.x0 - 0.3, 24]} />
        </mesh>
      </Selectable>

      <Selectable id="exciter">
        {geo.slipRings.map((g, i) => (
          <mesh key={i} geometry={g} material={M.copper} />
        ))}
        <mesh material={M.paint} position={[5.22, 0.42, 0]} castShadow>
          <boxGeometry args={[0.42, 0.22, 0.5]} />
        </mesh>
        <mesh geometry={geo.exciter} material={M.casing} castShadow />
        {geo.exciterRibs.map((g, i) => (
          <mesh key={i} geometry={g} material={M.casing} />
        ))}
        <mesh material={M.skid} position={[(EXCITER.x0 + EXCITER.x1) / 2, -(AXIS_Y - 0.25) / 2 - 0.2, 0]} castShadow>
          <boxGeometry args={[0.6, AXIS_Y - 0.65, 0.7]} />
        </mesh>
      </Selectable>

      <Selectable id="terminals">
        {[0, 1, 2].map((i) => (
          <group key={i} position={[2.6 + i * 0.55, 0.62, -0.92]} rotation={[-0.45, 0, 0]}>
            <mesh material={M.casing} position={[0, 0.02, 0]}>
              <cylinderGeometry args={[0.17, 0.2, 0.12, 24]} />
            </mesh>
            <mesh geometry={geo.bushing} material={M.porcelain} rotation={[0, 0, Math.PI / 2]} castShadow />
            <mesh material={M.copper} position={[0, 0.78, 0]}>
              <cylinderGeometry args={[0.05, 0.05, 0.18, 12]} />
            </mesh>
          </group>
        ))}
        <mesh material={M.casing} position={[3.15, 0.55, -0.82]} rotation={[-0.45, 0, 0]}>
          <boxGeometry args={[1.7, 0.1, 0.5]} />
        </mesh>
      </Selectable>
    </group>
  );
}
