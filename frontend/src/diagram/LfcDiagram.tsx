import { useId, type ReactNode } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { heqOf, unitArea, useParams } from "../sim/params";
import type { PartId } from "../data/parts";

/* Vector redraw of the lecture's LFC block diagrams, 06 Power Systems Control.pdf p.8 (notes p.6):
   (1) the complete loop of an isolated power station, (2) the equivalent loop with −ΔP_L(s) as input.
   Notation, signs, arrow directions and captions follow the page. The lecture leaves the "+" inputs of
   both summing junctions unmarked; they are drawn faint and flagged ‡.
   Every block is a button bound to the shared part id (3D ↔ diagram ↔ inspector). */

function fmt(v: number) {
  const r = Math.round(v * 1000) / 1000;
  return String(r);
}

/* Subscript by explicit baseline offset (SVG baseline-shift="sub" drops too far in Chromium and collides
   with the next symbol). The zero-width tspan restores the baseline for whatever follows. */
const ZWSP = String.fromCharCode(0x200b);
export function Sub({ children }: { children: ReactNode }) {
  return (
    <>
      <tspan dy={5} fontSize="74%">{children}</tspan>
      <tspan dy={-5}>{ZWSP}</tspan>
    </>
  );
}

export function Frac({ x, y, w, num, den, tight }: { x: number; y: number; w: number; num: ReactNode; den: ReactNode; tight?: boolean }) {
  return (
    <g className={`lfc-frac${tight ? " lfc-frac--tight" : ""}`}>
      <text x={x} y={y - 7} textAnchor="middle">{num}</text>
      <line x1={x - w / 2} x2={x + w / 2} y1={y} y2={y} className="lfc-bar" />
      <text x={x} y={y + 19} textAnchor="middle">{den}</text>
    </g>
  );
}

/* `units` (two-area diagrams): the unit indices this block stands for. A click selects the first of them, and the
   block lights only while the selected unit is one of them, so area 1's governor and area 2's stay distinct. */
export function Block({ id, x, y, w, h, children, caption, linked, units }: {
  id: PartId; x: number; y: number; w: number; h: number; children: ReactNode; caption?: ReactNode; linked?: PartId[]; units?: number[];
}) {
  const selected = useLab((s) => s.selected);
  const hovered = useLab((s) => s.hovered);
  const labUnit = useLab((s) => s.unit);
  const hoveredUnit = useLab((s) => s.hoveredUnit);
  const select0 = useLab((s) => s.select);
  const hover0 = useLab((s) => s.hover);
  const mine = (u: number | null | undefined) => !units || (u != null && units.includes(u));
  const select = (v: PartId | null) => select0(v, units?.[0]);
  const hover = (v: PartId | null) => hover0(v, units?.[0]);
  const on = (selected === id || (selected != null && linked?.includes(selected))) && mine(labUnit);
  const hot = hovered === id && mine(hoveredUnit);
  return (
    <g
      className={`lfc-block${on ? " is-on" : ""}${hot ? " is-hot" : ""}`}
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={`${typeof caption === "string" ? caption : id} block`}
      onClick={() => select(on ? null : id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(on ? null : id);
        }
      }}
      onPointerEnter={() => hover(id)}
      onPointerLeave={() => hover(null)}
    >
      <rect x={x} y={y} width={w} height={h} className="lfc-rect" />
      {children}
      {caption && (
        <text x={x + w / 2} y={y + h + 17} textAnchor="middle" className="lfc-caption">{caption}</text>
      )}
    </g>
  );
}

