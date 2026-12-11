/* 02 Run: clicking a machine in the station (or a block in the diagram) opens this small card with what the part
   does, its governing relation, its live signal and its values. Nothing is changed here: values are set in Custom setup (01 Setup) or
   the Values panel of 02 Run (locked while a run plays). */
import { useEffect } from "react";
import { useLab } from "../state/store";
import { useSim } from "../sim/store";
import { partParams, unitArea, useParams } from "../sim/params";
import { PARAMS, PARTS } from "../data/parts";
import { Sym } from "./ParamForm";
import { LiveSignal, UnitBar } from "./Inspector";
import { rich } from "./Rich";

const dec = (step: number) => Math.max(0, -Math.floor(Math.log10(step)));

export function PartPopover() {
  const selected = useLab((s) => s.selected);
  const select = useLab((s) => s.select);
  const unit = useLab((s) => s.unit);
  const sc = useSim((s) => s.scenario);
  const params = useParams(unit);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select]);

  if (!selected) return null;
  const part = PARTS[selected];
  const { u, a } = unitArea(sc, unit);
  const multi = sc.units.length > 1;
  const onoff =
    selected === "droop" || selected === "governor" ? ["Primary control", u.primary_control ?? true] as const
    : selected === "exciter" ? ["AVR feedback", u.avr?.enabled ?? true] as const
    : selected === "agc" ? ["AGC", !!a.agc_enabled] as const
    : null;
  return (
    <aside className="pop" aria-labelledby="pop-h" aria-live="polite">
      <header className="pop__head">
        <span className="no">N°{part.no}</span>
        <h2 id="pop-h">{rich(part.name)}{part.perUnit && multi && <i className="insp-unit"> · {u.name}</i>}</h2>
        <button className="btn btn--quiet pop__x" onClick={() => select(null)} aria-label="Close part details">✕</button>
      </header>
      <div className="pop__body">
        <p className="pop__role">{rich(part.role)}</p>
        {part.eq && <p className="insp-eq">{rich(part.eq)}</p>}
        {part.signal && <LiveSignal name={part.signal} unitId={u.id} areaId={a.id} />}
        {part.perUnit && multi && <UnitBar manage={false} />}
        {part.params.length > 0 && (
          <dl className="pop__vals">
            {partParams(part.params, sc).map((k) => (
              <div key={k} className="pop__val">
                <dt><Sym s={PARAMS[k].symbol} /> {PARAMS[k].label}</dt>
                <dd>{Number.isNaN(params[k]) ? "…" : params[k].toFixed(dec(PARAMS[k].step))} <span className="prow__unit">{PARAMS[k].unit}</span></dd>
              </div>
            ))}
          </dl>
        )}
        {onoff && <p className="onoff">{onoff[0]}: <b className={onoff[1] ? "onoff__on" : "onoff__off"}>{onoff[1] ? "on" : "off"}</b></p>}
        {part.effect && <p className="insp-effect">{rich(part.effect)}</p>}
        {part.params.length === 0 && !part.effect && <p className="pop__role pop__muted">No variable of its own: it is part of the model's structure.</p>}
      </div>
      <footer className="pop__foot">
        <button className="linkbtn" onClick={() => useLab.getState().setRunSheet("values")}>Change values</button>
      </footer>
    </aside>
  );
}
