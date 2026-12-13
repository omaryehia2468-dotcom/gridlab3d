// Reproducible review screenshots: headless Edge driven over the DevTools protocol (no npm dependencies).
// The viewport is fixed with Emulation.setDeviceMetricsOverride *before* navigation, so the layout and the
// WebGL canvas are measured at the final size (the --screenshot flag resizes after layout and leaves a stale canvas).
// Needs the Vite dev server on :5173.  Usage: node scripts/capture_screens.mjs [outdir] [only-name]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const OUT = resolve(process.argv[2] ?? "docs/reviews/m1");
const ONLY = process.argv[3];
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = "http://127.0.0.1:5173/";
const PORT = 9333;

// name, width, height, url suffix, wait ms (wall clock; SwiftShader renders slowly), mobile?, js to run before the shot
const BEHIND_GENERATOR = `(async () => { const s = window.__lab.get(); s.camera.position.set(12, 2.2, 3.2);
  s.controls.target.set(-7.6, 2.0, -2.4); s.controls.update(); await new Promise(r => setTimeout(r, 1500)); })()`;
const REPLAY_INTRO = `(async () => { [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Replay intro').click();
  await new Promise(r => setTimeout(r, 10000)); })()`;
const SHOTS = [
  ["01a_hero_video_start", 1440, 900, "", 1200],
  ["01_hero_1440x900", 1440, 900, "", 12000],
  ["01b_hero_375x812", 375, 812, "", 12000, true],
  ["01c_hero_1440x760", 1440, 760, "", 12000],
  ["02_lab_entry_1440x900", 1440, 900, "#lab", 9000],
  ["03_station_overview", 1440, 900, "#lab?view=station", 9000],
  ["04_turbine_cutaway", 1440, 900, "#lab?part=turbine&cutaway=1", 9000],
  ["05_turbine_closed", 1440, 900, "#lab?part=turbine&cutaway=0", 9000],
  ["06_generator", 1440, 900, "#lab?part=rotor", 9000],
  ["07_sync_selection_droop", 1440, 900, "#lab?part=droop&values=1", 9000],
  ["08_lab_375x812", 375, 812, "#lab?part=governor", 9000, true],
  ["09_lab_1440x760", 1440, 760, "#lab?view=station", 9000],
  ["11_classroom_diagram", 1440, 900, "#lab?part=turbine&diagram=1", 9000],
  ["11b_classroom_diagram_values", 1440, 900, "#lab?part=droop&values=1&diagram=1", 9000],
  ["11c_classroom_diagram_1280x720", 1280, 720, "#lab?part=rotor&diagram=1", 9000],
  ["13_replay_intro_from_lab", 1440, 900, "#lab?part=rotor", 9000, false, REPLAY_INTRO],
  ["12_label_occlusion_behind_generator", 1440, 900, "#lab?view=station", 9000, false, BEHIND_GENERATOR],
  // v1.1 intro: explainer-video buttons, and the player open on part 03 a few seconds in
  ["14_tour_buttons_1440x900", 1440, 900, "", 12000],
  ["15_tour_player_1440x900", 1440, 900, "", 12000, false, `(async () => {
    [...document.querySelectorAll('.hero__parts button')].find(b => b.textContent.includes('Steam turbine')).click();
    const v = await new Promise(r => { const t = setInterval(() => { const x = document.querySelector('.tour__video'); if (x) { clearInterval(t); r(x); } }, 100); });
    v.muted = true; await v.play().catch(() => {}); await new Promise(r => setTimeout(r, 400));
    v.currentTime = 17; await new Promise(r => v.addEventListener('seeked', r, { once: true })); v.pause();
    await new Promise(r => setTimeout(r, 1500)); })()`],
];

