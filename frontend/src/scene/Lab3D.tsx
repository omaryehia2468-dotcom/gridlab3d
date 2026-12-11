import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { Station } from "./Station";
import { SelectionMark } from "./SelectionMark";
import { ValueTags } from "./ValueTags";
import { CameraRig, HERO_VIEW } from "./CameraRig";
import { OverlayContext } from "./overlay";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { bayZ, spanZ } from "./unit";
import { PALETTE, LIGHT } from "../styles/palette";

/** Floor that fades radially into the CSS stage gradient behind the transparent canvas. */
function Floor({ n }: { n: number }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    // alphaMap reads the green channel: grey on black, not white with alpha
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 256);
    grd.addColorStop(0, "#fff");
    grd.addColorStop(0.5, "#d0d0d0");
    grd.addColorStop(1, "#000");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    return t;
  }, []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1, 0, -0.5 + bayZ(n - 1) / 2]} receiveShadow>
      <circleGeometry args={[24 + spanZ(n) / 2, 64]} />
      <meshStandardMaterial color={PALETTE.floor} roughness={0.95} alphaMap={tex} transparent depthWrite={false} />
    </mesh>
  );
}

/** Optional ?stats overlay: average frame time and draw calls, for the P0-15 laptop measurement. */
function Stats({ onSample }: { onSample: (s: string) => void }) {
  const gl = useThree((s) => s.gl);
  const acc = useRef({ t: 0, n: 0 });
  useFrame((_, dt) => {
    acc.current.t += dt;
    acc.current.n += 1;
    if (acc.current.t > 1) {
      const fps = acc.current.n / acc.current.t;
      onSample(`${fps.toFixed(0)} fps · ${gl.info.render.calls} calls · ${(gl.info.render.triangles / 1000).toFixed(0)}k tris`);
      acc.current = { t: 0, n: 0 };
    }
  });
  return null;
}

export function Lab3D({ view, onReady }: { view: "hero" | "station"; onReady?: () => void }) {
  const overlay = useRef<HTMLDivElement>(null);
  const select = useLab((s) => s.select);
  const [dpr, setDpr] = useState(1.75);
  const [stats, setStats] = useState("");
  const showStats = useMemo(() => new URLSearchParams(location.search).has("stats"), []);
  const down = useRef({ x: 0, y: 0 });
  const n = useSim((s) => s.scenario.units.length);
  const spread = spanZ(n); // extra depth taken by additional bays (and the tie-line gap)

  return (
    <div
      className="stage"
      onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      role="application"
      aria-label="3D power station. Drag to orbit, scroll to zoom, click a machine to select it. The parts list in the Block diagram panel offers the same selection by keyboard."
    >
      <OverlayContext.Provider value={overlay}>
        <Canvas
          shadows="percentage"
          dpr={[1, dpr]}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          camera={{ fov: 30, near: 0.1, far: 120, position: HERO_VIEW.pos.toArray() }}
          onCreated={(state) => {
            const { gl } = state;
            if (import.meta.env.DEV) (window as unknown as { __lab: unknown }).__lab = state;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
            requestAnimationFrame(() => requestAnimationFrame(() => onReady?.()));
          }}
          onPointerMissed={(e) => {
            const d = Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y);
            if (d < 6) select(null);
          }}
        >
          <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.75)} />
          <hemisphereLight args={[PALETTE.alabaster, PALETTE.stageEdge, 0.55]} />
          <directionalLight
            key={`key-${n}`}
            position={[-6, 11, 7]}
            intensity={2.4}
            color={LIGHT.key}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-14 - spread * 0.6}
            shadow-camera-right={14 + spread * 0.3}
            shadow-camera-top={9 + spread * 0.3}
            shadow-camera-bottom={-9 - spread}
            shadow-camera-far={40 + spread}
            shadow-bias={-0.0004}
            shadow-normalBias={0.02}
          />
          <directionalLight position={[9, 4, -6]} intensity={0.6} color={LIGHT.fill} />
          <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={2.2} position={[0, 6, 2]} rotation-x={Math.PI / 2} scale={[14, 4, 1]} color={LIGHT.softbox} />
            <Lightformer form="rect" intensity={1.2} position={[-8, 2, 4]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} color={PALETTE.alabaster} />
            <Lightformer form="rect" intensity={0.8} position={[8, 3, -4]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} color={LIGHT.side} />
            <Lightformer form="ring" intensity={0.6} position={[0, 2, -9]} scale={4} color={PALETTE.butter} />
          </Environment>
          <Floor n={n} />
          <ContactShadows key={`cs-${n}-${spread}`} position={[1, 0.01, -0.5 + bayZ(n - 1) / 2]} scale={30 + spread} opacity={0.42} blur={2.6} far={2.2} resolution={1024} frames={1} color={PALETTE.oliveDeep} />
          <Station />
          <SelectionMark />
          <ValueTags />
          <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={2.5} maxDistance={84 * (1 + (0.2 * spread) / 5.5) + 4 /* room for the phone framing (CameraRig stationView) */} maxPolarAngle={Math.PI * 0.48} target={HERO_VIEW.target.toArray()} />
          <CameraRig view={view} />
          {showStats && <Stats onSample={setStats} />}
        </Canvas>
        <div ref={overlay} className="stage__overlay" />
        {showStats && <output className="stage__stats">{stats}</output>}
      </OverlayContext.Provider>
    </div>
  );
}
