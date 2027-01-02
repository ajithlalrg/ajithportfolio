/**
 * The box of parts that the districts and the landmarks are built from: roof clutter, stairs, crates, hoardings,
 * trees, rails. Everything draws through the builder's current frame, so a part can be put on any building.
 */
import type { Game, Rng } from "../types";
import { ALL, B, Builder, F, glowBlink, glowSteady, L, R, SIDES, T } from "./mesh";
import type { WheelSpot } from "./moving";
import { LAY, type SignRef, type Signs } from "./textures";

export interface Rooftop {
  x: number;
  y: number;
  z: number;
  district: string;
}

/** What a generator gets to work with. */
export interface Kit {
  b: Builder;
  g: Game;
  rng: Rng;
  signs: Signs;
  rooftops: Rooftop[];
  /** Adds an obstacle, given in the builder's frame. */
  solid(x0: number, z0: number, x1: number, z1: number, top: number, tag?: string): void;
  post(x: number, z: number, r: number, top: number, tag?: string): void;
  /** The next shop name (they go round, so every one is seen) and the next advert. */
  shop(): SignRef;
  board(): SignRef;
  /** Notes a roof that can be reached on foot, given in the builder's frame. */
  roof(x: number, y: number, z: number, district: string): void;
  /** Where the moving things go, in world coordinates: the landmarks that have them fill these in. */
  extras: { wheel?: WheelSpot; lamp?: { x: number; y: number; z: number } };
}

export const mulHex = (hex: number, m: number) => {
  const r = Math.min(255, ((hex >> 16) & 255) * m);
  const g = Math.min(255, ((hex >> 8) & 255) * m);
  const b = Math.min(255, (hex & 255) * m);
  return (r << 16) | (g << 8) | b;
};
export const mixHex = (a: number, b: number, t: number) => {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t;
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t;
  const bl = (a & 255) * (1 - t) + (b & 255) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};
export const hexOf = (css: string) => parseInt(css.slice(1), 16);
export const pickOf = <V>(rng: Rng, list: readonly V[]): V => list[Math.floor(rng() * list.length)];

export const NEON = [0x20e3ff, 0xff2d95, 0x8a5bff, 0xffb800, 0x00e68a, 0xff4a2e];
const STEEL = 0x8a93a3;
const DARK = 0x2a2e38;

/** A low wall round the edge of a flat roof. */
export function parapet(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, h = 0.5, t = 0.3) {
  const b = k.b;
  b.box(x0, y, z1 - t, x1, y + h, z1);
  b.box(x0, y, z0, x1, y + h, z0 + t);
  b.box(x0, y, z0 + t, x0 + t, y + h, z1 - t);
  b.box(x1 - t, y, z0 + t, x1, y + h, z1 - t);
}

