import { useId, useMemo, useRef, useState } from "react";
import { rich, richSvg } from "../ui/Rich";

/* Hand-built SVG time chart in the Exhibit A grammar: hairline axes, serif title, tabular numbers, olive strokes
   distinguished by dash pattern (Butterlight is never used for lines on Alabaster). Data are backend samples. */
export interface ChartSeries {
  key: string;
  label: string;
  t: number[];
  v: number[];
  dash?: string;
  weight?: number;
  ghost?: boolean;    // baseline overlay
}

const W = 640;
const H = 210;
const M = { l: 58, r: 14, t: 14, b: 28 };

function niceTicks(lo: number, hi: number, n = 4) {
  const span = hi - lo || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n + 0.5) ?? mag * 10;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return { ticks: out, step };
}

function fmtTick(v: number, step: number) {
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return v.toFixed(Math.min(d, 5));
}

export function TimeChart({
  title, unit, series, t, tMax, reference, onSeek, refLabel,
}: {
  title: string; unit: string; series: ChartSeries[]; t: number; tMax: number;
  reference?: number | null; refLabel?: string; onSeek?: (t: number) => void;
}) {
  const uid = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);

  const shown = useMemo(
    () =>
      series.map((s) => {
        // reveal up to the playhead (ghost/baseline series are shown whole)
        let n = s.t.length;
        if (!s.ghost) {
          let lo = 0;
          let hi = s.t.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (s.t[mid] <= t + 1e-9) lo = mid + 1;
            else hi = mid;
          }
          n = lo;
        }
        const stride = Math.max(1, Math.floor(n / 700));
        const idx: number[] = [];
        for (let i = 0; i < n; i += stride) idx.push(i);
        if (n > 0 && idx[idx.length - 1] !== n - 1) idx.push(n - 1);
        return { ...s, idx };
      }),
    [series, t],
  );

  const [ylo, yhi] = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of shown) for (const i of s.idx) {
      lo = Math.min(lo, s.v[i]);
      hi = Math.max(hi, s.v[i]);
    }
    if (reference != null && Number.isFinite(reference)) {
      lo = Math.min(lo, reference);
      hi = Math.max(hi, reference);
    }
    if (!Number.isFinite(lo)) return [-1, 1];
    if (hi - lo < 1e-9) {
      const pad = Math.max(Math.abs(hi) * 0.05, 1e-3);
      return [lo - pad, hi + pad];
    }
    const pad = (hi - lo) * 0.08;
    return [lo - pad, hi + pad];
  }, [shown, reference]);

  const x = (tt: number) => M.l + (tt / tMax) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - ylo) / (yhi - ylo)) * (H - M.t - M.b);
  const yt = niceTicks(ylo, yhi);
  const xt = niceTicks(0, tMax, 6);

  const toT = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(tMax, ((px - M.l) / (W - M.l - M.r)) * tMax));
  };

  const readT = hoverT ?? t;
  const readout = series.filter((s) => !s.ghost).map((s) => {
    let k = 0;
    while (k < s.t.length - 1 && s.t[k + 1] <= readT) k++;
    return { label: s.label, v: s.t.length && readT >= s.t[0] && readT <= s.t[s.t.length - 1] + 1e-9 ? s.v[k] : undefined, dash: s.dash };
  });

  return (
    <figure className="tchart">
      <figcaption className="tchart__head">
        <span className="tchart__title">{rich(title)}</span>
        <span className="tchart__unit">{unit}</span>
        <span className="tchart__read" aria-live="off">
          {readout.map((r) => (
            <span key={r.label} className="tchart__val">
              <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" className="tchart__key" strokeDasharray={r.dash} /></svg>
              {rich(r.label)} <b>{r.v === undefined ? "—" : r.v.toFixed(Math.abs(r.v) >= 100 ? 2 : 4)}</b>
            </span>
          ))}
          <span className="tchart__at">t {readT.toFixed(2)} s</span>
        </span>
      </figcaption>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="tchart__svg"
        role="img"
        aria-labelledby={`${uid}-d`}
        onPointerMove={(e) => setHoverT(toT(e.clientX))}
        onPointerLeave={() => setHoverT(null)}
        onClick={(e) => onSeek?.(toT(e.clientX))}
      >
        <desc id={`${uid}-d`}>{`${title} versus time; ${readout.map((r) => `${r.label} ${r.v?.toFixed(4) ?? "no data"}`).join(", ")} at ${readT.toFixed(2)} s`}</desc>
        <defs>
          <clipPath id={`${uid}-c`}>
            <rect x={M.l} y={M.t - 2} width={W - M.l - M.r} height={H - M.t - M.b + 4} />
          </clipPath>
        </defs>
        {yt.ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="tchart__grid" />
            <text x={M.l - 6} y={y(v) + 4} textAnchor="end" className="tchart__tick">{fmtTick(v, yt.step)}</text>
          </g>
        ))}
        {xt.ticks.map((v) => (
          <text key={v} x={x(v)} y={H - 8} textAnchor="middle" className="tchart__tick">{fmtTick(v, xt.step)}</text>
        ))}
        <text x={W - M.r} y={H - 8} textAnchor="end" className="tchart__tick tchart__tick--axis">s</text>
        <line x1={M.l} x2={M.l} y1={M.t} y2={H - M.b} className="tchart__axis" />
        <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} className="tchart__axis" />
        <g clipPath={`url(#${uid}-c)`}>
          {reference != null && Number.isFinite(reference) && (
            <g>
              <line x1={M.l} x2={W - M.r} y1={y(reference)} y2={y(reference)} className="tchart__ref" />
              {refLabel && <text x={W - M.r - 4} y={y(reference) - 5} textAnchor="end" className="tchart__reflabel">{richSvg(refLabel)}</text>}
            </g>
          )}
          {shown.map((s) =>
            s.idx.length > 1 ? (
              <polyline
                key={s.key}
                points={s.idx.map((i) => `${x(s.t[i]).toFixed(1)},${y(s.v[i]).toFixed(1)}`).join(" ")}
                className={`tchart__line${s.ghost ? " tchart__line--ghost" : ""}`}
                strokeDasharray={s.dash}
                strokeWidth={s.weight ?? 1.6}
              />
            ) : null,
          )}
          <line x1={x(t)} x2={x(t)} y1={M.t} y2={H - M.b} className="tchart__head-line" />
          {hoverT !== null && <line x1={x(hoverT)} x2={x(hoverT)} y1={M.t} y2={H - M.b} className="tchart__hover" />}
        </g>
      </svg>
    </figure>
  );
}
