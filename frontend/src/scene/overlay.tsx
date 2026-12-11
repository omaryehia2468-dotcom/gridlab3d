import { createContext, useContext, useRef, type RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { useLab } from "../state/store";
import { labelOccluded } from "./occluders";

/* drei Html needs a portal element laid over the canvas (fiber 9.8 + React 19, see R3F skill). */
export const OverlayContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

const world = new THREE.Vector3();
const CHECK_EVERY = 0.12; // s; occlusion is re-tested ~8×/s per label, not every frame

/**
 * A DOM label pinned to a 3D point.
 * - `occlusion="hide"`: hidden while a machine hull is between camera and label (static labels).
 * - `occlusion="dim"`: dimmed instead, for the selected/hovered label the user asked for.
 * - `show={false}`: contextual visibility (e.g. static labels step back while another part is selected).
 */
export function Tag({ position, children, className = "", occlusion = "hide", show = true }: {
  position: [number, number, number];
  children: React.ReactNode;
  className?: string;
  occlusion?: "hide" | "dim" | "none";
  show?: boolean;
}) {
  const portal = useContext(OverlayContext);
  const anchor = useRef<THREE.Group>(null);
  const span = useRef<HTMLSpanElement>(null);
  const acc = useRef(CHECK_EVERY);

  useFrame(({ camera }, dt) => {
    if (occlusion === "none" || !anchor.current || !span.current) return;
    acc.current += dt;
    if (acc.current < CHECK_EVERY) return;
    acc.current = 0;
    anchor.current.getWorldPosition(world);
    const occ = labelOccluded(camera.position, world, useLab.getState().cutaway);
    span.current.dataset.occ = occ ? "1" : "0";
  });

  if (!portal) return null;
  return (
    <group ref={anchor} position={position}>
      <Html portal={portal as RefObject<HTMLElement>} center zIndexRange={[20, 0]}>
        <span ref={span} className={`scene-tag scene-tag--occ-${occlusion} ${className}`} data-ctx={show ? "1" : "0"} data-occ="0">
          {children}
        </span>
      </Html>
    </group>
  );
}
