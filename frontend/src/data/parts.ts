/* Registry linking each physical part (3D), its block in the lecture's LFC diagram (p.8) and its
   parameters. One id is the shared key for machinery ↔ diagram ↔ inspector (↔ curves from M3). */
export type PartId =
  | "speedChanger" | "governor" | "turbine" | "rotor" | "load" | "droop"
  | "coupling" | "exciter" | "terminals" | "bus" | "agc" | "tieLine";

export type ParamKey = "dPref_pu" | "Tg_s" | "Tt_s" | "H_s" | "D_pu" | "dPL_MW" | "R_pu" | "dVref_pu" | "Ka" | "Ta" | "Te" | "Tv" | "Ki" | "B_pu" | "Ps_pu" | "X12_pu" | "P12_MW";

/** What kind of value a row is: fixed by the machine or the network (data), or chosen by the operator (setting).
    `derived` rows are computed by the solver from other rows and are never edited directly. */
export type ParamKind = "machine" | "network" | "setting" | "disturbance" | "derived";
export const KIND_LABEL: Record<ParamKind, { title: string; note: string }> = {
  machine: { title: "Machine data", note: "Fixed by the machine's design (nameplate or manufacturer's data), not chosen by the operator. Change it only to model a different machine." },
  network: { title: "Network data", note: "Fixed by the load and the lines, not chosen by the operator." },
  setting: { title: "Settings", note: "Chosen by the operator or the control engineer." },
  disturbance: { title: "Disturbance", note: "The experiment: what happens to the system." },
  derived: { title: "Derived", note: "Computed by the solver from the values above." },
};

export interface ParamSpec {
  key: ParamKey;
  symbol: string;        // standard notation
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  kind: ParamKind;
  source: string;        // where the preset value comes from
  help: string;          // one plain-language sentence: what changing it does (Setup form, part popover)
}

export interface PartSpec {
  id: PartId;
  no: string;            // N° shown in labels
  name: string;
  role: string;          // one sentence, physical meaning
  block?: string;        // diagram block it maps to, if any
  params: ParamKey[];
  loop: "lfc" | "avr" | "network" | "mechanical";
  perUnit: boolean;      // exists once per generating unit (selection carries a unit index)
  eq?: string;           // governing relation
  signal?: string;       // live series shown in the inspector (backend sample name without the id suffix)
  effect?: string;       // what turning its knob does
}

