import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Line } from "@react-three/drei";
import { M, latheX, ringX } from "./materials";
import { AVR_CAB, AXIS_Y, BUS, EXCITER, FREQ_SENSOR, LFC_CAB, LOADS, VALVE } from "./layout";
import { Selectable } from "./Selectable";
import { Tag } from "./overlay";
import { useLab } from "../state/store";
import { Turbine } from "./Turbine";
import { Generator } from "./Generator";
import type { PartId } from "../data/parts";
import { PALETTE } from "../styles/palette";
import { useSim } from "../sim/store";
import { live, useLive } from "../sim/live";
import { UnitContext, areaSplit, bayZ, useUnitCtx } from "./unit";
import { setOccluderBays } from "./occluders";
import { reducedMotion } from "./spin";
import { FlowDots, ReadingTags, TieReading, curveOf } from "./Readings";

const BUTTER = PALETTE.butter;
const SIGNAL = PALETTE.olive;

function tube(points: [number, number, number][], radius: number, tubular = 64) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  return new THREE.TubeGeometry(curve, tubular, radius, 12, false);
}

/** Globe control valve with yoke, stem and hydraulic governor actuator. */
function Valve() {
  const ctx = useUnitCtx();
  const stem = useRef<THREE.Group>(null);
  const reduce = useMemo(reducedMotion, []);
  // stem lift follows the simulated valve position ΔP_v (display scale 0.6 m per pu, clamped to ±0.16 m; A-23)
  useFrame((_, dt) => {
    if (!stem.current || !ctx) return;
    const target = THREE.MathUtils.clamp(0.6 * (live.pv[ctx.unitId] ?? 0), -0.16, 0.16);
    stem.current.position.y = reduce ? target : THREE.MathUtils.damp(stem.current.position.y, target, 12, dt);
  });
  const g = useMemo(
    () => ({
      body: latheX([[0.001, -0.42], [0.2, -0.4], [0.36, -0.22], [0.4, 0], [0.36, 0.22], [0.2, 0.4], [0.001, 0.42]], 40),
      flangeL: ringX(0.12, 0.3, -0.62, -0.54, 40),
      flangeR: ringX(0.12, 0.3, 0.54, 0.62, 40),
    }),
    [],
  );
  return (
    <group position={[VALVE.x, 1.0, VALVE.z]}>
      <mesh geometry={g.body} material={M.casing} castShadow />
      <mesh geometry={g.flangeL} material={M.steelDark} />
      <mesh geometry={g.flangeR} material={M.steelDark} />
      {/* bonnet, yoke, stem */}
      <mesh material={M.casing} position={[0, 0.42, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.26, 0.16, 32]} />
      </mesh>
      {[-0.13, 0.13].map((z) => (
        <mesh key={z} material={M.steelDark} position={[0, 0.82, z]} castShadow>
          <boxGeometry args={[0.06, 0.66, 0.05]} />
        </mesh>
      ))}
      <group ref={stem}>
        <mesh material={M.steel} position={[0, 0.85, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.8, 12]} />
        </mesh>
        {/* travel indicator collar on the stem */}
        <mesh material={M.bronze} position={[0, 0.78, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 0.05, 16]} />
        </mesh>
      </group>
      {/* hydraulic actuator (governor servo) */}
      <mesh material={M.paint} position={[0, 1.42, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.24, 0.52, 32]} />
      </mesh>
      <mesh material={M.steelDark} position={[0, 1.7, 0]}>
        <cylinderGeometry args={[0.27, 0.27, 0.05, 32]} />
      </mesh>
      <mesh material={M.steelDark} position={[0, 1.16, 0]}>
        <cylinderGeometry args={[0.27, 0.27, 0.05, 32]} />
      </mesh>
      <mesh geometry={tube([[0.24, 1.55, 0], [0.42, 1.55, 0], [0.5, 1.0, 0.1], [0.5, -0.8, 0.2]], 0.025, 24)} material={M.steel} />
      {/* support */}
      <mesh material={M.skid} position={[0, -0.72, 0]} castShadow>
        <boxGeometry args={[0.5, 0.56, 0.5]} />
      </mesh>
    </group>
  );
}

