// End-to-end smoke test: headless Edge over the DevTools protocol (no npm dependencies), against the running
// Vite dev server (:5173) and backend (:8000). Each check drives the UI through the same store actions the controls
// call (dev-only probe window.__gl) or through real DOM clicks, then asserts on what the page shows.
// Fails (exit 1) on any failed assertion, console error, uncaught exception or request to a non-local host.
// Usage: node scripts/e2e_smoke.mjs [check-name[,check-name…]]
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ONLY = process.argv[2];
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = "http://127.0.0.1:5173/";
const PORT = 9334;
const LOCAL = /^(https?|wss?):\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

// waits for the app's dev probe first: a cold page load can take longer than the settle time on a slow machine
const G = "const wait = (ms) => new Promise(r => setTimeout(r, ms)); for (let i = 0; i < 200 && !window.__gl; i++) await wait(100); const g = window.__gl, S = g.useSim, L = g.useLab;";
const until = (cond, ms = 15000) => `await (async () => { for (let i = 0; i < ${ms / 100}; i++) { if (${cond}) return; await wait(100); } throw new Error('timed out waiting for: ' + ${JSON.stringify(cond)}); })();`;
const noOverflow = "document.documentElement.scrollWidth <= innerWidth + 1";

// v1.1 step-by-step lab: 01 Setup (#lab/setup) → 02 Run (#lab/run) → 03 Analysis (#lab/results) → 04 Learn (#lab/learn).
const W = "const wait = (ms) => new Promise(r => setTimeout(r, ms));";
const tile = (text) => `[...document.querySelectorAll('.game__tile')].find(b => b.innerText.includes(${JSON.stringify(text)}))`;
const btn = (text) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const tab = (text) => `[...document.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
const fitsV = "document.documentElement.scrollHeight <= innerHeight + 1";

// name, width, height, url suffix, settle ms, mobile, reducedMotion, js returning {ok, detail}
const CHECKS = [
  ["hero_plays_and_skips", 1440, 900, "", 2500, false, false, `(async () => { ${W}
    ${until("document.querySelector('video')")}
    const v = document.querySelector('video'); const t0 = v.currentTime; await wait(1500); const playing = v.currentTime > t0 || v.ended;
    document.querySelector('.hero__skip').click(); await wait(2500);
    return { ok: playing && location.hash === '#lab/setup' && !!document.querySelector('.page--setup'), detail: { playing, hash: location.hash } }; })()`],
  ["hero_reduced_motion_poster", 1440, 900, "", 1500, false, true, `(async () => { ${W}
    ${until("document.querySelector('.hero')")}
    const v = document.querySelector('video'); const held = !!document.querySelector('.hero.is-held');
    const img = document.querySelector('.hero__media img');
    return { ok: held && !v && !!img, detail: { held, video: !!v, poster: img?.getAttribute('src'), hero: document.querySelector('.hero')?.className, hash: location.hash } }; })()`],
  ["replay_intro_from_lab", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${W}
    ${btn("Intro")}.click(); await wait(1500);
    return { ok: !!document.querySelector('.hero') && !location.hash.startsWith('#lab'), detail: { hash: location.hash } }; })()`],
  ["legacy_links_open_run_step", 1440, 900, "#lab?part=droop&values=1&diagram=1", 6000, false, false, `(async () => { ${G}
    ${until("document.querySelector('canvas')")}
    const l = L.getState();
    const ok = location.hash.startsWith('#lab/run?') && l.route === 'run' && l.selected === 'droop' && l.numeric && !!document.querySelector('dialog.classview[open]')
      && document.querySelector('.pop h2')?.textContent.includes('droop');
    return { ok, detail: { hash: location.hash, route: l.route, selected: l.selected } }; })()`],
  ["setup_preset_readonly_custom_edit", 1440, 900, "#lab/setup", 3000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); ${until("S.getState().analysis?.scenario_id === 'A' && S.getState().analysis.steady_state.valid")}
    const f0 = S.getState().analysis.steady_state.areas[0].f_hz;
    // a preset is shown read-only: values, no inputs
    const ro = !!document.querySelector('.cpanel .prow--ro') && !document.querySelector('.cpanel input') && !document.querySelector('.pform__more');
    if (!ro) return { ok: false, detail: { ro } };
    document.querySelector('.scn--custom').click(); ${until("document.querySelector('.cpanel input')")}
    const first = document.querySelector('.cpanel h3')?.textContent;
    const box = [...document.querySelectorAll('.cmap__box')].find(b => b.getAttribute('aria-label').startsWith('Droop'));
    box.dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(400);
    if (document.querySelector('.cpanel h3')?.textContent !== 'Frequency sensor & droop' || first !== 'Loads A · B · C') return { ok: false, detail: { first, panel: document.querySelector('.cpanel h3')?.textContent } };
    const row =[...document.querySelectorAll('.prow')].find(r => r.querySelector('input[aria-label="Speed regulation (droop) value"]'));
    const sl = row.querySelector('input[type=range]'), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(sl, '0.08'); sl.dispatchEvent(new Event('input', { bubbles: true }));
    ${until("S.getState().analysis && Math.abs(S.getState().analysis.steady_state.areas[0].f_hz - 59.0977) < 1e-3")}
    const chip = row.querySelector('.chip--edit')?.textContent, reset = row.querySelector('.prow__reset');
    const resetText = reset?.textContent, marked = !!document.querySelector('.cmap__box.is-on .cmap__mark'); reset.click();
    ${until("S.getState().scenario.units[0].R_pu_own === 0.05 && Math.abs(S.getState().analysis.steady_state.areas[0].f_hz - 59.4231) < 1e-3")}
    await wait(300);
    const cleared = !row.querySelector('.chip--edit') && !document.querySelector('.cmap__mark');
    // picking a preset again leaves Custom setup and shows it read-only
    [...document.querySelectorAll('.scn')].find(b => b.querySelector('.scn__id')?.textContent === 'A').click(); await wait(400);
    const back = !L.getState().custom && !document.querySelector('.cpanel input');
    return { ok: Math.abs(f0 - 59.4231) < 1e-3 && chip === 'Changed from preset' && resetText.includes('0.050') && marked && cleared && back, detail: { f0, chip, resetText, marked, back } }; })()`],
  ["run_pause_replay", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); ${until("S.getState().analysis?.scenario_id === 'A'")}
    S.getState().setSpeed(1); document.querySelector('.transport__play').click(); ${until("S.getState().t > 0.1", 30000)} const t1 = S.getState().t;
    S.getState().pause(); await wait(800); const t2 = S.getState().t; await wait(800); const t3 = S.getState().t;
    S.getState().replay(); await wait(300); const t4 = S.getState().t; S.getState().pause();
    return { ok: t1 > 0 && t2 === t3 && t4 < t2 && !S.getState().error, detail: { t1, t2, t3, t4 } }; })()`],
  // 02 Run only displays values: labels on the machines, a read-only part card, no inputs anywhere on the page
  ["run_values_display_only", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); ${until("S.getState().analysis?.scenario_id === 'A'")} L.getState().select(null);
    const offAtStart = !L.getState().valueTags && !L.getState().flow && !L.getState().cutaway; L.getState().setValueTags(true);
    ${until("document.querySelectorAll('.scene-tag--vals').length >= 7")}
    const tags = [...document.querySelectorAll('.scene-tag--vals')].map(e => e.textContent);
    const droop = tags.some(t => t.startsWith('Droop') && t.includes('0.050'));
    L.getState().select("governor"); ${until("document.querySelector('.pop h2')")}
    const card = document.querySelectorAll('.pop .pop__val').length, inputs = document.querySelectorAll('.page--run input:not([type=range]):not(.loadchg input)').length;
    const sliders = [...document.querySelectorAll('.page--run input[type=range]')].filter(i => !i.closest('.transport')).length;
    L.getState().select(null); await wait(300);
    const vsw = [...document.querySelectorAll('[role=switch]')].find(b => b.textContent.trim() === 'Value tags'); vsw.click(); await wait(400); const hidden = document.querySelectorAll('.scene-tag--vals').length === 0;
    return { ok: offAtStart && droop && card === 1 && inputs === 0 && sliders === 0 && hidden, detail: { offAtStart, n: tags.length, card, inputs, sliders, hidden } }; })()`],
  // v1.2 trial: one mode (live); a load change mid-run continues the run; values are locked while it plays and
  // editable from 02 Run when paused (a change restarts at t = 0 as a custom setup); graphs under the station
  ["run_load_change_and_values", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); L.getState().setCustom(false); ${until("S.getState().analysis?.scenario_id === 'A'")}
    const modes = [...document.querySelectorAll('button')].filter(b => /^(Live|Analytical)$/.test(b.textContent.trim())).length;
    S.getState().setSpeed(8); S.getState().play(); ${until("S.getState().t > 3")}
    [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply now').click(); await wait(300);
    const ev = (S.getState().scenario.events ?? []).filter(e => e.kind === 'load_step').length;
    ${until("S.getState().samples.t.length && S.getState().samples.t.at(-1) > S.getState().scenario.events.at(-1).t_s + 5")}
    const f = S.getState().samples.series['f_hz.a1']; const fEnd = f.at(-1);
    ${btn("Change values")}.click(); await wait(400); L.getState().select('droop'); await wait(300);
    const lockedInputs = document.querySelectorAll('.sheet .prow input').length;
    S.getState().pause(); await wait(400);
    const openInputs = document.querySelectorAll('.sheet .prow input').length;
    document.querySelector('.rungraphs').scrollIntoView(); await wait(400);
    const graphs = !!document.querySelector('.rungraphs .resp');
    return { ok: modes === 0 && ev === 2 && fEnd < 59.2 && lockedInputs === 0 && openInputs > 0 && graphs, detail: { modes, ev, fEnd, lockedInputs, openInputs, graphs } }; })()`],
  ["trip_and_load_shedding", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("S-TRIP"); L.getState().setCustom(false); L.getState().select(null); await wait(600);
    S.getState().setSpeed(8); S.getState().play(); ${until("S.getState().t > 3", 30000)}
    S.getState().pause(); await wait(500);
    const sheds = (S.getState().scenario.events || []).filter(e => e.kind === "load_shed").length;
    const tripped = [...document.querySelectorAll('.scene-tag__alarm')].some(e => e.textContent.includes("Tripped"));
    const shedTag = [...document.querySelectorAll('.scene-tag__alarm')].some(e => e.textContent.startsWith("Shed 300"));
    const tripCtl = !!document.querySelector('.tripchg button');
    S.getState().reset(); S.getState().setUfls(0, false); await wait(300); S.getState().play();
    ${until("S.getState().blackoutT != null", 30000)}
    const bt = S.getState().blackoutT, stop = S.getState().stopReason || "";
    S.getState().seek(bt); await wait(600);
    const chip = [...document.querySelectorAll('.instr .badge')].some(b => b.textContent === "blackout");
    S.getState().loadPreset("A"); await wait(300);
    return { ok: sheds === 3 && tripped && shedTag && tripCtl && bt > 1 && bt < 3 && stop.includes("blackout") && chip,
      detail: { sheds, tripped, shedTag, tripCtl, bt, chip } }; })()`],
  // the pitch is computed on every page, so most of this runs on 01 Setup (no 3D scene: a headless 3D page is slow);
  // the switch, the breaker clicks and the silence when paused are checked on 02 Run
  ["turbine_sound_follows_frequency", 1440, 900, "#lab/setup", 3000, false, false, `(async () => { ${G}
    const ss = g.soundState, sw = () => [...document.querySelectorAll('[role=switch]')].find(b => b.textContent.trim() === "Sound");
    S.getState().loadPreset("A"); L.getState().setCustom(false); await wait(600); const base = ss.pitch.a1;
    S.getState().play(); ${until("S.getState().samples.t.length > 0")} S.getState().pause();
    const tEnd = S.getState().samples.t.at(-1); S.getState().seek(1.2); await wait(300); const low = ss.pitch.a1;
    S.getState().seek(tEnd); await wait(300); const settled = ss.pitch.a1, wSS = S.getState().analysis.steady_state.areas[0].w_pu;
    // the hum's pitch is 110 Hz × e^(30·Δω) of the solver sample: lower while the frequency is low, settling with it
    const follows = Math.abs(base - 110) < 0.01 && low < settled - 1 && settled < base && Math.abs(settled - 110 * Math.exp(30 * wSS)) < 0.2;
    S.getState().loadPreset("C"); await wait(300); const twoVoices = "a1" in ss.pitch && "a2" in ss.pitch;
    const quietElsewhere = !ss.on && ss.level === 0;
    S.getState().loadPreset("S-TRIP"); L.getState().setCustom(false); L.getState().go("run"); ${until("sw()", 30000)}
    const offAtStart = sw().getAttribute('aria-checked') === 'false';
    sw().click(); const c0 = ss.clacks; S.getState().setSpeed(8); S.getState().play();
    ${until("S.getState().t > 3", 60000)} S.getState().pause(); const clacks = ss.clacks - c0;
    ${until("ss.level === 0", 10000)} const quietWhenPaused = ss.on && ss.level === 0;
    sw().click(); ${until("!ss.on", 10000)} const offAgain = sw().getAttribute('aria-checked') === 'false';
    return { ok: offAtStart && follows && twoVoices && clacks === 4 && quietWhenPaused && quietElsewhere && offAgain,
      detail: { offAtStart, base, low, settled, twoVoices, clacks, quietWhenPaused, quietElsewhere, offAgain } }; })()`],
  ["explain_this_run", 1440, 900, "#lab/results", 3000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); L.getState().setCustom(false); ${until("S.getState().analysis?.scenario_id === 'A'")}
    ${until(btn("Explain this run"))} ${btn("Explain this run")}.click();
    ${until("document.querySelector('.explain__text')", 30000)}
    const text = document.querySelector('.explain__text').innerText, note = document.querySelector('.explain__note')?.innerText || "";
    // without a key on the test server the template writes it; either way the solver's numbers are in it
    const numbers = text.includes("59.42 Hz") && text.includes("73.96");
    const labelled = /template|Gemini/.test(note);
    S.getState().loadPreset("B"); await wait(800); const cleared = !document.querySelector('.explain__text');
    return { ok: numbers && labelled && cleared && ${noOverflow}, detail: { numbers, labelled, cleared, note: note.slice(0, 80) } }; })()`],
  ["guide_replays_the_tour", 1440, 900, "#lab/results", 3000, false, false, `(async () => { ${G}
    L.getState().setTourStep(-1); await wait(300); const hiddenAfterSkip = !document.querySelector('.coach');
    ${btn("Guide")}.click(); ${until("document.querySelector('.coach') && L.getState().route === 'setup'")} await wait(300);
    const onSetup = L.getState().route === "setup" && /one run first/i.test(document.querySelector('.coach').innerText);
    ${btn("Show me")}.click(); ${until("location.hash === '#lab/run' && /2 \\/ 3/.test(document.querySelector('.coach')?.innerText || '')")}
    const exampleA = S.getState().scenario.id === "A";
    [...document.querySelectorAll('.coach button')].find(b => b.textContent.includes("Skip")).click(); await wait(300);
    const skipped = !document.querySelector('.coach') && localStorage.getItem("gridlab.tour") === "done";
    return { ok: hiddenAfterSkip && onSetup && exampleA && skipped, detail: { hiddenAfterSkip, onSetup, exampleA, skipped } }; })()`],
  ["stability_game", 1440, 900, "", 2500, false, false, `(async () => { ${G}
    ${btn("Play: Stable or not?")}.click(); ${until("location.hash === '#lab/game' && document.querySelector('.game__mode')")}
    document.querySelector('.game__mode--numbers').click(); ${until("document.querySelector('.game__q')", 30000)}
    const first = document.querySelector('.game__knob').innerText.includes("0.05 pu") && /stay stable/.test(document.querySelector('.game__q').innerText);
    ${tile("Stable")}.click(); ${until("document.querySelector('.game__verdict')")} await wait(3000);
    const right = /Right/i.test(document.querySelector('.game__verdict').innerText) && /Score 1/.test(document.querySelector('.game__hud').innerText);
    const drawn = document.querySelectorAll('.game__chart svg polyline').length > 0 && /59\\.42 Hz/.test(document.querySelector('.game__out').innerText);
    ${btn("Open this run in the lab")}.click(); ${until("location.hash === '#lab/run'")}
    const lab = L.getState().custom && S.getState().scenario.units[0].R_pu_own === 0.05 && /^Game:/.test(S.getState().scenario.title);
    return { ok: first && right && drawn && lab, detail: { first, right, drawn, lab } }; })()`],
  ["game_plain_rounds", 1440, 900, "#lab/game", 2500, false, false, `(async () => { ${G}
    ${until("document.querySelector('.game__mode--story')")} document.querySelector('.game__mode--story').click();
    ${until("document.querySelector('.game__tile')", 30000)}
    const story = /factory/.test(document.querySelector('.game__story').innerText) && !document.querySelector('.game__ctx');
    ${tile("It dips, then settles a little below 60 Hz")}.click(); ${until("document.querySelector('.game__verdict')")} await wait(3000);
    const whatif = /Right/i.test(document.querySelector('.game__verdict').innerText) && document.querySelectorAll('.game__chart svg polyline').length > 0;
    ${btn("Next round")}.click(); ${until("document.querySelector('.game__round--quiz .game__tile')", 30000)}
    ${tile("The kinetic energy stored in the spinning rotors")}.click(); ${until("document.querySelector('.game__verdict')")}
    const quiz = /Right/i.test(document.querySelector('.game__verdict').innerText) && /p\\. 6/.test(document.querySelector('.game__source').innerText);
    ${btn("Next round")}.click(); ${until("document.querySelector('.game__round--part .game__tile') && document.querySelector('.scene-tag--selected')", 30000)}
    const hidden = L.getState().quizParts && L.getState().selected === 'governor' && document.querySelector('.scene-tag--selected').innerText.trim() === '?';
    ${tile("Governor & steam valve")}.click(); ${until("document.querySelector('.game__verdict')")} await wait(600);
    const named = /Right/i.test(document.querySelector('.game__verdict').innerText) && !L.getState().quizParts && /Governor/.test(document.querySelector('.scene-tag--selected')?.innerText ?? '');
    ${btn("Menu")}.click(); await wait(400);
    const reset = !L.getState().quizParts && L.getState().selected === null;
    return { ok: story && whatif && quiz && hidden && named && reset, detail: { story, whatif, quiz, hidden, named, reset } }; })()`],
  ["add_and_remove_units", 1440, 900, "#lab/setup", 3000, false, false, `(async () => { ${G}
    S.getState().loadPreset("B"); await wait(500); const n0 = S.getState().scenario.units.length;
    for (let i = 0; i < 4; i++) S.getState().addUnit(0); await wait(600); const n6 = S.getState().scenario.units.length;
    S.getState().addUnit(0); await wait(300); const capped = S.getState().scenario.units.length;
    S.getState().removeUnit(5); S.getState().removeUnit(4); await wait(600); const n4 = S.getState().scenario.units.length;
    ${until("S.getState().analysis && S.getState().analysis.steady_state.units.length === 4")}
    const chips = document.querySelectorAll('.units [role=tab]').length;
    return { ok: n0 === 2 && n6 === 6 && capped === 6 && n4 === 4 && chips >= 4 && !S.getState().error, detail: { n0, n6, capped, n4, chips } }; })()`],
  ["diagram_sheet_popover_sync", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); await wait(500);
    if (!document.querySelector('.sheet')) ${btn("Block diagram")}.click(); await wait(400);
    L.getState().select("governor"); await wait(500);
    const lit = [...document.querySelectorAll('.lfc-block.is-on')].map(b => b.getAttribute('aria-label'));
    const tb = [...document.querySelectorAll('.lfc-block')].find(b => b.getAttribute('aria-label') === 'Turbine block');
    tb.dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(500);
    const sel = L.getState().selected, pop = document.querySelector('.pop h2')?.textContent, rows = document.querySelectorAll('.pop .pop__val').length;
    return { ok: lit.includes('Governor block') && sel === 'turbine' && pop === 'Steam turbine' && rows === 1, detail: { lit, sel, pop, rows } }; })()`],
  ["advanced_unlocked_example_C", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    const h = await (await fetch('http://127.0.0.1:8000/api/health')).json();
    const findAdv = () => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Advanced');
    ${until("findAdv()")} const b = findAdv();
    b.click(); ${until("S.getState().analysis?.scenario_id === 'C'")}
    if (!document.querySelector('.sheet')) ${btn("Block diagram")}.click(); await wait(400);
    const ss = S.getState().analysis.steady_state;
    const ok = h.advanced_enabled && !b.disabled && S.getState().scenario.module === 'advanced' && Math.abs(ss.p12_mw + 84.5) < 1e-6
      && ss.areas.every(a => Math.abs(a.f_hz - 59.7) < 1e-9) && !!document.querySelector('.scene-tag') && document.body.innerText.includes('Two-area loop');
    return { ok, detail: { p12: ss.p12_mw, f: ss.areas.map(a => a.f_hz), version: h.version } }; })()`],
  ["agc_switch_restarts_paused", 1440, 900, "#lab/setup", 3000, false, false, `(async () => { ${G}
    S.getState().loadPreset("C"); ${until("S.getState().analysis?.scenario_id === 'C'")}
    S.getState().setAgc(0, true); S.getState().setAgc(1, true); ${until("S.getState().analysis && S.getState().analysis.steady_state.areas.every(a => a.ace_pu !== null && Math.abs(a.w_pu) < 1e-12)")}
    const ss = S.getState().analysis.steady_state; L.getState().setCustom(true); L.getState().select("agc"); await wait(400);
    return { ok: Math.abs(ss.p12_mw) < 1e-9 && S.getState().t === 0 && !S.getState().error && !!document.querySelector('.prow input[aria-label="AGC integral gain value"]'), detail: { p12: ss.p12_mw, ki: S.getState().scenario.areas.map(a => a.Ki) } }; })()`],
  ["analysis_after_analytical_run", 1440, 900, "#lab/run", 6000, false, false, `(async () => { ${G}
    S.getState().loadPreset("A"); ${until("S.getState().analysis?.scenario_id === 'A'")}
    S.getState().setMode("analytical"); ${until("document.querySelector('.runfoot__done')")}
    await wait(500); const charts = document.querySelectorAll('.tchart').length, baseline = !!${btn("Keep as baseline")};
    ${btn("View analysis →")}.click(); ${until("document.querySelector('.summary__lines li')")}
    const summary = document.querySelector('.summary__lines').innerText;
    ${tab("Stability")}.click(); await wait(500); const routh = !!document.querySelector('.routh'), locus = !!document.querySelector('.rlocus');
    ${tab("Calculations")}.click(); await wait(500); const steps = document.querySelectorAll('.step').length;
    S.getState().setMode("live");
    const ok = location.hash === '#lab/results' && summary.includes('59.423') && routh && locus && steps > 5 && charts >= 3 && baseline && !document.querySelector('.tchart');
    return { ok, detail: { hash: location.hash, routh, locus, steps, charts, baseline } }; })()`],
  ["learn_page", 1440, 900, "#lab/learn", 3000, false, false, `(async () => { ${W}
    ${until("document.querySelector('.ex') && document.querySelector('.learn__diagram svg')")}
    const text = document.body.innerText;
    return { ok: !!document.querySelector('.ex__list') && !!document.querySelector('.lfc--class') && !!document.querySelector('.ex__lead') && !/lecture|slide|\bp\.\s?\d/i.test(text), detail: { hash: location.hash, lead: !!document.querySelector('.ex__lead') } }; })()`],
  ["layout_1280x720_run", 1280, 720, "#lab/run", 6000, false, false, `(async () => { ${W} ${until("document.querySelector('canvas')")}
    return { ok: ${noOverflow} && ${fitsV} && !!document.querySelector('.transport__play'), detail: { sw: document.documentElement.scrollWidth } }; })()`],
  ["layout_1280x600_setup", 1280, 600, "#lab/setup", 3000, false, false, `(async () => { ${W} ${until(btn("Go to the lab"))} const go = ${btn("Go to the lab")}; const r = go.getBoundingClientRect();
    return { ok: ${noOverflow} && ${fitsV} && r.bottom <= innerHeight, detail: { sw: document.documentElement.scrollWidth, go: r.bottom } }; })()`],
  ["layout_1440x900_results", 1440, 900, "#lab/results", 3000, false, false, `(async () => { ${W} ${until("document.querySelector('.tabs')")} await wait(800);
    return { ok: ${noOverflow} && ${fitsV} && !!document.querySelector('.tabs'), detail: { sw: document.documentElement.scrollWidth } }; })()`],
  ["layout_375x812", 375, 812, "#lab/setup", 3000, true, false, `(async () => { ${G} S.getState().loadPreset("C"); await wait(800);
    const steps = document.querySelectorAll('.stepbar__b').length, setupOk = ${noOverflow};
    L.getState().go("run"); ${until("document.querySelector('canvas')")} await wait(1500);
    return { ok: setupOk && ${noOverflow} && steps === 4, detail: { sw: document.documentElement.scrollWidth, w: innerWidth, steps } }; })()`],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = join(tmpdir(), `gl3d-e2e-${process.pid}`);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* stale */ }