export const PARAMS: Record<ParamKey, ParamSpec> = {
  dPref_pu: { key: "dPref_pu", kind: "setting", symbol: "ΔP_ref", label: "Reference power change", unit: "pu", min: -0.5, max: 0.5, step: 0.01, source: "example data (ΔP_ref = 0)",
    help: "The speed-changer setting: raising it asks this unit for more power at the same frequency." },
  Tg_s: { key: "Tg_s", kind: "machine", symbol: "τ_g", label: "Governor time constant", unit: "s", min: 0.05, max: 1, step: 0.01, source: "example data",
    help: "How slowly the governor moves the steam valve. A larger value means a slower valve and a deeper frequency dip." },
  Tt_s: { key: "Tt_s", kind: "machine", symbol: "τ_T", label: "Turbine time constant", unit: "s", min: 0.1, max: 2, step: 0.01, source: "example data",
    help: "How slowly turbine power follows the valve. A larger value delays the mechanical power, so the frequency falls further." },
  H_s: { key: "H_s", kind: "machine", symbol: "H", label: "Inertia constant", unit: "s", min: 1, max: 12, step: 0.1, source: "example data",
    help: "Energy stored in the spinning rotor. More inertia makes the frequency change more slowly after a disturbance." },
  D_pu: { key: "D_pu", kind: "network", symbol: "L", label: "Load damping (L ≡ D)", unit: "pu", min: 0, max: 3, step: 0.05, source: "example data",
    help: "How much the load itself eases off when the frequency drops. More damping means a smaller steady-state frequency error." },
  dPL_MW: { key: "dPL_MW", kind: "disturbance", symbol: "ΔP_L", label: "Load step", unit: "MW", min: -150, max: 150, step: 1, source: "example data (0.2 pu on 250 MVA)",
    help: "The sudden change in demand that disturbs the system. Positive means more load, which makes the frequency fall." },
  dVref_pu: { key: "dVref_pu", kind: "setting", symbol: "ΔV_ref", label: "Voltage reference step", unit: "pu", min: -0.1, max: 0.1, step: 0.005, source: "provisional AVR",
    help: "A step in the voltage set point; the AVR moves the terminal voltage to follow it." },
  Ka: { key: "Ka", kind: "setting", symbol: "K_A", label: "Amplifier gain", unit: "", min: 1, max: 60, step: 0.5, source: "provisional default 10",
    help: "How strongly the AVR reacts to a voltage error. Higher cuts the steady-state error but reduces damping; too high is unstable." },
  Ta: { key: "Ta", kind: "machine", symbol: "τ_A", label: "Amplifier time constant", unit: "s", min: 0.02, max: 0.5, step: 0.01, source: "provisional default 0.1 s",
    help: "Delay of the AVR amplifier. A larger value makes the voltage loop slower and less damped." },
  Te: { key: "Te", kind: "machine", symbol: "τ_E", label: "Exciter time constant", unit: "s", min: 0.1, max: 1.5, step: 0.01, source: "provisional default 0.4 s",
    help: "Delay of the exciter that supplies the field current. A larger value makes the voltage respond more slowly." },
  Tv: { key: "Tv", kind: "machine", symbol: "τ_G", label: "Generator field time constant", unit: "s", min: 0.3, max: 3, step: 0.05, source: "provisional default 1 s",
    help: "Delay between field current and terminal voltage. A larger value makes the voltage respond more slowly." },
  Ki: { key: "Ki", kind: "setting", symbol: "K_I", label: "AGC integral gain", unit: "", min: 0, max: 15, step: 0.05, source: "illustrative value",
    help: "How strongly AGC pushes the area control error back to zero. Higher restores frequency faster; too high makes the loop unstable." },
  B_pu: { key: "B_pu", kind: "setting", symbol: "B", label: "Frequency bias", unit: "pu", min: 0, max: 60, step: 0.1, source: "B = β, the recommended setting (default)",
    help: "How much weight the frequency error gets in the area control error. The recommended setting is B = β." },
  Ps_pu: { key: "Ps_pu", kind: "derived", symbol: "P_s", label: "Synchronising coefficient", unit: "pu", min: 0.1, max: 10, step: 0.01, source: "Example C gives Pₛ = 2.0; otherwise Pₛ = |E₁||E₂|/X₁₂ · cos δ₁₂,₀",
    help: "Stiffness of the tie line: the slope of the power–angle curve at the operating point. A larger value shares a disturbance between the areas faster; the final flow does not change." },
  X12_pu: { key: "X12_pu", kind: "network", symbol: "X_12", label: "Tie reactance X₁ + Xₜᵢₑ + X₂", unit: "pu", min: 0.05, max: 5, step: 0.01, source: "line data on S_B; Example C gives Pₛ instead",
    help: "Total series reactance between the two areas' sources. A longer or weaker line has a larger X₁₂ and so a smaller Pₛ." },
  P12_MW: { key: "P12_MW", kind: "setting", symbol: "P_12,0", label: "Scheduled tie flow, area 1 → 2", unit: "MW", min: -1500, max: 1500, step: 10, source: "operating point (Example C starts from no scheduled change)",
    help: "The planned exchange before the disturbance. It sets the operating angle δ₁₂,₀; the heavier the flow, the smaller Pₛ. A flow at or above |E₁||E₂|/X₁₂ is beyond the steady-state limit." },
  R_pu: { key: "R_pu", kind: "setting", symbol: "R", label: "Speed regulation (droop)", unit: "pu", min: 0.01, max: 0.2, step: 0.001, source: "example data",
    help: "How far the frequency must fall for the unit to pick up load. Smaller R gives a smaller frequency error but less stability margin." },
};