function SteamLine() {
  const g = useMemo(() => {
    const y = 1.0;
    const z = VALVE.z;
    return {
      header: tube([[-10.5, y, z], [-8.5, y, z], [VALVE.x - 0.58, y, z]], 0.13, 16),
      lagging: tube([[-10.5, y, z], [-8.5, y, z], [VALVE.x - 0.7, y, z]], 0.19, 16),
      outlet: tube([[VALVE.x + 0.58, y, z], [-5.4, y, z], [-4.6, 1.05, z - 0.05], [-3.95, 1.2, 1.55], [-3.7, AXIS_Y - 0.25, 1.32]], 0.13, 64),
      nozzle: ringX(0.13, 0.22, 0, 0.12, 32),
    };
  }, []);
  return (
    <group>
      <mesh geometry={g.header} material={M.steelDark} />
      <mesh geometry={g.lagging} material={M.paintLight} castShadow />
      <mesh geometry={g.outlet} material={M.steelDark} castShadow />
      {[-9.8, -8.6, -7.6].map((x) => (
        <mesh key={x} material={M.skid} position={[x, 0.42, VALVE.z]} castShadow>
          <boxGeometry args={[0.16, 0.84, 0.3]} />
        </mesh>
      ))}
    </group>
  );
}

/* Static labels step back while another part is selected (contextual visibility), and hide behind machinery. */
function useCtxLabel(...parts: PartId[]) {
  return useLab((s) => s.selected == null || parts.includes(s.selected));
}

/* Tag density (M6). Phone-width canvas with several units: keep only the per-area LFC tags and the tie line; the AVR,
   load-letter and unit-name tags would overlap. Four or more units: the identical per-unit AVR tags stack on top of
   each other, so they hide too (the selected unit's V_t stays in the top bar). Selecting a part brings its tag back. */
const COMPACT_W = 560;
function useCompact() {
  const narrow = useThree((s) => s.size.width < COMPACT_W);
  const n = useSim((s) => s.scenario.units.length);
  return n > 1 && narrow;
}
function useDenseAvr() {
  const compact = useCompact();
  const n = useSim((s) => s.scenario.units.length);
  return compact || n >= 4;
}

function Cabinet({ position, label, parts, live: kind }: { position: [number, number, number]; label: string; parts: PartId[]; live?: "f" | "vt" }) {
  const ctxShow = useCtxLabel(...parts);
  const dense = useDenseAvr();
  const selected = useLab((s) => s.selected != null);
  const quiz = useLab((s) => s.quizParts); // game "spot the part": "AVR" / "LFC" would name the answer
  const show = ctxShow && !quiz && !(dense && kind === "vt" && !selected);
  const ctx = useUnitCtx(); // read here: the Html label renders in its own root, outside UnitContext
  const unitId = ctx?.unitId;
  const areaId = ctx?.areaId;
  return (
    <group position={position}>
      <mesh material={M.paintLight} position={[0, 1.0, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.1, 2.0, 0.6]} />
      </mesh>
      <mesh material={M.paint} position={[0, 1.0, 0.305]}>
        <boxGeometry args={[1.0, 1.9, 0.01]} />
      </mesh>
      <mesh material={M.paintLight} position={[0, 1.28, 0.312]}>
        <boxGeometry args={[0.62, 0.36, 0.01]} />
      </mesh>
      <mesh material={M.steel} position={[0.4, 1.0, 0.33]}>
        <boxGeometry args={[0.03, 0.22, 0.03]} />
      </mesh>
      <Tag position={[0, 2.25, 0]} show={show}>
        {label}
        {kind && <LiveValue kind={kind} unitId={unitId} areaId={areaId} />}
      </Tag>
    </group>
  );
}

function FrequencySensor() {
  // speed pickup on the front side of the shaft end: toothed wheel on the shaft, magnetic head on an arm
  const dz = FREQ_SENSOR.z; // the stand sits in front of the shaft (toward +z), the arm reaches back to the wheel
  return (
    <group position={[FREQ_SENSOR.x, 0, FREQ_SENSOR.z]}>
      <mesh material={M.steel} position={[-0.2, AXIS_Y, -dz]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.24, 0.24, 0.07, 28, 1]} />
      </mesh>
      <mesh material={M.steelDark} position={[0, (AXIS_Y - 0.27) / 2 + 0.27, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.06, AXIS_Y - 0.27, 12]} />
      </mesh>
      <mesh material={M.steelDark} position={[-0.1, AXIS_Y, -(dz - 0.32) / 2]} castShadow>
        <boxGeometry args={[0.24, 0.06, dz - 0.32]} />
      </mesh>
      <mesh material={M.paint} position={[-0.2, AXIS_Y, -dz + 0.36]} castShadow>
        <boxGeometry args={[0.16, 0.16, 0.16]} />
      </mesh>
    </group>
  );
}

