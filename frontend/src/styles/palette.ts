/* JS mirror of the colour tokens in tokens.css, for WebGL (three.js cannot read CSS custom properties).
   Change a colour in tokens.css and here together; nothing else in the scene may hard-code a UI colour.
   Machine materials (steel, copper, paint) live in scene/materials.ts: they are material colours, not UI roles. */
export const PALETTE = {
  olive: "#3b3c36",       // --olive: dominant dark; signal paths
  oliveDeep: "#2a2b26",   // --olive-deep: contact shadow tint
  alabaster: "#f2f0e6",   // --alabaster: dominant light; sky light
  butter: "#f6e8a7",      // --butter / --accent: selection ring, leader, active signal paths, rim light
  stageEdge: "#6f685d",   // --stage-edge: ground bounce light
  floor: "#aaa293",       // floor plate, between --stage-center and --stage-mid
} as const;

/* Light colours: near-white with the same warm temperature as the stage, not UI roles. */
export const LIGHT = {
  key: "#fff6e6",
  fill: "#e9e4d6",
  softbox: "#fffaf0",
  side: "#e8e0cf",
} as const;