export const PARTS: Record<PartId, PartSpec> = {
  speedChanger: { id: "speedChanger", no: "01", name: "Speed changer", role: "Sets the generation reference ΔP_ref that the LFC adjusts.", block: "ΔP_ref input", params: ["dPref_pu"], loop: "lfc" , perUnit: false, eq: "ΔP_g = ΔP_ref − ΔΩ/R", signal: "dPref_pu", effect: "Raising ΔP_ref shifts the droop line up: the unit takes more load at the same frequency." },
  governor: { id: "governor", no: "02", name: "Governor & steam valve", role: "Hydraulic governor strokes the valve; its lag is the governor block.", block: "1 / (1 + τ_g s)", params: ["Tg_s"], loop: "lfc" , perUnit: true, eq: "ΔP_V(s) = ΔP_g(s) / (1 + τ_g s)", signal: "dPv_pu", effect: "A longer τ_g makes the valve respond more slowly, deepening the frequency dip." },
  turbine: { id: "turbine", no: "03", name: "Steam turbine", role: "Converts valve opening into mechanical power ΔP_m with lag τ_T.", block: "1 / (1 + τ_T s)", params: ["Tt_s"], loop: "lfc" , perUnit: true, eq: "ΔP_m(s) = ΔP_V(s) / (1 + τ_T s)", signal: "dPm_mw", effect: "A longer τ_T delays mechanical power; the nadir falls and oscillation grows." },
  rotor: { id: "rotor", no: "04", name: "Generator rotor", role: "Rotating mass: the power imbalance ΔP_m − ΔP_L changes its speed.", block: "Σ₂ → 1 / (2H s + L)", params: ["H_s", "D_pu"], loop: "lfc" , perUnit: true, eq: "2H dΔω/dt = ΣΔP_m − ΔP_L − L·Δω", signal: "df_hz", effect: "More inertia H slows the fall of frequency; more damping L lowers the steady-state error." },
  load: { id: "load", no: "05", name: "Loads A · B · C", role: "Electrical demand; a step ΔP_L disturbs the balance.", block: "ΔP_L disturbance", params: ["dPL_MW"], loop: "lfc" , perUnit: false, eq: "ΔP_L enters Σ₂ with a minus sign", signal: "dPL_mw", effect: "A load step is the disturbance; its size sets Δω_ss = −ΔP_L/β." },
  droop: { id: "droop", no: "06", name: "Frequency sensor & droop", role: "Measures speed deviation and feeds back ΔΩ / R to the governor.", block: "1 / R feedback", params: ["R_pu"], loop: "lfc" , perUnit: true, eq: "feedback ΔΩ/R into Σ₁; R_B = R·S_B/S", signal: "df_hz", effect: "Smaller R means a stiffer response (smaller Δf_ss) but a lower stability margin (Routh test)." },
  coupling: { id: "coupling", no: "07", name: "Shaft coupling", role: "Rigid coupling: turbine and generator share one speed (one H in the model).", params: [], loop: "mechanical" , perUnit: true },
  exciter: { id: "exciter", no: "08", name: "Exciter & AVR", role: "Field excitation set by the AVR from the terminal-voltage sensor (provisional model).", block: "K_A/(1+τ_A s) · K_E/(1+τ_E s)", params: ["dVref_pu", "Ka", "Ta", "Te", "Tv"], loop: "avr" , perUnit: true, eq: "ΔV_t = K_A K_E K_G / ((1+τ_A s)(1+τ_E s)(1+τ_G s)) · (ΔV_ref − ΔV_s),  ΔV_s = K_R ΔV_t / (1+τ_R s)", signal: "dVt_pu", effect: "A higher amplifier gain K_A cuts the steady-state voltage error but reduces damping; too high and the loop goes unstable." },
  terminals: { id: "terminals", no: "09", name: "Terminals a · b · c", role: "Three-phase stator terminals feeding the V_t bus.", params: [], loop: "network" , perUnit: true, signal: "dVt_pu" },
  agc: { id: "agc", no: "11", name: "AGC integral controller", role: "Supplementary control in the area's control centre: integrates the area control error and moves the speed changers.", block: "K_I / s", params: ["Ki", "B_pu"], loop: "lfc", perUnit: false, eq: "ΔP_ref = −(K_I/s)·ACE,  ACE = ΔP₁₂ + B·ΔΩ (single area: ACE = ΔΩ)", signal: "ace_pu", effect: "A larger K_I restores frequency and the tie-line schedule faster, but too large a gain makes the loop unstable." },
  tieLine: { id: "tieLine", no: "12", name: "Tie line", role: "Lossless line joining the two control areas; its flow changes with the angle difference.", block: "P_s / s", params: ["X12_pu", "P12_MW", "Ps_pu"], loop: "network", perUnit: false, eq: "ΔP₁₂(s) = (P_s/s)·[ΔΩ₁(s) − ΔΩ₂(s)]  (transient convention unverified)", signal: "p12_mw", effect: "A stiffer tie (larger P_s) shares the disturbance faster; the steady-state flow does not depend on P_s." },
  bus: { id: "bus", no: "10", name: "V_t bus", role: "Common terminal bus. Isolated area: no infinite bus is shown. AVR voltages are per-unit models, not a solved bus voltage.", params: [], loop: "network" , perUnit: false },
};

export const LFC_PARTS: PartId[] = ["speedChanger", "governor", "turbine", "rotor", "load", "droop"];

/** Series that belong to an area (suffix area id) rather than a unit (suffix unit id). */
export const AREA_SIGNALS = new Set(["df_hz", "f_hz", "w_pu", "dPL_mw", "relief_mw", "ace_pu"]);