/* Lit windows on the load blocks (A-41): four per block, twelve in all, so each window stands for 1/12 of the area's
   initial load. As load-shedding stages act, the share of windows that go dark equals the share of load shed (from C
   backwards); in a blackout all of them go dark. */
const LIT = new THREE.MeshStandardMaterial({ color: "#ffd98a", emissive: "#ffb347", emissiveIntensity: 1.4, roughness: 0.5 });
const DARK = new THREE.MeshStandardMaterial({ color: "#2b2d33", roughness: 0.8 });
const WINDOWS = 4;
function darkWindows(areaId: string, load0: number, total: number) {
  if (live.blackout) return total;
  const shed = live.shedMw[areaId] ?? 0;
  if (shed <= 0) return 0;
  return load0 > 0 ? Math.min(total, Math.max(1, Math.round((total * shed) / load0))) : Math.min(total, (live.shedBlocks[areaId] ?? 0) * WINDOWS);
}
function LoadLights({ index, areaId, position }: { index: number; areaId: string; position: [number, number, number] }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const load0 = useSim((s) => s.scenario.areas.find((a) => a.id === areaId)?.load0_mw ?? 0);
  useFrame(() => {
    const total = LOADS.z.length * WINDOWS;
    const dark = darkWindows(areaId, load0, total);
    refs.current.forEach((m, j) => {
      if (m) m.material = index * WINDOWS + j >= total - dark ? DARK : LIT;
    });
  });
  return (
    <group position={position}>
      {Array.from({ length: WINDOWS }, (_, j) => (
        <mesh key={j} ref={(m) => { refs.current[j] = m; }} position={[0, 0, -0.375 + j * 0.25]} material={LIT}>
          <boxGeometry args={[0.93, 0.14, 0.2]} />
        </mesh>
      ))}
    </group>
  );
}