// M3 (playable lab): every number on screen comes from the backend; the probe calls the same store actions as the UI.
const G = "const g = window.__gl, S = g.useSim, L = g.useLab, wait = (ms) => new Promise(r => setTimeout(r, ms));";
const RUN = (secs, extra = "") => `(async () => { ${G} S.getState().setSpeed(1); L.getState().setAnalysisOpen(true); ${extra}
  S.getState().play(); await wait(${secs} * 1000); S.getState().pause(); await wait(800); })()`;
const STEP_LOAD = `(async () => { ${G} L.getState().setAnalysisOpen(true); S.getState().loadPreset("A"); await wait(500);
  S.getState().play(); await wait(5000); const s = S.getState(), a = s.scenario.areas[0].id;
  s.setLoadMW(a, g.commandedLoad(s.scenario, a, s.t) + 10); await wait(7000); S.getState().pause(); await wait(800); })()`;
const ADD_UNITS = `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); S.getState().addUnit(1); S.getState().addUnit(0); await wait(400);
  L.getState().setAnalysisOpen(true); S.getState().play(); await wait(6000); S.getState().pause(); L.getState().setAnalysisOpen(false); await wait(2500); })()`;
const SIX = `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); for (let i = 0; i < 4; i++) S.getState().addUnit(0);
  await wait(4000); })()`;
const SELECT_U2 = `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); L.getState().select("governor", 1); await wait(3500); })()`;
const STAB = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(1500);
  [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === 'Stability').click(); await wait(1500); })()`;
const CALC = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(1500);
  [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === 'Calculations').click(); await wait(1500); })()`;
const UNSTABLE = `(async () => { ${G} S.getState().loadPreset("A"); await wait(300); S.getState().setUnit(0, { R_pu_own: 0.01 }); await wait(600);
  L.getState().setAnalysisOpen(true); S.getState().play(); await wait(9000); await wait(800); })()`;
const M3_SHOTS = [
  ["m3_01_run_A_1440x900", 1440, 900, "#lab?view=station", 9000, false, RUN(8)],
  ["m3_02_load_step_live", 1440, 900, "#lab?view=station", 9000, false, STEP_LOAD],
  ["m3_03_four_units_B", 1440, 900, "#lab?view=station", 9000, false, ADD_UNITS],
  ["m3_04_six_units_overview", 1440, 900, "#lab?view=station", 9000, false, SIX],
  ["m3_05_select_unit2_governor", 1440, 900, "#lab?view=station", 9000, false, SELECT_U2],
  ["m3_06_stability_tab", 1440, 900, "#lab?view=station", 9000, false, STAB],
  ["m3_07_calculations_tab", 1440, 900, "#lab?view=station", 9000, false, CALC],
  ["m3_08_unstable_droop_stop", 1440, 900, "#lab?view=station", 9000, false, UNSTABLE],
  ["m3_09_run_1280x720", 1280, 720, "#lab?view=station", 9000, false, RUN(6)],
  ["m3_10_run_1440x760_short", 1440, 760, "#lab?view=station", 9000, false, RUN(6)],
  ["m3_11_lab_375x812", 375, 812, "#lab?view=station", 9000, true, RUN(5)],
];
if (OUT.replaceAll("\\", "/").split("/").pop() === "m3") SHOTS.splice(0, SHOTS.length, ...M3_SHOTS);
// M4 (Fundamentals complete): AVR loop, analytical mode, supplemental presets, exercises and solver-checked challenges.
const TAB = (name) => `[...document.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === '${name}').click();`;
const BTN = (sel, starts) => `[...document.querySelectorAll('${sel}')].find(b => b.textContent.trim().startsWith('${starts}')).click();`;
const AVR_STEP = `(async () => { ${G} S.getState().loadPreset("S-AVR"); await wait(500); L.getState().select("exciter"); await wait(600);
  L.getState().setAnalysisOpen(true); S.getState().setMode("analytical"); await wait(4000); })()`;
const ANALYTICAL_B = `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); L.getState().setAnalysisOpen(true);
  S.getState().setMode("analytical"); await wait(4000); })()`;
