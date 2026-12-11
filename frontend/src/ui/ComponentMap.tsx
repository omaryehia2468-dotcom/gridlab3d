/* 01 Setup: the station's components as one clickable figure. The power path runs left to right (speed changer →
   governor → turbine → generator → load), the droop feeds the speed back to the governor, the exciter/AVR sits on
   the generator, and in Advanced the AGC drives the speed changer and the tie line leaves the generator.
   Each box shows its key value now and a mark when any of its values differs from the preset. Clicking a box selects
   the same part id the station and the diagrams use, so the choice carries over to 02 Run. */
import type { ReactNode } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { unitArea, useEdited, useParams } from "../sim/params";
import { PARAMS, PARTS, type ParamKey, type PartId } from "../data/parts";
import { Sub } from "../diagram/LfcDiagram";

const W = 124, H = 74;
type Box = { id: PartId; x: number; y: number; name: string; key: ParamKey };
const MAIN: Box[] = [
  { id: "speedChanger", x: 12, y: 128, name: "Speed changer", key: "dPref_pu" },
  { id: "governor", x: 166, y: 128, name: "Governor", key: "Tg_s" },
  { id: "turbine", x: 320, y: 128, name: "Turbine", key: "Tt_s" },
  { id: "rotor", x: 474, y: 128, name: "Generator", key: "H_s" },
  { id: "load", x: 628, y: 128, name: "Load", key: "dPL_MW" },
  { id: "droop", x: 320, y: 250, name: "Droop", key: "R_pu" },
  { id: "exciter", x: 474, y: 12, name: "Exciter & AVR", key: "Ka" },
];
const AGC: Box = { id: "agc", x: 12, y: 12, name: "AGC", key: "Ki" };
const TIE: Box = { id: "tieLine", x: 628, y: 250, name: "Tie line", key: "Ps_pu" };

function SymSvg({ s }: { s: string }) {
  const [base, sub] = s.split("_");
  return <tspan className="cmap__sym">{base}{sub && <Sub>{sub}</Sub>}</tspan>;
}

const fmt = (v: number, step: number) => Number.isNaN(v) ? "…" : v.toFixed(Math.max(0, -Math.floor(Math.log10(step))));

function Arrow({ d, off }: { d: string; off?: boolean }) {
  return <path d={d} className={`cmap__line${off ? " is-off" : ""}`} markerEnd="url(#cmap-head)" />;
}

function BoxView({ b, current, onPick }: { b: Box; current: PartId; onPick: (id: PartId) => void }) {
  const unit = useLab((s) => s.unit);
  const params = useParams(unit);
  const edited = useEdited(unit);
  const sc = useSim((s) => s.scenario);
  const { u } = unitArea(sc, unit);
  const spec = PARAMS[b.key];
  const on = current === b.id;
  const changed = PARTS[b.id].params.some((k) => edited[k]);
  const off = (b.id === "droop" && !(u.primary_control ?? true)) || (b.id === "exciter" && !(u.avr?.enabled ?? true));
  return (
    <g
      className={`cmap__box${on ? " is-on" : ""}${off ? " is-off" : ""}`}
      role="button" tabIndex={0} aria-pressed={on}
      aria-label={`${b.name}${changed ? ", changed from preset" : ""}`}
      onClick={() => onPick(b.id)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(b.id); } }}
    >
      <rect x={b.x} y={b.y} width={W} height={H} className="cmap__rect" />
      <text x={b.x + 10} y={b.y + 18} className="cmap__no">N°{PARTS[b.id].no}</text>
      <text x={b.x + 10} y={b.y + 40} className="cmap__name">{b.name}</text>
      <text x={b.x + 10} y={b.y + 62} className="cmap__val">
        <SymSvg s={spec.symbol} /> = {fmt(params[b.key], spec.step)}{spec.unit ? ` ${spec.unit}` : ""}
      </text>
      {changed && <rect x={b.x + W - 14} y={b.y + 6} width={8} height={8} className="cmap__mark"><title>Changed from preset</title></rect>}
    </g>
  );
}

export function ComponentMap({ current, onPick }: { current: PartId; onPick: (id: PartId) => void }) {
  const sc = useSim((s) => s.scenario);
  const unit = useLab((s) => s.unit);
  const { u } = unitArea(sc, unit);
  const adv = sc.module === "advanced";
  const tie = (sc.tie_lines?.length ?? 0) > 0;
  const droopOff = !(u.primary_control ?? true);
  const avrOff = !(u.avr?.enabled ?? true);
  const boxes = [...MAIN, ...(adv ? [AGC] : []), ...(tie ? [TIE] : [])];
  const label = (x: number, y: number, t: ReactNode) => <text x={x} y={y} className="cmap__lbl">{t}</text>;
  return (
    <div className="cmap-wrap">
    <svg className="cmap" viewBox="0 0 760 336" preserveAspectRatio="xMinYMin meet" role="group" aria-label="Station components: pick one to see and change its variables">
      <defs>
        <marker id="cmap-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" className="cmap__head" />
        </marker>
      </defs>
      {/* power path */}
      <Arrow d="M136,165 H164" />
      <Arrow d="M290,165 H318" />
      <Arrow d="M444,165 H472" />
      <Arrow d="M598,150 H626" />
      {label(448, 157, <>P<Sub>m</Sub></>)}
      {label(602, 142, <>P<Sub>e</Sub></>)}
      {/* droop feedback: generator speed → droop → governor */}
      <Arrow d="M536,202 V287 H446" off={droopOff} />
      <Arrow d="M320,287 H228 V204" off={droopOff} />
      {label(544, 246, "speed Δω")}
      {/* exciter → generator field */}
      <Arrow d="M536,86 V126" off={avrOff} />
      {label(544, 112, "field")}
      {adv && (<><Arrow d="M74,86 V126" />{label(82, 112, <>ΔP<Sub>ref</Sub></>)}</>)}
      {tie && <Arrow d="M598,184 H690 V248" />}
      {boxes.map((b) => <BoxView key={b.id} b={b} current={current} onPick={onPick} />)}
    </svg>
    </div>
  );
}
