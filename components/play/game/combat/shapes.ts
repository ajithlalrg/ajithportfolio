/** The shapes of a fight, built from a few facets each: the four bugs, the pickups, a nest, the Monolith and its roots. */
import * as THREE from "three";
import { PALETTE } from "../config";
import type { EnemyKind } from "../types";
import { seeded } from "../util";
import { PART, Shape } from "./material";

/** Each kind has one colour of its own: on the body, in its bolts, and in the squares it falls apart into. */
export const COLOR: Record<EnemyKind, string> = { swarmer: PALETTE.pink, shooter: "#ffc21a", bomber: "#9a5cff", turret: "#ff4226" };
const INK = "#1b1d38";

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
/** A flat blade from its root at the origin out along +X, swept back. It lies flat, or stands facing ahead. */
function blade(length: number, root: number, sweep: number, thick = 0.03, standing = false) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -root * 0.35);
  shape.lineTo(length * 0.72, -sweep);
  shape.lineTo(length, -sweep * 1.15);
  shape.lineTo(length * 0.86, root * 0.25 - sweep * 0.7);
  shape.lineTo(0, root * 0.65);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  return standing ? geometry : geometry.rotateX(-Math.PI / 2).scale(1, 1, -1);
}

/** A dart with two big wings: small, sharp and never still. */
function gnat() {
  const c = COLOR.swarmer;
  const s = new Shape();
  s.add(new THREE.OctahedronGeometry(0.3), INK, { scale: [0.95, 0.8, 1.5] });
  s.add(new THREE.ConeGeometry(0.15, 0.6, 4), c, { at: [0, -0.03, 0.56], turn: [Math.PI / 2, 0.78, 0], order: "XYZ", glow: 1.6 });
  for (const x of [-1, 1]) {
    s.add(box(0.1, 0.13, 0.16), "#ffffff", { at: [x * 0.17, 0.1, 0.24], turn: [0, x * 0.4, 0], glow: 2.4 });
    const hinge: [number, number, number] = [x * 0.1, 0.14, 0];
    s.add(blade(0.95, 0.5, 0.34), c, { at: hinge, scale: [x, 1, 1], glow: 1.5, part: PART.wing, hinge, swing: x * 0.75 });
    s.add(blade(0.55, 0.34, 0.4), "#ff8ccb", { at: [x * 0.08, 0.08, -0.2], scale: [x, 1, 1], turn: [0, x * 0.5, 0], glow: 0.9, part: PART.wing, hinge: [x * 0.08, 0.08, -0.2], swing: x * 0.5 });
  }
  // the tail is coming loose, square by square
  s.add(box(0.16, 0.16, 0.16), c, { at: [0, 0, -0.5], turn: [0.5, 0.6, 0], glow: 1.3, part: PART.drift, hinge: [0.1, 0, 0.3], swing: 0.05 });
  s.add(box(0.1, 0.1, 0.1), c, { at: [0.05, 0.05, -0.74], turn: [0.9, 0.2, 0], glow: 1.3, part: PART.drift, hinge: [0.5, 0.2, 0.7], swing: 0.09 });
  s.add(box(0.07, 0.07, 0.07), c, { at: [-0.04, 0, -0.93], glow: 1.3, part: PART.drift, hinge: [0.9, 0.6, 0.1], swing: 0.13 });
  return s.build();
}