/** One area's bus (bays from..to), its loads and voltage transformers. */
function BusAndLoads({ from, to, letters }: { from: number; to: number; letters: string }) {
  const loadCtx = useCtxLabel("load");
  const compact = useCompact();
  const loadSelected = useLab((s) => s.selected === "load");
  const quiz = useLab((s) => s.quizParts); // game "spot the part": the letters name the loads
  const loadLabels = loadCtx && !quiz && (!compact || loadSelected);
  const busXs = [BUS.x - 0.3, BUS.x, BUS.x + 0.3];
  const busY = 3.2;
  const n = to - from + 1;
  const z0 = bayZ(from);
  const units = useSim((s) => s.scenario.units);
  const areaId = units[from]?.area_id ?? "";
  // the area bus runs along z past every bay's feeder landing point
  const zHi = BUS.z + z0 + 0.9;
  const zLo = BUS.z + bayZ(to) - 0.9;
  const g = useMemo(() => {
    const fpts = Array.from({ length: n }, (_, k) => {
      const dz = bayZ(from + k);
      const zt = -1.27 + dz;
      const zb = BUS.z + dz;
      return busXs.map((bx, i): [number, number, number][] => {
        const sx = 2.6 + i * 0.55;
        return [[sx, 2.94, zt], [sx + 1.5, 3.05, zt - 0.33], [(sx + bx) / 2, 2.8, zt - 0.93], [bx - 0.6, 3.1, zb + 0.3], [bx, busY, zb + 0.2]];
      });
    });
    const feeders = fpts.flat().map((p) => tube(p, 0.025, 64));
    const dpts = LOADS.z.map((z): [number, number, number][] => [[BUS.x + 0.3, busY, BUS.z + z0], [BUS.x + 1.2, busY - 0.1, (BUS.z + z) / 2 + z0], [LOADS.x - 0.6, 2.2, z + z0], [LOADS.x, 1.42, z + z0]]);
    const drops = dpts.map((p) => tube(p, 0.03, 48));
    // power-flow dots ride the middle conductor of each feeder and every load drop
    const feederCurves = fpts.map((ph) => curveOf(ph[1]));
    const dropCurves = dpts.map((p) => curveOf(p));
    return { feeders, drops, feederCurves, dropCurves };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, z0]);
  const louvers = useRef<THREE.InstancedMesh>(null);
  const louverMats = useMemo(
    () =>
      LOADS.z.flatMap((z) =>
        Array.from({ length: 7 }, (_, i) => new THREE.Matrix4().makeTranslation(LOADS.x + 0.46, 0.35 + i * 0.13, z + z0)),
      ),
    [z0],
  );
  useLayoutEffect(() => {
    louverMats.forEach((m, i) => louvers.current?.setMatrixAt(i, m));
    if (louvers.current) louvers.current.instanceMatrix.needsUpdate = true;
  }, [louverMats]);
  const posts = useMemo(() => {
    const zs = [zHi - 0.2, zLo + 0.2];
    for (let u = from + 1; u <= to; u++) zs.push(BUS.z + bayZ(u) + 0.7);
    return zs;
  }, [from, to, zHi, zLo]);

  return (
    <>
      <Selectable id="bus">
        {busXs.map((x) => (
          <group key={x}>
            <mesh material={M.copper} position={[x, busY, (zHi + zLo) / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.04, 0.04, zHi - zLo, 12]} />
            </mesh>
            {posts.map((z) => (
              <group key={z} position={[x, 0, z]}>
                <mesh material={M.skid} position={[0, 1.1, 0]} castShadow>
                  <cylinderGeometry args={[0.06, 0.08, 2.2, 12]} />
                </mesh>
                <mesh material={M.porcelain} position={[0, 2.62, 0]}>
                  <cylinderGeometry args={[0.07, 0.11, 0.6, 16]} />
                </mesh>
              </group>
            ))}
          </group>
        ))}
        {g.feeders.map((t, i) => (
          <mesh key={i} geometry={t} material={M.copper} />
        ))}
        {g.feederCurves.map((c, k) => {
          const id = units[from + k]?.id;
          return <FlowDots key={`f${k}`} curve={c} mw={() => (id ? live.P[id] ?? 0 : 0)} />;
        })}
        {/* voltage transformer (sensor) per unit, on the bus at that unit's landing point */}
        {Array.from({ length: n }, (_, k) => (
          <group key={k} position={[BUS.x, 0, BUS.z + 1.2 + bayZ(from + k)]}>
            <mesh material={M.porcelain} position={[0, 2.5, 0]} castShadow>
              <cylinderGeometry args={[0.12, 0.16, 0.5, 16]} />
            </mesh>
            <mesh material={M.skid} position={[0, 1.12, 0]}>
              <cylinderGeometry args={[0.05, 0.07, 2.25, 10]} />
            </mesh>
          </group>
        ))}
      </Selectable>
      <Selectable id="load">
        {g.drops.map((t, i) => (
          <mesh key={i} geometry={t} material={M.copper} />
        ))}
        {g.dropCurves.map((c, i) => (
          <FlowDots key={`d${i}`} curve={c} mw={() => (live.blackout ? 0 : (live.dem[areaId] ?? 0) / LOADS.z.length)} />
        ))}
        {LOADS.z.map((z, i) => (
          <group key={z}>
            <mesh material={M.paintLight} position={[LOADS.x, 0.72, z + z0]} castShadow receiveShadow>
              <boxGeometry args={[0.9, 1.44, 1.0]} />
            </mesh>
            <LoadLights index={i} areaId={areaId} position={[LOADS.x, 1.12, z + z0]} />
            <Tag position={[LOADS.x, 1.85, z + z0]} show={loadLabels}>{letters[i]}</Tag>
          </group>
        ))}
        <instancedMesh key={z0} ref={louvers} args={[new THREE.BoxGeometry(0.02, 0.05, 0.8), M.paint, louverMats.length]} />
      </Selectable>
    </>
  );
}

const LFC_PARTS: PartId[] = ["speedChanger", "governor", "droop", "turbine", "agc"];
const AVR_PARTS: PartId[] = ["exciter", "terminals"];

