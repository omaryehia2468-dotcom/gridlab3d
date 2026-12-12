/* Turbine hum on 02 Run (display only, like the rotor animation): one voice per area whose pitch follows that area's
   solver frequency deviation Δω, exaggerated as 110 Hz × e^(30·Δω) because a true 1 % change of pitch is hard to hear
   (a 0.58 Hz dip, Example A, lowers the hum by about a quarter, about 5 semitones). Two areas are panned left and right.
   A breaker that opens (unit trip, load-shedding stage) clacks; in a blackout the hum winds down and stops.
   The hum sounds only while a run plays; pausing or the end of the run fades it out.
   Nothing here feeds back into the solver or the readouts. */
import { live } from "./live";
import { useSim } from "./store";
import { useLab } from "../state/store";

export const HUM_BASE_HZ = 110;
export const HUM_GAIN = 30; // same exaggeration as SPIN_GAIN in live.ts
export const humPitch = (w: number) => HUM_BASE_HZ * Math.exp(HUM_GAIN * w);
const LEVEL = 0.05;
const COAST_S = 4; // blackout: wind-down time of the hum

type Voice = { saw: OscillatorNode; sub: OscillatorNode; out: GainNode };
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let voices: Record<string, Voice> = {};
let voiceKey = "";
let breakersSeen = -1;
let lastT = 0;
/** Last targets set, for the browser checks (the audio clock may be suspended in a headless browser). */
export const soundState = { on: false, pitch: {} as Record<string, number>, level: 0, clacks: 0 };

/** Must run inside a click (browsers only start audio after a user gesture). */
export function enableSound() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
  }
  void ctx.resume();
}

function buildVoices(ids: string[]) {
  if (!ctx || !master) return;
  for (const v of Object.values(voices)) { v.saw.stop(); v.sub.stop(); v.out.disconnect(); }
  voices = {};
  ids.forEach((id, i) => {
    const c = ctx!;
    const saw = c.createOscillator(); saw.type = "sawtooth";
    const sub = c.createOscillator(); sub.type = "sine";
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700; lp.Q.value = 0.7;
    const subGain = c.createGain(); subGain.gain.value = 0.8;
    const out = c.createGain(); out.gain.value = 0;
    const pan = c.createStereoPanner(); pan.pan.value = ids.length > 1 ? (i === 0 ? -0.6 : 0.6) : 0;
    saw.connect(lp); sub.connect(subGain); subGain.connect(lp); lp.connect(out); out.connect(pan); pan.connect(master!);
    saw.start(); sub.start();
    voices[id] = { saw, sub, out };
  });
}

/** Smooth move to a new value; replaces the earlier glide so the automation list stays one event long. */
function glide(p: AudioParam, to: number, tau: number) {
  const now = ctx!.currentTime;
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.setTargetAtTime(to, now, tau);
}

function clack(delay = 0) {
  soundState.clacks++;
  if (!ctx || !master || ctx.state !== "running") return;
  const n = Math.floor(ctx.sampleRate * 0.08);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n / 6));
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 1.2;
  const g = ctx.createGain(); g.gain.value = 0.5;
  src.connect(bp); bp.connect(g); g.connect(master); src.start(ctx.currentTime + delay);
}

/** Called once per animation frame after refreshLive(). */
export function updateSound() {
  const lab = useLab.getState();
  const on = lab.sound && lab.route === "run" && !document.hidden;
  soundState.on = on;
  const s = useSim.getState();
  const ids = s.scenario.areas.map((a) => a.id);
  const key = ids.join(",");
  if (ctx && key !== voiceKey) { buildVoices(ids); voiceKey = key; }

  // breaker clacks: count the trips and shedding stages the playhead has passed while playing forward
  const evs = s.scenario.events ?? [];
  const passed = s.samples.t.length ? evs.filter((e) => (e.kind === "unit_trip" || e.kind === "load_shed") && s.t >= e.t_s - 1e-9).length : 0;
  // one clack per breaker, 70 ms apart, even when fast playback passes several in one frame
  if (on && live.running && s.t >= lastT && passed > breakersSeen && breakersSeen >= 0)
    for (let k = 0; k < passed - breakersSeen; k++) clack(0.07 * k);
  breakersSeen = passed;
  lastT = s.t;

  // audio params are only touched while the audio clock runs: a suspended clock never drops old automation events
  const audible = !!ctx && ctx.state === "running";
  const coast = live.blackout ? Math.max(0, 1 - (performance.now() - live.blackoutWall) / 1000 / COAST_S) : 1;
  // heard only while a run plays (and during a blackout's wind-down): a paused or finished run is silent
  const playing = live.running || (live.blackout && coast > 0);
  soundState.level = on && playing ? LEVEL * coast : 0;
  for (const a of s.scenario.areas) {
    const anyOnline = s.scenario.units.some((u) => u.area_id === a.id && live.online[u.id] !== false);
    const w = live.w[a.id] ?? 0;
    // in a blackout the solver's last sample is held; the hum winds down from there (display only)
    const f = humPitch(w) * (live.blackout ? 0.35 + 0.65 * coast : 1);
    soundState.pitch[a.id] = f;
    const v = voices[a.id];
    if (!audible || !v) continue;
    glide(v.saw.frequency, f, 0.03);
    glide(v.sub.frequency, f / 2, 0.03);
    glide(v.out.gain, anyOnline || live.blackout ? 1 : 0, 0.05);
  }
  if (audible && master) glide(master.gain, soundState.level, 0.08);
}