/** Air handlers, tanks, vents, aerials and dishes, scattered over a flat roof. */
export function clutter(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, kind: "old" | "tower" | "tech" | "shed") {
  const { b, rng } = k;
  const w = x1 - x0;
  const d = z1 - z0;
  if (w < 3 || d < 3) return;
  const count = Math.max(1, Math.min(7, Math.round((w * d) / (kind === "tower" ? 90 : 45))));
  b.glow(0).light(0, 0).ao(1).cap();
  for (let i = 0; i < count; i++) {
    const x = x0 + 1 + rng() * (w - 2);
    const z = z0 + 1 + rng() * (d - 2);
    const roll = rng();
    if (kind === "old" && roll < 0.3) {
      // a water tank on legs, with a pointed lid
      const r = 0.8 + rng() * 0.4;
      b.ink(DARK).tex(LAY.plain);
      for (const [ox, oz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        b.box(x + ox * r * 0.6 - 0.06, y, z + oz * r * 0.6 - 0.06, x + ox * r * 0.6 + 0.06, y + 1, z + oz * r * 0.6 + 0.06, SIDES);
      }
      b.ink(0x8a5a3a).tex(LAY.wood, 1.6, 1.6).drum(x, z, r, r, y + 1, y + 2.6, 10, false);
      b.ink(0x5a4636).tex(LAY.plain).drum(x, z, r * 1.1, 0.05, y + 2.6, y + 3.3, 10, false);
    } else if (roll < 0.55) {
      // an air handler: a grey box with a dark grille on top
      const sx = 0.7 + rng() * (kind === "tower" ? 1.6 : 0.6);
      const sz = 0.6 + rng() * 0.8;
      const h = 0.7 + rng() * (kind === "tower" ? 1.4 : 0.5);
      b.ink(0xc3c8d0).tex(LAY.panel, 2, 2).cap(LAY.corrugated, 0x4a505c);
      b.box(x - sx, y, z - sz, x + sx, y + h, z + sz);
      b.cap();
    } else if (roll < 0.7) {
      // an aerial
      const h = 2.5 + rng() * (kind === "tower" ? 7 : 3);
      b.ink(STEEL).tex(LAY.plain);
      b.box(x - 0.05, y, z - 0.05, x + 0.05, y + h, z + 0.05, SIDES);
      b.box(x - 0.7, y + h * 0.75, z - 0.03, x + 0.7, y + h * 0.75 + 0.06, z + 0.03);
      b.box(x - 0.45, y + h * 0.9, z - 0.03, x + 0.45, y + h * 0.9 + 0.06, z + 0.03);
    } else if (roll < 0.84 && kind !== "old") {
      dish(k, x, y, z, 0.8 + rng() * 0.7, rng() * 6.28);
    } else if (roll < 0.92) {
      // a skylight
      b.ink(0xdfe3e8).tex(LAY.solar, 2, 2).light(0, 0);
      b.box(x - 0.9, y, z - 0.6, x + 0.9, y + 0.35, z + 0.6);
    } else {
      // a vent pipe with a cap
      b.ink(STEEL).tex(LAY.plain).drum(x, z, 0.25, 0.25, y, y + 1.1, 8, false);
      b.drum(x, z, 0.45, 0.1, y + 1.1, y + 1.4, 8, false);
    }
  }
}

/** A dish on a short post, looking up and to one side. */
export function dish(k: Kit, x: number, y: number, z: number, r: number, turn: number) {
  const b = k.b;
  b.ink(STEEL).tex(LAY.plain).glow(0);
  b.box(x - 0.08, y, z - 0.08, x + 0.08, y + r * 0.9, z + 0.08, SIDES);
  // the bowl: a shallow cone tipped over, drawn as a fan of pieces
  const cx = Math.sin(turn);
  const cz = Math.cos(turn);
  const oy = y + r * 1.1;
  b.ink(0xeef1f5);
  const segs = 10;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    // the rim lies in a plane tipped 50 degrees up from standing
    const rim = (a: number): [number, number, number] => {
      const sx = Math.cos(a) * r;
      const up = Math.sin(a) * r;
      return [x + cz * sx - cx * up * 0.64 + cx * 0.35 * r, oy + up * 0.77 + 0.3 * r, z - cx * sx - cz * up * 0.64 + cz * 0.35 * r];
    };
    const p0 = rim(a0);
    const p1 = rim(a1);
    b.tri(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], x, oy, z);
    b.tri(p1[0], p1[1], p1[2], p0[0], p0[1], p0[2], x, oy, z);
  }
}

/** Rows of solar panels, leaning towards local -Z. */
export function solar(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1);
  for (let z = z0 + 0.5; z + 1.8 < z1; z += 2.6) {
    b.ink(0xffffff).tex(LAY.solar, 2, 2);
    b.quad(x1, y + 0.25, z, x0, y + 0.25, z, x0, y + 1.1, z + 1.7, x1, y + 1.1, z + 1.7);
    b.ink(STEEL).tex(LAY.plain);
    b.quad(x0, y, z + 1.7, x1, y, z + 1.7, x1, y + 1.1, z + 1.7, x0, y + 1.1, z + 1.7);
  }
}

/**
 * Outside stairs: they start at (x, z0) on the ground and climb towards z1 until they reach the height given.
 * Each tread is an obstacle of its own, a step's height above the last, so they can be walked up.
 * Returns where they end (the z of the landing).
 */