const FOUR_U = `(async () => { ${G} S.getState().loadPreset("S-4U"); await wait(400); L.getState().setAnalysisOpen(true); S.getState().play(); await wait(7000); S.getState().pause(); await wait(800); })()`;
const LOW_R = `(async () => { ${G} S.getState().loadPreset("S-LOWR"); await wait(400); L.getState().setAnalysisOpen(true);
  S.getState().setMode("analytical"); await wait(4000); })()`;
const EX_A = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")} await wait(1500);
  for (let i = 0; i < 4; i++) { ${BTN(".ex__nav button", "Next step")} await wait(300); } await wait(800); })()`;
const EX_B = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")} await wait(800);
  ${BTN(".ex__list button", "BTwo generators in parallel")} await wait(400); ${BTN(".ex__cta button", "Load")} await wait(2500);
  ${BTN(".ex__nav button", "Show all")} await wait(1200); document.querySelector('.drawer__body').scrollTop = 520; await wait(500); })()`;
const CH_FAIL = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")} await wait(1500);
  ${BTN(".ex__list button", "C1")} await wait(400); ${BTN(".ex__nav button", "Check")} await wait(3000); })()`;
const CH_SHARE = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")} await wait(1500);
  ${BTN(".ex__list button", "C3")} await wait(400); ${BTN(".ex__nav button", "Load")} await wait(800);
  S.getState().setUnit(1, { R_pu_own: 0.05 }); await wait(600); ${BTN(".ex__nav button", "Check")} await wait(3000);
  document.querySelector('.drawer__body').scrollTop = 400; await wait(400); })()`;
const CH_AVR = `(async () => { ${G} L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")} await wait(1500);
  ${BTN(".ex__list button", "C4")} await wait(400); ${BTN(".ex__nav button", "Load")} await wait(800);
  S.getState().setUnit(0, { avr: { ...S.getState().scenario.units[0].avr, Ka: 25 } }); await wait(600); ${BTN(".ex__nav button", "Check")} await wait(3000);
  document.querySelector('.drawer__body').scrollTop = 400; await wait(400); })()`;
const EX_PHONE = EX_A.replace("await wait(800); })()", "document.querySelector('.ex').scrollIntoView(); await wait(800); })()");
const M4_SHOTS = [
  ["m4_01_avr_step_analytical", 1440, 900, "#lab?view=station", 9000, false, AVR_STEP],
  ["m4_02_analytical_B", 1440, 900, "#lab?view=station", 9000, false, ANALYTICAL_B],
  ["m4_03_supplemental_four_units", 1440, 900, "#lab?view=station", 9000, false, FOUR_U],
  ["m4_04_supplemental_low_droop", 1440, 900, "#lab?view=station", 9000, false, LOW_R],
  ["m4_05_worked_example_A_steps", 1440, 900, "#lab?view=station", 9000, false, EX_A],
  ["m4_06_worked_example_B_all", 1440, 900, "#lab?view=station", 9000, false, EX_B],
  ["m4_07_challenge_nadir_not_yet", 1440, 900, "#lab?view=station", 9000, false, CH_FAIL],
  ["m4_08_challenge_share_solved", 1440, 900, "#lab?view=station", 9000, false, CH_SHARE],
  ["m4_09_challenge_avr_unstable", 1440, 900, "#lab?view=station", 9000, false, CH_AVR],
  ["m4_10_exercises_1280x720", 1280, 720, "#lab?view=station", 9000, false, EX_A],
  ["m4_11_exercises_375x812", 375, 812, "#lab?view=station", 9000, true, EX_PHONE],
  ["m4_12_avr_1440x760", 1440, 760, "#lab?view=station", 9000, false, AVR_STEP],
];
const OUT_NAME = OUT.replaceAll("\\", "/").split("/").pop();
if (OUT_NAME === "m4") SHOTS.splice(0, SHOTS.length, ...M4_SHOTS);
// M5 (Advanced): two-area primary control (Example C), tie-line convention, single- and two-area AGC.
const PRESET = (id, mode = "analytical", extra = "") => `(async () => { ${G} S.getState().loadPreset("${id}"); await wait(800);
  L.getState().setAnalysisOpen(true); ${extra} S.getState().setMode("${mode}"); await wait(4500); })()`;
