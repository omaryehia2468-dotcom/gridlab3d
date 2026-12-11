import { useId, useRef, useState } from "react";
import { rich } from "./Rich";

/* A physical rotary knob (270° sweep) paired with a precise numeric field. Drag vertically or use the
   keyboard (arrows = step, PageUp/PageDown = 10 steps, Home/End = limits). role="slider" (WCAG 4.1.2). */
interface Props {
  label: string;
  symbol: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  edited?: boolean;
  source: string;
  onChange: (v: number) => void;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step)));

export function Knob({ label, symbol, unit, value, min, max, step, edited, source, onChange }: Props) {
  const id = useId();
  const drag = useRef<{ y: number; v: number } | null>(null);
  const [text, setText] = useState<string | null>(null);
  const d = decimals(step);
  const snap = (v: number) => Number(clamp(Math.round(v / step) * step, min, max).toFixed(d));
  const t = (value - min) / (max - min);
  const angle = -135 + t * 270;
  const arc = (a0: number, a1: number) => {
    const r = 21;
    const p = (a: number) => [26 + r * Math.sin((a * Math.PI) / 180), 26 - r * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
  };

  return (
    <div className={`knob${edited ? " is-edited" : ""}`}>
      <div
        className="knob__dial"
        role="slider"
        tabIndex={0}
        aria-labelledby={`${id}-l`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value} ${unit}`}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dv = ((drag.current.y - e.clientY) / 160) * (max - min);
          onChange(snap(drag.current.v + dv));
        }}
        onPointerUp={() => (drag.current = null)}
        onKeyDown={(e) => {
          const k: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 10, PageDown: -step * 10 };
          if (e.key in k) onChange(snap(value + k[e.key]));
          else if (e.key === "Home") onChange(min);
          else if (e.key === "End") onChange(max);
          else return;
          e.preventDefault();
        }}
      >
        <svg viewBox="0 0 52 52" aria-hidden>
          <path d={arc(-135, 135)} className="knob__track" />
          {t > 0.002 && <path d={arc(-135, angle)} className="knob__fill" />}
          <circle cx="26" cy="26" r="15" className="knob__cap" />
          <line x1="26" y1="26" x2="26" y2="14" className="knob__tick" transform={`rotate(${angle} 26 26)`} />
        </svg>
      </div>
      <div className="knob__text">
        <label id={`${id}-l`} htmlFor={`${id}-n`} className="knob__label">
          <span className="knob__sym">{rich(symbol)}</span> {label}
        </label>
        <div className="knob__field">
          <input
            id={`${id}-n`}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={text ?? value.toFixed(d)}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              const v = Number(text);
              if (text !== null && Number.isFinite(v)) onChange(snap(v));
              setText(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            aria-describedby={`${id}-s`}
          />
          <span className="knob__unit">{unit}</span>
        </div>
        <span id={`${id}-s`} className="knob__src">{edited ? `edited · preset from ${source}` : source}</span>
      </div>
    </div>
  );
}