export function stairs(k: Kit, x0: number, x1: number, z0: number, dir: 1 | -1, height: number, y0 = 0, color = 0xffb800) {
  const b = k.b;
  const steps = Math.ceil(height / 0.38);
  const rise = height / steps;
  const run = 0.46;
  b.glow(0).light(0, 0).ao(1).cap();
  for (let i = 0; i < steps; i++) {
    const za = z0 + dir * i * run;
    const zb = z0 + dir * (i + 1) * run;
    const top = y0 + (i + 1) * rise;
    const lo = Math.min(za, zb);
    const hi = Math.max(za, zb);
    b.ink(0x9aa3b2).tex(LAY.corrugated, 1, 1).cap(LAY.corrugated, 0xc9d0da);
    b.box(x0, top - rise, lo, x1, top, hi, (dir > 0 ? B : F) | T);
    // the cheeks of the flight, in a colour that can be seen from across the street
    b.ink(color).tex(LAY.plain).cap();
    b.box(x0, Math.max(y0, top - 1.2), lo, x1, top, hi, L | R);
    k.solid(x0, lo, x1, hi, top, "stairs");
  }
  // hand rails
  const zEnd = z0 + dir * steps * run;
  b.ink(color).tex(LAY.plain);
  for (const x of [x0 + 0.04, x1 - 0.04]) {
    b.beam(x, y0 + 1 + rise, z0, x, y0 + height + 1, zEnd, 0.07);
    for (let i = 0; i <= steps; i += 5) b.box(x - 0.03, y0 + i * rise, z0 + dir * i * run - 0.03, x + 0.03, y0 + i * rise + 1 + rise, z0 + dir * i * run + 0.03, SIDES);
  }
  return zEnd;
}

/** Crates stacked as steps, each a jump higher than the last, from the ground at (x, z) towards +X. */
export function crateSteps(k: Kit, x: number, z: number, count: number, dirX: 1 | -1, size = 1.1) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(0.85).cap();
  for (let i = 0; i < count; i++) {
    const cx = x + dirX * i * (size + 0.02);
    const x0 = Math.min(cx, cx + dirX * size);
    for (let j = 0; j <= i; j++) {
      b.ink(j % 2 ? 0xc48a4a : 0xd9a05a).tex(LAY.wood, size, size);
      b.box(x0, j * size, z - size / 2, x0 + size, (j + 1) * size, z + size / 2);
    }
    k.solid(x0, z - size / 2, x0 + size, z + size / 2, (i + 1) * size, "crate");
  }
}

/** A few crates and a pallet, as yard dressing: solid, low enough to jump on. */
export function cratePile(k: Kit, x: number, z: number) {
  const { b, rng } = k;
  b.glow(0).light(0, 0).ao(0.85).cap();
  const n = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.9 + rng() * 0.4;
    const cx = x + i * 1.35;
    b.ink(pickOf(rng, [0xc48a4a, 0xd9a05a, 0xa8743c])).tex(LAY.wood, s, s);
    b.box(cx - s / 2, 0, z - s / 2, cx + s / 2, s, z + s / 2);
    if (rng() < 0.4) b.box(cx - s / 2 + 0.1, s, z - s / 2 + 0.1, cx + s / 2 - 0.1, s * 1.8, z + s / 2 - 0.1);
    k.solid(cx - s / 2, z - s / 2, cx + s / 2, z + s / 2, s, "crate");
  }
}

/** An advert on legs: the board stands along local X at (x, z), facing +Z (and its plain back the other way). */
export function billboard(k: Kit, x: number, z: number, y: number, w: number, legs = 2.2, alongZ = false, strength = 0.7) {
  const b = k.b;
  const ref = k.board();
  const h = w / ref.aspect;
  b.glow(0).light(0, 0).ao(1).cap();
  b.ink(DARK).tex(LAY.plain);
  const y0 = y + legs;
  if (alongZ) {
    for (const oz of [-w * 0.32, w * 0.32]) b.box(x - 0.12, y, z + oz - 0.12, x + 0.12, y0 + h, z + oz + 0.12, SIDES);
    b.box(x - 0.1, y0 - 0.15, z - w / 2 - 0.15, x + 0.1, y0 + h + 0.15, z + w / 2 + 0.15);
    b.sign(ref.layer, ref.v0, ref.v1, x + 0.12, z + w / 2, x + 0.12, z - w / 2, y0, y0 + h, strength);
    // a strip of light along the top, shining down on it
    b.ink(0xfff2c8).glow(glowSteady(0.8)).box(x + 0.12, y0 + h + 0.15, z - w / 2, x + 0.5, y0 + h + 0.25, z + w / 2);
  } else {
    for (const ox of [-w * 0.32, w * 0.32]) b.box(x + ox - 0.12, y, z - 0.12, x + ox + 0.12, y0 + h, z + 0.12, SIDES);
    b.box(x - w / 2 - 0.15, y0 - 0.15, z - 0.1, x + w / 2 + 0.15, y0 + h + 0.15, z + 0.1);
    b.sign(ref.layer, ref.v0, ref.v1, x - w / 2, z + 0.12, x + w / 2, z + 0.12, y0, y0 + h, strength);
    b.ink(0xfff2c8).glow(glowSteady(0.8)).box(x - w / 2, y0 + h + 0.15, z + 0.12, x + w / 2, y0 + h + 0.25, z + 0.5);
  }
  b.glow(0);
}

