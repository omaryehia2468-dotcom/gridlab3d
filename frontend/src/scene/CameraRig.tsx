import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useLab } from "../state/store";
import { anchorFor, bayZ, spanZ, BAY } from "./unit";
import { useSim } from "../sim/store";
import { reducedMotion } from "./spin";

/* Composition of the hero video's final frame: 3/4 view from the front-left, slightly above, upper
   casing lifted, front stage disk at left and shaft end at right. The lab opens here. */
export const HERO_VIEW = { pos: new THREE.Vector3(-14.6, 7.3, 15.9), target: new THREE.Vector3(-1.4, 1.9, 0) };
/* Whole station in frame: valve and LFC cabinet at left through loads A–C at right. */
export const STATION_VIEW = { pos: new THREE.Vector3(-9.2, 15.5, 28.5), target: new THREE.Vector3(1.9, 0.9, -1.2) };
const FOCUS_DIR = new THREE.Vector3(-0.5, 0.42, 0.76).normalize();

/** Station framing for n generating units: the target moves to the middle of the bays and the camera backs off
    along the same direction so every bay, the common bus and the loads stay in frame (auto-fit, M3). */
export function stationView(n: number, aspect = 1.6) {
  const target = STATION_VIEW.target.clone();
  target.z += bayZ(n - 1) / 2;
  // portrait / narrow viewports (phones) need more distance for the station's horizontal extent
  const narrow = aspect < 1 ? 1.35 / aspect : Math.max(1, 1.2 / aspect);
  const scale = (1 + (0.2 * spanZ(n)) / BAY) * narrow;
  const pos = target.clone().addScaledVector(STATION_VIEW.pos.clone().sub(STATION_VIEW.target), scale);
  return { pos, target };
}

export function CameraRig({ view }: { view: "hero" | "station" }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const selected = useLab((s) => s.selected);
  const unit = useLab((s) => s.unit);
  const nUnits = useSim((s) => s.scenario.units.length);
  const nonce = useLab((s) => s.viewNonce);
  const introNonce = useLab((s) => s.introNonce);
  const goal = useRef({ pos: HERO_VIEW.pos.clone(), target: HERO_VIEW.target.clone(), active: false });
  const reduce = useRef(reducedMotion());

  // first frame: sit exactly on the hero composition (or jump straight to a deep-linked view)
  useEffect(() => {
    const s = useLab.getState();
    const g = goal.current;
    if (s.selected || view === "station") {
      if (s.selected) {
        const a = anchorFor(s.selected, s.unit);
        g.target.set(...a.focus);
        g.pos.copy(g.target).addScaledVector(FOCUS_DIR, a.dist);
      } else {
        const v = stationView(useSim.getState().scenario.units.length, size.width / size.height);
        g.pos.copy(v.pos);
        g.target.copy(v.target);
      }
      camera.position.copy(g.pos);
      camera.lookAt(g.target);
      if (controls) controls.target.copy(g.target);
    } else {
      camera.position.copy(HERO_VIEW.pos);
      camera.lookAt(HERO_VIEW.target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, controls]);

  // back to the intro: snap (the hero covers the stage) so Enter opens on the video's final-frame composition again
  useEffect(() => {
    if (introNonce === 0) return;
    const g = goal.current;
    g.pos.copy(HERO_VIEW.pos);
    g.target.copy(HERO_VIEW.target);
    g.active = false;
    camera.position.copy(HERO_VIEW.pos);
    if (controls) {
      controls.target.copy(HERO_VIEW.target);
      controls.update();
    } else camera.lookAt(HERO_VIEW.target);
  }, [introNonce, camera, controls]);

  useEffect(() => {
    if (!controls) return;
    const stop = () => (goal.current.active = false);
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [controls]);

  useEffect(() => {
    const g = goal.current;
    if (selected) {
      const a = anchorFor(selected, unit);
      g.target.set(...a.focus);
      g.pos.copy(g.target).addScaledVector(FOCUS_DIR, a.dist);
    } else {
      const v = view === "hero" ? HERO_VIEW : stationView(nUnits, size.width / size.height);
      g.pos.copy(v.pos);
      g.target.copy(v.target);
    }
    g.active = true;
  }, [selected, unit, nonce, view, nUnits, size]);

  /* The analysis drawer overlays the bottom of the stage. Shift the projection centre up into the visible part
     (camera.setViewOffset on a taller virtual frame) so the station stays centred above the drawer. Desktop only:
     below 900 px the drawer flows under the stage instead of over it. */
  const shift = useRef({ cur: 0, applied: -1 });
  useFrame((_, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const el = document.querySelector<HTMLElement>(".drawer");
    const want = useLab.getState().phase === "lab" && el && window.innerWidth > 900 ? el.offsetHeight : 0;
    const sh = shift.current;
    sh.cur = reduce.current ? want : THREE.MathUtils.damp(sh.cur, want, 6, dt);
    if (Math.abs(sh.cur - want) < 0.5) sh.cur = want;
    if (Math.abs(sh.cur - sh.applied) >= 0.5) {
      // three.js maps the camera's fov onto the "full" frame and renders the sub-window. A full frame the size of the
      // visible area above the drawer (H − 0.6·D), with the canvas-sized sub-window around it, fits the station that
      // filled H pixels into that area, centred there. aspect = fullWidth / fullHeight = canvas aspect.
      if (sh.cur < 0.5) {
        cam.clearViewOffset();
        cam.aspect = size.width / size.height;
      } else {
        const H = size.height;
        const vis = Math.max(H - 0.6 * sh.cur, H * 0.35);
        const k = vis / H;
        const fullW = size.width * k;
        const fullH = H * k;
        const offX = (fullW - size.width) / 2;
        const offY = fullH / 2 - (H - sh.cur) / 2;
        cam.aspect = fullW / fullH;
        cam.setViewOffset(fullW, fullH, offX, offY, size.width, H);
      }
      cam.updateProjectionMatrix();
      sh.applied = sh.cur;
    }
  });
  useEffect(() => {
    shift.current.applied = -1; // re-apply after a resize
  }, [size]);

  useFrame((_, dt) => {
    const g = goal.current;
    if (!g.active || !controls) return;
    if (reduce.current) {
      camera.position.copy(g.pos);
      controls.target.copy(g.target);
      g.active = false;
    } else {
      const k = 1 - Math.exp(-3.6 * dt); // critically damped-feeling ease-out, frame-rate independent
      camera.position.lerp(g.pos, k);
      controls.target.lerp(g.target, k);
      if (camera.position.distanceToSquared(g.pos) < 1e-4) g.active = false;
    }
    controls.update();
  });
  return null;
}
