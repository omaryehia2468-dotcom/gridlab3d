/* Plain-language explanations for the Learn page: what each worked example is about, what it finds and why, what each
   kind of solver step does, and what each challenge teaches. Words only: every number shown next to these texts comes
   from the preset data or from the solver. Symbols use the plain-text form (ΔP_L, K_crit) that rich() typesets. */

export type ExampleIntro = { situation: string; find: string[]; why: string };

export const EXAMPLE_INTRO: Record<string, ExampleIntro> = {
  A: {
    situation: "One turbine-generator supplies an isolated area: no other machines and no tie lines can help. The area's load suddenly rises, so for a moment the load takes more power than the turbine delivers.",
    find: [
      "where the frequency settles after the load step, and how far it falls",
      "how much of the step the governor picks up, and how much the load itself gives back as the frequency drops",
      "the transfer function from load change to frequency, and the largest droop gain K = 1/R that keeps the loop stable",
      "the frequency as a function of time",
    ],
    why: "The missing power is drawn from the kinetic energy of the rotating mass, so the machine slows down and the frequency falls. The governor answers in proportion to that fall (droop), so with primary control alone the frequency settles below its nominal value: a steady-state error remains. A stiffer governor (smaller R) reduces that error, but too stiff a governor makes the loop oscillate and become unstable. This example finds both the final value and the stability limit.",
  },
  B: {
    situation: "Two generators of different ratings run in parallel in one area and share its load. Each droop is given on the unit's own rating. The load is assumed not to change with frequency (D = 0). The load rises by a step.",
    find: [
      "both droops on one common base, so that they can be added",
      "the new steady-state frequency",
      "how the load step is shared between the two units",
    ],
    why: "Machines in parallel turn at the same electrical frequency, so in steady state they see the same frequency drop. Each unit then raises its output by that drop divided by its droop on the common base. The split therefore depends on the droops and ratings, not on which unit is larger alone; this is how operators decide which units take up a load change.",
  },
  "B-D1.5": {
    situation: "The same two generators as in Example B, but now the load is frequency-sensitive: it draws less power when the frequency falls, with damping L = 1.5 pu on the common base.",
    find: [
      "the new steady-state frequency, with load damping included",
      "how much the units pick up, and how much the load gives back",
    ],
    why: "Frequency-sensitive load (motors, for example) acts as a natural brake on the frequency fall: part of the load step is met by the load itself drawing less. Comparing this case with Example B shows how load damping makes the area stiffer, so the frequency falls less and the units pick up less.",
  },
  C: {
    situation: "Two control areas, each represented by one equivalent generator, are joined by a tie line with synchronising coefficient P_s. A load step occurs in area 1 only.",
    find: [
      "the common steady-state frequency drop of the interconnection",
      "the change in tie-line flow between the areas",
      "the change in generation in each area",
    ],
    why: "Once connected, both areas settle at one frequency, so the governors of area 2 respond to a disturbance in area 1 and send the extra power over the tie line. Interconnection makes the frequency drop smaller, but it changes the scheduled tie-line flow; correcting that flow and the frequency is the job of AGC with tie-line bias. The steady state does not depend on P_s; P_s only shapes the transient.",
  },
};

/** What each group of steps is for. */
export const GROUP_INTRO: Record<string, string> = {
  "Steady state": "Where the system ends up once the transients have died out: algebra on the final values.",
  Dynamics: "How it gets there, and whether it gets there at all: transfer functions, poles and stability.",
};

/** Why a step is done, matched on the start of the solver's step title. */
const STEP_WHY: [string, string][] = [
  ["Droop of", "Droops are given on each unit's own rating; to combine units they must be on one common base: R_B = R · S_B / S."],
  ["Area frequency response characteristic", "β = L + Σ 1/R (L is the load damping D): how much power (pu) the area answers with per pu fall in speed, from the governors and the load. A large β means a stiff area."],
  ["Load step in per unit", "All the equations work in per unit on the base S_B, so the MW step is divided by S_B."],
  ["Common steady-state speed deviation", "In steady state the extra generation in both areas plus the load relief must cover the step, so the speed deviation is −ΔP_L divided by β_1 + β_2."],
  ["Steady-state speed deviation", "Once the transients die out, extra generation plus load relief must equal the load step; the final value theorem gives the speed deviation that achieves this, −ΔP_L/β."],
  ["Frequency deviation and new frequency", "The per-unit speed deviation times the nominal frequency f_0 gives the change in hertz."],
  ["Frequency", "The per-unit speed deviation times the nominal frequency f_0 gives the common frequency in hertz."],
  ["Tie-line flow", "Area 2 slows down too, so its governors raise output; that extra power reaches area 1 over the tie line."],
  ["Change in generation", "Each governor raises its output by −Δω/R on the common base: the more it is allowed to droop, the less it picks up."],
  ["Load relief", "Load that depends on frequency (damping D) draws less power at the lower frequency, which covers part of the step."],
  ["Power balance check", "Extra generation plus load relief should equal the load step: a check on the arithmetic."],
  ["Open-loop transfer function", "The product of the blocks around the loop (governor, turbine, rotor with load damping) with the droop gain K = 1/R in front. Its poles and gain decide the closed-loop behaviour."],
  ["Closed-loop transfer function", "How the frequency responds to a load change once the droop feedback is connected."],
  ["Characteristic equation", "Its roots are the closed-loop poles, which decide whether the response dies out."],
  ["Routh–Hurwitz array in K", "Counts the right-half-plane poles without solving for them, for any droop gain K. A sign change in the first column means instability."],
  ["Routh–Hurwitz (numeric)", "The same test on the numeric polynomial: the number of sign changes in the first column is the number of unstable poles."],
  ["Stability limit", "The gain K_crit at which a Routh row vanishes: the loop oscillates without decaying. Any K above it is unstable."],
  ["Closed-loop poles", "The roots at the current droop: real parts give how fast each mode decays, imaginary parts how fast it oscillates."],
  ["Characteristic polynomial", "With more than one unit or area the loop is larger; the polynomial comes from the state matrix and its roots are the poles."],
  ["Classification", "Stable when every pole has a negative real part."],
  ["Partial fractions", "Splitting Δf(s) into simple terms, each with a known inverse Laplace transform."],
  ["Time response", "The sum of those terms in time: the frequency curve drawn on the Run page."],
];

export function stepWhy(title: string): string | undefined {
  return STEP_WHY.find(([p]) => title.startsWith(p))?.[1];
}

/** What each challenge teaches. */
export const CHALLENGE_WHY: Record<string, string> = {
  nadir: "The lowest frequency during the transient (the nadir) matters as much as the final value: if the frequency falls too far, protection disconnects load or generators. The steady-state formula cannot show the nadir; only the time response does.",
  kcrit: "A stiffer governor (smaller R, larger K = 1/R) reduces the frequency error, but the loop has a gain limit. Past K_crit the oscillations grow instead of dying out. Working close to the limit shows the trade-off.",
  share: "Parallel units share a load change according to their droops on a common base. Choosing droops is how an operator decides which units take up the change.",
  avr: "A proportional AVR always leaves a steady-state voltage error. Raising the gain K_A shrinks it, but pushes the loop toward instability unless the amplifier or exciter is made faster.",
};
