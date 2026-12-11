import { rich } from "./Rich";
/** A physical-looking toggle (role="switch"). */
export function Switch({ on, onChange, label, note, compact }: { on: boolean; onChange: (v: boolean) => void; label: string; note?: string; compact?: boolean }) {
  return (
    <div className={`switchrow${compact ? " switchrow--compact" : ""}`}>
      <button className={`switch${on ? " is-on" : ""}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
        <span className="switch__track" aria-hidden><span className="switch__thumb" /></span>
        {typeof label === "string" ? rich(label) : label}
      </button>
      {note && <span className="switchrow__note">{typeof note === "string" ? rich(note) : note}</span>}
    </div>
  );
}
