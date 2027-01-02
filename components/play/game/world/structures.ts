/**
 * What stands on or over the ground and belongs to it: the bridges, with their rails, piers, arches and towers,
 * and the jumps. These cast shadows, and their lamps glow at night.
 */
import { N } from "../city";
import { PALETTE } from "../config";
import type { PhysicsApi, Ramp } from "../types";
import type { Atlas, Cell } from "./atlas";
import { SURF, type Batch, type Chunks, type Rgb, type V3 } from "./batch";
import * as paint from "./paint";
import { lin, type Plan } from "./plan";

/** A bridge: a run of bridge tiles in a line. s runs along it, w across it (left of north or of east is negative). */
interface Run {
  ns: boolean;
  /** the middle line */
  c: number;
  s0: number;
  s1: number;
  tiles: number;
}
const WALL = -4.6;

export function buildStructures(plan: Plan, atlas: Atlas, solid: Chunks, glow: Batch, physics: PhysicsApi) {
  const stone = atlas.add("quay", paint.quay);
  const concrete = atlas.add("concrete", paint.concrete);
  const steel = atlas.add("steel", paint.steel);
  const chevrons = atlas.add("chevrons", paint.chevrons);
  const hazard = atlas.add("hazard", paint.hazard);

  const lamp = lin(PALETTE.lamp);
  const cyan = lin(PALETTE.cyan);
  const pink = lin(PALETTE.pink);
  const red = lin("#ff3b30");

  const at = (r: Run, s: number, w: number, y: number): V3 => (r.ns ? [r.c + w, y, s] : [s, y, r.c + w]);
  /** A box given along and across a bridge. */
  const block = (b: Batch, r: Run, sa: number, sb: number, wa: number, wb: number, y0: number, y1: number, cell = concrete, color: Rgb = [1, 1, 1], surf = SURF.concrete, skip = "") => {
    if (r.ns) b.box(r.c + wa, y0, sa, r.c + wb, y1, sb, cell, color, surf, skip);
    else b.box(sa, y0, r.c + wa, sb, y1, r.c + wb, cell, color, surf, skip);
  };
  const light = (r: Run, s: number, w: number, y: number, size: number, color: Rgb) => {
    const p = at(r, s, w, y);
    glow.box(p[0] - size, p[1] - size, p[2] - size, p[0] + size, p[1] + size, p[2] + size, steel, color, SURF.metal, "", 1);
  };
  const fence = (r: Run, w: number) => {
    const lo = Math.min(w - 0.15, w + 0.15);
    if (r.ns) physics.addBox(r.c + lo, r.s0, r.c + lo + 0.3, r.s1, 1.1, "rail");
    else physics.addBox(r.s0, r.c + lo, r.s1, r.c + lo + 0.3, 1.1, "rail");
  };

  /** Steel railings: posts, three rails, and a small lamp on every other post. */
  const railings = (b: Batch, r: Run, color: Rgb, lampColor: Rgb) => {
    for (const side of [-1, 1]) {
      const w = side * 7.8;
      let n = 0;
      for (let s = r.s0; s <= r.s1 + 0.01; s += 4, n++) {
        const tall = n % 2 === 0;
        block(b, r, s - 0.09, s + 0.09, w - 0.09, w + 0.09, 0, tall ? 1.5 : 1.12, steel, color, SURF.metal, "b");
        if (tall) light(r, s, w, 1.62, 0.16, lampColor);
      }
      for (const [y, thick] of [
        [1.08, 0.14],
        [0.62, 0.08],
        [0.2, 0.08],
      ]) {
        for (let s = r.s0; s < r.s1 - 0.01; s += 16) b.beam(at(r, s, w, y), at(r, Math.min(r.s1, s + 16), w, y), thick, thick * 0.8, steel, color, SURF.metal);
      }
      fence(r, w);
    }
  };
  const deck = (b: Batch, r: Run) => {
    for (let s = r.s0; s < r.s1 - 0.01; s += 16) block(b, r, s, s + 16, -8.2, 8.2, -0.85, -0.02, concrete, [0.95, 0.95, 0.95], SURF.concrete, "t");
  };

  /** Over the canal: low arches of stone, a parapet, lamps on posts. */
  const stoneBridge = (b: Batch, r: Run) => {
    const warm = lin("#fff0dc");
    const dark = lin("#6d6a66");
    const SEG = 10;
    const curve = (u: number) => -2.35 + 1.75 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
    for (let t = 0; t < r.tiles; t++) {
      const tile = r.s0 + t * 16;
      const sa = tile + 1;
      for (let n = 0; n < SEG; n++) {
        const u0 = n / SEG;
        const u1 = (n + 1) / SEG;
        const a = sa + u0 * 14;
        const c = sa + u1 * 14;
        const ya = curve(u0);
        const yc = curve(u1);
        for (const side of [-1, 1]) {
          b.quad([at(r, a, side * 8, 0), at(r, c, side * 8, 0), at(r, c, side * 8, yc), at(r, a, side * 8, ya)], stone, [a - tile, 0, c - tile, 0, c - tile, -yc, a - tile, -ya], warm, SURF.stone, 1, at({ ...r, c: 0 }, 0, side, 0));
        }
        // the underside of the arch
        b.quad([at(r, a, -8, ya), at(r, c, -8, yc), at(r, c, 8, yc), at(r, a, 8, ya)], stone, [0.1, 5 + u0 * 6, 0.1, 5 + u1 * 6, 15.9, 5 + u1 * 6, 15.9, 5 + u0 * 6], dark, SURF.stone, 1, [0, -1, 0]);
      }
      // piers, standing proud of the wall
      block(b, r, tile, tile + 1, -8.3, 8.3, WALL, -0.02, stone, warm, SURF.stone, "t");
      block(b, r, tile + 15, tile + 16, -8.3, 8.3, WALL, -0.02, stone, warm, SURF.stone, "t");
      for (const side of [-1, 1]) {
        const w0 = side < 0 ? -8.05 : 7.6;
        block(b, r, tile, tile + 16, w0, w0 + 0.45, 0, 0.95, stone, warm, SURF.stone, "b");
      }
    }
    for (const side of [-1, 1]) {
      for (let s = r.s0 + 2; s < r.s1; s += 9.33) {
        const w = side * 7.82;
        block(b, r, s - 0.08, s + 0.08, w - 0.08, w + 0.08, 0.95, 3.1, steel, lin("#20242c"), SURF.metal, "b");
        light(r, s, w, 3.3, 0.24, lamp);
      }
      fence(r, side * 7.8);
    }
  };

  /** To Circuit Island: two ribs of red steel over the road, with the deck hung from them. */
  const archBridge = (b: Batch, r: Run) => {
    const paintRed = lin(PALETTE.tomato);
    const white = lin("#eef0f6");
    const len = r.s1 - r.s0;
    const H = 18;
    const PARTS = 16;
    const W = 8.8;
    const rise = (s: number) => {
      const u = (s - r.s0) / len;
      return H * 4 * u * (1 - u);
    };
    deck(b, r);
    railings(b, r, white, lamp);
    for (let n = 0; n < PARTS; n++) {
      const sa = r.s0 + (len * n) / PARTS;
      const sb = r.s0 + (len * (n + 1)) / PARTS;
      for (const side of [-1, 1]) {
        b.beam(at(r, sa, side * W, rise(sa)), at(r, sb, side * W, rise(sb)), 0.95, 1.15, steel, paintRed, SURF.metal);
        if (n > 0) light(r, sa, side * (W + 0.55), rise(sa) + 0.3, 0.2, n === PARTS / 2 ? red : lamp);
      }
      // braces between the ribs, where they are high enough to drive under
      if (n > 0 && rise(sa) > 7.5) {
        b.beam(at(r, sa, -W, rise(sa)), at(r, sa, W, rise(sa)), 0.5, 0.5, steel, paintRed, SURF.metal);
        if (rise(sb) > 7.5) b.beam(at(r, sa, n % 2 ? -W : W, rise(sa)), at(r, sb, n % 2 ? W : -W, rise(sb)), 0.28, 0.28, steel, paintRed, SURF.metal);
      }
    }
    for (let s = r.s0 + 4; s < r.s1 - 0.01; s += 4) {
      for (const side of [-1, 1]) b.beam(at(r, s, side * 8.45, -0.4), at(r, s, side * W, rise(s) - 0.3), 0.16, 0.16, steel, white, SURF.metal);
    }
    // the blocks the ribs spring from, and the piers under the deck
    for (const s of [r.s0, r.s1]) {
      for (const side of [-1, 1]) {
        const w0 = side < 0 ? -9.9 : 7.95;
        block(b, r, s - 2.2, s + 2.2, w0, w0 + 1.95, WALL, 2.6, concrete);
        light(r, s, side * W, 3, 0.32, lamp);
      }
    }
    for (let s = r.s0 + 16; s < r.s1 - 0.01; s += 16) block(b, r, s - 1.2, s + 1.2, -7, 7, WALL, -0.85, concrete, [0.9, 0.9, 0.9], SURF.concrete, "t");
  };

  /** To the lighthouse: two tall frames, with the deck hung from them on fans of cable. */
  const stayBridge = (b: Batch, r: Run) => {
    const white = lin("#f4f5fb");
    const blue = lin(PALETTE.cobalt);
    const TOP = 31;
    const FOOT = 8.9;
    const lean = (y: number) => FOOT - (5.9 * (y - WALL)) / (TOP - WALL);
    deck(b, r);
    railings(b, r, white, cyan);
    const len = r.s1 - r.s0;
    for (const s of [r.s0 + len * 0.25, r.s0 + len * 0.75]) {
      for (const side of [-1, 1]) {
        b.beam(at(r, s, side * FOOT, WALL), at(r, s, side * lean(TOP), TOP), 2.4, 1.5, steel, white, SURF.metal);
        const p = at(r, s, side * lean(0.5), 0);
        physics.addCircle(p[0], p[2], 1.1, 30, "wall");
        for (let k = 0; k < 5; k++) {
          const y = 15 + k * 2.8;
          const reach = 5 + k * 3.4;
          for (const way of [-1, 1]) b.beam(at(r, s, side * lean(y), y), at(r, s + way * reach, side * 8.3, 0.1), 0.15, 0.15, steel, white, SURF.metal);
        }
        // a band of light up each leg
        for (let y = 4; y < TOP; y += 4.5) light(r, s, side * (lean(y) + 0.82), y, 0.18, cyan);
      }
      b.beam(at(r, s, -lean(22), 22), at(r, s, lean(22), 22), 1.6, 1.2, steel, blue, SURF.metal);
      block(b, r, s - 1.5, s + 1.5, -lean(TOP) - 1, lean(TOP) + 1, TOP - 1.2, TOP + 1.6, steel, blue, SURF.metal);
      block(b, r, s - 0.14, s + 0.14, -0.14, 0.14, TOP + 1.6, TOP + 6.5, steel, white, SURF.metal, "b");
      light(r, s, 0, TOP + 6.8, 0.42, pink);
      for (const side of [-1, 1]) light(r, s, side * (lean(TOP) + 1.1), TOP + 0.2, 0.3, cyan);
      // the footing in the water
      block(b, r, s - 3, s + 3, -10.6, 10.6, WALL, -0.9, concrete, [0.9, 0.9, 0.9], SURF.concrete);
    }
    for (let s = r.s0 + 16; s < r.s1 - 0.01; s += 16) block(b, r, s - 1, s + 1, -6.5, 6.5, WALL, -0.85, concrete, [0.9, 0.9, 0.9], SURF.concrete, "t");
  };

  const seen = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (plan.kind(i, j) !== "bridge" || seen[j * N + i]) continue;
      const ns = (plan.mask(i, j) & 0b0101) !== 0;
      let tiles = 0;
      while (plan.kind(ns ? i : i + tiles, ns ? j + tiles : j) === "bridge") {
        seen[(ns ? j + tiles : j) * N + (ns ? i : i + tiles)] = 1;
        tiles++;
      }
      const s0 = plan.edge(ns ? j : i);
      const run: Run = { ns, c: plan.edge(ns ? i : j) + 8, s0, s1: s0 + tiles * 16, tiles };
      const mid = at(run, (run.s0 + run.s1) / 2, 0, 0);
      const batch = solid.at(mid[0], mid[2]);
      if (tiles >= 5) stayBridge(batch, run);
      else if (tiles >= 3) archBridge(batch, run);
      else stoneBridge(batch, run);
    }
  }

  /* ------------------------------------------------------------------ jumps */

  const frame = lin("#232838");
  plan.city.ramps.forEach((r: Ramp, index: number) => {
    const ax = Math.sin(r.heading);
    const az = Math.cos(r.heading);
    const lx = Math.cos(r.heading);
    const lz = -Math.sin(r.heading);
    const p = (a: number, c: number, y: number): V3 => [r.x + ax * a + lx * c, y, r.z + az * a + lz * c];
    const b = solid.at(r.x, r.z);
    const hw = r.width / 2;
    const L = r.length;
    const H = r.height;
    // the face: chevrons pointing the way to go
    b.quad([p(0, -hw, 0.03), p(0, hw, 0.03), p(L, hw, H), p(L, -hw, H)], chevrons, [0, 16, 16, 16, 16, 0, 0, 0], [1, 1, 1], SURF.paint, 1, [0, 1, 0]);
    for (const side of [-1, 1]) {
      const c = side * hw;
      const out: V3 = [lx * side, 0, lz * side];
      const run = Math.min(15.9, L);
      b.quad([p(0, c, 0), p(L, c, 0), p(L, c, H), p(0, c, 0.03)], hazard, [0, H, run, H, run, 0, 0, H - 0.03], [0.9, 0.9, 0.9], SURF.paint, 1, out);
      // a lip along each edge, and the gate at the top
      b.beam(p(0, c, 0.1), p(L, c, H + 0.1), 0.22, 0.2, steel, frame, SURF.metal);
      const post = side * (hw + 0.4);
      b.beam(p(L - 0.4, post, 0), p(L - 0.4, post, H + 4.9), 0.5, 0.5, steel, frame, SURF.metal);
      const tint = index % 2 ? cyan : pink;
      for (let y = 1; y < H + 4.6; y += 1.1) {
        const q = p(L - 0.75, post, y);
        glow.box(q[0] - 0.14, q[1] - 0.4, q[2] - 0.14, q[0] + 0.14, q[1] + 0.4, q[2] + 0.14, steel, tint, SURF.metal, "", 1);
      }
      // walls that stop whoever comes at the jump from the side; low enough behind that nothing on the jump catches them
      const SLICES = 8;
      for (let k = 0; k < SLICES; k++) {
        const a0 = (L * k) / SLICES;
        const a1 = (L * (k + 1)) / SLICES;
        const top = (H * (a0 - 2.5)) / L;
        if (top < 0.3) continue;
        const q0 = p(a0, c, 0);
        const q1 = p(a1, c, 0);
        physics.addBox(Math.min(q0[0], q1[0]) - 0.15, Math.min(q0[2], q1[2]) - 0.15, Math.max(q0[0], q1[0]) + 0.15, Math.max(q0[2], q1[2]) + 0.15, top, "ramp");
      }
    }
    b.quad([p(L, -hw, 0), p(L, hw, 0), p(L, hw, H), p(L, -hw, H)], hazard, [0, Math.min(15.9, H), 2 * hw, Math.min(15.9, H), 2 * hw, 0, 0, 0], [0.6, 0.6, 0.6], SURF.paint, 1, [ax, 0, az]);
    b.beam(p(L - 0.4, -hw - 0.65, H + 4.7), p(L - 0.4, hw + 0.65, H + 4.7), 0.5, 0.5, steel, frame, SURF.metal);
    const tint = index % 2 ? cyan : pink;
    for (let c = -hw; c <= hw + 0.01; c += r.width / 6) {
      const q = p(L - 0.75, c, H + 4.7);
      glow.box(q[0] - 0.22, q[1] - 0.14, q[2] - 0.22, q[0] + 0.22, q[1] + 0.14, q[2] + 0.22, steel, tint, SURF.metal, "", 1);
    }
    // the back: shut, so that nobody drives in under the face, and low enough that a truck on its way up clears it: its
    // nose is over the lip while its middle is still two thirds of the way up
    const q0 = p(L - 0.5, -hw, 0);
    const q1 = p(L, hw, 0);
    physics.addBox(Math.min(q0[0], q1[0]), Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), Math.max(q0[2], q1[2]), Math.max(0.3, Math.min(H - 0.8, H * 0.62)), "ramp");
  });

  roadEnds(plan, solid, glow, physics, { concrete, hazard, chevrons, steel, frame, red });
}