const C_LIVE = `(async () => { ${G} S.getState().loadPreset("C"); await wait(800); L.getState().setAnalysisOpen(true);
  S.getState().setSpeed(1); S.getState().play(); await wait(8000); S.getState().pause(); await wait(800); })()`;
const DIAG = (id) => `(async () => { ${G} S.getState().loadPreset("${id}"); await wait(800); L.getState().setDiagramOpen(true); await wait(1500); })()`;
const TIE_PHYS = `(async () => { ${G} S.getState().loadPreset("C"); await wait(800); L.getState().select("tieLine"); await wait(400);
  S.getState().setTie({ convention: "physical_per_rad" }); await wait(800); L.getState().setAnalysisOpen(true); S.getState().setMode("analytical"); await wait(4500); })()`;
const AGC_SEL = PRESET("C-AGC", "analytical", `L.getState().select("agc"); await wait(400);`);
const EX_C = `(async () => { ${G} S.getState().loadPreset("C"); await wait(800); L.getState().setAnalysisOpen(true); await wait(800); ${TAB("Exercises")}
  for (let i = 0; i < 40 && ![...document.querySelectorAll('.ex__nav button')].some(b => b.textContent.trim() === 'Show all'); i++) await wait(250);
  ${BTN(".ex__nav button", "Show all")} await wait(1500); document.querySelector('.drawer__body').scrollTop = 420; await wait(500); })()`;
const M5_SHOTS = [
  ["m5_01_C_live_run", 1440, 900, "#lab?view=station", 9000, false, C_LIVE],
  ["m5_02_C_analytical", 1440, 900, "#lab?view=station", 9000, false, PRESET("C")],
  ["m5_03_two_area_diagram_p23", 1440, 900, "#lab?view=station", 9000, false, DIAG("C")],
  ["m5_04_C_AGC_analytical", 1440, 900, "#lab?view=station", 9000, false, AGC_SEL],
  ["m5_05_two_area_agc_diagram_p27", 1440, 900, "#lab?view=station", 9000, false, DIAG("C-AGC")],
  ["m5_06_single_area_agc_diagram_p21", 1440, 900, "#lab?view=station", 9000, false, DIAG("A-AGC")],
  ["m5_07_A_AGC_analytical", 1440, 900, "#lab?view=station", 9000, false, PRESET("A-AGC")],
  ["m5_08_tie_physical_convention", 1440, 900, "#lab?view=station", 9000, false, TIE_PHYS],
  ["m5_09_worked_example_C", 1440, 900, "#lab?view=station", 9000, false, EX_C],
  ["m5_10_C_AGC_1280x720", 1280, 720, "#lab?view=station", 9000, false, AGC_SEL],
  ["m5_11_C_375x812", 375, 812, "#lab?view=station", 9000, true, PRESET("C")],
  ["m5_12_C_AGC_1440x760", 1440, 760, "#lab?view=station", 9000, false, AGC_SEL],
];
if (OUT_NAME === "m5") SHOTS.splice(0, SHOTS.length, ...M5_SHOTS);
// M6 (verification and polish): phone layouts with several units, projector size (1280×720).
const SIX_A = (mode) => `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); for (let i = 0; i < 4; i++) S.getState().addUnit(0);
  await wait(800); L.getState().setAnalysisOpen(true); S.getState().setMode("${mode}"); await wait(4500); })()`;
