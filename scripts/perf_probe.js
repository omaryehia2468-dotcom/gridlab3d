// GPU frame-cost probe. Paste into the browser DevTools console on the dev server (http://127.0.0.1:5173/#lab?view=station)
// on the machine to be measured. Each sample renders the scene once and forces the GPU to finish (1-pixel readPixels),
// so the timing is the real CPU + GPU cost of one frame even if the tab is throttled. It does not include the
// browser's compositor, so treat 1000 / median as an upper bound on FPS, not a promise.
(async () => {
  const g = window.__gl, S = g.useSim, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const st0 = window.__lab.get(), ctx0 = st0.gl.getContext(), dbg = ctx0.getExtension("WEBGL_debug_renderer_info");
  const renderer = dbg ? ctx0.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx0.getParameter(ctx0.RENDERER);
  async function measure(label, setup) {
    await setup(); await wait(3500);
    const st = window.__lab.get(), gl = st.gl, ctx = gl.getContext(), px = new Uint8Array(4);
    const frame = () => { const t = performance.now(); gl.render(st.scene, st.camera); ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px); return performance.now() - t; };
    for (let i = 0; i < 20; i++) frame();
    const ts = []; for (let i = 0; i < 120; i++) ts.push(frame());
    gl.render(st.scene, st.camera); ts.sort((a, b) => a - b);
    return { label, units: S.getState().scenario.units.length, canvas: `${gl.domElement.width}x${gl.domElement.height}@${gl.getPixelRatio()}`,
      calls: gl.info.render.calls, triangles: gl.info.render.triangles, median_ms: +ts[60].toFixed(2), p95_ms: +ts[114].toFixed(2) };
  }
  const rows = [
    await measure("A, 1 unit", async () => S.getState().loadPreset("A")),
    await measure("B, 2 units", async () => S.getState().loadPreset("B")),
    await measure("B + 4, 6 units", async () => { S.getState().loadPreset("B"); await wait(400); for (let i = 0; i < 4; i++) S.getState().addUnit(0); }),
    await measure("C, 2 areas", async () => S.getState().loadPreset("C")),
  ];
  console.log(renderer); console.table(rows);
  return { renderer, rows };
})();
