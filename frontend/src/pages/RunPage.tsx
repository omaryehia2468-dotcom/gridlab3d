import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { enableSound } from "../sim/sound";
import { useLab } from "../state/store";
import { canTrip, useSim } from "../sim/store";
import { Instruments } from "../ui/Instruments";
import { Transport } from "../ui/Transport";
import { PartPopover } from "../ui/PartPopover";
import { useStopReason } from "../ui/AnalysisDrawer";
import { ActiveLfcDiagram } from "../diagram/AreaDiagrams";
import { AvrDiagram } from "../diagram/AvrDiagram";
import { PARTS, LFC_PARTS, type PartId } from "../data/parts";
import { BaselineBar, useSummaryLines } from "./ResultsPage";
import { Response } from "../ui/AnalysisDrawer";
import { ParamForm } from "../ui/ParamForm";
import { rich } from "../ui/Rich";

/** Mid-run disturbance: a load step at the playhead, the only change allowed while the system runs. */
function LoadChange() {
  const sc = useSim((s) => s.scenario);
  const has = useSim((s) => s.samples.t.length > 0);
  const stopReason = useSim((s) => s.stopReason);
  const disturbLoad = useSim((s) => s.disturbLoad);
  const [area, setArea] = useState(0);
  const first = (sc.events ?? []).find((e) => e.kind === "load_step");
  const [mw, setMw] = useState<string>(() => String(first && "dP_mw" in first ? Math.abs(first.dP_mw) : 50));
  const a = sc.areas[Math.min(area, sc.areas.length - 1)];
  const v = Number(mw);
  const ok = has && !stopReason && Number.isFinite(v) && Math.abs(v) >= 1 && Math.abs(v) <= 1000;
  const why = !has ? "Press Run first; the load step at t = 0 is in Change values" : stopReason ? "The run has stopped: Reset first" : "";
  return (
    <form className="loadchg" onSubmit={(e) => { e.preventDefault(); if (ok) disturbLoad(a.id, v); }} title={why}>
      <span className="loadchg__k">Load change</span>
      <input type="number" step={1} min={-1000} max={1000} value={mw} onChange={(e) => setMw(e.target.value)} aria-label="Load change in MW (negative sheds load)" />
      <span className="loadchg__u">MW</span>
      {sc.areas.length > 1 && (
        <select value={area} onChange={(e) => setArea(Number(e.target.value))} aria-label="Area of the load change">
          {sc.areas.map((x, i) => <option key={x.id} value={i}>{x.name}</option>)}
        </select>
      )}
      <button className="btn" type="submit" disabled={!ok}>Apply now</button>
    </form>
  );
}

/** Mid-run generator trip (A-41): open one unit's breaker at the playhead. Shown when an area has two or more units. */
function TripUnit() {
  const sc = useSim((s) => s.scenario);
  const has = useSim((s) => s.samples.t.length > 0);
  const stopReason = useSim((s) => s.stopReason);
  const tripUnit = useSim((s) => s.tripUnit);
  const options = sc.units.filter((u) => canTrip(sc, u.id));
  const [pick, setPick] = useState<string>("");
  if (!sc.areas.some((a) => sc.units.filter((u) => u.area_id === a.id).length > 1)) return null;
  const id = options.some((u) => u.id === pick) ? pick : options[options.length - 1]?.id ?? "";
  const ok = has && !stopReason && !!id;
  const why = !has ? "Press Run first" : stopReason ? "The run has stopped: Reset first" : !id ? "Each area must keep one unit online" : "";
  return (
    <form className="loadchg tripchg" onSubmit={(e) => { e.preventDefault(); if (ok) tripUnit(id); }} title={why}>
      <span className="loadchg__k">Generator trip</span>
      <select value={id} onChange={(e) => setPick(e.target.value)} aria-label="Unit to trip" disabled={!options.length}>
        {options.map((u) => <option key={u.id} value={u.id}>{u.name} ({Math.round(u.p0_mw)} MW)</option>)}
      </select>
      <button className="btn" type="submit" disabled={!ok}>Trip now</button>
    </form>
  );
}

const Lab3D = lazy(() => import("../scene/Lab3D").then((m) => ({ default: m.Lab3D })));
const ALL: PartId[] = [...LFC_PARTS, "coupling", "exciter", "terminals", "bus"];

