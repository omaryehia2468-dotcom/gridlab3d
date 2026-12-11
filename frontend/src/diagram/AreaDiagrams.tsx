import { useId, type CSSProperties } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { betaOf, heqOf, tiePs } from "../sim/params";
import { Block, Frac, LfcDiagram, Sub, Sum, W, fmt } from "./LfcDiagram";
import type { Scenario } from "../api/client";

/* Advanced diagrams (M5), redrawn from 06 Power Systems Control.pdf:
   - AgcDiagram: AGC in a single-area system, p.21 (printed 16)
   - TwoAreaDiagram: two areas with primary control, p.23 (printed 18); with AGC (ACE, B_i, K_I/s), p.27 (printed 22)
   Same grammar as the p.8 redraw (LfcDiagram). Signs the page leaves unwritten are drawn as the only stable
   reading and flagged: K_I/s enters negatively; ΔP₂₁ = −ΔP₁₂ in ACE₂. */

function Head({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" className="lfc-head" />
      </marker>
    </defs>
  );
}

/** Values for one area: its first unit's governor, turbine and droop, and the area's equivalent inertia and damping. */
function areaVals(sc: Scenario, k: number) {
  const a = sc.areas[k];
  const units = sc.units.map((u, i) => ({ u, i })).filter((x) => x.u.area_id === a.id);
  const u = units[0].u;
  return {
    a, u, idx: units.map((x) => x.i), many: units.length > 1,
    twoH: fmt(2 * heqOf(sc, a.id)), D: fmt(a.D_pu), Tg: fmt(u.Tg_s), Tt: fmt(u.Tt_s),
    R: fmt((u.R_pu_own * sc.base_mva) / u.rating_mva), Ki: fmt(a.Ki ?? 0), B: fmt(a.bias_B_pu ?? betaOf(sc, a.id)),
  };
}

export function AgcDiagram({ size = "panel" }: { size?: "panel" | "class" }) {
  const uid = useId().replace(/:/g, "");
  const arr = `url(#arr-${uid})`;
  const numeric = useLab((s) => s.numeric);
  const sc = useSim((s) => s.scenario);
  const v = areaVals(sc, 0);
  return (
    <div className={`lfc lfc--${size}`} style={{ "--ar": 2.2 } as CSSProperties}>
      <svg viewBox="0 0 720 300" className="lfc-svg" role="group" aria-labelledby={`ta-${uid}`}>
        <title id={`ta-${uid}`}>AGC in a single-area system</title>
        <Head id={`arr-${uid}`} />
        <text x={6} y={98} className="lfc-sym">ΔP<Sub>ref</Sub>(s)</text>
        <path d={W("8,110 L87,110")} className="lfc-line" markerEnd={arr} />
        <Sum id="speedChanger" cx={105} cy={110} label="Summing junction Σ1" />
        <text x={70} y={100} className="lfc-plus" aria-hidden>+‡</text>
        <text x={112} y={146} className="lfc-sign">−</text>
        <text x={54} y={140} className="lfc-sign">−†</text>
        <path d={W("121,110 L168,110")} className="lfc-line" markerEnd={arr} />
        <Block id="governor" x={170} y={82} w={100} h={56} caption="Governor">
          <Frac x={220} y={110} w={78} num="1" den={numeric ? <>1 + {v.Tg}s</> : <>1 + τ<Sub>g</Sub>s</>} />
        </Block>
        <text x={282} y={100} className="lfc-sym">ΔP<Sub>V</Sub></text>
        <path d={W("270,110 L318,110")} className="lfc-line" markerEnd={arr} />
        <Block id="turbine" x={320} y={82} w={100} h={56} caption="Turbine">
          <Frac x={370} y={110} w={78} num="1" den={numeric ? <>1 + {v.Tt}s</> : <>1 + τ<Sub>T</Sub>s</>} />
        </Block>
        <text x={432} y={100} className="lfc-sym">ΔP<Sub>m</Sub></text>
        <path d={W("420,110 L472,110")} className="lfc-line" markerEnd={arr} />
        <Sum id="rotor" cx={490} cy={110} label="Summing junction Σ2" />
        <text x={490} y={30} textAnchor="middle" className="lfc-sym">−ΔP<Sub>L</Sub>(s)</text>
        <path d={W("490,40 L490,92")} className="lfc-line" markerEnd={arr} />
        <path d={W("506,110 L538,110")} className="lfc-line" markerEnd={arr} />
        <Block id="rotor" x={540} y={82} w={110} h={56} caption="Rotating mass + load">
          <Frac x={595} y={110} w={86} num="1" den={numeric ? <>{v.twoH}s + {v.D}</> : <>2Hs + L</>} />
        </Block>
        <path d={W("650,110 L714,110")} className="lfc-line" markerEnd={arr} />
        <text x={668} y={98} className="lfc-sym">ΔΩ(s)</text>
        <circle cx={676} cy={110} r={3} className="lfc-dot" />
        {/* droop feedback */}
        <path d={W("676,110 L676,196 L412,196")} className="lfc-line" markerEnd={arr} />
        <Block id="droop" x={340} y={172} w={70} h={48}>
          <Frac x={375} y={196} w={34} num="1" den={numeric ? <>{v.R}</> : <>R</>} />
        </Block>
        <path d={W("340,196 L105,196 L105,128")} className="lfc-line" markerEnd={arr} />
        {/* integral (AGC) feedback, outermost loop as on p.21 */}
        <path d={W("676,196 L676,262 L412,262")} className="lfc-line" markerEnd={arr} />
        <Block id="agc" x={340} y={238} w={70} h={48}>
          <Frac x={375} y={262} w={34} num={numeric ? <>{v.Ki}</> : <>K<Sub>I</Sub></>} den="s" />
        </Block>
        <path d={W("340,262 L84,262 L84,134 L92,122")} className="lfc-line" markerEnd={arr} />
      </svg>
      <p className="lfc-foot">
        † The sign of the K<sub>I</sub>/s path is not written on the standard drawing;
        it is drawn negative, the only stable reading. ‡ unsigned on the page, read as +. K<sub>I</sub> is not
        given (illustrative).
      </p>
    </div>
  );
}

