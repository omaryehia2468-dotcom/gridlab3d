import { useId, useMemo } from "react";
import type { RootLocus } from "../api/client";

/* Root locus in the s-plane (backend data): branches as hairlines, open-loop poles ×, zeros ○, asymptote centroid,
   valid breakaway ◆, jω crossings, current closed-loop poles as filled marks (Butterlight fill behind olive edge). */
const W = 420;
const H = 300;

export function RootLocusPlot({ rl, poles, label }: { rl: RootLocus | null; poles: [number, number][]; label?: string }) {
  const uid = useId().replace(/:/g, "");
  const pts = useMemo(() => {
    const all: [number, number][] = [...poles, ...(rl?.ol_poles ?? []), ...(rl?.ol_zeros ?? [])];
    rl?.crossings.forEach((c) => all.push([0, c.im], [0, -c.im]));
    rl?.breakaway.forEach((b) => all.push([b.re, 0]));
    return all;
  }, [rl, poles]);
  const re = pts.map((p) => p[0]);
  const im = pts.map((p) => Math.abs(p[1]));
  const xmin = Math.min(-1, ...re) * 1.25;
  const xmax = Math.max(0.6, ...re.map((r) => r * 1.25), Math.abs(xmin) * 0.18);
  const ymax = Math.max(1, ...im) * 1.35;
  const sx = (W - 40) / (xmax - xmin);
  const sy = (H - 30) / (2 * ymax);
  const s = Math.min(sx, sy);
  const cx = 30 + (-xmin) * s;
  const cy = H / 2;
  const X = (r: number) => cx + r * s;
  const Y = (i: number) => cy - i * s;
  const inView = (p: [number, number]) => p[0] >= xmin && p[0] <= xmax && Math.abs(p[1]) <= ymax;

  return (
    <figure className="rlocus">
      <svg viewBox={`0 0 ${W} ${H}`} className="rlocus__svg" role="img" aria-labelledby={`${uid}-t`}>
        <title id={`${uid}-t`}>{`Root locus${rl ? ` in ${rl.parameter}` : ""}. Current poles: ${poles.map((p) => `${p[0].toFixed(3)}${p[1] >= 0 ? "+" : "−"}j${Math.abs(p[1]).toFixed(3)}`).join(", ")}`}</title>
        <rect x={X(0)} y={0} width={W - X(0)} height={H} className="rlocus__rhp" />
        <line x1={0} x2={W} y1={cy} y2={cy} className="rlocus__axis" />
        <line x1={X(0)} x2={X(0)} y1={0} y2={H} className="rlocus__axis" />
        <text x={W - 6} y={cy - 6} textAnchor="end" className="rlocus__lbl">σ</text>
        <text x={X(0) + 6} y={12} className="rlocus__lbl">jω</text>
        <text x={W - 6} y={H - 8} textAnchor="end" className="rlocus__lbl rlocus__lbl--rhp">unstable half-plane</text>
        {rl && (
          <g>
            {rl.centroid != null && rl.asymptote_angles_deg.map((a) => {
              const L = 3 * (xmax - xmin);
              const r = (a * Math.PI) / 180;
              return <line key={a} x1={X(rl.centroid!)} y1={Y(0)} x2={X(rl.centroid! + L * Math.cos(r))} y2={Y(L * Math.sin(r))} className="rlocus__asym" />;
            })}
            {rl.branches.map((b, i) => (
              <polyline key={i} points={b.filter(inView).map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")} className="rlocus__branch" />
            ))}
            {rl.ol_poles.map((p, i) => (
              <g key={`p${i}`} transform={`translate(${X(p[0])},${Y(p[1])})`} className="rlocus__ol">
                <line x1={-5} y1={-5} x2={5} y2={5} />
                <line x1={-5} y1={5} x2={5} y2={-5} />
              </g>
            ))}
            {rl.ol_zeros.filter(inView).map((p, i) => <circle key={`z${i}`} cx={X(p[0])} cy={Y(p[1])} r={5} className="rlocus__zero" />)}
            {rl.breakaway.map((b, i) => (
              <rect key={`b${i}`} x={X(b.re) - 4} y={Y(0) - 4} width={8} height={8} transform={`rotate(45 ${X(b.re)} ${Y(0)})`} className="rlocus__brk" />
            ))}
            {rl.crossings.map((c, i) => (
              <g key={`c${i}`}>
                <circle cx={X(0)} cy={Y(c.im)} r={3.5} className="rlocus__cross" />
                <circle cx={X(0)} cy={Y(-c.im)} r={3.5} className="rlocus__cross" />
                <text x={X(0) + 8} y={Y(c.im) - 6} className="rlocus__lbl">{`K = ${c.K.toFixed(3)}, ω = ${c.im.toFixed(3)}`}</text>
              </g>
            ))}
            {rl.centroid != null && (
              <text x={X(rl.centroid)} y={Y(0) + 16} textAnchor="middle" className="rlocus__lbl">σ<tspan baselineShift="sub" fontSize="75%">a</tspan> {rl.centroid.toFixed(2)}</text>
            )}
          </g>
        )}
        {poles.filter(inView).map((p, i) => <circle key={`cp${i}`} cx={X(p[0])} cy={Y(p[1])} r={5.5} className="rlocus__cur" />)}
      </svg>
      <figcaption className="rlocus__cap">
        {label ?? (rl ? `Root locus in ${rl.parameter}` : "Closed-loop poles (no single-gain root locus for this configuration)")}
        <span className="rlocus__legend">× open-loop poles · ○ zeros · ◆ breakaway · ● current poles</span>
      </figcaption>
    </figure>
  );
}