/** A name board on a wall that faces +Z: centred on x, its foot at y, w across. */
export function nameBoard(k: Kit, ref: SignRef, x: number, y: number, z: number, w: number, strength = 1, frame = DARK) {
  const b = k.b;
  const h = w / ref.aspect;
  b.glow(0).light(0, 0).ao(1).cap().ink(frame).tex(LAY.plain);
  b.box(x - w / 2 - 0.12, y - 0.1, z, x + w / 2 + 0.12, y + h + 0.1, z + 0.14, F | L | R | T | 32);
  b.sign(ref.layer, ref.v0, ref.v1, x - w / 2, z + 0.16, x + w / 2, z + 0.16, y, y + h, strength);
}
/** The same board on a wall that faces another way: 0 is +Z, 1 is +X, 2 is -Z, 3 is -X. (x, z) is the middle of the board, on the wall. */
export function nameBoardOn(k: Kit, ref: SignRef, side: number, x: number, y: number, z: number, w: number, strength = 1) {
  const b = k.b;
  const h = w / ref.aspect;
  const t = 0.16;
  b.glow(0).light(0, 0).ao(1).cap().ink(DARK).tex(LAY.plain);
  if (side === 0) {
    nameBoard(k, ref, x, y, z, w, strength);
  } else if (side === 2) {
    b.box(x - w / 2 - 0.12, y - 0.1, z - 0.14, x + w / 2 + 0.12, y + h + 0.1, z, ALL | 32);
    b.sign(ref.layer, ref.v0, ref.v1, x + w / 2, z - t, x - w / 2, z - t, y, y + h, strength);
  } else if (side === 1) {
    b.box(x, y - 0.1, z - w / 2 - 0.12, x + 0.14, y + h + 0.1, z + w / 2 + 0.12, ALL | 32);
    b.sign(ref.layer, ref.v0, ref.v1, x + t, z + w / 2, x + t, z - w / 2, y, y + h, strength);
  } else {
    b.box(x - 0.14, y - 0.1, z - w / 2 - 0.12, x, y + h + 0.1, z + w / 2 + 0.12, ALL | 32);
    b.sign(ref.layer, ref.v0, ref.v1, x - t, z - w / 2, x - t, z + w / 2, y, y + h, strength);
  }
}

/** A tree: a trunk and a crown of two or three stacked shapes. kind 0 round, 1 pointed, 2 palm. Solid at the trunk. */
export function tree(k: Kit, x: number, z: number, h: number, kind: number) {
  const { b, rng } = k;
  b.glow(0).light(0, 0).ao(0.8).cap();
  const green = pickOf(rng, [0x2f9f55, 0x3fae5f, 0x278a52, 0x56b85a]);
  b.ink(0x7a5638).tex(LAY.wood, 1, 2);
  if (kind === 2) {
    // a palm: a thin leaning trunk and a star of fronds
    const lean = (rng() - 0.5) * 1.2;
    b.beam(x, 0, z, x + lean, h, z, 0.32);
    b.ink(green).tex(LAY.hedge, 3, 3).ao(1);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng();
      const ex = Math.sin(a);
      const ez = Math.cos(a);
      const tx = x + lean;
      const len = 2.2 + rng() * 0.8;
      const sx = ez * 0.45;
      const sz = -ex * 0.45;
      b.quad(tx - sx, h, z - sz, tx + sx, h, z + sz, tx + ex * len + sx * 0.3, h - 0.9, z + ez * len + sz * 0.3, tx + ex * len - sx * 0.3, h - 0.9, z + ez * len - sz * 0.3);
      b.quad(tx + sx, h, z + sz, tx - sx, h, z - sz, tx + ex * len - sx * 0.3, h - 0.9, z + ez * len - sz * 0.3, tx + ex * len + sx * 0.3, h - 0.9, z + ez * len + sz * 0.3);
    }
  } else {
    b.drum(x, z, 0.22, 0.16, 0, h * 0.45, 6, false);
    b.ink(green).tex(LAY.hedge, 3, 3).ao(0.75);
    const r = h * 0.3;
    if (kind === 1) {
      b.drum(x, z, r, r * 0.45, h * 0.3, h * 0.6, 7, false);
      b.ink(mulHex(green, 1.12)).drum(x, z, r * 0.75, 0.02, h * 0.55, h, 7, false);
    } else {
      b.drum(x, z, r * 0.7, r * 1.05, h * 0.38, h * 0.62, 8, false);
      b.ink(mulHex(green, 1.1)).drum(x, z, r * 1.05, r * 0.75, h * 0.62, h * 0.86, 8, false);
      b.ink(mulHex(green, 1.2)).drum(x, z, r * 0.75, 0.05, h * 0.86, h, 8, false);
    }
  }
  b.ao(1);
  k.post(x, z, 0.3, h * 0.45, "tree");
}

