/** One texture with every soft shape the effects use: sixteen cells of 128 pixels. */
import * as THREE from "three";
import type { Rng } from "../types";
import { clamp01, seeded } from "../util";

export const CELL = {
  /** four different puffs of smoke: red and green are the slope of its surface, blue fine detail, alpha how thick it is */
  puff: 0,
  /** a cloud of droplets, and one long drop */
  spray: 4,
  drop: 5,
  /** light: alpha is how much, red how white-hot */
  glow: 8,
  flare: 9,
  streak: 10,
  jet: 11,
  spark: 12,
  bolt: 13,
  burst: 14,
};
const SIDE = 128;
const ease = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Smooth noise, 0..1, from a table of random values. */
function noise(rng: Rng) {
  const N = 64;
  const table = new Float32Array(N * N);
  for (let i = 0; i < table.length; i++) table[i] = rng();
  const one = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => table[(((b % N) + N) % N) * N + (((a % N) + N) % N)];
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
  return (x: number, y: number) => one(x, y) * 0.5 + one(x * 2.03 + 7, y * 2.03) * 0.27 + one(x * 4.1, y * 4.1 + 3) * 0.15 + one(x * 8.3 + 1, y * 8.3) * 0.08;
}

export function makeAtlas(): THREE.DataTexture {
  const size = SIDE * 4;
  const px = new Uint8Array(size * size * 4);
  const rng = seeded(90210);
  const n = noise(rng);
  /** Fills a cell: u and v run from -1 to 1, v upwards. */
  const fill = (cell: number, paint: (u: number, v: number, out: number[]) => void) => {
    const ox = (cell % 4) * SIDE;
    const oy = Math.floor(cell / 4) * SIDE;
    const out = [0, 0, 0, 0];
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        paint(((x + 0.5) / SIDE) * 2 - 1, ((y + 0.5) / SIDE) * 2 - 1, out);
        // nothing may touch the edge of its cell, or a hard line shows
        const edge = x < 2 || y < 2 || x > SIDE - 3 || y > SIDE - 3 ? 0 : 1;
        const o = ((oy + y) * size + ox + x) * 4;
        for (let k = 0; k < 4; k++) px[o + k] = Math.round(clamp01(out[k]) * 255 * (k === 3 ? edge : 1));
      }
  };

  for (let i = 0; i < 4; i++) {
    const sx = i * 11.3 + 2;
    const sy = i * 5.7 + 9;
    /** the height of the puff: a ball with cauliflower lumps on it */
    const height = (u: number, v: number) => {
      const lump = 1 - Math.abs(2 * n(sx + u * 2.1, sy + v * 2.1) - 1);
      const fine = 1 - Math.abs(2 * n(sx + 20 + u * 4.6, sy + v * 4.6) - 1);
      const r = Math.hypot(u, v) + (0.5 - n(sx + 40 + u * 1.5, sy + v * 1.5)) * 0.75;
      return Math.sqrt(Math.max(0, 1 - r * r * 1.35)) * (0.55 + 0.3 * lump + 0.15 * fine);
    };
    fill(CELL.puff + i, (u, v, out) => {
      const h = height(u, v);
      const e = 0.03;
      const nx = ((height(u - e, v) - height(u + e, v)) / (2 * e)) * 0.5;
      const ny = ((height(u, v - e) - height(u, v + e)) / (2 * e)) * 0.5;
      const l = Math.hypot(nx, ny, 0.75);
      out[0] = (nx / l) * 0.5 + 0.5;
      out[1] = (ny / l) * 0.5 + 0.5;
      out[2] = clamp01((n(sx + 60 + u * 4, sy + v * 4) - 0.25) * 2);
      out[3] = ease(0.02, 0.72, h) * ease(1, 0.82, Math.hypot(u, v));
    });
  }

  const dots: number[] = [];
  for (let i = 0; i < 190; i++) {
    const a = rng() * 6.283;
    const r = Math.pow(rng(), 0.75) * 0.84;
    dots.push(Math.cos(a) * r, Math.sin(a) * r, 0.016 + rng() * rng() * rng() * 0.07);
  }
  fill(CELL.spray, (u, v, out) => {
    let a = Math.exp(-(u * u + v * v) * 5) * 0.75 * n(u * 5 + 3, v * 5);
    let nx = u * 0.5;
    let ny = v * 0.5;
    for (let i = 0; i < dots.length; i += 3) {
      const dx = u - dots[i];
      const dy = v - dots[i + 1];
      const r = dots[i + 2];
      const d2 = (dx * dx + dy * dy) / (r * r);
      if (d2 > 1) continue;
      const k = 1 - d2;
      if (k > a) {
        a = k;
        nx = dx / r;
        ny = dy / r;
      }
    }
    out[0] = nx * 0.5 + 0.5;
    out[1] = ny * 0.5 + 0.5;
    out[2] = 1;
    out[3] = a;
  });
  fill(CELL.drop, (u, v, out) => {
    // narrow at the tail, round at the head
    const w = 0.14 + 0.5 * ease(-1, 0.7, v) * (v > 0.55 ? Math.sqrt(Math.max(0, 1 - ((v - 0.55) / 0.43) ** 2)) : 1);
    const d = Math.abs(u) / w;
    out[0] = 0.5 + 0.35 * (u / w);
    out[1] = 0.6;
    out[2] = 1;
    out[3] = ease(1, 0.35, d) * ease(-0.98, -0.1, v) * ease(0.97, 0.85, v);
  });

  const light = (cell: number, paint: (u: number, v: number) => [amount: number, hot: number]) =>
    fill(cell, (u, v, out) => {
      const [amount, hot] = paint(u, v);
      out[0] = hot;
      out[1] = out[2] = 0;
      out[3] = amount;
    });
  const round = (u: number, v: number) => ease(1, 0.55, Math.hypot(u, v));
  light(CELL.glow, (u, v) => {
    const r2 = u * u + v * v;
    return [(Math.exp(-r2 * 4.5) * 0.75 + Math.exp(-r2 * 26) * 0.35) * round(u, v), Math.exp(-r2 * 22)];
  });
  light(CELL.flare, (u, v) => {
    const r = Math.hypot(u, v);
    const ray = (a: number, b: number) => Math.exp(-Math.abs(a) * 34) * Math.max(0, 1 - Math.abs(b)) ** 1.6;
    const d1 = (u + v) * 0.7071;
    const d2 = (u - v) * 0.7071;
    const a = ray(u, v) + ray(v, u) + 0.45 * ray(d1 * 1.5, d2 * 1.7) + 0.45 * ray(d2 * 1.5, d1 * 1.7) + Math.exp(-r * r * 22);
    return [a * round(u, v), Math.exp(-r * r * 30) + a * a * 0.4];
  });
  light(CELL.streak, (u, v) => {
    const along = ease(-1, 0.85, v) ** 1.7 * ease(0.99, 0.84, v);
    const w = 0.18 + 0.5 * ease(-1, 0.8, v);
    return [Math.exp(-((u / w) ** 2) * 3.2) * along * ease(1, 0.8, Math.abs(u)), Math.exp(-((u / w) ** 2) * 14) * along * along];
  });
  light(CELL.jet, (u, v) => {
    // v 1 is the nozzle, and it thins out to nothing at -1, with the bright diamonds of a hard-blown flame
    const t = (1 - v) * 0.5;
    const w = (0.34 + 0.34 * ease(0, 0.22, t)) * (1 - ease(0.15, 1, t) * 0.82);
    const diamonds = 0.78 + 0.22 * Math.cos(t * 27);
    const along = ease(0, 0.05, t) * (1 - t) ** 1.25;
    return [Math.exp(-((u / w) ** 2) * 2.6) * along * ease(1, 0.8, Math.abs(u)), Math.exp(-((u / w) ** 2) * 9) * along * along * diamonds];
  });
  light(CELL.spark, (u, v) => {
    const r = Math.hypot(u, v);
    return [(Math.exp(-r * r * 60) + Math.exp(-r * r * 9) * 0.28) * round(u, v), Math.exp(-r * r * 80)];
  });
  light(CELL.bolt, (u, v) => {
    const ends = ease(1, 0.94, Math.abs(v)) * ease(1, 0.8, Math.abs(u));
    return [(Math.exp(-u * u * 7) * 0.5 + Math.exp(-u * u * 60) * 0.6) * ends, Math.exp(-u * u * 70) * ends];
  });
  const rays: number[] = [];
  for (let i = 0; i < 26; i++) rays.push((i + rng() * 0.8) * (6.283 / 26), 0.4 + rng() * 0.6, 14 + rng() * 34);
  light(CELL.burst, (u, v) => {
    const r = Math.hypot(u, v);
    const a = Math.atan2(v, u);
    let sum = 0;
    for (let i = 0; i < rays.length; i += 3) {
      const d = Math.abs(Math.atan2(Math.sin(a - rays[i]), Math.cos(a - rays[i])));
      sum += Math.exp(-d * rays[i + 2]) * Math.max(0, 1 - r / rays[i + 1]) ** 1.3;
    }
    const mid = Math.exp(-r * r * 12);
    return [clamp01(sum * 0.8 + mid) * round(u, v), mid + sum * 0.15 * mid];
  });

  const tex = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  tex.name = "fx.atlas";
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