/** Diagram (lecture block diagrams, synced with the station) and the parts list: the keyboard route to every part. */
function DiagramSheet({ onClose }: { onClose: () => void }) {
  const loop = useLab((s) => s.loop);
  const setLoop = useLab((s) => s.setLoop);
  const numeric = useLab((s) => s.numeric);
  const setNumeric = useLab((s) => s.setNumeric);
  const setDiagramOpen = useLab((s) => s.setDiagramOpen);
  const selected = useLab((s) => s.selected);
  const select = useLab((s) => s.select);
  const hover = useLab((s) => s.hover);
  const sc = useSim((s) => s.scenario);
  const lfcTitle = sc.areas.length > 1 ? "Two-area loop" : sc.areas[0].agc_enabled ? "LFC + AGC loop" : "LFC loop";
  const parts = [...ALL, ...(sc.module === "advanced" ? (["agc"] as PartId[]) : []), ...(sc.areas.length > 1 ? (["tieLine"] as PartId[]) : [])];
  return (
    <aside className="sheet" aria-labelledby="diag-h">
      <header className="panel__head">
        <span className="no">N°01</span>
        <h2 id="diag-h">{loop === "lfc" ? lfcTitle : "AVR loop"}</h2>
        <button className="btn btn--quiet sheet__x" onClick={onClose} aria-label="Close the diagram">✕</button>
      </header>
      <div className="sheet__tools">
        <div className="seg seg--loop" role="group" aria-label="Control loop">
          <button className={loop === "lfc" ? "is-on" : ""} aria-pressed={loop === "lfc"} onClick={() => setLoop("lfc")}>LFC</button>
          <button className={loop === "avr" ? "is-on" : ""} aria-pressed={loop === "avr"} onClick={() => setLoop("avr")}>AVR</button>
        </div>
        <div className="seg" role="group" aria-label="Diagram notation">
          <button className={!numeric ? "is-on" : ""} aria-pressed={!numeric} onClick={() => setNumeric(false)}>Symbols</button>
          <button className={numeric ? "is-on" : ""} aria-pressed={numeric} onClick={() => setNumeric(true)}>Values</button>
        </div>
        <button className="btn btn--quiet" aria-haspopup="dialog" title="Large view, for a projector" onClick={() => setDiagramOpen(true)}>
          <span aria-hidden>⤢</span> Large view
        </button>
      </div>
      {loop === "lfc" ? <ActiveLfcDiagram /> : <AvrDiagram />}
      <h3 className="sheet__h">Parts</h3>
      <nav className="partlist" aria-label="Station parts">
        {parts.map((id) => (
          <button
            key={id}
            className={`partlist__item${selected === id ? " is-on" : ""}`}
            aria-pressed={selected === id}
            onClick={() => select(selected === id ? null : id)}
            onPointerEnter={() => hover(id)}
            onPointerLeave={() => hover(null)}
            onFocus={() => hover(id)}
            onBlur={() => hover(null)}
          >
            <span className="no">{PARTS[id].no}</span>
            {rich(PARTS[id].name)}
          </button>
        ))}
      </nav>
    </aside>
  );
}

