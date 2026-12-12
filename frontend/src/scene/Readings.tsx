/* 02 Run readings and power flow (v1.2 trial).
   - Readings: each machine's live solver outputs on top of it: shaft speed in rpm and output in MW per unit, demand
     per area, the tie-line flow and angle. Every number is a backend series at the playhead, not a display
     mapping.
   - Power flow: small dots run along the feeders (generator → bus), the load drops (bus → loads) and the tie line.
     Their speed is proportional to the MW the solver gives for that path; direction follows the sign. The speed
     scale is a display choice (FLOW_GAIN); the numbers are in the readings. */
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { live, useLive } from "../sim/live";
import { PALETTE } from "../styles/palette";
import { GEN, LOADS } from "./layout";
import { areaSplit, bayZ } from "./unit";
import { Tag } from "./overlay";
import { reducedMotion } from "./spin";

/** Curve fractions per second for 1000 MW: a dot crosses a feeder in about two seconds at 500 MW. */
export const FLOW_GAIN = 1.0 / 1000;
const DOTS = 7;
const dotGeo = new THREE.SphereGeometry(0.13, 12, 10);
const dotMat = new THREE.MeshStandardMaterial({ color: PALETTE.butter, emissive: PALETTE.butter, emissiveIntensity: 1.4, roughness: 0.4 });
const tmp = new THREE.Object3D();

export function curveOf(points: [number, number, number][]) {
  return new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
}

/** Dots moving along `curve`; `mw()` is read every frame (+ = along the curve's direction). */
export function FlowDots({ curve, mw }: { curve: THREE.Curve<THREE.Vector3>; mw: () => number }) {
  const on = useLab((s) => s.flow);
  const ref = useRef<THREE.InstancedMesh>(null);
  const phase = useRef(Math.random());
  useFrame((_, dt) => {
    const m = ref.current;
    if (!m) return;
    const p = mw();
    m.visible = on && Math.abs(p) > 0.5;
    if (!m.visible) return;
    if (!reducedMotion()) phase.current = (phase.current + Math.min(dt, 0.1) * p * FLOW_GAIN + 1) % 1;
    for (let i = 0; i < DOTS; i++) {
      curve.getPointAt((phase.current + i / DOTS) % 1, tmp.position);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[dotGeo, dotMat, DOTS]} frustumCulled={false} />;
}

const mw1 = (v: number) => `${v.toFixed(1)} MW`;
const dmw = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)} MW`;

/** Live readings tags (generator per unit, demand per area). The tie line's reading lives in its own tag. */
export function ReadingTags() {
  const on = useLab((s) => s.readings);
  const selected = useLab((s) => s.selected);
  const unit = useLab((s) => s.unit);
  useLive((s) => s.frame);
  const sc = useSim((s) => s.scenario);
  const quiz = useLab((s) => s.quizParts); // game "spot the part": the labels would name the machines
  if (!on || selected || quiz) return null;
  const n = sc.units.length;
  const split = areaSplit();
  // with many units only the selected unit carries a generator reading, so the scene stays readable
  const shown = n > 3 ? [Math.min(unit, n - 1)] : sc.units.map((_, i) => i);
  const areaFirst = sc.areas.map((_, k) => (k === 0 ? 0 : split));
  return (
    <>
      {shown.map((i) => {
        const u = sc.units[i];
        const a = sc.areas.find((x) => x.id === u.area_id);
        // Example C gives deviations only (no initial loading): show the change, not a total
        const abs = (a?.load0_mw ?? 0) > 0;
        const P = live.P[u.id] ?? u.p0_mw;
        return (
          <Tag key={u.id} position={[(GEN.x0 + GEN.x1) / 2, 3.15, bayZ(i) + 0.2]} className="scene-tag--read" occlusion="dim">
            <span className="scene-tag__n">{n > 1 ? `G${i + 1}` : "Generator"}</span>
            {live.online[u.id] === false ? (
              <span className="scene-tag__live scene-tag__alarm">{live.blackout ? "Disconnected · blackout" : "Tripped · breaker open"}</span>
            ) : (
              <>
                <span className="scene-tag__live">{(live.rpm[u.area_id] ?? 60 * sc.f0_hz).toFixed(1)} rpm</span>
                <span className="scene-tag__live">{abs ? mw1(P) : `ΔP ${dmw(P - u.p0_mw)}`}</span>
              </>
            )}
          </Tag>
        );
      })}
      {sc.areas.map((a, k) => (
        <Tag key={a.id} position={[LOADS.x + 0.8, 0.2, LOADS.z[2] + 2.3 + bayZ(areaFirst[k])]} className="scene-tag--read" occlusion="dim">
          <span className="scene-tag__n">{a.load0_mw > 0 ? "Demand" : "ΔDemand"}{sc.areas.length > 1 ? ` ${k + 1}` : ""}</span>
          {live.blackout ? (
            <span className="scene-tag__live scene-tag__alarm">Blackout · 0 MW served</span>
          ) : (
            <span className="scene-tag__live">{a.load0_mw > 0 ? mw1(live.dem[a.id] ?? a.load0_mw) : dmw((live.dem[a.id] ?? 0) - a.load0_mw)}</span>
          )}
          {!live.blackout && (live.shedMw[a.id] ?? 0) > 0 && (
            <span className="scene-tag__live scene-tag__alarm">Shed {mw1(live.shedMw[a.id])} · {live.shedBlocks[a.id]} stage{live.shedBlocks[a.id] > 1 ? "s" : ""}</span>
          )}
        </Tag>
      ))}
    </>
  );
}

/** Tie-line reading: actual flow and angle, with a dial of the two areas' rotor angles (area 2 as the reference). */
export function TieReading() {
  useLive((s) => s.frame);
  const sc = useSim((s) => s.scenario);
  const derived = sc.tie_lines?.[0]?.X12_pu != null;
  const p = live.p12tot;
  const d = live.d12;
  const dir = Math.abs(p) < 0.05 ? "" : p > 0 ? " 1 → 2" : " 2 → 1";
  const r = 15;
  const a = (Math.max(-80, Math.min(80, d)) * Math.PI) / 180;
  return (
    <span className="tie-read">
      {/* with a given P_s (Example C) there is no schedule, so the flow is the ΔP₁₂ already in the tag */}
      {derived && <span className="scene-tag__live">Flow {Math.abs(p).toFixed(1)} MW{dir}</span>}
      <svg className="tie-read__dial" viewBox="-18 -18 36 21" width={54} height={32} aria-hidden>
        <path d={`M${-r},0 A${r},${r} 0 0 1 ${r},0`} className="tie-read__arc" />
        <line x1={0} y1={0} x2={0} y2={-r} className="tie-read__ref" />
        <line x1={0} y1={0} x2={r * Math.sin(a)} y2={-r * Math.cos(a)} className="tie-read__hand" />
      </svg>
      <span className="scene-tag__live" title={derived ? "Tie angle δ₁₂ = δ₁₂,₀ + ΔP₁₂/Pₛ" : "Example C gives Pₛ, not the line: this is the change from the scheduled angle, ΔP₁₂/Pₛ"}>
        {derived ? "δ₁₂" : "Δδ₁₂"} {d >= 0 ? "+" : "−"}{Math.abs(d).toFixed(2)}°
      </span>
    </span>
  );
}

/** Helper for Station: the load-drop and tie flows need the scene's own curves, so Station builds them. */
export function useFlowCurve(points: [number, number, number][], deps: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => curveOf(points), deps);
}
