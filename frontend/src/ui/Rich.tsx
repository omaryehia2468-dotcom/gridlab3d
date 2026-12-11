/* Mathematical text: symbols written with a plain-text subscript or superscript (P_e, ΔP_m, K_crit, δ_12,0, R_B,
   e^{30Δω}) are shown with a real subscript or superscript. Every display text that can carry a symbol goes through
   here: the parts data, the solver's step titles and notes, warnings, chart legends and metrics.
   rich() returns HTML nodes; richSvg() returns <tspan>s for text inside an SVG (chart reference labels). */
import { Fragment, type ReactNode } from "react";

// a symbol (letters, Greek, Δ, primes) followed by _sub or ^sup; sub/sup is {…} or a run of letters/digits,
// optionally ",digits" (δ_12,0)
const TOKEN = /([A-Za-zΔΩωδτσθβαλμφ][A-Za-zΔΩωδτσθβαλμφ′']*)?([_^])(\{([^}]*)\}|([A-Za-z0-9+\-−]+(?:,[0-9A-Za-z]+)?))/g;

type Piece = { text: string } | { base: string; kind: "sub" | "sup"; s: string };

function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const [all, base = "", mark, , braced, plain] = m;
    // a lone "_" or "^" with no symbol in front (a file name, a URL) is left as it is
    if (!base && mark === "_") continue;
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i) });
    out.push({ base, kind: mark === "_" ? "sub" : "sup", s: braced ?? plain ?? "" });
    last = i + all.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Text with its plain-text subscripts and superscripts set as real ones (HTML). */
export function rich(text: string | null | undefined): ReactNode {
  if (!text) return text ?? null;
  if (!/[_^]/.test(text)) return text;
  // one wrapping span, so a grid or flex parent sees a single child
  return (
    <span className="rich">
      {pieces(text).map((p, k) =>
        "text" in p ? <Fragment key={k}>{p.text}</Fragment> : (
          <Fragment key={k}>{p.base}{p.kind === "sub" ? <sub>{p.s}</sub> : <sup>{p.s}</sup>}</Fragment>
        ),
      )}
    </span>
  );
}

/** The same for text inside an SVG <text> element. */
export function richSvg(text: string | null | undefined): ReactNode {
  if (!text) return text ?? null;
  if (!/[_^]/.test(text)) return text;
  return pieces(text).map((p, k) =>
    "text" in p ? <tspan key={k}>{p.text}</tspan> : (
      <Fragment key={k}>
        <tspan>{p.base}</tspan>
        <tspan baselineShift={p.kind === "sub" ? "sub" : "super"} fontSize="75%">{p.s}</tspan>
      </Fragment>
    ),
  );
}

/** Plain text for places that cannot hold markup (title and aria attributes): the marks are dropped, P_e → Pe. */
export function plain(text: string): string {
  return text.replace(TOKEN, (_all, base = "", _mark, _b, braced, pl) => `${base}${braced ?? pl ?? ""}`);
}
