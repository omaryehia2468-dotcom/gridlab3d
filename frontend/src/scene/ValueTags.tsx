/* 02 Run: the values each machine runs with, shown on top of it. Display only: values are set on 01 Setup.
   Shown for the selected unit (unit chips) and its area. While a part is selected its own selection tag carries
   the values, so these labels step back, like the other contextual labels. */
import { Fragment, useContext, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { partParams, useParams } from "../sim/params";
import { PARAMS, PARTS, type PartId } from "../data/parts";
import { anchorFor } from "./unit";
import { ANCHORS, AVR_CAB, FREQ_SENSOR, LFC_CAB, LOADS, VALVE } from "./layout";
import { OverlayContext, Tag } from "./overlay";

/* Screen-space declutter. With two areas or several bays the camera sits further back and the fixed anchors above
   crowd together, so value labels end up on top of each other or of the live status labels (LFC, AVR, tie line).
   A few times a second each value label is moved up or down, in whole label heights, to the nearest free place.
   Status labels never move; value labels are placed top to bottom so the result is stable. Display only.
   Measuring forces a layout, so it runs only when the camera, the canvas size or the set of labels changed,
   and once a second otherwise (live numbers change the labels' widths a little). */
const CHECK = 0.15; // s between change checks
const REFRESH = 1; // s, at the latest
const PAD = 3; // px between labels
type Box = { l: number; t: number; r: number; b: number };
const hit = (a: Box, b: Box) => a.l < b.r + PAD && b.l < a.r + PAD && a.t < b.b + PAD && b.t < a.b + PAD;

function Declutter() {
  const portal = useContext(OverlayContext);
  const acc = useRef(CHECK);
  const since = useRef(REFRESH);
  const last = useRef({ cam: new THREE.Matrix4(), w: 0, h: 0, n: -1 });
  useFrame(({ camera, size }, dt) => {
    acc.current += dt;
    since.current += dt;
    if (acc.current < CHECK || !portal?.current) return;
    acc.current = 0;
    const all = Array.from(portal.current.querySelectorAll<HTMLElement>(".scene-tag"));
    const L = last.current;
    const moved = !L.cam.equals(camera.matrixWorld) || L.w !== size.width || L.h !== size.height || L.n !== all.length;
    if (!moved && since.current < REFRESH) return;
    since.current = 0;
    L.cam.copy(camera.matrixWorld); L.w = size.width; L.h = size.height; L.n = all.length;
    const placed: Box[] = [];
    const vals: { el: HTMLElement; box: Box }[] = [];
    for (const el of all) {
      if (el.dataset.ctx === "0" || (el.dataset.occ === "1" && el.classList.contains("scene-tag--occ-hide"))) continue;
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const dy = Number(el.dataset.dy ?? 0);
      const box = { l: r.left, t: r.top - dy, r: r.right, b: r.bottom - dy };
      if (el.classList.contains("scene-tag--vals") || el.classList.contains("scene-tag--read")) vals.push({ el, box });
      else placed.push(box);
    }
    vals.sort((a, b) => a.box.t - b.box.t || a.box.l - b.box.l);
    for (const { el, box } of vals) {
      const step = box.b - box.t + PAD;
      let dy = 0;
      for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
        const c = { l: box.l, r: box.r, t: box.t + k * step, b: box.b + k * step };
        if (!placed.some((p) => hit(c, p))) { dy = k * step; break; }
      }
      placed.push({ l: box.l, r: box.r, t: box.t + dy, b: box.b + dy });
      if (Number(el.dataset.dy ?? 0) !== dy) {
        el.dataset.dy = String(dy);
        el.style.transform = dy ? `translateY(${dy}px)` : "";
      }
    }
  });
  return null;
}

/* Where each label sits (unit 0; other bays and areas are shifted like the part's anchor). Spread so the labels
   around the generator end do not overlap: the AVR's values go above its cabinet's own label, the droop's in front
   of the speed pickup, low. The LFC cabinet's values go above its "LFC" label. */
const AT: Partial<Record<PartId, [number, number, number]>> = {
  speedChanger: [LFC_CAB.x, 2.9, LFC_CAB.z],
  agc: [LFC_CAB.x, 3.5, LFC_CAB.z],
  governor: [VALVE.x, 2.6, VALVE.z],
  turbine: [-2.05, 4.1, 0],
  rotor: [2.6, 3.5, 0],
  droop: [FREQ_SENSOR.x - 0.4, 1.4, FREQ_SENSOR.z + 0.9],
  exciter: [AVR_CAB.x, 2.9, AVR_CAB.z],
  load: [LOADS.x, 3.0, LOADS.z[1]],
};
const NAME: Partial<Record<PartId, string>> = {
  speedChanger: "Speed changer", agc: "AGC", governor: "Governor", turbine: "Turbine", rotor: "Generator",
  droop: "Droop", exciter: "AVR", load: "Load step", tieLine: "Tie line",
};

function sym(s: string) {
  const [base, sub] = s.split("_");
  return <i>{base}{sub && <sub>{sub}</sub>}</i>;
}
const fmt = (v: number, step: number) => v.toFixed(Math.max(0, -Math.floor(Math.log10(step))));

export function ValueTags() {
  const on = useLab((s) => s.valueTags);
  const selected = useLab((s) => s.selected);
  const hovered = useLab((s) => s.hovered);
  const unit = useLab((s) => s.unit);
  const sc = useSim((s) => s.scenario);
  const params = useParams(unit);
  const quiz = useLab((s) => s.quizParts);
  if (!on || selected || quiz) return null;
  const parts: PartId[] = ["speedChanger", "governor", "turbine", "rotor", "droop", "exciter", "load"];
  if (sc.module === "advanced") parts.push("agc");
  if ((sc.tie_lines?.length ?? 0) > 0) parts.push("tieLine");
  const avrOff = !(sc.units[unit]?.avr?.enabled ?? true);
  const lfcOff = !(sc.units[unit]?.primary_control ?? true);
  return (
    <>
      <Declutter />
      {parts.filter((id) => id !== hovered).map((id) => {
        const a = anchorFor(id, unit);
        const dz = a.c[1] - ANCHORS[id].c[1]; // the bay/area shift of this part
        const p = AT[id];
        const pos: [number, number, number] = p ? [p[0], p[1], p[2] + dz] : [a.c[0], a.h, a.c[1]];
        // the AVR has eight constants: its gain and the reference step are the ones a run is about
        // a tie line with a given Pₛ (Example C) has no line data: X₁₂ and P₁₂,₀ are left out, not shown as NaN
        const keys = id === "exciter" ? PARTS[id].params.slice(0, 2) : partParams(PARTS[id].params, sc);
        const off = (id === "exciter" && avrOff) || (id === "droop" && lfcOff);
        return (
          <Tag key={id} position={pos} className="scene-tag--vals" occlusion="dim">
            <span className="scene-tag__n">{NAME[id]}</span>
            {keys.map((k, i) => (
              <Fragment key={k}>
                {i > 0 && <span className="scene-tag__n" aria-hidden>·</span>}
                <span>{sym(PARAMS[k].symbol)} {fmt(params[k], PARAMS[k].step)}{PARAMS[k].unit ? ` ${PARAMS[k].unit}` : ""}</span>
              </Fragment>
            ))}
            {off && <span className="scene-tag__n">(off)</span>}
          </Tag>
        );
      })}
    </>
  );
}