/** A tall wasp: upright wings in a cross, and a striped tail that curls under and forward to the light it shoots. */
function stinger() {
  const c = COLOR.shooter;
  const s = new Shape();
  s.add(new THREE.IcosahedronGeometry(0.36), INK, { scale: [1, 1.05, 1.15], at: [0, 0.25, 0] });
  s.add(new THREE.IcosahedronGeometry(0.28), c, { at: [0, 0.36, 0.5], scale: [1.15, 0.85, 1], glow: 0.35 });
  s.add(box(0.5, 0.13, 0.14), "#fff6d8", { at: [0, 0.38, 0.72], glow: 1.5 });
  for (const x of [-1, 1]) s.add(new THREE.ConeGeometry(0.05, 0.55, 4), c, { at: [x * 0.17, 0.66, 0.66], turn: [0.5, 0, -x * 0.35], glow: 0.8 });
  // the tail: bands of light and dark along a curve
  const bend: [number, number, number, number][] = [
    [-0.02, -0.34, 0.33, 0.35],
    [-0.3, -0.38, 0.35, 0.05],
    [-0.58, -0.34, 0.32, -0.3],
    [-0.83, -0.2, 0.27, -0.65],
    [-1.02, 0.02, 0.2, -1.05],
    [-1.12, 0.26, 0.13, -1.4],
  ];
  bend.forEach(([y, z, r, tip], i) => s.add(new THREE.CylinderGeometry(r, r * 0.86, 0.27, 7), i % 2 ? c : INK, { at: [0, y, z], turn: [tip, 0, 0], glow: i % 2 ? 0.6 : 0 }));
  s.add(new THREE.ConeGeometry(0.09, 0.42, 5), "#fff2c4", { at: [0, -1.12, 0.52], turn: [Math.PI / 2, 0, 0], glow: 1.6 });
  s.add(new THREE.IcosahedronGeometry(0.36, 1), "#ffe27a", { at: [0, -1.12, 0.86], part: PART.orb, hinge: [0, -1.12, 0.86], swing: 0.12, glow: 2.6 });
  for (const x of [-1, 1]) {
    const up: [number, number, number] = [x * 0.16, 0.48, -0.12];
    const low: [number, number, number] = [x * 0.18, 0.3, -0.2];
    s.add(blade(1.5, 0.4, 0.16, 0.03, true), "#ffb92e", { at: up, turn: [0, 0, x * 0.85], scale: [x, 1, 1], glow: 0.7, part: PART.wing, hinge: up, swing: x * 0.3 });
    s.add(blade(1.1, 0.32, 0.12, 0.03, true), "#ffb92e", { at: low, turn: [0, 0, x * 0.12], scale: [x, 1, 1], glow: 0.55, part: PART.wing, hinge: low, swing: x * 0.32 });
  }
  return s.build();
}