interface Skins {
  concrete: Cell;
  hazard: Cell;
  chevrons: Cell;
  steel: Cell;
  frame: Rgb;
  red: Rgb;
}
/** Where a street runs straight into the sea and there is no jump to take: a barrier across it, with a board that shows from far off. */
function roadEnds(plan: Plan, solid: Chunks, glow: Batch, physics: PhysicsApi, skin: Skins) {
  const road = (i: number, j: number) => plan.kind(i, j) === "road";
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!road(i, j)) continue;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (plan.kind(i + di, j + dj) !== "water" || !road(i - di, j - dj)) continue;
        const cx = plan.edge(i) + 8;
        const cz = plan.edge(j) + 8;
        if (plan.city.ramps.some((r) => Math.hypot(r.x - cx, r.z - cz) < 24)) continue;
        // out: towards the water; across: along the barrier
        const p = (out: number, across: number, y: number): V3 => [cx + di * out + Math.abs(dj) * across, y, cz + dj * out + Math.abs(di) * across];
        const b = solid.at(cx, cz);
        const back: V3 = [-di, 0, -dj];
        const box = (o0: number, o1: number, a: number, y0: number, y1: number, cell: Cell, color: Rgb, surf = SURF.concrete) => {
          const q0 = p(o0, -a, 0);
          const q1 = p(o1, a, 0);
          b.box(Math.min(q0[0], q1[0]), y0, Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), y1, Math.max(q0[2], q1[2]), cell, color, surf, "");
        };
        box(6.5, 7.1, 5.6, 0, 0.8, skin.concrete, [1, 1, 1]);
        b.quad([p(6.48, -5.6, 0.1), p(6.48, 5.6, 0.1), p(6.48, 5.6, 0.72), p(6.48, -5.6, 0.72)], skin.hazard, [0, 2, 11.2, 2, 11.2, 0, 0, 0], [0.95, 0.95, 0.95], SURF.paint, 1, back);
        for (const a of [-2.6, 2.6]) b.beam(p(6.9, a, 0.7), p(6.9, a, 2.5), 0.16, 0.16, skin.steel, skin.frame, SURF.metal);
        box(6.82, 6.9, 3.2, 1.5, 2.6, skin.concrete, skin.frame, SURF.metal);
        b.quad([p(6.8, -3.1, 1.6), p(6.8, 3.1, 1.6), p(6.8, 3.1, 2.5), p(6.8, -3.1, 2.5)], skin.hazard, [0, 3, 12, 3, 12, 0, 0, 0], [1, 1, 1], SURF.paint, 1, back);
        for (const a of [-5.2, -3, 3, 5.2]) {
          const y = Math.abs(a) > 4 ? 0.95 : 2.78;
          const q = p(6.85, a, y);
          glow.box(q[0] - 0.16, y - 0.16, q[2] - 0.16, q[0] + 0.16, y + 0.16, q[2] + 0.16, skin.steel, skin.red, SURF.metal, "", 1);
        }
        const q0 = p(6.5, -5.6, 0);
        const q1 = p(7.1, 5.6, 0);
        physics.addBox(Math.min(q0[0], q1[0]), Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), Math.max(q0[2], q1[2]), 1.1, "rail");
      }
    }
  }
}

/** The height of the ground on the jumps: the wedge rises along its heading. */
export function rampHeight(ramps: readonly Ramp[]) {
  const list = ramps.map((r) => ({ r, sin: Math.sin(r.heading), cos: Math.cos(r.heading), reach: Math.hypot(r.length, r.width) }));
  return (x: number, z: number) => {
    let h = 0;
    for (const { r, sin, cos, reach } of list) {
      const dx = x - r.x;
      const dz = z - r.z;
      if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
      const along = dx * sin + dz * cos;
      const across = dx * cos - dz * sin;
      if (along >= 0 && along <= r.length && Math.abs(across) <= r.width / 2) h = Math.max(h, (along / r.length) * r.height);
    }
    return h;
  };
}