const M6_SHOTS = [
  ["m6_01_C_375x812_compact_tags", 375, 812, "#lab?view=station", 9000, true, PRESET("C")],
  ["m6_02_six_units_375x812", 375, 812, "#lab?view=station", 9000, true, SIX_A("analytical")],
  ["m6_03_C_select_tie_375x812", 375, 812, "#lab?view=station", 9000, true, TIE_PHYS],
  ["m6_04_six_units_1280x720", 1280, 720, "#lab?view=station", 9000, false, SIX_A("analytical")],
  ["m6_05_C_AGC_diagram_1280x720", 1280, 720, "#lab?view=station", 9000, false, DIAG("C-AGC")],
  ["m6_06_A_run_1280x720", 1280, 720, "#lab?view=station", 9000, false, RUN(6)],
];
if (OUT_NAME === "m6") SHOTS.splice(0, SHOTS.length, ...M6_SHOTS);
// v1.1 step-by-step lab (docs/UI_REDESIGN_BRIEF.md): one shot per step, the walkthrough A → change R → Run → Results → Learn,
// and the brief's viewports (1440×900, 1280×720, 1280×600, 375×812). Usage: node scripts/capture_screens.mjs docs/reviews/ui-steps
const R08 = `L.getState().setCustom(true); L.getState().select("droop"); await wait(400); const row =[...document.querySelectorAll('.prow')].find(r => r.querySelector('input[aria-label="Speed regulation (droop) value"]'));
  const sl = row.querySelector('input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(sl, '0.08');
  sl.dispatchEvent(new Event('input', { bubbles: true })); await wait(1500);`;
const SETUP_R = `(async () => { ${G} S.getState().loadPreset("A"); await wait(800); ${R08} })()`;
const SETUP_PRESET = `(async () => { ${G} S.getState().loadPreset("A"); L.getState().setCustom(false); L.getState().select("droop"); await wait(800); })()`;
// Headless Edge renders with SwiftShader, far below real time, so a shot does not wait for playback: it waits for the
// backend's samples to reach t (the first 20 s chunk), then moves the playhead there (the same seek a chart click does).
const PLAY_TO = (t) => `S.getState().play(); for (let i = 0; i < 160 && !(S.getState().samples.t.at(-1) >= ${t}); i++) await wait(250); S.getState().pause(); S.getState().seek(${t}); await wait(2500);`;
const RUN_STEP = (extra = "") => `(async () => { ${G} S.getState().loadPreset("A"); await wait(800); L.getState().setCustom(true); S.getState().setUnit(0, { R_pu_own: 0.08 }); await wait(600);
  ${extra} ${PLAY_TO(19.5)} })()`;
const POPOVER = RUN_STEP(`L.getState().select("droop"); await wait(400);`);
const SHEET = `(async () => { ${G} S.getState().loadPreset("A"); await wait(800); ${BTN(".sidetabs button", "Block diagram")} await wait(400);
  L.getState().select("governor"); await wait(3000); })()`;
const RESULTS = (t = "Results") => `(async () => { ${G} S.getState().loadPreset("A"); await wait(500); S.getState().setUnit(0, { R_pu_own: 0.08 });
  await wait(500); S.getState().setMode("analytical"); await wait(2500); L.getState().go("results"); await wait(1200); ${TAB(t)} await wait(1500); })()`;
// "Explain this run" on 03 Analysis (A-42), Example A as given
const EXPLAIN = `(async () => { ${G} S.getState().loadPreset("A"); await wait(500); S.getState().setMode("analytical"); await wait(2500);
  L.getState().go("results"); await wait(1200); [...document.querySelectorAll('button')].find(b => b.textContent.trim() === "Explain this run")?.click();
  for (let i = 0; i < 60 && !document.querySelector('.explain__text'); i++) await wait(250); await wait(800); })()`;