/** A fat beetle of plates with light in the seams, a wide mouth, and a belly hung with the next swarm. */
function carrier() {
  const c = COLOR.bomber;
  const s = new Shape();
  const sx = 1.45;
  const sy = 0.95;
  const sz = 1.75;
  s.add(new THREE.IcosahedronGeometry(1, 1), c, { scale: [sx * 0.9, sy * 0.88, sz * 0.9], glow: 1.15 });
  // the plates: every facet of a ball on its own, shrunk a little and pushed out, so that the light shows between
  const ball = new THREE.IcosahedronGeometry(1, 1).getAttribute("position");
  const a = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (let i = 0; i < ball.count; i += 3) {
    mid.set(0, 0, 0);
    for (let k = 0; k < 3; k++) mid.add(a.fromBufferAttribute(ball, i + k));
    mid.multiplyScalar(1 / 3);
    const plate: number[] = [];
    for (let k = 0; k < 3; k++) {
      a.fromBufferAttribute(ball, i + k).lerp(mid, 0.16);
      plate.push(a.x, a.y, a.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(plate, 3));
    // the back is lighter than the belly, as on a real beetle
    s.add(g, mid.y > 0.45 ? "#5f45b8" : mid.y > -0.2 ? "#3b2f78" : "#2a2450", { scale: [sx * 1.04, sy * 1.04, sz * 1.04] });
  }
  s.add(box(1.25, 0.16, 0.2), "#ffd1f0", { at: [0, 0.16, 1.66], glow: 2 });
  for (const x of [-1, 1]) {
    s.add(new THREE.ConeGeometry(0.16, 0.9, 4), "#5f45b8", { at: [x * 0.62, -0.18, 1.72], turn: [1.75, 0, x * 0.25], glow: 0.2 });
    // wing cases: short, thick, slow
    const hinge: [number, number, number] = [x * 0.55, 0.7, -0.2];
    s.add(blade(2.1, 1.3, 0.7, 0.08), c, { at: hinge, scale: [x, 1, 1], turn: [0, x * 0.25, 0], glow: 0.85, part: PART.wing, hinge, swing: x * 0.42 });
    for (const z of [-0.7, 0.1, 0.9]) {
      s.add(box(0.09, 0.8, 0.09), INK, { at: [x * 1.25, -0.72, z], turn: [0, 0, x * 0.5] });
      s.add(box(0.07, 0.62, 0.07), INK, { at: [x * 1.36, -1.25, z], turn: [0, 0, -x * 0.25] });
    }
    for (const z of [-0.8, 0, 0.8]) s.add(new THREE.OctahedronGeometry(0.34), PALETTE.pink, { at: [x * 0.42, -0.98, z], part: PART.orb, hinge: [x * 0.42, -0.88, z], swing: 0.55, glow: 1.9 });
  }
  s.add(new THREE.ConeGeometry(0.28, 0.9, 4), c, { at: [0, 1.2, -0.5], turn: [-0.5, 0, 0], scale: [0.5, 1, 1.6], glow: 1.1 });
  return s.build();
}

/** Three claws in the ground and one big red eye that turns. Its origin is on the ground, the eye at EYE. */
export const EYE = 1.55;
function turret() {
  const c = COLOR.turret;
  const s = new Shape();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
    const x = Math.sin(a);
    const z = Math.cos(a);
    s.add(box(0.26, 1.05, 0.3), INK, { at: [x * 0.52, 0.72, z * 0.52], turn: [-0.6, a, 0] });
    s.add(new THREE.ConeGeometry(0.2, 0.85, 4), "#5a2438", { at: [x * 0.98, 0.28, z * 0.98], turn: [Math.PI, a, 0] });
    s.add(box(0.07, 0.7, 0.05), c, { at: [x * 0.72, 0.84, z * 0.72], turn: [-0.6, a, 0], glow: 1.5 });
  }
  s.add(new THREE.CylinderGeometry(0.34, 0.5, 0.5, 6), INK, { at: [0, 0.98, 0] });
  s.add(new THREE.CylinderGeometry(0.43, 0.43, 0.08, 6), c, { at: [0, 1.15, 0], glow: 1.8 });
  const head = { part: PART.head, hinge: [0, EYE, 0] as [number, number, number] };
  s.add(new THREE.OctahedronGeometry(0.62), "#7a2a35", { at: [0, EYE, 0], scale: [1, 0.8, 1.05], ...head });
  s.add(new THREE.CylinderGeometry(0.34, 0.42, 0.36, 8), INK, { at: [0, EYE, 0.46], turn: [Math.PI / 2, 0, 0], ...head });
  s.add(new THREE.CylinderGeometry(0.25, 0.25, 0.1, 8), c, { at: [0, EYE, 0.64], turn: [Math.PI / 2, 0, 0], glow: 2.8, ...head });
  s.add(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8), "#fff0e8", { at: [0, EYE, 0.67], turn: [Math.PI / 2, 0, 0], glow: 3, ...head });
  for (const x of [-1, 1]) {
    s.add(box(0.1, 0.85, 0.5), "#7a2a35", { at: [x * 0.68, EYE + 0.22, -0.1], turn: [-0.35, 0, -x * 0.25], ...head });
    s.add(box(0.05, 0.72, 0.1), c, { at: [x * 0.72, EYE + 0.3, 0.16], turn: [-0.35, 0, -x * 0.25], glow: 1.5, ...head });
  }
  return s.build();
}

export const bugShape: Record<EnemyKind, () => THREE.BufferGeometry> = { swarmer: gnat, shooter: stinger, bomber: carrier, turret };

/* ---------------------------------------------------------------- pickups */

