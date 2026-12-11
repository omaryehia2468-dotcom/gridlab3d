import type { ReactNode } from "react";
import { useUnitCtx } from "./unit";
import type { ThreeEvent } from "@react-three/fiber";
import { useLab } from "../state/store";
import type { PartId } from "../data/parts";

/** Wraps machinery so a click selects its part id (shared with diagram + inspector). */
export function Selectable({ id, children }: { id: PartId; children: ReactNode }) {
  const select = useLab((s) => s.select);
  const hover = useLab((s) => s.hover);
  const ctx = useUnitCtx();
  return (
    <group
      name={id}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (e.delta > 6) return; // an orbit drag, not a click
        e.stopPropagation();
        select(id, ctx?.index);
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        hover(id, ctx?.index);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        hover(null);
        document.body.style.cursor = "";
      }}
    >
      {children}
    </group>
  );
}