// v1.5 stability game (A-43): learning series round 3 (droop 0.02 vs 0.012 pu), answered, both curves drawn
const GAME = `(async () => { const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const B = (t) => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(t));
  const until = async (f) => { for (let i = 0; i < 150 && !f(); i++) await wait(200); };
  const T = (t) => [...document.querySelectorAll('.game__tile')].find(b => b.innerText.includes(t));
  await until(() => document.querySelector('.game__mode--numbers')); document.querySelector('.game__mode--numbers').click();
  for (const g of ["Stable", "Unstable"]) { await until(() => T(g)); T(g).click(); await until(() => B("Next round") && !B("Next round").disabled); B("Next round").click(); }
  await until(() => document.querySelectorAll('button.game__case').length === 2); document.querySelectorAll('button.game__case')[0].click();
  await wait(3500); document.querySelector('.page--game').scrollTop = 0; await wait(500); })()`;
// A-44 plain rounds: the story's first "fix the station" round answered, and a "spot the part" round before the guess
const GAME_STORY = (stop, answer) => `(async () => { const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const B = (t) => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(t));
  const until = async (f) => { for (let i = 0; i < 150 && !f(); i++) await wait(200); };
  await until(() => document.querySelector('.game__mode--story')); document.querySelector('.game__mode--story').click();
  for (let k = 0; k < 20; k++) {
    await until(() => document.querySelector('.game__tile') || document.querySelector('.game__stage.is-find'));
    if (document.querySelector('.game__round--${stop}')) break;
    if (document.querySelector('.game__stage.is-find')) window.__gl.useLab.getState().select("turbine", 0); else document.querySelector('.game__tile').click();
    await until(() => B("Next round") && !B("Next round").disabled); B("Next round").click();
  }
  await wait(3000);
  ${answer ? `[...document.querySelectorAll('.game__tile')].find(b => b.innerText.includes(${JSON.stringify(answer)})).click(); await wait(3500);` : ""}
  window.scrollTo(0, 0); await wait(400); })()`;
const LEARN = `(async () => { ${G} await wait(1500); for (let i = 0; i < 3; i++) { ${BTN(".ex__nav button", "Next step")} await wait(300); } await wait(800); })()`;
const RUN_PRESET = (id) => `(async () => { ${G} S.getState().loadPreset("${id}"); await wait(800); L.getState().setCustom(false); ${PLAY_TO(19.5)} })()`;
const SIX_RUN = `(async () => { ${G} S.getState().loadPreset("B"); await wait(400); L.getState().setCustom(true); for (let i = 0; i < 4; i++) S.getState().addUnit(0);
  await wait(800); ${PLAY_TO(19.5)} })()`;
// v1.4: the graphs live only on 02 Run (under the station); 03 Analysis holds the numbers
const PRESET_RESULTS = (id) => `(async () => { ${G} S.getState().loadPreset("${id}"); await wait(800); S.getState().setMode("analytical"); await wait(3500);
  document.querySelector('.rungraphs')?.scrollIntoView(); await wait(2500); })()`;
const GRAPHS_A = `(async () => { ${G} S.getState().loadPreset("A"); await wait(500); S.getState().setUnit(0, { R_pu_own: 0.08 });
  await wait(500); S.getState().setMode("analytical"); await wait(2500); document.querySelector('.rungraphs')?.scrollIntoView(); await wait(2500); })()`;
const AGC_RESULTS = PRESET_RESULTS("C-AGC");
const LEARN_CH = `(async () => { ${G} await wait(1500); for (let i = 0; i < 40 && !document.querySelector('.ex__list button'); i++) await wait(250);
  ${BTN(".ex__list button", "C3")} await wait(400); ${BTN(".ex__nav button", "Load")} await wait(800);
  L.getState().setCustom(true); S.getState().setUnit(1, { R_pu_own: 0.05 }); await wait(600); ${BTN(".ex__nav button", "Check")} await wait(3000); })()`;
