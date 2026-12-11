import type { AnalysisResult } from "../api/client";
import { Tex } from "./Tex";

const fmt = (v: number) => (Math.abs(v) < 1e-12 ? "0" : Math.abs(v) >= 1e4 || Math.abs(v) < 1e-3 ? v.toExponential(3) : v.toPrecision(5).replace(/\.?0+$/, ""));

export function RouthTable({ routh }: { routh: AnalysisResult["routh"] }) {
  const sym = routh.symbolic_latex;
  return (
    <div className="routh">
      <table className="routh__t">
        <caption>Routh–Hurwitz array{sym ? " (symbolic in K, and numeric at the current R)" : " (numeric)"}</caption>
        <tbody>
          {routh.rows.map((r, i) => (
            <tr key={i} className={routh.first_column[i] <= 0 ? "is-neg" : ""}>
              <th scope="row">s<sup>{routh.powers[i]}</sup></th>
              {sym && sym[i] ? sym[i].map((c, j) => <td key={`s${j}`} className="routh__sym"><Tex>{c}</Tex></td>) : null}
              {r.map((c, j) => <td key={j} className={j === 0 ? "routh__first" : ""}>{fmt(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="routh__verdict">
        {routh.sign_changes === 0 ? "No sign change in the first column: no right-half-plane roots." : `${routh.sign_changes} sign change(s): ${routh.sign_changes} right-half-plane root(s).`}
        {routh.special.map((s) => <span key={s} className="routh__special">{s}</span>)}
      </p>
    </div>
  );
}