export type PickupKind = "health" | "armor" | "boost" | "cash";
export const PICKUPS: readonly PickupKind[] = ["health", "armor", "boost", "cash"];
export const PICKUP_COLOR: Record<PickupKind, string> = { health: "#1fdc8c", armor: "#4f7dff", boost: PALETTE.cyan, cash: PALETTE.sun };

export function pickupShape() {
  const s = new Shape();
  const slab = (points: [number, number][], depth: number) => {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 }).translate(0, 0, -depth / 2);
  };
  const put = (k: number, points: [number, number][], color: string, heart: string) => {
    const part = PART.pickup + k;
    s.add(slab(points, 0.16), color, { glow: 0.95, part });
    // a white-hot heart that shows on both faces, so that the sign reads from any side
    s.add(slab(points, 0.24), heart, { glow: 1.9, part, scale: [0.56, 0.56, 1] });
  };
  const w = 0.14;
  const l = 0.42;
  put(0, [[-w, -l], [w, -l], [w, -w], [l, -w], [l, w], [w, w], [w, l], [-w, l], [-w, w], [-l, w], [-l, -w], [-w, -w]], PICKUP_COLOR.health, "#d8ffe9");
  put(1, [[0, -0.5], [0.3, -0.22], [0.38, 0.1], [0.38, 0.36], [0, 0.46], [-0.38, 0.36], [-0.38, 0.1], [-0.3, -0.22]], PICKUP_COLOR.armor, "#dbe6ff");
  put(2, [[-0.12, -0.52], [0.34, 0.1], [0.06, 0.1], [0.2, 0.52], [-0.32, -0.08], [-0.04, -0.08]], PICKUP_COLOR.boost, "#e6fdff");
  const ring: [number, number][] = [];
  for (let i = 0; i < 8; i++) ring.push([Math.cos((i + 0.5) * (Math.PI / 4)) * 0.44, Math.sin((i + 0.5) * (Math.PI / 4)) * 0.44]);
  put(3, ring, PICKUP_COLOR.cash, "#fff1c2");
  return s.build();
}

/* ------------------------------------------------------------------ nests */

/** A clump of cells that has pushed up through the ground, lit from inside. */
export function nestShape() {
  const s = new Shape();
  const rng = seeded(7321);
  for (let i = 0; i < 13; i++) {
    const a = i * 2.39996;
    const r = i === 0 ? 0 : 0.42 + Math.sqrt(i) * 0.38;
    const tall = Math.max(0.35, 2.5 - r * 1.05 + rng() * 0.5);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const lean: [number, number, number] = [z * 0.2, a * 0.5, -x * 0.2];
    s.add(new THREE.CylinderGeometry(0.44, 0.52, tall, 6), i % 3 ? "#241f45" : "#33265e", { at: [x, tall / 2 - 0.1, z], turn: lean, order: "XYZ" });
    s.add(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 6), PALETTE.pink, { at: [x + lean[2] * -tall * 0.5, tall - 0.08, z + lean[0] * tall * 0.5], turn: lean, order: "XYZ", glow: 1.3 });
    s.add(new THREE.CylinderGeometry(0.475, 0.475, 0.07, 6), "#b04dff", { at: [x, tall * 0.55, z], turn: lean, order: "XYZ", glow: 0.9 });
  }
  return s.build();
}

/* --------------------------------------------------------------- Monolith */