/* v1.5 generator trip: S-TRIP played past the load shedding (loads in view), then the same run without shedding */
const TRIP_AT = (t, ufls, part) => `(async () => { ${G} S.getState().loadPreset("S-TRIP"); L.getState().setCustom(false); await wait(800);
  ${ufls ? "" : "S.getState().setUfls(0, false); await wait(300);"} S.getState().play();
  for (let i = 0; i < 100 && S.getState().samples.t.length < 2; i++) await wait(100);
  S.getState().pause(); S.getState().seek(Math.min(${t}, S.getState().samples.t.at(-1))); ${part ? `L.getState().select("${part}");` : "L.getState().select(null);"} await wait(4000); return 1; })()`;
const UI_SHOTS = [
  ["ui_21_trip_station_1440x900", 1440, 900, "#lab/run", 9000, false, TRIP_AT(6, true, null)],
  ["ui_22_trip_loads_shed_1440x900", 1440, 900, "#lab/run", 9000, false, TRIP_AT(6, true, "load")],
  ["ui_23_trip_blackout_1440x900", 1440, 900, "#lab/run", 9000, false, TRIP_AT(5, false, null)],
  ["ui_00_setup_preset_1440x900", 1440, 900, "#lab/setup", 3000, false, SETUP_PRESET],
  ["ui_01_setup_1440x900", 1440, 900, "#lab/setup", 3000, false, SETUP_R],
  ["ui_14_run_values_1440x900", 1440, 900, "#lab/run", 9000, false, RUN_STEP()],
  ["ui_02_run_popover_1440x900", 1440, 900, "#lab/run", 9000, false, POPOVER],
  ["ui_03_run_diagram_sheet_1440x900", 1440, 900, "#lab/run", 9000, false, SHEET],
  ["ui_04_results_summary_1440x900", 1440, 900, "#lab/run", 6000, false, RESULTS("Results")],
  ["ui_05_results_response_1440x900", 1440, 900, "#lab/run", 6000, false, GRAPHS_A],
  ["ui_06_results_stability_1440x900", 1440, 900, "#lab/run", 6000, false, RESULTS("Stability")],
  ["ui_07_learn_1440x900", 1440, 900, "#lab/learn", 3000, false, LEARN],
  ["ui_24_explain_1440x900", 1440, 900, "#lab/run", 6000, false, EXPLAIN],
  ["ui_25_game_1440x900", 1440, 900, "#lab/game", 3000, false, GAME],
  ["ui_26_game_menu_1440x900", 1440, 900, "#lab/game", 2500, false, null],
  ["ui_27_game_fix_1440x900", 1440, 900, "#lab/game", 2500, false, GAME_STORY("fix", "Make the droop gentler")],
  ["ui_28_game_part_1440x900", 1440, 900, "#lab/game", 2500, false, GAME_STORY("part", null)],
  ["ui_29_game_versus_1440x900", 1440, 900, "#lab/game", 2500, false, GAME_STORY("versus", null)],
  ["ui_08_setup_1280x720", 1280, 720, "#lab/setup", 3000, false, SETUP_R],
  ["ui_09_run_1280x720", 1280, 720, "#lab/run", 9000, false, POPOVER],
  ["ui_10_setup_1280x600_short", 1280, 600, "#lab/setup", 3000, false, SETUP_R],
  ["ui_11_run_1280x600_short", 1280, 600, "#lab/run", 9000, false, POPOVER],
  ["ui_12_setup_375x812", 375, 812, "#lab/setup", 3000, true, SETUP_R],
  ["ui_13_run_375x812", 375, 812, "#lab/run", 9000, true, POPOVER],
  // for the report and slides (v1.1): lecture presets as they are, several units, AGC results, a solved challenge, AVR results
  ["ui_15_run_A_1440x900", 1440, 900, "#lab/run", 9000, false, RUN_PRESET("A")],
  ["ui_16_run_C_1440x900", 1440, 900, "#lab/run", 9000, false, RUN_PRESET("C")],
  ["ui_17_six_units_1440x900", 1440, 900, "#lab/run", 9000, false, SIX_RUN],
  ["ui_18_C_AGC_results_1440x900", 1440, 900, "#lab/run", 6000, false, AGC_RESULTS],
  ["ui_19_learn_challenge_1440x900", 1440, 900, "#lab/learn", 3000, false, LEARN_CH],
  ["ui_20_AVR_results_1440x520", 1440, 520, "#lab/run", 6000, false, PRESET_RESULTS("S-AVR")],
];
if (OUT_NAME === "ui-steps") SHOTS.splice(0, SHOTS.length, ...UI_SHOTS);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = join(tmpdir(), `gl3d-cdp-${process.pid}`); // unique: a killed Edge may hold the last profile for a moment
try { rmSync(profile, { recursive: true, force: true }); } catch { /* stale */ }
const edge = spawn(EDGE, [
  "--headless=new", "--hide-scrollbars", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank",
], { stdio: "ignore" });

