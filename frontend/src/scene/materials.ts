import * as THREE from "three";

/* Shared PBR materials: one instance per look, reused by every mesh (threejs-materials skill).
   Machinery colours are material realism (painted cast iron, machined steel, bronze bearing
   metal, copper windings, porcelain) — not UI accents. Butterlight appears only on selection. */
export const M = {
  casing: new THREE.MeshStandardMaterial({ color: "#6e706a", metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }),
  genFrame: new THREE.MeshStandardMaterial({ color: "#8e8b82", metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide }),
  casingInner: new THREE.MeshStandardMaterial({ color: "#3e3f3a", metalness: 0.5, roughness: 0.6, side: THREE.DoubleSide }),
  steel: new THREE.MeshStandardMaterial({ color: "#c9c8c2", metalness: 1, roughness: 0.28 }),
  steelDark: new THREE.MeshStandardMaterial({ color: "#77766f", metalness: 1, roughness: 0.38 }),
  blade: new THREE.MeshStandardMaterial({ color: "#d6d4cc", metalness: 1, roughness: 0.24, side: THREE.DoubleSide }),
  vane: new THREE.MeshStandardMaterial({ color: "#8f8d85", metalness: 0.9, roughness: 0.35, side: THREE.DoubleSide }),
  bronze: new THREE.MeshStandardMaterial({ color: "#9c7a56", metalness: 1, roughness: 0.34 }),
  copper: new THREE.MeshStandardMaterial({ color: "#a8714c", metalness: 1, roughness: 0.3 }),
  paint: new THREE.MeshStandardMaterial({ color: "#3b3c36", metalness: 0.2, roughness: 0.62 }),
  paintLight: new THREE.MeshStandardMaterial({ color: "#d9d6c9", metalness: 0.05, roughness: 0.7 }),
  lamination: new THREE.MeshStandardMaterial({ color: "#4a4b45", metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide }),
  porcelain: new THREE.MeshPhysicalMaterial({ color: "#e9e5d6", roughness: 0.18, clearcoat: 0.6 }),
  rubber: new THREE.MeshStandardMaterial({ color: "#26271f", roughness: 0.9 }),
  floor: new THREE.MeshStandardMaterial({ color: "#a39b8e", roughness: 0.92, metalness: 0 }),
  skid: new THREE.MeshStandardMaterial({ color: "#45463f", metalness: 0.4, roughness: 0.55 }),
};

/** Lathe a radius/axial profile around the X axis (lathe revolves about Y; we rotate it onto X).
 *  phi convention after rotation: y = −r·sin(phi), z = r·cos(phi) → lower half is phi ∈ (0, π). */
export function latheX(points: [number, number][], segments = 64, phiStart = 0, phiLength = Math.PI * 2) {
  const g = new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, x)), segments, phiStart, phiLength);
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** Closed wall profile (outer then inner, reversed) for a shell of given thickness. */
export function shellProfile(outer: [number, number][], thickness: number): [number, number][] {
  const inner = outer.map(([r, x]) => [Math.max(0.01, r - thickness), x] as [number, number]).reverse();
  return [...outer, ...inner, outer[0]];
}

/** Ring band (annulus extruded along X) as a lathe. */
export function ringX(rIn: number, rOut: number, x0: number, x1: number, segments = 64, phiStart = 0, phiLength = Math.PI * 2) {
  return latheX([[rIn, x0], [rOut, x0], [rOut, x1], [rIn, x1], [rIn, x0]], segments, phiStart, phiLength);
}