/** One third of the tower: 4.6 m of black slab in slices, its eye behind two shutters on the +Z face. */
export const THIRD = 4.6;
export const SLAB = { w: 6.2, d: 2.8 };
export function towerShape() {
  const s = new Shape();
  const { w, d } = SLAB;
  const rng = seeded(1414);
  const dark = ["#14152b", "#1a1a36", "#10112a", "#1e1b3e"];
  const slices = 7;
  for (let i = 0; i < slices; i++) {
    const h = THIRD / slices;
    const y = (i + 0.5) * h;
    const hinge: [number, number, number] = [0, i * 1.37 + 0.3, 0];
    const part = PART.slab;
    // around the eye the slab is cut away
    const open = i >= 2 && i <= 4;
    if (open) {
      for (const x of [-1, 1]) s.add(box((w - 2.5) / 2, h - 0.05, d), dark[i % 4], { at: [x * (w / 2 - (w - 2.5) / 4), y, 0], part, hinge, swing: 0.16 });
      s.add(box(2.6, h, d - 1.3), "#0c0d1e", { at: [0, y, -0.45] });
    } else s.add(box(w, h - 0.05, d), dark[i % 4], { at: [0, y, 0], part, hinge, swing: 0.16 });
    // thin lines of light: between slices, and circuit tracks on all four faces
    s.add(box(w - 0.3, 0.05, d - 0.2), "#ff3aa0", { at: [0, i * h, 0], glow: open ? 0 : 1.1 });
    for (let k = 0; k < 4; k++) {
      const side = k < 2 ? 1 : -1;
      const x = (rng() - 0.5) * (w - 0.8);
      if (side > 0 && Math.abs(x) < 1.7 && i >= 1 && i <= 5) continue;
      s.add(box(0.06, h * (0.5 + rng() * 0.45), 0.04), k % 2 ? "#ff3aa0" : "#9a5cff", { at: [x, y, side * (d / 2 + 0.01)], glow: 1.2, part, hinge, swing: 0.16 });
    }
    const z = (rng() - 0.5) * (d - 0.5);
    s.add(box(0.04, h * 0.8, 0.07), "#9a5cff", { at: [w / 2 + 0.01, y, z], glow: 1.2, part, hinge, swing: 0.16 });
    s.add(box(0.04, h * 0.8, 0.07), "#ff3aa0", { at: [-w / 2 - 0.01, y, -z], glow: 1.2, part, hinge, swing: 0.16 });
  }
  const eye = THIRD / 2;
  s.add(new THREE.CylinderGeometry(1.22, 1.22, 0.2, 8), "#3a1438", { at: [0, eye, 0.35], turn: [Math.PI / 2, 0.39, 0], order: "XYZ", glow: 0.5 });
  s.add(new THREE.IcosahedronGeometry(0.86, 1), "#ff5a9e", { at: [0, eye, 0.62], part: PART.orb, hinge: [0, eye, 0.62], swing: 0.6, glow: 1.9 });
  s.add(new THREE.IcosahedronGeometry(0.42, 0), "#fff0f8", { at: [0, eye, 1.25], part: PART.orb, hinge: [0, eye, 0.62], swing: 0.4, glow: 2.6 });
  for (const x of [-1, 1]) {
    s.add(box(1.22, THIRD * 0.41, 0.26), "#2a2452", { at: [x * 0.62, eye, d / 2 - 0.02], part: PART.shutter, swing: x * 1.16 });
    for (const y of [-0.5, 0, 0.5]) s.add(box(0.95, 0.07, 0.05), "#ff3aa0", { at: [x * 0.62, eye + y, d / 2 + 0.12], part: PART.shutter, swing: x * 1.16, glow: 0.9 });
  }
  return s.build();
}

/** The ground it broke through: a ring of slabs thrown up around its foot. */
export function rootShape() {
  const s = new Shape();
  const rng = seeded(99);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rng() * 0.2;
    const r = 3.5 + rng() * 1.5;
    const size = 0.7 + rng() * 1.3;
    s.add(box(size, 0.35 + rng() * 0.3, size * 0.8), i % 3 ? "#3c3f5a" : "#22233f", { at: [Math.sin(a) * r, 0.2 + rng() * 0.3, Math.cos(a) * r], turn: [-0.5 - rng() * 0.5, a, rng() * 0.4 - 0.2] });
    if (i % 2) s.add(box(0.09, 0.05, 1.5 + rng() * 2), "#ff3aa0", { at: [Math.sin(a) * (r + 1.2), 0.07, Math.cos(a) * (r + 1.2)], turn: [0, a + rng() * 0.6 - 0.3, 0], glow: 1.6 });
  }
  return s.build();
}