/** Signal wiring of one unit, drawn on the floor. Highlighted (Butterlight) for the selected unit's active loop. */
function SignalPaths({ index }: { index: number }) {
  const on = useLab((s) => (s.unit === index || s.selected === "speedChanger" ? s.selected : null));
  const lfcOn = LFC_PARTS.includes(on as PartId);
  const avrOn = AVR_PARTS.includes(on as PartId);
  const y = 0.03;
  const dz = bayZ(index);
  const first = index >= areaSplit() ? areaSplit() : 0; // each area's units report to that area's LFC cabinet
  const cz = LFC_CAB.z + bayZ(first);
  const lfc: [number, number, number][] = [
    [FREQ_SENSOR.x, y, FREQ_SENSOR.z + dz], [FREQ_SENSOR.x + 0.45, y, FREQ_SENSOR.z + dz], [FREQ_SENSOR.x + 0.45, y, -3.4 + dz], [LFC_CAB.x + 0.6, y, -3.4 + dz], [LFC_CAB.x, y, cz],
  ];
  const valveCtl: [number, number, number][] = [[LFC_CAB.x, y, cz], [LFC_CAB.x - 0.25 * (index - first), y, VALVE.z + dz], [VALVE.x, y, VALVE.z + dz]];
  const avr: [number, number, number][] = [[BUS.x, y, BUS.z + 1.2 + dz], [BUS.x, y, AVR_CAB.z + dz], [AVR_CAB.x, y, AVR_CAB.z + dz]];
  const avr2: [number, number, number][] = [[AVR_CAB.x, y, AVR_CAB.z + dz], [EXCITER.x0 + 0.4, y, AVR_CAB.z + dz], [EXCITER.x0 + 0.4, y, 0.5 + dz]];
  const line = (pts: [number, number, number][], hot: boolean, key: string) => (
    <Line key={key + String(hot)} points={pts} color={hot ? BUTTER : SIGNAL} lineWidth={hot ? 3 : 1.4} dashed dashSize={0.22} gapSize={0.14} transparent opacity={hot ? 1 : 0.7} />
  );
  return (
    <group>
      {line(lfc, lfcOn, "lfc")}
      {line(valveCtl, lfcOn, "vc")}
      {line(avr, avrOn, "avr")}
      {line(avr2, avrOn, "avr2")}
    </group>
  );
}

/** Live value inside a controller's label: frequency on the LFC cabinet, terminal voltage on each AVR cabinet. */
function LiveValue({ kind, unitId, areaId }: { kind: "f" | "vt"; unitId?: string; areaId?: string }) {
  useLive((s) => s.frame);
  const sc = useSim((s) => s.scenario);
  const text =
    kind === "f"
      ? `${(sc.f0_hz * (1 + (live.w[areaId ?? sc.areas[0].id] ?? 0))).toFixed(3)} Hz`
      : `${(1 + (unitId ? live.dvt[unitId] ?? 0 : 0)).toFixed(3)} pu`;
  return <span className="scene-tag__live">{text}</span>;
}

/** One generating unit's bay: baseplate, turbine-generator train, valve and steam line, speed pickup, AVR cabinet. */
function GeneratingTrain({ index, name, multi }: { index: number; name: string; multi: boolean }) {
  const compact = useCompact();
  const showName = useLab((s) => s.selected == null) && !compact;
  return (
    <group position={[0, 0, bayZ(index)]}>
      <mesh material={M.skid} position={[1.0, 0.125, 0]} receiveShadow castShadow>
        <boxGeometry args={[12.2, 0.25, 2.6]} />
      </mesh>
      <Selectable id="turbine">
        <Turbine />
      </Selectable>
      <Generator />
      <Selectable id="governor">
        <Valve />
        <SteamLine />
      </Selectable>
      <Selectable id="exciter">
        <Cabinet position={[AVR_CAB.x, 0, AVR_CAB.z]} label={multi ? `AVR ${index + 1}` : "AVR"} parts={["exciter", "terminals", "bus"]} live="vt" />
      </Selectable>
      <Selectable id="droop">
        <FrequencySensor />
      </Selectable>
      {multi && (
        <Tag position={[-5.4, 0.55, 1.1]} show={showName} className="scene-tag--unit">
          {name}
        </Tag>
      )}
    </group>
  );
}

/* Tie line (M5, two areas): three conductors on two towers across the gap between the area buses, with a live
   ΔP₁₂ readout and a direction arrow (p₁₂ > 0 = export from area 1 to area 2, lecture p.23). Not to scale. */
