/** The recipes: what each effect of FxApi is made of. */
import * as THREE from "three";
import { PALETTE, SEA } from "../config";
import type { FxApi, Game } from "../types";
import { clamp01, lerp } from "../util";
import { CELL } from "./atlas";
import { DISC, NO_FLOOR, type Systems } from "./systems";

const TAU = Math.PI * 2;
type Rgb = [number, number, number];

export function createEffects(g: Game, s: Systems) {
  const { rand, rng } = s;
  /** the share of an effect's pieces that this quality can afford */
  let share = g.quality.particles;
  const many = (n: number) => Math.max(1, Math.round(n * share));
  /** For counts a caller chose: many callers have already scaled them, so this takes off much less. */
  const asked = (n: number) => Math.max(1, Math.round(n * lerp(0.7, 1, share)));

  const cam = g.camera.position;
  const far2 = (x: number, z: number) => (x - cam.x) * (x - cam.x) + (z - cam.z) * (z - cam.z);

  // colours arrive as text, many times a frame, and always the same few
  const colours = new Map<string, Rgb>();
  const parse = new THREE.Color();
  const colour = (c: string): Rgb => {
    let v = colours.get(c);
    if (!v) {
      parse.set(c);
      // light with one channel at nothing looks thin through the glow: a little of every channel keeps it rich
      const top = Math.max(parse.r, parse.g, parse.b, 0.001);
      v = [Math.max(parse.r / top, 0.03), Math.max(parse.g / top, 0.03), Math.max(parse.b / top, 0.03)];
      if (colours.size > 200) colours.clear();
      colours.set(c, v);
    }
    return v;
  };
  const CONFETTI: Rgb[] = [PALETTE.sun, PALETTE.pink, PALETTE.cyan, PALETTE.green, PALETTE.violet, PALETTE.tomato].map(colour);
  const WHITE: Rgb = [1, 1, 1];
  const GOLD: Rgb = [1, 0.5, 0.1];

  /* ------------------------------------------------------------------- jets */

  /**
   * A flame has to travel with whatever it comes out of, but the callers only say where it is. So the last few calls
   * are remembered: the nearest earlier one, in line with the jet, is the same nozzle a moment ago.
   */
  const NOZZLES = 32;
  const noz = new Float64Array(NOZZLES * 6); // x, y, z, time, speed x, speed z
  for (let i = 0; i < NOZZLES; i++) noz[i * 6 + 3] = -99;
  const motion = { x: 0, z: 0, gap: 1 / 60 };
  function track(x: number, y: number, z: number, dx: number, dz: number) {
    const now = s.now();
    let best = -1;
    let least = 1;
    let old = 0;
    for (let i = 0; i < NOZZLES; i++) {
      const k = i * 6;
      const gap = now - noz[k + 3];
      if (noz[k + 3] < noz[old * 6 + 3]) old = i;
      if (gap <= 0 || gap > 0.14) continue;
      // where it should be by now, going by how it moved before
      const ex = x - noz[k] - noz[k + 4] * gap;
      const ez = z - noz[k + 2] - noz[k + 5] * gap;
      const across = Math.abs(ex * dz - ez * dx);
      const along = Math.abs(ex * dx + ez * dz);
      if (along > 1 + 75 * gap) continue;
      const miss = across * 2.2 + along * 0.18 + Math.abs(y - noz[k + 1]) * 0.8;
      if (miss < least) {
        least = miss;
        best = i;
      }
    }
    const k = (best < 0 ? old : best) * 6;
    if (best >= 0) {
      motion.gap = now - noz[k + 3];
      motion.x = (x - noz[k]) / motion.gap;
      motion.z = (z - noz[k + 2]) / motion.gap;
    } else {
      motion.gap = 1 / 60;
      motion.x = motion.z = 0;
    }
    noz[k] = x;
    noz[k + 1] = y;
    noz[k + 2] = z;
    noz[k + 3] = now;
    noz[k + 4] = motion.x;
    noz[k + 5] = motion.z;
  }

  function jet(x: number, y: number, z: number, dx: number, dz: number) {
    track(x, y, z, dx, dz);
    const mx = motion.x;
    const mz = motion.z;
    // one tongue lasts until the next call replaces it
    const last = Math.min(0.06, Math.max(0.02, motion.gap * 1.3));
    const len = rand(2.1, 3.3);
    // plenty of green in the blue, or the tone curve turns it violet; the tail lifts a little so that it shows from behind
    s.ribbon(CELL.jet, x, y, z, dx * len, 0.1 * len, dz * len, mx, mz, last, 0.42, 0.42, 0.04, 1.9, 3.7, 1, false);
    s.ribbon(CELL.jet, x, y, z, dx * len * 0.5, 0.02 * len, dz * len * 0.5, mx, mz, last, 0.19, 0.19, 1.3, 4, 5.2, 1, false);
    s.light(CELL.glow, x + dx * 0.12, y, z + dz * 0.12, mx, 0, mz, last, 0.62, 0.62, 0.05, 1.25, 2.2, 0.55, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
    // its light on the road, when it is near enough to reach it
    const floor = g.world.ground(x, z);
    if (share > 0.5 && y - floor < 1.4 && !g.world.isWater(x, z)) s.disc(DISC.pool, x + dx * 1.1, floor + 0.05, z + dz * 1.1, 1.9, 2.3, last * 2, 0.04, 0.8, 1.5, 0.4, 0);
    if (rng() > 0.35 + 0.65 * share) return;
    // licks of hot gas that fall behind, blue at the nozzle and orange where they burn out
    const v = rand(5, 9);
    const warm = rng() < 0.6;
    const l2 = rand(0.8, 1.5);
    s.ribbon(CELL.jet, x + dx * 0.5, y + rand(-0.04, 0.04), z + dz * 0.5, dx * l2, rand(0, 0.12), dz * l2, mx + dx * v, mz + dz * v, rand(0.09, 0.18), 0.3, 0.12, warm ? 4.2 : 0.1, warm ? 1.15 : 1.7, warm ? 0.14 : 3.4, 0.8, false);
    if (rng() < 0.45) s.light(CELL.streak, x + dx * 0.4, y, z + dz * 0.4, mx * 0.35 + dx * 6 + rand(-1.6, 1.6), rand(0, 2.6), mz * 0.35 + dz * 6 + rand(-1.6, 1.6), rand(0.25, 0.5), 0.028, 0.012, 5.5, 2, 0.5, 1, 7, 0.6, NO_FLOOR, 0.035, 1, 0, 0, false);
  }

  function fire(x: number, y: number, z: number, dx: number, dz: number) {
    const k = Math.hypot(dx, dz);
    for (let i = 0; i < 2; i++) {
      const size = rand(0.24, 0.46);
      s.puff(x + rand(-0.3, 0.3), y + rand(-0.05, 0.1), z + rand(-0.3, 0.3), dx + rand(-0.4, 0.4), rand(1.9, 3.6) * (1 - k * 0.4), dz + rand(-0.4, 0.4), rand(0.34, 0.68), size, size * 0.8, 0.07, 0.065, 0.07, 0.8, -3, 1.2, NO_FLOOR, 0.12, 0.64, 0, false);
    }
    s.light(CELL.glow, x, y + 0.3, z, 0, 0.5, 0, 0.16, 1.3, 1.5, 2, 0.5, 0.07, 0.12, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
    if (rng() < 0.4) s.light(CELL.spark, x, y + 0.2, z, rand(-0.8, 0.8), rand(2, 4), rand(-0.8, 0.8), rand(0.7, 1.3), 0.06, 0.03, 5, 1.7, 0.3, 1, -1.5, 1.4, NO_FLOOR, 0, 0.6, -1, 0, false);
  }

  /* -------------------------------------------------------------- fireworks */

  const ROCKETS = 24;
  /** rockets on their way up: x, y, z, when it bursts, size, style, colour, second colour */
  const rockets = new Float64Array(ROCKETS * 8);
  let inAir = 0;
  let style = 0;

  function star(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, c: Rgb, size: number, tail: number, pull: number, drag: number, twinkle: boolean) {
    s.light(CELL.streak, x, y, z, vx, vy, vz, life, size, size * 0.5, c[0] * 4.4, c[1] * 4.4, c[2] * 4.4, 1, pull, drag, NO_FLOOR, tail, 0, twinkle ? -1 : 0, 0, true);
  }
  function bloom(x: number, y: number, z: number, size: number, kind: number, c1: Rgb, c2: Rgb) {
    s.light(CELL.burst, x, y, z, 0, 0, 0, 0.16, 4 * size, 11 * size, 1.5 + c1[0] * 3, 1.5 + c1[1] * 3, 1.5 + c1[2] * 3, 0.9, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
    s.light(CELL.glow, x, y, z, 0, 0, 0, 1.2, 16 * size, 32 * size, c1[0] * 1.1, c1[1] * 1.1, c1[2] * 1.1, 0.24, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
    if (kind === 2) {
      // a willow: gold, slow and long
      const n = many(95);
      for (let i = 0; i < n; i++) {
        const u = 1 - (2 * (i + 0.5)) / n;
        const a = i * 2.39996;
        const r = Math.sqrt(1 - u * u);
        const v = rand(25, 31) * size;
        star(x, y, z, Math.cos(a) * r * v, u * v + 3, Math.sin(a) * r * v, rand(2.4, 3.4), GOLD, 0.3, 0.7, 6, 1.5, i % 3 === 0);
      }
    } else {
      const n = many(kind === 1 ? 70 : 120);
      const v = (kind === 1 ? 30 : 41) * size;
      for (let i = 0; i < n; i++) {
        const u = 1 - (2 * (i + 0.5)) / n;
        const a = i * 2.39996;
        const r = Math.sqrt(1 - u * u);
        const k = v * rand(0.93, 1.05);
        star(x, y, z, Math.cos(a) * r * k, u * k, Math.sin(a) * r * k, rand(1.6, 2.3), c1, 0.44, 0.36, 6, 1.75, i % 7 === 0);
      }
      // a smaller heart in a second colour, or a tilted ring around it
      const m = many(kind === 1 ? 46 : 34);
      const tx = rand(-0.7, 0.7);
      const tz = rand(-0.7, 0.7);
      for (let i = 0; i < m; i++) {
        const a = (i / m) * TAU;
        const k = kind === 1 ? 52 * size : rand(13, 19) * size;
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        const up = kind === 1 ? cx * tx + cz * tz : rand(-1, 1);
        star(x, y, z, cx * k, up * k, cz * k, rand(1.5, 2), c2, 0.44, 0.26, 6, 1.9, kind !== 1);
      }
    }
    // it ends in a crackle
    const n = many(44);
    for (let i = 0; i < n; i++) {
      const a = rng() * TAU;
      const u = rand(-1, 1);
      const r = Math.sqrt(1 - u * u) * rand(12, 22) * size;
      s.light(CELL.spark, x + Math.cos(a) * r, y + u * 19 * size - 4, z + Math.sin(a) * r, 0, -1.5, 0, rand(0.3, 0.75), 0.55, 0.25, 6, 5, 3.4, 1, 1, 0, NO_FLOOR, 0, 0, -1, rand(0.9, 2.2), false);
    }
    s.disc(DISC.pool, x, groundAt(x, z) + 0.06, z, 32 * size, 42 * size, 0.9, c1[0] * 0.5, c1[1] * 0.5, c1[2] * 0.5, 0.45, 0);
    g.audio?.sfx("firework", { x, z });
  }

  const groundAt = (x: number, z: number) => (g.world.isWater(x, z) ? SEA + 0.05 : g.world.ground(x, z));

  /* ------------------------------------------------------------- slow motion */

  let slowTo = 1;
  let slowLeft = 0;
  let slowBack = 0;
  let slowBackFor = 1;

  /** A shake that waits for the end of the frame: a vehicle that blows up shakes the camera by itself. */
  let shake = 0;
  let flashed = -9;
  const offDestroyed = g.events.on("vehicle:destroyed", () => (shake = 0));

  const api: Omit<FxApi, "update" | "start" | "dispose"> = {
    smoke(x, y, z, opts) {
      const d2 = far2(x, z);
      if (d2 > 170 * 170) return;
      const size = opts?.size ?? 1;
      const rise = opts?.rise ?? 1;
      const dark = opts?.dark ?? false;
      const c = dark ? rand(0.07, 0.13) : rand(0.62, 0.78);
      const floor = g.world.ground(x, z);
      // low smoke is tyre smoke: it rolls outwards thickly. The rest climbs in a thinner column
      const low = !dark && y - floor < 0.5;
      const n = low && size > 0.6 && share > 0.5 && d2 < 4900 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const from = size * (low ? 0.34 : 0.24) * rand(0.8, 1.25);
        s.puff(x + rand(-0.12, 0.12) * size, Math.max(y, floor + from * 0.4), z + rand(-0.12, 0.12) * size, rand(-0.7, 0.7) * size, rise * rand(0.7, 1.3), rand(-0.7, 0.7) * size, (low ? rand(1, 1.9) : rand(1.5, 2.7)) * (0.75 + size * 0.3), from, size * (low ? 1.5 : 1.25) * rand(0.85, 1.25), c, c, c * 1.04, dark ? 0.7 : low ? 0.36 : 0.4, -0.9 * rise, low ? 1.5 : 0.7, floor, 0.06, 0, 0, false);
      }
    },

    sparks(x, y, z, dirX, dirZ, count = 10) {
      const d2 = far2(x, z);
      if (d2 > 150 * 150) return;
      const floor = g.world.ground(x, z) + 0.02;
      const n = asked(count * 1.6);
      const hard = clamp01(count / 24);
      for (let i = 0; i < n; i++) {
        const v = rand(2.5, 9 + hard * 6);
        const wide = rand(-0.75, 0.75);
        s.light(CELL.streak, x, y + rand(-0.15, 0.15), z, (dirX - dirZ * wide) * v + rand(-1.5, 1.5), rand(0.5, 6.5 + hard * 5), (dirZ + dirX * wide) * v + rand(-1.5, 1.5), rand(0.3, 0.95), rand(0.022, 0.042) * (1 + hard * 0.5), 0.012, 6, 2.3, 0.45, 1, 19, 0.5, floor, 0.045, 1, rand(0.3, 0.5), 0, false);
      }
      // the strike itself
      if (count >= 6) {
        const r = 0.28 + hard * 0.5;
        s.light(CELL.burst, x + dirX * 0.1, y, z + dirZ * 0.1, 0, 0, 0, 0.09, r, r * 1.5, 4, 2.3, 0.8, 0.9, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
        s.light(CELL.glow, x + dirX * 0.1, y, z + dirZ * 0.1, 0, 0, 0, 0.16, r * 1.6, r * 2, 1.8, 0.7, 0.15, 0.4, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
        s.disc(DISC.pool, x + dirX * 0.3, floor + 0.03, z + dirZ * 0.3, r * 2.4, r * 3, 0.16, 2.2, 1, 0.3, 0.5, 0);
      }
      // a real crash also breaks things: glass and trim fly, and dust is knocked out. It climbs, to be seen over the car
      if (count >= 11) {
        for (let i = 0, m = many(4 + hard * 12); i < m; i++) {
          const wide = rand(-1, 1);
          const v = rand(1.5, 5.5);
          const k = rand(0.04, 0.1);
          const c = i % 4;
          s.chip(x, y + rand(0, 0.4), z, (dirX - dirZ * wide) * v, rand(3, 7.5 + hard * 2), (dirZ + dirX * wide) * v, rand(1.3, 2.2), k, k * 0.25, k * rand(0.7, 1.8), c === 0 ? 0.9 : c === 3 ? 0.06 : 0.62, c === 0 ? 0.45 : c === 3 ? 0.06 : 0.8, c === 0 ? 0.08 : c === 3 ? 0.07 : 0.88, c === 3 ? 0 : -0.25, 18, 0.4, floor, rand(0.3, 0.45), rand(-18, 18), 0, false);
        }
        for (let i = 0, m = many(4 + hard * 5); i < m; i++) {
          const wide = rand(-1.3, 1.3);
          const v = rand(0.6, 5);
          const size = rand(0.35, 0.8) * (0.7 + hard * 0.5);
          s.puff(x, y + rand(-0.2, 0.4), z, (dirX - dirZ * wide) * v, rand(0.6, 2.4), (dirZ + dirX * wide) * v, rand(0.7, 1.4), size * 0.4, size * 1.5, 0.6, 0.57, 0.55, 0.3, -0.4, 1.8, floor, 0.04, 0, 0, false);
        }
      }
    },

    dust(x, z, count = 6) {
      if (far2(x, z) > 150 * 150) return;
      const floor = groundAt(x, z);
      const kind = g.world.tile(x, z);
      const soft = kind === "sand" || kind === "park";
      const r = kind === "sand" ? 0.76 : kind === "park" ? 0.44 : 0.66;
      const gr = kind === "sand" ? 0.68 : kind === "park" ? 0.37 : 0.63;
      const b = kind === "sand" ? 0.5 : kind === "park" ? 0.25 : 0.61;
      const n = asked(count);
      const big = Math.min(1.6, 0.55 + count * 0.055);
      const turn = rng() * TAU;
      for (let i = 0; i < n; i++) {
        // a landing throws it out in a ring, a footstep just lifts a little
        const a = turn + (i / n) * TAU + rand(-0.3, 0.3);
        const v = count > 3 ? rand(1.6, 3.4) * big : rand(0.2, 0.9);
        const size = big * rand(0.3, 0.5);
        s.puff(x + Math.cos(a) * 0.25 * big, floor + size * 0.35, z + Math.sin(a) * 0.25 * big, Math.cos(a) * v, rand(0.25, 0.9), Math.sin(a) * v, rand(0.5, 1.15), size * 0.5, size * 1.9, r, gr, b, soft ? 0.55 : 0.32, -0.3, 2.6, floor, 0.05, 0, 0, false);
      }
      if (soft) {
        // grains, or blades and crumbs of earth
        for (let i = 0; i < n * 2; i++) {
          const a = rng() * TAU;
          const v = rand(0.6, 2.4) * big;
          const k = rand(0.02, 0.05);
          s.chip(x, floor + 0.05, z, Math.cos(a) * v, rand(1.2, 3.6) * big, Math.sin(a) * v, rand(0.5, 0.9), k, k, k, r * 0.8, gr * 0.8, b * 0.7, 0, 14, 0.4, floor, 0.15, rand(-9, 9), 0, false);
        }
      }
    },

    splash(x, z, size = 1) {
      if (far2(x, z) > 260 * 260) return;
      const wet = g.world.isWater(x, z);
      const y = wet ? SEA : g.world.ground(x, z);
      const big = Math.sqrt(size);
      const r = 0.66;
      const gr = 0.86;
      const b = 1;
      // rings that spread on the surface
      s.disc(DISC.foam, x, y + 0.07, z, 0.5 * size, (2.6 + 2.2 * size) * (size < 0.6 ? 0.6 : 1), 1.3 + size * 0.5, r, gr, b, 0.75, 0);
      if (size < 0.6) {
        // bubbles coming up from something going down
        for (let i = 0, n = many(7); i < n; i++) {
          const a = rng() * TAU;
          const q = rand(0.2, 1.3);
          s.puff(x + Math.cos(a) * q, y + 0.1, z + Math.sin(a) * q, rand(-0.3, 0.3), rand(0.8, 2.2), rand(-0.3, 0.3), rand(0.35, 0.7), 0.16, 0.5, r, gr, b, 0.75, 7, 0.6, y, 0.05, 0, rand(0, 0.35), false, CELL.spray);
        }
        return;
      }
      s.disc(DISC.foam, x, y + 0.06, z, 0.2, 2.6 + 3.4 * size, 2.2 + size * 0.5, r, gr, b, 0.55, 0.22);
      // the crown: sheets of drops thrown outwards
      for (let i = 0, n = many(60 + 26 * size); i < n; i++) {
        const a = (i / n) * TAU + rand(-0.1, 0.1);
        const out = rand(2.2, 4.6) * big;
        const up = rand(4, 9.5) * big;
        s.drop(x + Math.cos(a) * 0.5 * size, y, z + Math.sin(a) * 0.5 * size, Math.cos(a) * out, up, Math.sin(a) * out, rand(0.7, 1.15) * big, rand(0.02, 0.062) * big, r, gr, b, 0.9, 17, y - 0.1, 0.09, rand(0, 0.06), true);
      }
      for (let i = 0, n = many(15 + 6 * size); i < n; i++) {
        const a = (i / n) * TAU + rand(-0.2, 0.2);
        const out = rand(1.4, 3.2) * big;
        s.puff(x + Math.cos(a) * 0.5 * size, y + 0.1, z + Math.sin(a) * 0.5 * size, Math.cos(a) * out, rand(2.6, 6) * big, Math.sin(a) * out, rand(0.65, 1.1) * big, 0.35 * size, rand(0.9, 1.35) * size, r, gr, b, i % 4 ? 0.8 : 0.34, 11, 0.9, y, 0.03, 0, rand(0, 0.05), true, i % 4 ? CELL.spray : -1);
      }
      // then the column, a moment later, straight up
      for (let i = 0, n = many(15 + 6 * size); i < n; i++) {
        const t = i / n;
        // mostly droplets: soft puffs alone would stack up into a worm
        const soft = i % 4 === 0 && t < 0.55;
        const lean = lerp(0.5, 1.5, t);
        s.puff(x + rand(-0.3, 0.3) * size, y, z + rand(-0.3, 0.3) * size, rand(-lean, lean), lerp(3, 13, t) * big, rand(-lean, lean), rand(0.8, 1.15) * big, 0.3 * size, lerp(1.25, 0.8, t) * size, r, gr, b, soft ? 0.26 : 0.85, 13, 0.5, y, 0.03, 0, rand(0.06, 0.14), true, soft ? -1 : CELL.spray);
      }
      for (let i = 0, n = many(20 + 10 * size); i < n; i++) s.drop(x + rand(-0.3, 0.3) * size, y, z + rand(-0.3, 0.3) * size, rand(-1.9, 1.9), rand(6, 14) * big, rand(-1.9, 1.9), rand(0.9, 1.3) * big, rand(0.025, 0.065) * big, r, gr, b, 0.9, 17, y - 0.1, 0.09, 0.08, true);
      // mist that hangs
      for (let i = 0, n = many(5); i < n; i++) s.puff(x + rand(-1, 1) * size, y + 0.5, z + rand(-1, 1) * size, rand(-0.6, 0.6), rand(0.4, 1.1), rand(-0.6, 0.6), rand(1.5, 2.4), 0.8 * size, 2 * size, 0.8, 0.9, 0.97, 0.2, -0.2, 1, y, 0.2, 0, 0.3, false);
    },

    skid(ax, az, bx, bz, width = 0.22) {
      if (far2(bx, bz) > 190 * 190) return;
      // rubber hardly marks a wet road
      s.skid(ax, az, bx, bz, width * 1.15, 0.88 * (1 - 0.65 * clamp01(g.env.wet)));
    },

    explosion(x, y, z, size = 1) {
      const d2 = far2(x, z);
      if (d2 > 420 * 420) return;
      const floor = groundAt(x, z);
      const near = clamp01(1 - Math.sqrt(d2) / (55 + size * 25));
      if (near > 0) {
        // a chain of blasts must not become a strobe: at most three flashes a second reach the whole screen
        if (s.now() - flashed > 0.36) {
          flashed = s.now();
          g.post?.flash("#ffd9a0", Math.min(0.5, 0.16 + size * 0.13) * near, 0.2);
        }
        shake = Math.max(shake, Math.min(0.9, 0.3 + size * 0.22) * near);
      }
      s.blast(x, y + 0.6 * size, z, 3.4 * size, 7, 0.55);

      // the smoke is laid down first, so that the fire burns in front of it
      for (let i = 0, n = many(16); i < n; i++) {
        const a = rng() * TAU;
        const q = rng() * 0.8 * size;
        const c = rand(0.05, 0.12);
        s.puff(x + Math.cos(a) * q, y + rand(0, 0.8) * size, z + Math.sin(a) * q, Math.cos(a) * rand(0.3, 1.9) * size, rand(1.6, 5.4) * Math.sqrt(size), Math.sin(a) * rand(0.3, 1.9) * size, rand(1.9, 3.6), 0.55 * size, rand(1.35, 2.2) * size, c, c, c * 1.1, 0.85, -1, 1.2, floor, 0.08, 0.26, rand(0.05, 0.3), true);
      }
      // dust driven out along the ground
      for (let i = 0, n = many(18); i < n; i++) {
        const a = (i / n) * TAU + rand(-0.15, 0.15);
        const v = rand(8, 12) * size;
        s.puff(x + Math.cos(a) * 0.6 * size, floor + 0.3, z + Math.sin(a) * 0.6 * size, Math.cos(a) * v, rand(0.2, 0.8), Math.sin(a) * v, rand(0.8, 1.5), 0.4 * size, rand(1, 1.5) * size, 0.42, 0.38, 0.36, 0.42, -0.2, 3, floor, 0.04, 0, 0.02, true);
      }
      // the fireball: a ball of it, then tongues that climb
      for (let i = 0, n = many(24); i < n; i++) {
        const u = rand(-0.35, 1);
        const a = i * 2.39996;
        const r = Math.sqrt(1 - Math.min(1, u * u));
        const v = rand(2.6, 6.8) * size;
        s.puff(x + Math.cos(a) * r * 0.3 * size, y + u * 0.3 * size, z + Math.sin(a) * r * 0.3 * size, Math.cos(a) * r * v, u * v + 1.4, Math.sin(a) * r * v, rand(0.45, 1.05), 0.5 * size, rand(1, 1.55) * size, 0.045, 0.04, 0.045, 0.92, -3.5, 3, floor, 0.02, rand(0.85, 1.05), rand(0, 0.05), true);
      }
      // the flash
      s.light(CELL.burst, x, y + 0.2, z, 0, 0, 0, 0.13, 2 * size, 4.6 * size, 6, 3.6, 1.5, 1, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
      s.light(CELL.glow, x, y + 0.2, z, 0, 0, 0, 0.5, 3.2 * size, 4.6 * size, 2.6, 0.8, 0.14, 0.5, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
      // burning bits: fast streaks, then embers that float up and wander
      for (let i = 0, n = many(44); i < n; i++) {
        const a = rng() * TAU;
        const v = rand(5, 17) * Math.sqrt(size);
        s.light(CELL.streak, x, y, z, Math.cos(a) * v, rand(1, 15) * Math.sqrt(size), Math.sin(a) * v, rand(0.45, 1.3), rand(0.04, 0.085), 0.02, 6.5, 2.4, 0.4, 1, 17, 0.9, floor + 0.03, 0.06, 1, rand(0.3, 0.45), 0, true);
      }
      for (let i = 0, n = many(26); i < n; i++) s.light(CELL.spark, x + rand(-1, 1) * size, y + rand(0, 1.4) * size, z + rand(-1, 1) * size, rand(-2, 2), rand(1.5, 5), rand(-2, 2), rand(1, 2.5), 0.085, 0.03, 5.5, 1.7, 0.3, 1, -1.1, 1.3, NO_FLOOR, 0, 0.5, -1, rand(0, 0.3), false);
      // pieces, some of them trailing smoke along their way
      for (let i = 0, n = many(18); i < n; i++) {
        const a = rng() * TAU;
        const v = rand(3, 9.5) * Math.sqrt(size);
        const vx = Math.cos(a) * v;
        const vz = Math.sin(a) * v;
        const vy = rand(5, 12.5) * Math.sqrt(size);
        const k = rand(0.07, 0.2) * Math.sqrt(size);
        const c = rand(0.03, 0.1);
        s.chip(x, y, z, vx, vy, vz, rand(1.8, 3), k, k * rand(0.25, 0.7), k * rand(0.6, 1.7), c, c, c * 1.1, 0.8, 18, 0.35, floor, rand(0.25, 0.4), rand(-16, 16), 0, true);
        if (i % 3 !== 0) continue;
        const drag = 0.35;
        for (let j = 1; j <= 14; j++) {
          const t = j * 0.045;
          const e = (1 - Math.exp(-drag * t)) / drag;
          const py = y + vy * t - 9 * t * t;
          if (py < floor) break;
          s.puff(x + vx * e, py, z + vz * e, vx * 0.08, 0.3, vz * 0.08, rand(0.5, 1.1), (0.2 - j * 0.006) * size, rand(0.35, 0.55) * size, 0.1, 0.095, 0.1, 0.5 - j * 0.02, -0.6, 1, floor, 0.02, j < 9 ? 0.85 - j * 0.07 : 0, t, false);
        }
      }
      if (y - floor < 4 * size) {
        s.disc(DISC.ring, x, floor + 0.09, z, 0.6 * size, 7.5 * size, 0.42, 3.4, 1.5, 0.5, 0.8, 0);
        s.disc(DISC.pool, x, floor + 0.07, z, 6 * size, 8 * size, 0.7, 2.4, 0.8, 0.16, 0.8, 0);
        if (!g.world.isWater(x, z)) s.disc(DISC.scorch, x, floor + 0.035, z, 1.8 * size, 2 * size, 22, 0.03, 0.028, 0.03, 0.7, 0.02);
      }
    },

    fireworks(x, z, count = 3) {
      const floor = groundAt(x, z);
      for (let i = 0; i < count; i++) {
        if (inAir >= ROCKETS) return;
        const size = rand(0.8, 1.15);
        const t = rand(1, 1.35);
        const wait = i === 0 ? 0 : i * rand(0.22, 0.42);
        const px = x + (i === 0 ? 0 : rand(-17, 17));
        const pz = z + (i === 0 ? 0 : rand(-17, 17));
        const up = rand(36, 56);
        const pull = 16;
        const vx = rand(-2.5, 2.5);
        const vz = rand(-2.5, 2.5);
        const vy = up / t + 0.5 * pull * t;
        const two = Math.floor(rng() * CONFETTI.length);
        // the rocket, and the sparks it will drop on its way: both are known from the start
        s.light(CELL.streak, px, floor + 0.4, pz, vx, vy, vz, t * 1.02, 0.28, 0.22, 6, 3.6, 1.4, 1, pull, 0, NO_FLOOR, 0.16, 0, 0, wait, true);
        for (let j = 0, n = many(30); j < n; j++) {
          const at = (j / n) * t;
          s.light(CELL.spark, px + vx * at, floor + 0.4 + vy * at - 0.5 * pull * at * at, pz + vz * at, rand(-1, 1), rand(-2.5, 0), rand(-1, 1), rand(0.45, 1), 0.32, 0.1, 5, 2.4, 0.7, 1, 3, 0.8, NO_FLOOR, 0, 0.4, -1, wait + at, false);
        }
        s.puff(px, floor + 0.3, pz, 0, 0.8, 0, 1.3, 0.4, 1.5, 0.7, 0.7, 0.74, 0.4, -0.3, 1.5, floor, 0.05, 0, wait, false);
        const o = inAir++ * 8;
        rockets[o] = px + vx * t;
        rockets[o + 1] = floor + 0.4 + up;
        rockets[o + 2] = pz + vz * t;
        rockets[o + 3] = s.now() + wait + t;
        rockets[o + 4] = size;
        rockets[o + 5] = style++ % 3;
        rockets[o + 6] = two;
        rockets[o + 7] = (two + 1 + Math.floor(rng() * 4)) % CONFETTI.length;
      }
    },

    burst(x, y, z, color, count = 20) {
      if (far2(x, z) > 160 * 160) return;
      const c = colour(color);
      const floor = groundAt(x, z);
      const n = asked(count * 2);
      const big = Math.min(1.5, 0.6 + count * 0.022);
      for (let i = 0; i < n; i++) {
        const k = i % 5;
        const p = k < 3 ? c : k === 3 ? WHITE : CONFETTI[i % CONFETTI.length];
        const a = i * 2.39996 + rand(-0.2, 0.2);
        const v = rand(1.2, 5.4) * big;
        const w = rand(0.075, 0.14);
        s.chip(x, y, z, Math.cos(a) * v, rand(1.8, 7.2) * big, Math.sin(a) * v, rand(1, 2.1), w, w * rand(0.55, 1), 0.006, p[0] * 0.85, p[1] * 0.85, p[2] * 0.85, -0.55, 6, 2.5, floor + 0.02, 0, rand(5, 13) * (i & 1 ? 1 : -1), 0, false);
      }
      for (let i = 0, m = asked(count * 0.7); i < m; i++) {
        const a = rng() * TAU;
        const v = rand(2, 6) * big;
        s.light(CELL.spark, x, y, z, Math.cos(a) * v, rand(-0.5, 5.5) * big, Math.sin(a) * v, rand(0.35, 0.85), rand(0.1, 0.2), 0.05, c[0] * 4, c[1] * 4, c[2] * 4, 1, 4, 3, NO_FLOOR, 0, 0, i & 1 ? -1 : 0, 0, false);
      }
      s.light(CELL.flare, x, y, z, 0, 0, 0, 0.2, 0.7 * big, 1.35 * big, c[0] * 3, c[1] * 3, c[2] * 3, 0.9, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
      s.light(CELL.glow, x, y, z, 0, 0, 0, 0.32, 0.9 * big, 1.5 * big, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.35, 0, 0, NO_FLOOR, 0, 0, 0, 0, false);
      if (count >= 12 && y - floor < 2.5) s.disc(DISC.ring, x, floor + 0.06, z, 0.3, 2.9 * big, 0.45, c[0] * 2.6, c[1] * 2.6, c[2] * 2.6, 0.85, 0);
    },

    beam(ax, ay, az, bx, by, bz, color) {
      if (far2(ax, az) > 260 * 260 && far2(bx, bz) > 260 * 260) return;
      const c = colour(color);
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dy, dz) || 1;
      s.ribbon(CELL.bolt, ax, ay, az, dx, dy, dz, 0, 0, 0.15, 0.24, 0.08, c[0] * 3, c[1] * 3, c[2] * 3, 1, true);
      s.ribbon(CELL.bolt, ax, ay, az, dx, dy, dz, 0, 0, 0.1, 0.05, 0.015, 2.5 + c[0] * 2, 2.5 + c[1] * 2, 2.5 + c[2] * 2, 1, true);
      // motes shaken loose along the way
      for (let i = 0, n = many(Math.min(14, 3 + len * 0.5)); i < n; i++) {
        const t = rng();
        s.light(CELL.spark, ax + dx * t, ay + dy * t, az + dz * t, rand(-0.9, 0.9), rand(-0.6, 1), rand(-0.9, 0.9), rand(0.16, 0.42), 0.085, 0.02, c[0] * 4.4, c[1] * 4.4, c[2] * 4.4, 1, 0, 1, NO_FLOOR, 0, 0, 0, 0, false);
      }
      s.light(CELL.flare, ax, ay, az, 0, 0, 0, 0.09, 0.42, 0.62, c[0] * 3.4, c[1] * 3.4, c[2] * 3.4, 1, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
      s.light(CELL.burst, bx, by, bz, 0, 0, 0, 0.13, 0.5, 0.95, c[0] * 3.2, c[1] * 3.2, c[2] * 3.2, 1, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
      s.light(CELL.glow, bx, by, bz, 0, 0, 0, 0.24, 0.7, 1, c[0] * 1.8, c[1] * 1.8, c[2] * 1.8, 0.4, 0, 0, NO_FLOOR, 0, 0, 0, 0, true);
      const ux = dx / len;
      const uz = dz / len;
      for (let i = 0, n = many(7); i < n; i++) s.light(CELL.streak, bx, by, bz, -ux * rand(1, 5) + rand(-3, 3), rand(0, 5), -uz * rand(1, 5) + rand(-3, 3), rand(0.2, 0.45), 0.035, 0.012, c[0] * 4.6, c[1] * 4.6, c[2] * 4.6, 1, 15, 0.6, NO_FLOOR, 0.04, 0, 0, 0, false);
    },

    flame(x, y, z, dirX, dirZ) {
      if (far2(x, z) > 130 * 130) return;
      // a strong direction is a nozzle; a weak one is something burning where it stands
      if (dirX * dirX + dirZ * dirZ > 0.3) jet(x, y, z, dirX, dirZ);
      else fire(x, y, z, dirX, dirZ);
    },

    slowmo(scale, seconds) {
      if (scale >= 1) {
        slowLeft = slowBack = 0;
        g.timeScale = 1;
        return;
      }
      slowTo = Math.max(0.02, scale);
      slowLeft = Math.max(0, seconds);
      // a blink of a stop snaps back, a long glide eases out of it
      slowBack = slowBackFor = Math.min(0.4, 0.05 + seconds * 0.35);
      g.timeScale = slowTo;
    },
  };

  return {
    api,
    setShare(k: number) {
      share = k;
    },
    /** Before the particles move on: what was due this frame. */
    update() {
      const now = s.now();
      for (let i = inAir - 1; i >= 0; i--) {
        const o = i * 8;
        if (rockets[o + 3] > now) continue;
        bloom(rockets[o], rockets[o + 1], rockets[o + 2], rockets[o + 4], rockets[o + 5], CONFETTI[rockets[o + 6]], CONFETTI[rockets[o + 7]]);
        inAir--;
        if (i !== inAir) rockets.copyWithin(o, inAir * 8, inAir * 8 + 8);
      }
      if (shake > 0) {
        g.cam?.shake(shake);
        shake = 0;
      }
      // slow motion runs on real time: it lasts as long as it was asked to, however slow it is
      if (slowLeft > 0) {
        slowLeft -= g.realDt;
        g.timeScale = slowTo;
      } else if (slowBack > 0) {
        slowBack -= g.realDt;
        const t = clamp01(1 - slowBack / slowBackFor);
        g.timeScale = slowBack > 0 ? lerp(slowTo, 1, t * t * (3 - 2 * t)) : 1;
      }
    },
    dispose() {
      offDestroyed();
      if (slowLeft > 0 || slowBack > 0) g.timeScale = 1;
    },
  };
}