/** A hedge (or a low wall) between two points of a line along X or along Z. Solid, but low enough to jump. */
export function hedge(k: Kit, x0: number, z0: number, x1: number, z1: number, h = 0.95, color = 0x2f8f4f) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(0.7).cap().ink(color).tex(LAY.hedge, 2, 2);
  b.box(x0, 0, z0, x1, h, z1);
  b.ao(1);
  k.solid(x0, z0, x1, z1, h, "hedge");
}

/** A tube of neon round the top edge of a rectangle. */
export function neonRim(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, color: number, t = 0.14, strength = 1) {
  const b = k.b;
  b.ink(color).tex(LAY.plain).glow(glowSteady(strength)).ao(1).cap();
  b.box(x0 - t, y, z1, x1 + t, y + t, z1 + t);
  b.box(x0 - t, y, z0 - t, x1 + t, y + t, z0);
  b.box(x0 - t, y, z0, x0, y + t, z1);
  b.box(x1, y, z0, x1 + t, y + t, z1);
  b.glow(0);
}

/** A red lamp that blinks at the top of something tall, so that it can be found at night. */
export function beacon(k: Kit, x: number, y: number, z: number, color = 0xff2b2b, size = 0.5) {
  const b = k.b;
  b.ink(color).tex(LAY.plain).glow(glowBlink(2)).light(k.rng(), 0).ao(1).cap();
  b.box(x - size / 2, y, z - size / 2, x + size / 2, y + size, z + size / 2);
  b.glow(0);
}

/** A row of little lamps along a line (a marquee, a pier, a canopy), every other one out of step. */
export function bulbs(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, color = 0xffe2a0, gap = 0.8) {
  const b = k.b;
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(2, Math.round(len / gap));
  b.ink(color).tex(LAY.plain).ao(1).cap();
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n;
    const z = az + ((bz - az) * i) / n;
    b.light((i % 2) * 0.5, 0).glow(glowBlink(1.6));
    b.box(x - 0.1, y - 0.1, z - 0.1, x + 0.1, y + 0.1, z + 0.1);
  }
  b.glow(0).light(0, 0);
}

/** A flat roof on posts that can be driven under: only the posts are solid. */
export function canopy(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, t: number, color: number, posts: [number, number][], postR = 0.22, postColor = 0xdfe3e8) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().ink(color).tex(LAY.panel, 4, 4);
  b.box(x0, y, z0, x1, y + t, z1, ALL | 32);
  b.ink(postColor).tex(LAY.plain).ao(0.8);
  for (const [px, pz] of posts) {
    b.box(px - postR, 0, pz - postR, px + postR, y, pz + postR, SIDES);
    k.post(px, pz, postR * 1.3, y, "post");
  }
  b.ao(1);
}

/** A chain-link fence (drawn as a pale wall with posts) along X or along Z. */
export function fence(k: Kit, x0: number, z0: number, x1: number, z1: number, h = 2.4, color = 0x9aa3b2) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(0.85).cap().ink(color).tex(LAY.corrugated, 0.5, 2.4);
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  if (alongX) b.box(x0, 0.1, z0 - 0.04, x1, h, z0 + 0.04);
  else b.box(x0 - 0.04, 0.1, z0, x0 + 0.04, h, z1);
  b.ink(mulHex(color, 0.6)).tex(LAY.plain);
  const len = alongX ? x1 - x0 : z1 - z0;
  const n = Math.max(1, Math.round(len / 4));
  for (let i = 0; i <= n; i++) {
    const px = alongX ? x0 + (len * i) / n : x0;
    const pz = alongX ? z0 : z0 + (len * i) / n;
    b.box(px - 0.08, 0, pz - 0.08, px + 0.08, h + 0.15, pz + 0.08);
  }
  b.ao(1);
  if (alongX) k.solid(x0, z0 - 0.1, x1, z0 + 0.1, h, "fence");
  else k.solid(x0 - 0.1, z0, x0 + 0.1, z1, h, "fence");
}

export { B, F, L, R, SIDES, T, ALL, DARK, STEEL };