export function Sum({ id, cx, cy, label, units }: { id: PartId; cx: number; cy: number; label: string; units?: number[] }) {
  const selected = useLab((s) => s.selected);
  const labUnit = useLab((s) => s.unit);
  const select0 = useLab((s) => s.select);
  const hover0 = useLab((s) => s.hover);
  const on = selected === id && (!units || units.includes(labUnit));
  const select = (v: PartId | null) => select0(v, units?.[0]);
  const hover = (v: PartId | null) => hover0(v, units?.[0]);
  return (
    <g
      className={`lfc-sum${on ? " is-on" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={() => select(on ? null : id)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select(on ? null : id))}
      onPointerEnter={() => hover(id)}
      onPointerLeave={() => hover(null)}
    >
      <circle cx={cx} cy={cy} r={16} className="lfc-rect" />
    </g>
  );
}

export const W = (p: string) => `M${p}`;
export { fmt };

/** `size="class"` is the classroom projection view: same drawing, larger type and strokes (see DiagramDialog). */
export function LfcDiagram({ size = "panel" }: { size?: "panel" | "class" }) {
  const uid = useId().replace(/:/g, "");
  const arr = `url(#arr-${uid})`;
  const numeric = useLab((s) => s.numeric);
  const unit = useLab((s) => s.unit);
  const p = useParams(unit);
  const sc = useSim((s) => s.scenario);
  const selected = useLab((s) => s.selected);
  const select = useLab((s) => s.select);
  const { a: area } = unitArea(sc, unit);
  // rotor block uses the area's equivalent inertia on the common base (= H for a single unit on its own base)
  const twoH = fmt(2 * heqOf(sc, area.id));
  const loadOn = selected === "load";

  return (
    <div className={`lfc lfc--${size}`}>
      <svg viewBox="0 0 720 250" className="lfc-svg" role="group" aria-labelledby={`t1-${uid}`}>
        <title id={`t1-${uid}`}>Complete block diagram of the LFC of an isolated power station</title>
        <defs>
          <marker id={`arr-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="lfc-head" />
          </marker>
        </defs>
        {/* input ΔP_ref(s) */}
        <g className={`lfc-sig${selected === "speedChanger" ? " is-on" : ""}`} role="button" tabIndex={0} aria-label="ΔP_ref input (speed changer)"
          onClick={() => select(selected === "speedChanger" ? null : "speedChanger")}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select("speedChanger"))}>
          <text x={6} y={98} className="lfc-sym">ΔP<Sub>ref</Sub>(s)</text>
          <path d={W("8,110 L87,110")} className="lfc-line" markerEnd={arr} />
          {numeric && <text x={10} y={130} className="lfc-num">= {fmt(p.dPref_pu)} pu</text>}
        </g>
        <Sum id="speedChanger" cx={105} cy={110} label="Summing junction Σ1" />
        <text x={80} y={104} className="lfc-plus" aria-hidden>+‡</text>
        <text x={90} y={146} className="lfc-sign">−</text>
        <text x={128} y={100} className="lfc-sym">ΔP<Sub>g</Sub></text>
        <path d={W("121,110 L168,110")} className="lfc-line" markerEnd={arr} />

        <Block id="governor" x={170} y={82} w={100} h={56} caption="Governor">
          <Frac x={220} y={110} w={78} num="1" den={numeric ? <>1 + {fmt(p.Tg_s)}s</> : <>1 + τ<Sub>g</Sub>s</>} />
        </Block>
        <text x={282} y={100} className="lfc-sym">ΔP<Sub>V</Sub></text>
        <path d={W("270,110 L318,110")} className="lfc-line" markerEnd={arr} />

        <Block id="turbine" x={320} y={82} w={100} h={56} caption="Turbine">
          <Frac x={370} y={110} w={78} num="1" den={numeric ? <>1 + {fmt(p.Tt_s)}s</> : <>1 + τ<Sub>T</Sub>s</>} />
        </Block>
        <text x={432} y={100} className="lfc-sym">ΔP<Sub>m</Sub></text>
        <path d={W("420,110 L472,110")} className="lfc-line" markerEnd={arr} />

        <Sum id="rotor" cx={490} cy={110} label="Summing junction Σ2 (power balance)" />
        <text x={462} y={104} className="lfc-plus" aria-hidden>+‡</text>
        <g className={`lfc-sig${loadOn ? " is-on" : ""}`} role="button" tabIndex={0} aria-label="ΔP_L load disturbance"
          onClick={() => select(loadOn ? null : "load")}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select("load"))}>
          <text x={490} y={30} textAnchor="middle" className="lfc-sym">ΔP<Sub>L</Sub>(s)</text>
          <path d={W("490,40 L490,92")} className="lfc-line" markerEnd={arr} />
          {numeric && <text x={500} y={60} className="lfc-num">{fmt(p.dPL_MW)} MW</text>}
        </g>
        <text x={474} y={84} className="lfc-sign">−</text>
        <path d={W("506,110 L538,110")} className="lfc-line" markerEnd={arr} />

        <Block id="rotor" x={540} y={82} w={110} h={56} caption="Rotating mass and load">
          <Frac x={595} y={110} w={86} num="1" den={numeric ? <>{twoH}s + {fmt(p.D_pu)}</> : <>2Hs + L</>} />
        </Block>
        <path d={W("650,110 L714,110")} className="lfc-line" markerEnd={arr} />
        <text x={668} y={98} className="lfc-sym">ΔΩ(s)</text>
        <circle cx={676} cy={110} r={3} className="lfc-dot" />

        {/* feedback 1/R, drawn right-to-left along the bottom as on the page */}
        <path d={W("676,110 L676,206 L412,206")} className="lfc-line" markerEnd={arr} />
        <Block id="droop" x={340} y={182} w={70} h={48}>
          <Frac x={375} y={206} w={34} num="1" den={numeric ? <>{fmt(p.R_pu)}</> : <>R</>} />
        </Block>
        <path d={W("340,206 L105,206 L105,128")} className="lfc-line" markerEnd={arr} />
      </svg>

      <p className="lfc-sub">The block diagram of LFC with −ΔP<sub>L</sub>(s) as input and ΔΩ(s) as output</p>
      <svg viewBox="0 0 720 215" className="lfc-svg" role="group" aria-labelledby={`t2-${uid}`}>
        <title id={`t2-${uid}`}>Equivalent LFC diagram with −ΔP_L(s) as input</title>
        <g className={`lfc-sig${loadOn ? " is-on" : ""}`} role="button" tabIndex={0} aria-label="−ΔP_L input"
          onClick={() => select(loadOn ? null : "load")}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select("load"))}>
          <text x={6} y={60} className="lfc-sym">−ΔP<Sub>L</Sub>(s)</text>
          <path d={W("100,70 L192,70")} className="lfc-line" markerEnd={arr} />
        </g>
        <Sum id="rotor" cx={210} cy={70} label="Summing junction" />
        <text x={184} y={64} className="lfc-plus" aria-hidden>+‡</text>
        <text x={194} y={106} className="lfc-sign">−</text>
        <path d={W("226,70 L328,70")} className="lfc-line" markerEnd={arr} />
        <Block id="rotor" x={330} y={42} w={110} h={56}>
          <Frac x={385} y={70} w={86} num="1" den={numeric ? <>{twoH}s + {fmt(p.D_pu)}</> : <>2Hs + L</>} />
        </Block>
        <path d={W("440,70 L714,70")} className="lfc-line" markerEnd={arr} />
        <text x={650} y={58} className="lfc-sym">ΔΩ(s)</text>
        <circle cx={600} cy={70} r={3} className="lfc-dot" />
        <path d={W("600,70 L600,176 L482,176")} className="lfc-line" markerEnd={arr} />
        <Block id="droop" x={280} y={150} w={200} h={52} linked={["governor", "turbine"]}>
          <Frac
            x={380} y={176} w={178} num="1" tight={numeric}
            den={numeric ? <>{fmt(p.R_pu)}(1 + {fmt(p.Tg_s)}s)(1 + {fmt(p.Tt_s)}s)</> : <>R(1 + τ<Sub>g</Sub>s)(1 + τ<Sub>T</Sub>s)</>}
          />
        </Block>
        <path d={W("280,176 L210,176 L210,88")} className="lfc-line" markerEnd={arr} />
      </svg>
      <p className="lfc-foot">
        ‡ These inputs are unsigned on the standard drawing; read as +.
        L is the load-damping constant (L ≡ D in the notes).
      </p>
    </div>
  );
}
