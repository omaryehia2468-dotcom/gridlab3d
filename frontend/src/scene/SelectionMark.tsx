import { useMemo } from "react";
import { Line } from "@react-three/drei";
import { useLab } from "../state/store";
import { partParams, useParams } from "../sim/params";
import { useSim } from "../sim/store";
import { PARTS, PARAMS, type PartId } from "../data/parts";
import { PER_UNIT, anchorFor, bayZ } from "./unit";
import { Tag } from "./overlay";
import { PALETTE } from "../styles/palette";
import { rich } from "../ui/Rich";

const BUTTER = PALETTE.butter;

/** A hand-drawn-looking ring on the floor (Exhibit A's pen mark, in Butterlight) + leader + label. */
/* the ring sits on whatever the part stands on: floor, or the top of the common baseplate (Station.tsx) */
const PLATE = { x0: -5.1, x1: 7.1, z0: -1.3, z1: 1.3, top: 0.25 };
const groundY = (c: [number, number], unit = 0) => {
  const z = c[1] - bayZ(unit); // each bay has its own baseplate (unit.tsx)
  return c[0] > PLATE.x0 && c[0] < PLATE.x1 && z > PLATE.z0 && z < PLATE.z1 ? PLATE.top + 0.03 : 0.04;
};

function penLoop(c: [number, number], r: [number, number], seed: number, unit: number): [number, number, number][] {
  const y = groundY(c, unit);
  const pts: [number, number, number][] = [];
  const turns = 1.12; // the stroke overshoots its start like a pen circle
  const n = 90;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * turns * Math.PI * 2 + seed;
    const wobble = 1 + 0.035 * Math.sin(t * 3 + seed * 5) + 0.02 * Math.sin(t * 7.3) + (i / n) * 0.05;
    pts.push([c[0] + Math.cos(t) * r[0] * wobble, y, c[1] + Math.sin(t) * r[1] * wobble]);
  }
  return pts;
}

function fmt(v: number) {
  return Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(v % 1 === 0 ? 1 : 2);
}

export function SelectionMark() {
  const selected = useLab((s) => s.selected);
  const hovered = useLab((s) => s.hovered);
  const unit = useLab((s) => s.unit);
  const hoveredUnit = useLab((s) => s.hoveredUnit);
  const nUnits = useSim((s) => s.scenario.units.length);
  const quiz = useLab((s) => s.quizParts); // game "spot the part": the circle stays, the name is hidden
  const params = useParams(unit);
  const a = selected ? anchorFor(selected, unit) : null;
  const loop = useMemo(() => (selected ? penLoop(anchorFor(selected, unit).c, anchorFor(selected, unit).r, selected.length, unit) : null), [selected, unit]);

  return (
    <>
      {selected && a && loop && (
        <group>
          <Line points={loop} color={BUTTER} lineWidth={3.5} />
          <Line
            points={[
              [a.c[0], groundY(a.c, unit), a.c[1]],
              [a.c[0], a.h - 0.25, a.c[1]],
            ]}
            color={BUTTER}
            lineWidth={1.5}
          />
          {quiz ? (
            <Tag position={[a.c[0], a.h, a.c[1]]} className="scene-tag--selected" occlusion="dim"><b>?</b></Tag>
          ) : (
            <Tag position={[a.c[0], a.h, a.c[1]]} className="scene-tag--selected" occlusion="dim">
              <b>N°{PARTS[selected].no}</b> {rich(PARTS[selected].name)}{nUnits > 1 && PER_UNIT.includes(selected) ? ` · U${unit + 1}` : ""}
              {partParams(PARTS[selected].params, useSim.getState().scenario).map((k) => (
                <span key={k} className="scene-tag__val">
                  {rich(PARAMS[k].symbol)} {fmt(params[k])} {PARAMS[k].unit}
                </span>
              ))}
            </Tag>
          )}
        </group>
      )}
      {!quiz && hovered && (hovered !== selected || hoveredUnit !== unit) && <HoverTag id={hovered} unit={hoveredUnit} />}
    </>
  );
}

function HoverTag({ id, unit }: { id: PartId; unit: number }) {
  const a = anchorFor(id, unit);
  return (
    <Tag position={[a.c[0], a.h, a.c[1]]} className="scene-tag--hover" occlusion="dim">
      N°{PARTS[id].no} {rich(PARTS[id].name)}
    </Tag>
  );
}
