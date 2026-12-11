/* Rotor display rate now follows the simulated speed deviation (sim/live.ts spinRate). Zero under
   prefers-reduced-motion. */
export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
