import { useId } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { unitArea } from "../sim/params";
import { Block, Frac, Sub, Sum } from "./LfcDiagram";

/* Provisional AVR loop: amplifier, exciter, generator field and voltage sensor in series, unity
   reference. This is the standard textbook small-signal AVR model, NOT a lecture drawing: the course lecture
   introduces the AVR only conceptually (pp.1–2). References: H. Saadat, Power System Analysis (chapter on power
   system control); P. Kundur, Power System Stability and Control (excitation systems); IEEE Std 421.5 for
   industrial excitation-system models. Same drawing grammar as the LFC diagram; every block selects the exciter. */

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
const W = (p: string) => `M${p}`;

export function AvrDiagram({ size = "panel" }: { size?: "panel" | "class" }) {
  const uid = useId().replace(/:/g, "");
  const arr = `url(#arr-${uid})`;
  const numeric = useLab((s) => s.numeric);
  const unit = useLab((s) => s.unit);
  const sc = useSim((s) => s.scenario);
  const { u } = unitArea(sc, unit);
  const v = u.avr ?? { enabled: true, Ka: 10, Ta: 0.1, Ke: 1, Te: 0.4, Kg: 1, Tv: 1, Ks: 1, Ts: 0.01 };
  const fb = v.enabled;
  const F = (k: number, t: number, sym: [string, string]) =>
    numeric ? { num: fmt(k), den: <>1 + {fmt(t)}s</> } : { num: <>K<Sub>{sym[0]}</Sub></>, den: <>1 + τ<Sub>{sym[1]}</Sub>s</> };
  const amp = F(v.Ka, v.Ta, ["A", "A"]);
  const exc = F(v.Ke, v.Te, ["E", "E"]);
  const gen = F(v.Kg, v.Tv, ["G", "G"]);
  const sen = F(v.Ks, v.Ts, ["R", "R"]);

  return (
    <div className={`lfc lfc--${size}`}>
      <svg viewBox="0 0 720 250" className="lfc-svg" role="group" aria-labelledby={`a-${uid}`}>
        <title id={`a-${uid}`}>Provisional AVR block diagram (standard textbook model)</title>
        <defs>
          <marker id={`arr-${uid}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="lfc-head" />
          </marker>
        </defs>
        <text x={6} y={98} className="lfc-sym">ΔV<Sub>ref</Sub>(s)</text>
        <path d={W("8,110 L69,110")} className="lfc-line" markerEnd={arr} />
        <Sum id="exciter" cx={87} cy={110} label="AVR error junction" />
        <text x={62} y={104} className="lfc-plus" aria-hidden>+</text>
        <text x={72} y={146} className="lfc-sign">−</text>
        <path d={W("103,110 L138,110")} className="lfc-line" markerEnd={arr} />
        <Block id="exciter" x={140} y={82} w={100} h={56} caption="Amplifier">
          <Frac x={190} y={110} w={78} num={amp.num} den={amp.den} />
        </Block>
        <path d={W("240,110 L278,110")} className="lfc-line" markerEnd={arr} />
        <Block id="exciter" x={280} y={82} w={100} h={56} caption="Exciter">
          <Frac x={330} y={110} w={78} num={exc.num} den={exc.den} />
        </Block>
        <path d={W("380,110 L418,110")} className="lfc-line" markerEnd={arr} />
        <Block id="terminals" x={420} y={82} w={110} h={56} caption="Generator field">
          <Frac x={475} y={110} w={86} num={gen.num} den={gen.den} />
        </Block>
        <path d={W("530,110 L714,110")} className="lfc-line" markerEnd={arr} />
        <text x={640} y={98} className="lfc-sym">ΔV<Sub>t</Sub>(s)</text>
        <circle cx={600} cy={110} r={3} className="lfc-dot" />
        <path d={W("600,110 L600,206 L412,206")} className={`lfc-line${fb ? "" : " lfc-line--off"}`} markerEnd={arr} />
        <Block id="exciter" x={320} y={182} w={90} h={48} caption="Sensor">
          <Frac x={365} y={206} w={60} num={sen.num} den={sen.den} />
        </Block>
        <path d={W("320,206 L87,206 L87,128")} className={`lfc-line${fb ? "" : " lfc-line--off"}`} markerEnd={arr} />
        {!fb && <text x={180} y={200} className="lfc-caption">feedback switched off (open loop)</text>}
      </svg>
      <p className="lfc-foot">
        <b>Provisional.</b> Standard small-signal AVR model from power-system control textbooks (Saadat, <i>Power
        System Analysis</i>; Kundur, <i>Power System Stability and Control</i>; IEEE Std 421.5). Independent of the LFC loop (the two loops are decoupled). {u.name}.
      </p>
    </div>
  );
}
