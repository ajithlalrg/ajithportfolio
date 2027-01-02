/**
 * The shapes of Kit's gadgets and of everything that goes with them: the three pods, the crate and its lid, the
 * targets of the Bug Bash and the Bouncer's ball. They share one geometry, and each instance shows only its own part
 * (the way the pickups do), so that all of it together is a single draw call.
 */
import * as THREE from "three";
import { PALETTE } from "../config";
import { PART, Shape } from "./material";

/** Which part of the shared geometry an instance is. */
export const GADGET = { push: 0, cascade: 1, bouncer: 2, crate: 3, lid: 4, target: 5, mover: 6, bonus: 7, ball: 8, sign: 9 } as const;

export const TOOL_COLOR = {
  blaster: PALETTE.cyan,
  push: "#ffc233",
  cascade: "#a77bff",
  bouncer: "#ff4fa8",
} as const;

const INK = "#1b1f3d";
const SHELL = "#f2f0ff";

export function gadgetShape() {
  const s = new Shape();
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  const part = (k: number) => PART.pickup + k;

  /* the Force Push: a flared horn, wide at the mouth */
  {
    const p = part(GADGET.push);
    const c = TOOL_COLOR.push;
    s.add(new THREE.OctahedronGeometry(0.16), SHELL, { scale: [0.9, 0.9, 1.1], at: [0, 0, -0.06], part: p });
    s.add(new THREE.CylinderGeometry(0.25, 0.08, 0.3, 8, 1, true), c, { turn: [Math.PI / 2, 0, 0], at: [0, 0, 0.22], glow: 0.35, part: p });
    s.add(new THREE.TorusGeometry(0.25, 0.028, 4, 10), "#fff3c4", { at: [0, 0, 0.37], glow: 2.6, part: p });
    s.add(new THREE.TorusGeometry(0.15, 0.02, 4, 8), c, { at: [0, 0, 0.25], glow: 1.8, part: p });
    s.add(box(0.05, 0.16, 0.16), INK, { at: [0, 0.17, -0.1], turn: [-0.4, 0, 0], part: p });
  }
  /* the Cascade: a tuning fork with a spark held between its prongs */
  {
    const p = part(GADGET.cascade);
    const c = TOOL_COLOR.cascade;
    s.add(new THREE.OctahedronGeometry(0.15), SHELL, { scale: [0.85, 0.85, 1.2], at: [0, 0, -0.08], part: p });
    s.add(box(0.1, 0.1, 0.16), INK, { at: [0, 0, 0.08], part: p });
    for (const x of [-1, 1]) {
      s.add(box(0.035, 0.05, 0.4), c, { at: [x * 0.1, 0, 0.3], glow: 1.3, part: p });
      s.add(box(0.05, 0.07, 0.06), "#efe6ff", { at: [x * 0.1, 0, 0.5], glow: 2.8, part: p });
    }
    s.add(new THREE.OctahedronGeometry(0.055), "#ffffff", { at: [0, 0, 0.36], glow: 3, part: p });
  }
  /* the Bouncer: a cup with the next ball sitting in it */
  {
    const p = part(GADGET.bouncer);
    const c = TOOL_COLOR.bouncer;
    s.add(new THREE.CylinderGeometry(0.17, 0.11, 0.26, 7, 1, true), SHELL, { turn: [Math.PI / 2 - 0.5, 0, 0], at: [0, 0.02, 0.1], part: p });
    s.add(new THREE.CylinderGeometry(0.115, 0.115, 0.05, 7), INK, { turn: [Math.PI / 2 - 0.5, 0, 0], at: [0, -0.04, -0.01], part: p });
    s.add(new THREE.IcosahedronGeometry(0.13, 0), c, { at: [0, 0.1, 0.2], glow: 2.2, part: p });
    s.add(new THREE.TorusGeometry(0.175, 0.02, 4, 8), c, { turn: [-0.5, 0, 0], at: [0, 0.085, 0.215], glow: 1.5, part: p });
  }
  /* the crate: a dark chest with lit seams, big enough to be seen from across a square */
  {
    const p = part(GADGET.crate);
    s.add(box(1.5, 0.9, 1.05), INK, { at: [0, 0.45, 0], part: p });
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) s.add(box(0.14, 0.96, 0.14), PALETTE.sun, { at: [x * 0.74, 0.47, z * 0.515], glow: 0.5, part: p });
      s.add(box(0.06, 0.5, 0.7), PALETTE.sun, { at: [x * 0.76, 0.45, 0], glow: 2.2, part: p });
    }
    for (const z of [-1, 1]) {
      s.add(box(1.1, 0.07, 0.04), "#fff3c4", { at: [0, 0.62, z * 0.535], glow: 2.8, part: p });
      s.add(box(0.5, 0.07, 0.04), PALETTE.cyan, { at: [0, 0.3, z * 0.535], glow: 2.4, part: p });
    }
    // what is inside shines out once the lid is off
    s.add(box(1.3, 0.04, 0.85), "#ffe9a6", { at: [0, 0.9, 0], glow: 3, part: p });
  }
  {
    const p = part(GADGET.lid);
    s.add(box(1.62, 0.16, 1.16), "#2a2f5c", { at: [0, 0.08, 0], part: p });
    s.add(box(1.66, 0.05, 1.2), PALETTE.sun, { at: [0, 0.02, 0], glow: 0.6, part: p });
    // the sign on top: a bolt, so that it reads as a tool and not as cargo
    s.add(box(0.14, 0.03, 0.5), PALETTE.cyan, { at: [0.08, 0.17, 0.14], turn: [0, 0.5, 0], glow: 2.6, part: p });
    s.add(box(0.14, 0.03, 0.5), PALETTE.cyan, { at: [-0.08, 0.17, -0.14], turn: [0, 0.5, 0], glow: 2.6, part: p });
  }
  /* the targets: round boards that face +Z, with feelers so that they read as bugs cut out of card */
  const board = (k: number, r: number, color: string, heart: string) => {
    const p = part(k);
    s.add(new THREE.CylinderGeometry(r, r, 0.07, 10), INK, { turn: [Math.PI / 2, 0, 0], part: p });
    s.add(new THREE.TorusGeometry(r * 0.86, r * 0.1, 4, 12), color, { at: [0, 0, 0.04], glow: 2.1, part: p });
    s.add(new THREE.TorusGeometry(r * 0.5, r * 0.08, 4, 10), heart, { at: [0, 0, 0.045], glow: 1.5, part: p });
    s.add(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.1, 8), color, { turn: [Math.PI / 2, 0, 0], at: [0, 0, 0.03], glow: 3, part: p });
    for (const x of [-1, 1]) s.add(box(r * 0.09, r * 0.5, 0.05), color, { at: [x * r * 0.42, r * 1.12, 0], turn: [0, 0, -x * 0.5], glow: 1.6, part: p });
    // the pole it stands on
    s.add(box(0.07, 2.6, 0.07), "#2a2f5c", { at: [0, -r - 1.3, 0], part: p });
  };
  board(GADGET.target, 0.62, PALETTE.sun, "#fff3c4");
  board(GADGET.mover, 0.5, PALETTE.pink, "#ffd0e6");
  {
    const p = part(GADGET.bonus);
    s.add(new THREE.OctahedronGeometry(0.36), "#ffe14d", { glow: 2.2, scale: [1, 1.25, 1], part: p });
    s.add(new THREE.OctahedronGeometry(0.2), "#ffffff", { glow: 3.2, scale: [1.7, 0.4, 1.7], part: p });
  }
  {
    const p = part(GADGET.ball);
    s.add(new THREE.IcosahedronGeometry(0.2, 0), TOOL_COLOR.bouncer, { glow: 2.6, part: p });
    s.add(new THREE.TorusGeometry(0.22, 0.03, 4, 8), "#ffe1f0", { turn: [Math.PI / 2, 0, 0], glow: 3, part: p });
  }
  /* the sign over a start pad: a board with a bolt through it */
  {
    const p = part(GADGET.sign);
    s.add(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 10), INK, { turn: [Math.PI / 2, 0, 0], part: p });
    for (const z of [-1, 1]) {
      s.add(new THREE.TorusGeometry(0.54, 0.06, 4, 12), PALETTE.sun, { at: [0, 0, z * 0.045], glow: 2.2, part: p });
      s.add(new THREE.TorusGeometry(0.28, 0.05, 4, 10), "#fff3c4", { at: [0, 0, z * 0.05], glow: 1.8, part: p });
    }
    s.add(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 8), PALETTE.cyan, { turn: [Math.PI / 2, 0, 0], glow: 3, part: p });
  }
  return s.build();
}