const edge = spawn(EDGE, ["--headless=new", "--hide-scrollbars", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });

const DT = `http://127.0.0.1:${PORT}/json`;
let first;
for (let i = 0; i < 50 && !first; i++) {
  await sleep(200);
  try { first = (await (await fetch(`${DT}/list`)).json()).find((t) => t.type === "page"); } catch { /* not up */ }
}
if (!first) { edge.kill(); throw new Error("Edge DevTools endpoint did not come up"); }
let id = 0;
const pending = new Map();
const errors = [], warnings = [], external = new Set();
let ws, target = first;
const onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") {
    const text = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    if (m.params.type === "error") errors.push(text); else if (m.params.type === "warning") warnings.push(text);
  }
  if (m.method === "Runtime.exceptionThrown") errors.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
  if (m.method === "Network.requestWillBeSent") {
    const u = m.params.request.url;
    if (!LOCAL.test(u) && !/^(data|blob|about|chrome-extension):/.test(u)) external.add(u);
  }
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
/* Each check gets a fresh tab: closing the previous one releases its software-WebGL context and heap completely.
   One long-lived tab built up renderer memory until a later 3D page stopped answering. */
async function freshTab() {
  if (ws) { ws.onmessage = null; ws.close(); pending.clear(); }
  const next = await (await fetch(`${DT}/new?about:blank`, { method: "PUT" })).json();
  if (target) await fetch(`${DT}/close/${target.id}`).catch(() => {});
  target = next;
  ws = new WebSocket(next.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = onmessage;
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
}

let failed = 0;
const NO_ANSWER = "no answer from the page within 90 s";
for (const [name, w, h, suffix, settle, mobile, reduced, js] of CHECKS) {
  if (ONLY && !ONLY.split(",").includes(name)) continue;
  // headless Edge's software renderer now and then freezes a tab for good (about one check in 18, a different one each
  // run; the same check passes on its own). Such a check is run once more in a new tab, and the retry is reported.
  // An assertion failure is never retried, and a page that freezes twice fails.
  for (let attempt = 1; attempt <= 2; attempt++) {
  await freshTab();
  errors.length = 0; warnings.length = 0;
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await send("Emulation.setTouchEmulationEnabled", { enabled: !!mobile });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
  await send("Page.navigate", { url: BASE + suffix }); await sleep(settle);
  // a page that stops answering fails this check instead of hanging the whole run
  const r = await Promise.race([
    send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true }),
    sleep(90000).then(() => ({ result: { exceptionDetails: { exception: { description: NO_ANSWER } } } })),
  ]);
  const v = r.result?.result?.value;
  const thrown = r.result?.exceptionDetails?.exception?.description;
  if (thrown === NO_ANSWER && attempt === 1) { console.log(`RETRY ${name}  ${w}x${h}  the page gave no answer within 90 s; running it again in a new tab`); continue; }
  const ok = !!v?.ok && !thrown && errors.length === 0;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${w}x${h}  ${JSON.stringify(v?.detail ?? thrown ?? null)}${attempt > 1 ? "  (second try)" : ""}`);
  for (const e of errors) console.log(`  console error: ${e}`);
  for (const x of warnings) console.log(`  warning: ${x.slice(0, 120)}`);
  break;
  }
}
console.log(external.size ? `FAIL  offline: ${external.size} external request(s)\n  ${[...external].join("\n  ")}` : "PASS  offline: no requests left 127.0.0.1 / localhost");
if (external.size) failed++;
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
ws.close(); edge.kill();
process.exit(failed ? 1 : 0);
