import { useEffect } from "react";
import { commandedLoad, requestAnalysis, tick, useSim } from "./store";
import { live } from "./live";
import { useLab } from "../state/store";
import { refreshLive, useLive } from "./live";
import { soundState, updateSound } from "./sound";

/** One animation-frame loop for playback (independent of the 3D render loop), plus analysis refresh. */
/* Dev-only probe for the CDP smoke/screenshot scripts: drives the same store actions the UI buttons call. */
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __gl: unknown }).__gl = { useSim, useLab, commandedLoad, live, soundState };

export function SimDriver() {
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    let frame = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      tick(dt);
      refreshLive();
      updateSound();
      if (now - lastUi > 66) {
        lastUi = now;
        useLive.setState({ t: useSim.getState().t, frame: ++frame });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    requestAnalysis(useSim.getState().scenario);
    return useSim.subscribe((s, prev) => {
      if (s.scenario !== prev.scenario) requestAnalysis(s.scenario);
    });
  }, []);
  return null;
}