export function TwoAreaDiagram({ size = "panel" }: { size?: "panel" | "class" }) {
  const uid = useId().replace(/:/g, "");
  const arr = `url(#arr-${uid})`;
  const numeric = useLab((s) => s.numeric);
  const sc = useSim((s) => s.scenario);
  const agc = sc.areas.some((a) => a.agc_enabled);
  const tie = sc.tie_lines?.[0];
  const conv = tie?.convention ?? "lecture_pu_speed";
  const A = [areaVals(sc, 0), areaVals(sc, 1)];
  // x positions: [ACE Σ, K_I/s] only with AGC; then Σ1, governor, turbine, Σ2, rotor
  const x0 = agc ? 150 : 40;
  const X = { sum1: x0 + 40, gov: x0 + 80, tur: x0 + 222, sum2: x0 + 372, rot: x0 + 412 };
  const out = X.rot + 210;
  const tieX = out - 40;
  const rows = [130, 330];

  const row = (k: 0 | 1) => {
    const y = rows[k];
    const v = A[k];
    const n = k + 1;
    const fbY = k === 0 ? y - 58 : y + 58; // 1/R loop: above area 1, below area 2 (as on pp.23, 27)
    const bY = k === 0 ? y - 106 : y + 100; // B_i loop, outermost
    return (
      <g key={k}>
        {agc ? (
          <>
            <Sum id="agc" cx={40} cy={y} label={`ACE ${n} summing junction`} units={v.idx} />
            <text x={34} y={k === 0 ? y + 38 : y - 26} textAnchor="end" className="lfc-sym">ACE<Sub>{n}</Sub></text>
            <path d={W(`56,${y} L74,${y}`)} className="lfc-line" markerEnd={arr} />
            <Block id="agc" x={76} y={y - 24} w={58} h={48} units={v.idx}>
              <Frac x={105} y={y} w={40} num={numeric ? <>{v.Ki}</> : <>K<Sub>I{n}</Sub></>} den="s" />
            </Block>
            <path d={W(`134,${y} L${X.sum1 - 18},${y}`)} className="lfc-line" markerEnd={arr} />
            <text x={X.sum1 - 30} y={y - 8} className="lfc-sign">−†</text>
          </>
        ) : (
          <>
            <text x={0} y={y - 12} className="lfc-sym">ΔP<Sub>ref{n}</Sub></text>
            <path d={W(`2,${y} L${X.sum1 - 18},${y}`)} className="lfc-line" markerEnd={arr} />
          </>
        )}
        <Sum id="speedChanger" cx={X.sum1} cy={y} label={`Σ1, area ${n}`} units={v.idx} />
        <text x={X.sum1 + 8} y={k === 0 ? y - 22 : y + 34} className="lfc-sign">−</text>
        <path d={W(`${X.sum1 + 16},${y} L${X.gov - 2},${y}`)} className="lfc-line" markerEnd={arr} />
        <Block id="governor" x={X.gov} y={y - 24} w={92} h={48} units={v.idx}>
          <Frac x={X.gov + 46} y={y} w={74} num="1" den={numeric ? <>1 + {v.Tg}s</> : <>1 + τ<Sub>g{n}</Sub>s</>} />
        </Block>
        <text x={X.gov + 96} y={y - 8} className="lfc-sym">ΔP<Sub>V{n}</Sub></text>
        <path d={W(`${X.gov + 92},${y} L${X.tur - 2},${y}`)} className="lfc-line" markerEnd={arr} />
        <Block id="turbine" x={X.tur} y={y - 24} w={92} h={48} units={v.idx}>
          <Frac x={X.tur + 46} y={y} w={74} num="1" den={numeric ? <>1 + {v.Tt}s</> : <>1 + τ<Sub>T{n}</Sub>s</>} />
        </Block>
        <text x={X.tur + 96} y={y - 8} className="lfc-sym">ΔP<Sub>m{n}</Sub></text>
        <path d={W(`${X.tur + 92},${y} L${X.sum2 - 18},${y}`)} className="lfc-line" markerEnd={arr} />
        <Sum id="rotor" cx={X.sum2} cy={y} label={`Σ2, area ${n}`} units={v.idx} />
        {/* ΔP_L enters from outside the pair of rows, ΔP12 from the middle */}
        <text x={X.sum2 + 6} y={k === 0 ? y - 40 : y + 54} className="lfc-sym">ΔP<Sub>L{n}</Sub>(s)</text>
        <path d={W(k === 0 ? `${X.sum2},${y - 36} L${X.sum2},${y - 18}` : `${X.sum2},${y + 36} L${X.sum2},${y + 18}`)} className="lfc-line" markerEnd={arr} />
        <text x={X.sum2 - 16} y={k === 0 ? y - 20 : y + 32} className="lfc-sign">−</text>
        <text x={X.sum2 + 8} y={k === 0 ? y + 32 : y - 20} className="lfc-sign">{k === 0 ? "−" : "+"}</text>
        <path d={W(`${X.sum2 + 16},${y} L${X.rot - 2},${y}`)} className="lfc-line" markerEnd={arr} />
        <Block id="rotor" x={X.rot} y={y - 24} w={104} h={48} units={v.idx}>
          <Frac x={X.rot + 52} y={y} w={88} num="1" den={numeric ? <>{v.twoH}s + {v.D}</> : <>2H<Sub>{n}</Sub>s + D<Sub>{n}</Sub></>} />
        </Block>
        <path d={W(`${X.rot + 104},${y} L${out + 30},${y}`)} className="lfc-line" markerEnd={arr} />
        <text x={out - 6} y={y - 10} className="lfc-sym">ΔΩ<Sub>{n}</Sub>(s)</text>
        <circle cx={tieX - 40} cy={y} r={3} className="lfc-dot" />
        {/* droop feedback */}
        <path d={W(`${tieX - 40},${y} L${tieX - 40},${fbY} L${X.tur + 86},${fbY}`)} className="lfc-line" markerEnd={arr} />
        <Block id="droop" x={X.tur + 22} y={fbY - 23} w={62} h={46} units={v.idx}>
          <Frac x={X.tur + 53} y={fbY} w={30} num="1" den={numeric ? <>{v.R}</> : <>R<Sub>{n}</Sub></>} tight />
        </Block>
        <path d={W(`${X.tur + 22},${fbY} L${X.sum1},${fbY} L${X.sum1},${k === 0 ? y - 18 : y + 18}`)} className="lfc-line" markerEnd={arr} />
        {agc && (
          <>
            <circle cx={tieX - 20} cy={y} r={3} className="lfc-dot" />
            <path d={W(`${tieX - 20},${y} L${tieX - 20},${bY} L${X.gov + 70},${bY}`)} className="lfc-line" markerEnd={arr} />
            <Block id="agc" x={X.gov + 14} y={bY - 18} w={54} h={36} units={v.idx}>
              <text x={X.gov + 41} y={bY + 6} textAnchor="middle" className="lfc-sym">{numeric ? v.B : <>B<Sub>{n}</Sub></>}</text>
            </Block>
            <path d={W(`${X.gov + 14},${bY} L40,${bY} L40,${k === 0 ? y - 18 : y + 18}`)} className="lfc-line" markerEnd={arr} />
          </>
        )}
      </g>
    );
  };

  const mid = (rows[0] + rows[1]) / 2;
  return (
    <div className={`lfc lfc--${size}`} style={{ "--ar": 1.8 } as CSSProperties}>
      <svg viewBox={`0 0 ${out + 40} 460`} className="lfc-svg" role="group" aria-labelledby={`tt-${uid}`}>
        <title id={`tt-${uid}`}>{agc ? "AGC for a two-area system" : "Two-area system with primary control"}</title>
        <Head id={`arr-${uid}`} />
        {row(0)}
        {row(1)}
        {/* tie line: Σ(ΔΩ1 − ΔΩ2) → P_s/s → ΔP12 into both Σ2 (and both ACE with AGC) */}
        <circle cx={tieX} cy={rows[0]} r={3} className="lfc-dot" />
        <circle cx={tieX} cy={rows[1]} r={3} className="lfc-dot" />
        <path d={W(`${tieX},${rows[0]} L${tieX},${mid - 16}`)} className="lfc-line" markerEnd={arr} />
        <path d={W(`${tieX},${rows[1]} L${tieX},${mid + 16}`)} className="lfc-line" markerEnd={arr} />
        <Sum id="tieLine" cx={tieX} cy={mid} label="Tie-line speed-difference junction" />
        <text x={tieX + 8} y={mid - 20} className="lfc-sign">+</text>
        <text x={tieX + 8} y={mid + 32} className="lfc-sign">−</text>
        <path d={W(`${tieX - 16},${mid} L${tieX - 58},${mid}`)} className="lfc-line" markerEnd={arr} />
        <Block id="tieLine" x={tieX - 128} y={mid - 22} w={68} h={44}>
          <Frac x={tieX - 94} y={mid} w={44} tight num={numeric ? <>{Number.isNaN(tiePs(sc)) ? "Pₛ" : fmt(tiePs(sc))}{conv === "physical_per_rad" ? "·ωₛ" : ""}</> : <>P<Sub>s</Sub>{conv === "physical_per_rad" && <>ω<Sub>s</Sub></>}</>} den="s" />
        </Block>
        <path d={W(`${tieX - 128},${mid} L${X.sum2},${mid}`)} className="lfc-line" />
        <circle cx={X.sum2} cy={mid} r={3} className="lfc-dot" />
        <text x={X.sum2 + 8} y={mid - 8} className="lfc-sym">ΔP<Sub>12</Sub></text>
        <path d={W(`${X.sum2},${mid} L${X.sum2},${rows[0] + 18}`)} className="lfc-line" markerEnd={arr} />
        <path d={W(`${X.sum2},${mid} L${X.sum2},${rows[1] - 18}`)} className="lfc-line" markerEnd={arr} />
        {agc && (
          <>
            <path d={W(`${X.sum2},${mid} L40,${mid}`)} className="lfc-line" />
            <circle cx={40} cy={mid} r={3} className="lfc-dot" />
            <path d={W(`40,${mid} L40,${rows[0] + 18}`)} className="lfc-line" markerEnd={arr} />
            <path d={W(`40,${mid} L40,${rows[1] - 18}`)} className="lfc-line" markerEnd={arr} />
            <text x={46} y={rows[0] + 32} className="lfc-sign">+</text>
            <text x={46} y={rows[1] - 20} className="lfc-sign">−‡</text>
            <text x={18} y={rows[0] - 22} className="lfc-sign">+</text>
            <text x={18} y={rows[1] + 32} className="lfc-sign">+</text>
          </>
        )}
      </svg>
      <p className="lfc-foot">
        {agc ? "Two-area system with AGC." : "Two-area system with primary control."}
        {" "}Tie-line block: {conv === "lecture_pu_speed" ? "Pₛ/s on per-unit speed, as drawn" : "physical reading Pₛ·ωₛ/s"}; convention unverified (AMB-12, transients only).
        {agc && <> † K<sub>I</sub>/s enters negatively, the only stable reading. ‡ ACE₂ uses ΔP₂₁ = −ΔP₁₂. K<sub>I</sub> is illustrative; B<sub>i</sub> = β<sub>i</sub> unless set.</>}
        {(A[0].many || A[1].many) && <> Several units in one area: the governor, turbine and 1/R blocks show the area's first unit.</>}
      </p>
    </div>
  );
}

/** The LFC-family diagram that matches the current topology. */
export function ActiveLfcDiagram({ size = "panel" }: { size?: "panel" | "class" }) {
  const two = useSim((s) => s.scenario.areas.length > 1);
  const agc = useSim((s) => s.scenario.areas.some((a) => a.agc_enabled));
  return two ? <TwoAreaDiagram size={size} /> : agc ? <AgcDiagram size={size} /> : <LfcDiagram size={size} />;
}