function TieLine({ zA, zB }: { zA: number; zB: number }) {
  const show = useCtxLabel("tieLine");
  const towerY = 5.2;
  const xs = [BUS.x - 0.55, BUS.x, BUS.x + 0.55];
  const g = useMemo(() => xs.map((x) => {
    const mid = (zA + zB) / 2;
    return tube([[x, 3.2, zA], [x, towerY, zA - 0.6], [x, towerY - 0.9, mid], [x, towerY, zB + 0.6], [x, 3.2, zB]], 0.028, 64);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [zA, zB]);
  // area 1 → area 2 runs from zA to zB, so a positive P12 moves the dots forward along the curve
  const flowCurve = useMemo(() => curveOf([[BUS.x, 3.2, zA], [BUS.x, towerY, zA - 0.6], [BUS.x, towerY - 0.9, (zA + zB) / 2], [BUS.x, towerY, zB + 0.6], [BUS.x, 3.2, zB]]), [zA, zB]);
  const readings = useLab((s) => s.readings);
  const arrow = useRef<THREE.Group>(null);
  useFrame(() => {
    const a = arrow.current;
    if (!a) return;
    const p = live.p12;
    a.visible = Math.abs(p) > 0.5;
    a.rotation.x = p > 0 ? -Math.PI / 2 : Math.PI / 2; // cone tip toward the importing area (area 2 lies at −z)
    a.scale.setScalar(0.6 + Math.min(1, Math.abs(p) / 150) * 0.8);
  });
  return (
    <Selectable id="tieLine">
      {[zA - 0.6, zB + 0.6].map((z) => (
        <group key={z} position={[BUS.x, 0, z]}>
          {[-0.7, 0.7].map((dx) => (
            <mesh key={dx} material={M.steelDark} position={[dx, towerY / 2, 0]} rotation={[0, 0, dx > 0 ? -0.06 : 0.06]} castShadow>
              <boxGeometry args={[0.1, towerY, 0.1]} />
            </mesh>
          ))}
          <mesh material={M.steelDark} position={[0, towerY + 0.05, 0]} castShadow>
            <boxGeometry args={[1.8, 0.12, 0.12]} />
          </mesh>
          {xs.map((x) => (
            <mesh key={x} material={M.porcelain} position={[x - BUS.x, towerY - 0.18, 0]}>
              <cylinderGeometry args={[0.05, 0.07, 0.3, 12]} />
            </mesh>
          ))}
        </group>
      ))}
      {g.map((t, i) => <mesh key={i} geometry={t} material={M.copper} />)}
      <FlowDots curve={flowCurve} mw={() => live.p12tot} />
      <group ref={arrow} position={[BUS.x, towerY - 0.2, (zA + zB) / 2]}>
        <mesh position={[0, 0.35, 0]}>
          <coneGeometry args={[0.32, 0.8, 24]} />
          <meshStandardMaterial color={BUTTER} roughness={0.6} />
        </mesh>
      </group>
      <Tag position={[BUS.x, towerY + 1.1, (zA + zB) / 2]} show={show}>
        Tie line
        <TieValue />
        {readings && <TieReading />}
      </Tag>
    </Selectable>
  );
}

function TieValue() {
  useLive((s) => s.frame);
  const p = live.p12;
  const dir = Math.abs(p) < 0.05 ? "" : p > 0 ? " · 1 → 2" : " · 2 → 1";
  return <span className="scene-tag__live">ΔP₁₂ {p >= 0 ? "+" : "−"}{Math.abs(p).toFixed(1)} MW{dir}</span>;
}

export function Station() {
  const units = useSim((s) => s.scenario.units);
  const areas = useSim((s) => s.scenario.areas);
  const agc = useSim((s) => s.scenario.areas.map((a) => (a.agc_enabled ? "1" : "0")).join(""));
  const n = units.length;
  useEffect(() => setOccluderBays(n), [n, areas.length]);
  const split = areaSplit();
  const groups = Number.isFinite(split) ? [[0, split - 1], [split, n - 1]] : [[0, n - 1]];
  return (
    <group>
      {units.map((u, i) => (
        <UnitContext.Provider key={u.id} value={{ index: i, unitId: u.id, areaId: u.area_id }}>
          <GeneratingTrain index={i} name={u.name} multi={n > 1} />
          <SignalPaths index={i} />
        </UnitContext.Provider>
      ))}
      {groups.map(([from, to], k) => {
        const two = groups.length > 1;
        const withAgc = agc[k] === "1";
        const label = `${withAgc ? "LFC + AGC" : "LFC"}${two ? ` · Area ${k + 1}` : ""}`;
        return (
          <UnitContext.Provider key={k} value={{ index: from, unitId: units[from].id, areaId: units[from].area_id }}>
            <Selectable id={withAgc ? "agc" : "speedChanger"}>
              <Cabinet position={[LFC_CAB.x, 0, LFC_CAB.z + bayZ(from)]} label={label} parts={["speedChanger", "governor", "droop", "agc"]} live="f" />
            </Selectable>
            <BusAndLoads from={from} to={to} letters={k === 0 ? "ABC" : "DEF"} />
          </UnitContext.Provider>
        );
      })}
      <ReadingTags />
      {groups.length > 1 && <TieLine zA={BUS.z + bayZ(split - 1) - 0.9} zB={BUS.z + bayZ(split) + 0.9} />}
    </group>
  );
}