let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
  } catch { /* not up yet */ }
}
if (!wsUrl) { edge.kill(); throw new Error("Edge DevTools endpoint did not come up"); }

const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const pending = new Map();
const logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type))
    logs.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
  if (m.method === "Runtime.exceptionThrown") logs.push(`exception: ${m.params.exceptionDetails.text}`);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

mkdirSync(OUT, { recursive: true });
await send("Page.enable");
await send("Runtime.enable");
for (const [name, w, h, suffix, wait, mobile, js] of SHOTS) {
  if (ONLY && !ONLY.split(",").includes(name)) continue;
  logs.length = 0;
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await send("Emulation.setTouchEmulationEnabled", { enabled: !!mobile });
  await send("Page.navigate", { url: "about:blank" });
  await sleep(300);
  // free the previous shot's WebGL memory: headless software rendering otherwise builds up and a later shot stalls
  await send("HeapProfiler.collectGarbage");
  await sleep(700);
  await send("Page.navigate", { url: BASE + (suffix.startsWith("#lab") ? "?notour" : "") + suffix }); // the first-run cards stay out of review shots
  await sleep(wait);
  if (js) {
    const r = await Promise.race([send("Runtime.evaluate", { expression: js, awaitPromise: true }), sleep(90000).then(() => null)]);
    if (!r) logs.push("timeout: the shot's script gave no answer within 90 s");
  }
  const probe = await send("Runtime.evaluate", {
    expression: `JSON.stringify({canvas: (()=>{const c=document.querySelector('canvas'); return c ? [c.width,c.height] : null})(),
      video: (()=>{const v=document.querySelector('video'); return v ? {t:+v.currentTime.toFixed(2), rate:v.playbackRate, paused:v.paused, ready:v.readyState, ended:v.ended, err:!!v.error} : null})(),
      labels: [...document.querySelectorAll('.scene-tag')].map(e => e.textContent.trim().slice(0, 12) + (e.dataset.ctx === '0' ? ':ctx-hidden' : '') + (e.dataset.occ === '1' ? ':occluded' : '')).join(', '),
      dialog: !!document.querySelector('dialog[open]'), hash: location.hash,
      cam: window.__lab ? window.__lab.get().camera.position.toArray().map(v => +v.toFixed(1)) : null,
      view: window.__lab ? !!window.__lab.get().camera.view?.enabled : null, size: window.__lab ? [window.__lab.get().size.width, window.__lab.get().size.height] : null})`,
    returnByValue: true,
  });
  const shot = await Promise.race([send("Page.captureScreenshot", { format: "png" }), sleep(90000).then(() => null)]);
  if (!shot?.result) { console.log(`${name}  FAILED: no screenshot within 90 s`); continue; }
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.result.data, "base64"));
  console.log(`${name}  ${w}x${h}  ${probe.result?.result?.value ?? ""}${logs.length ? "\n  " + logs.join("\n  ") : ""}`);
}
ws.close();
edge.kill();
