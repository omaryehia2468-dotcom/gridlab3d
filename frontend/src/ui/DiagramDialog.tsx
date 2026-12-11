import { useEffect, useRef, useState } from "react";
import { useLab } from "../state/store";
import { useParams } from "../sim/params";
import { useSim } from "../sim/store";
import { PARTS, PARAMS } from "../data/parts";
import { ActiveLfcDiagram } from "../diagram/AreaDiagrams";
import { AvrDiagram } from "../diagram/AvrDiagram";
import { rich } from "./Rich";

function fmt(v: number) {
  return Math.abs(v) >= 10 ? v.toFixed(0) : String(Math.round(v * 1000) / 1000);
}

/* Classroom view of the lecture p.8 diagrams for projection. It reuses the panel's LfcDiagram, so the
   structure, notation and signs cannot drift from the panel; only type size and stroke weight grow.
   Native <dialog> gives the top layer, inert background, focus containment and Escape to close.
   Selection stays shared with the 3D station behind it. */
export function DiagramDialog() {
  const open = useLab((s) => s.diagramOpen);
  const setOpen = useLab((s) => s.setDiagramOpen);
  const loop = useLab((s) => s.loop);
  const lfcTitle = useSim((s) => (s.scenario.areas.length > 1 ? "Two-area loop" : s.scenario.areas[0].agc_enabled ? "LFC + AGC loop" : "LFC loop"));
  const numeric = useLab((s) => s.numeric);
  const setNumeric = useLab((s) => s.setNumeric);
  const selected = useLab((s) => s.selected);
  const unit = useLab((s) => s.unit);
  const params = useParams(unit);
  const ref = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFull = () => {
    const d = ref.current;
    if (!d) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void d.requestFullscreen?.().catch(() => undefined);
  };

  const part = selected ? PARTS[selected] : null;

  return (
    <dialog
      ref={ref}
      className="classview"
      aria-labelledby="classview-h"
      onClose={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        setOpen(false);
      }}
      onCancel={() => setOpen(false)}
    >
      <header className="classview__head">
        <span className="no">N°01</span>
        <h2 id="classview-h">
          {loop === "avr" ? "AVR loop" : lfcTitle} <i>large view</i>
        </h2>
        <div className="seg" role="group" aria-label="Diagram notation">
          <button className={!numeric ? "is-on" : ""} aria-pressed={!numeric} onClick={() => setNumeric(false)}>Symbols</button>
          <button className={numeric ? "is-on" : ""} aria-pressed={numeric} onClick={() => setNumeric(true)}>Values</button>
        </div>
        {document.fullscreenEnabled && (
          <button className="btn btn--quiet" onClick={toggleFull} aria-pressed={full}>
            {full ? "Exit fullscreen" : "Fullscreen"}
          </button>
        )}
        <button className="btn" onClick={() => setOpen(false)} autoFocus>
          Close <kbd>Esc</kbd>
        </button>
      </header>
      <div className="classview__body">
        {loop === "avr" ? <AvrDiagram size="class" /> : <ActiveLfcDiagram size="class" />}
      </div>
      <p className="classview__sel" aria-live="polite">
        {part ? (
          <>
            <b>N°{part.no}</b> {rich(part.name)}
            {part.params.map((k) => (
              <span key={k} className="classview__val">
                {rich(PARAMS[k].symbol)} = {fmt(params[k])} {PARAMS[k].unit}
              </span>
            ))}
            <span className="classview__hint">also selected in the station</span>
          </>
        ) : (
          <span className="classview__hint">Select a block to highlight the matching machine in the station.</span>
        )}
      </p>
    </dialog>
  );
}
