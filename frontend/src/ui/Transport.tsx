import { useSim, T_MAX } from "../sim/store";
import { useLive } from "../sim/live";

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

/** Run / pause / resume / reset / replay, speed and the timeline scrubber. Plays stored backend samples. */
export function Transport() {
  useLive((s) => s.frame);
  const status = useSim((s) => s.status);
  const speed = useSim((s) => s.speed);
  const samples = useSim((s) => s.samples);
  const stopReason = useSim((s) => s.stopReason);
  const error = useSim((s) => s.error);
  const pending = useSim((s) => s.pending);
  const mode = useSim((s) => s.mode);
  const { play, pause, reset, replay, seek, setSpeed } = useSim.getState();
  const t = useSim.getState().t;
  const has = samples.t.length > 0;
  const end = has ? samples.t[samples.t.length - 1] : 0;
  const stopReached = !!stopReason && t >= end - 0.05;
  const playing = status === "playing" || status === "loading";
  const label = mode === "analytical" ? (playing ? "Pause" : "Animate") : status === "idle" ? "Run" : playing ? "Pause" : status === "ended" ? "Run again" : "Resume";
  const state =
    error ? `Backend error: ${error}` :
    status === "loading" ? "Solving…" :
    mode === "analytical" && !has ? "Solving…" :
    mode === "analytical" && status === "ended" ? "Complete response · analytical" :
    stopReached ? "Stopped: see the note" :
    pending && playing && end - t < 0.5 ? "Buffering…" :
    status === "ended" ? (end >= T_MAX - 1e-6 ? `Reached the ${T_MAX} s limit` : "End of run") :
    status === "idle" ? "Ready · t = 0" : "";

  return (
    <div className="transport" role="group" aria-label="Simulation playback">
      <button className="btn btn--primary transport__play" onClick={() => (playing ? pause() : play())} aria-label={label} disabled={mode === "analytical" && !has}>
        <span aria-hidden className={`transport__icon${playing ? " is-pause" : ""}`} />
        {label}
      </button>
      <button className="btn btn--quiet" onClick={reset} disabled={!has && status === "idle"}>Reset</button>
      <button className="btn btn--quiet" onClick={replay} disabled={!has}>Replay</button>
      <div className="seg transport__speed" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button key={s} className={speed === s ? "is-on" : ""} aria-pressed={speed === s} onClick={() => setSpeed(s)}>
            {s < 1 ? `${s}×`.replace("0.", ".") : `${s}×`}
          </button>
        ))}
      </div>
      <label className="transport__scrub">
        <span className="visually-hidden">Timeline</span>
        <input
          type="range" min={has ? samples.t[0] : 0} max={Math.max(end, 0.02)} step={0.02} value={t} disabled={!has}
          onChange={(e) => seek(Number(e.target.value))}
          aria-valuetext={`${t.toFixed(2)} seconds of ${end.toFixed(2)}`}
        />
      </label>
      <output className="transport__time" aria-live="off">
        <b>{t.toFixed(2)}</b> / {end.toFixed(1)} s
      </output>
      {state && <span className={`transport__state${error || stopReached ? " is-warn" : ""}`} role="status">{state}</span>}
    </div>
  );
}