/** 02 Run: the station fills the page; instruments on top, transport at the bottom. */
export function RunPage({ onReady }: { onReady: () => void }) {
  const go = useLab((s) => s.go);
  const selected = useLab((s) => s.selected);
  const cutaway = useLab((s) => s.cutaway);
  const setCutaway = useLab((s) => s.setCutaway);
  const resetView = useLab((s) => s.resetView);
  const custom = useLab((s) => s.custom);
  const valueTags = useLab((s) => s.valueTags);
  const readings = useLab((s) => s.readings);
  const setReadings = useLab((s) => s.setReadings);
  const flow = useLab((s) => s.flow);
  const setFlow = useLab((s) => s.setFlow);
  const summary = useSummaryLines();
  const setValueTags = useLab((s) => s.setValueTags);
  const sound = useLab((s) => s.sound);
  const setSound = useLab((s) => s.setSound);
  const preset = useSim((s) => s.preset);
  const done = useSim((s) => s.lastRunDone);
  const status = useSim((s) => s.status);
  const stopReason = useStopReason();
  const sheet = useLab((s) => s.runSheet);
  const setSheet = useLab((s) => s.setRunSheet);
  const toggle = (k: "diagram" | "values") => setSheet(sheet === k ? "none" : k);
  const graphs = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // the station takes the page height left between the run bar and the transport bar (both can wrap)
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const bar = el.querySelector<HTMLElement>(".runbar");
    const foot = el.querySelector<HTMLElement>(".runfoot");
    const ro = new ResizeObserver(() => {
      el.style.setProperty("--rb", `${bar?.offsetHeight ?? 56}px`);
      el.style.setProperty("--rf", `${foot?.offsetHeight ?? 52}px`);
    });
    if (bar) ro.observe(bar);
    if (foot) ro.observe(foot);
    return () => ro.disconnect();
  }, []);
  const doneText = stopReason ? "The run stopped" : status === "ended" ? "Run complete" : "The response has settled";

  return (
    <div ref={page} className={`page page--run${sheet !== "none" ? " has-sheet" : ""}`}>
      <div className="runbar">
        <p className="runbar__scn">
          {custom ? <><b>Custom</b> setup, from {preset.id}</> : <><b>{preset.id}</b> {rich(preset.title)}</>}
          <button className="linkbtn" onClick={() => go("setup")}>Change</button>
        </p>
        <Instruments />
        <div className="runbar__tools">
          <button className={`btn btn--quiet${sheet === "values" ? " is-on" : ""}`} aria-pressed={sheet === "values"} onClick={() => toggle("values")}>Change values</button>
          <button className={`btn btn--quiet${sheet === "diagram" ? " is-on" : ""}`} aria-pressed={sheet === "diagram"} onClick={() => toggle("diagram")}>Block diagram</button>
          <button className={`switch${valueTags ? " is-on" : ""}`} role="switch" aria-checked={valueTags} onClick={() => setValueTags(!valueTags)} title="Each machine's values as a tag on the station">
            <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
            Value tags
          </button>
          <button className={`switch${readings ? " is-on" : ""}`} role="switch" aria-checked={readings} onClick={() => setReadings(!readings)} title="Live solver readings on the machines: rpm, MW, tie flow and angle">
            <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
            Readings
          </button>
          <button className={`switch${flow ? " is-on" : ""}`} role="switch" aria-checked={flow} onClick={() => setFlow(!flow)} title="Dots on the lines move at a speed proportional to the MW they carry">
            <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
            Power flow
          </button>
          <button className={`switch${cutaway ? " is-on" : ""}`} role="switch" aria-checked={cutaway} onClick={() => setCutaway(!cutaway)}>
            <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
            Cutaway
          </button>
          <button className={`switch${sound ? " is-on" : ""}`} role="switch" aria-checked={sound}
            onClick={() => { if (!sound) enableSound(); setSound(!sound); }}
            title="Turbine hum: its pitch follows the solver's frequency (exaggerated, like the rotor); a click when a breaker opens">
            <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
            Sound
          </button>
          <button className="btn btn--quiet" onClick={resetView}>Station view</button>
        </div>
      </div>
      <div className="runstage">
        <div className="runstage__view">
          <Suspense fallback={<div className="stage stage--loading">Loading the station…</div>}>
            <Lab3D view="station" onReady={onReady} />
          </Suspense>
          <p className="stage__caption">
            Motion follows the solver: rotor speed shown as 0.85 rad/s × e<sup>30·Δω</sup> (exaggerated; the rpm readings are exact) · valve stroke ∝ ΔP<sub>V</sub>{flow && <> · flow dots: speed ∝ MW</>}{sound && <> · hum pitch 110 Hz × e<sup>30·Δω</sup> (exaggerated)</>}
          </p>
          {!selected && status === "idle" && <p className="runstage__hint">Press Run to watch the station respond. Click a machine to see what it does.</p>}
          <button className="runstage__more" onClick={() => graphs.current?.scrollIntoView({ behavior: "smooth" })}>Graphs <span aria-hidden>↓</span></button>
          <PartPopover />
        </div>
        {sheet === "none" && (
          /* while the side panel is closed, its two tabs stay on the right edge so it can be reopened from where it was */
          <nav className="sidetabs" aria-label="Side panels">
            <button className="sidetabs__b" onClick={() => setSheet("diagram")}>Block diagram</button>
            <button className="sidetabs__b" onClick={() => setSheet("values")}>Change values</button>
          </nav>
        )}
        {sheet === "diagram" && <DiagramSheet onClose={() => setSheet("none")} />}
        {sheet === "values" && (
          <aside className="sheet" aria-labelledby="vals-h">
            <header className="panel__head">
              <span className="no">N°01</span>
              <h2 id="vals-h">Change values</h2>
              <button className="btn btn--quiet sheet__x" onClick={() => setSheet("none")} aria-label="Close the values">✕</button>
            </header>
            <ParamForm run />
          </aside>
        )}
      </div>
      <section ref={graphs} className="rungraphs" aria-labelledby="graphs-h">
        <header className="page__head">
          <span className="no">N°03</span>
          <h2 id="graphs-h">Graphs</h2>
          <span className="page__sub">The solver's response, drawn as the run plays. Click a chart to move the playhead.</span>
        </header>
        <BaselineBar />
        <NearView target={graphs}><Response /></NearView>
      </section>
      <div className="runfoot">
        {stopReason && <p className="runfoot__stop" role="alert">{rich(stopReason)}</p>}
        {done && (
          <p className="runfoot__done" role="status">
            {doneText}.
            {summary && summary.length > 0 && <span className="runfoot__sum">{rich(summary.slice(0, 2).join(" "))}</span>}
            <button className="btn runfoot__go" onClick={() => go("results")}>View analysis <span aria-hidden>→</span></button>
          </p>
        )}
        <div className="runfoot__bar">
          <span className="no">N°02</span>
          <Transport />
          <LoadChange />
          <TripUnit />
        </div>
      </div>
    </div>
  );
}

/* The graphs re-draw on every live frame, so they are mounted only while their section is on or near the screen:
   scrolled away, the 3D scene keeps the whole frame budget. */
function NearView({ target, children }: { target: RefObject<HTMLElement | null>; children: React.ReactNode }) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [target]);
  return near ? <>{children}</> : <div className="rungraphs__wait" aria-hidden />;
}
