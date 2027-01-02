/**
 * The edge of the land, so that the island has thickness: quay walls that drop into the water, and beaches and
 * rocks that slope into it. The same sums give the water a small map of where its shores are, for foam and shallows.
 */
import { HALF, N } from "../city";
import { SEA, TILE } from "../config";
import type { Atlas } from "./atlas";
import { SURF, type Chunks, type Rgb, type V3 } from "./batch";
import * as paint from "./paint";
import { DIRS, hash, lin, noise, smoothstep, type Plan } from "./plan";

/** The fine grid the shore is worked out on: 2 m squares. */
const F = 2;
const PER = TILE / F;
const NF = N * PER;
const W = NF + 1;
/** Below this the sea bed is never seen: the water above it is not clear. */
const DEEP = -6;
const WALL = -4.6;

export interface Shore {
  /** One pixel for every corner of the fine grid. Red: 0 at a beach .. 1 far out. Green: 0 at a wall .. 1 at 8 m. Blue: sheltered water. */
  readonly map: Uint8Array;
  readonly mapSize: number;
}

const NONE = 0;
const SAND = 1;
const ROCK = 2;
const BANK = 3;

export function buildShore(plan: Plan, atlas: Atlas, ground: Chunks): Shore {
  const land = new Uint8Array(N * N);
  const style = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!plan.land(i, j)) continue;
      land[j * N + i] = 1;
      if (!plan.soft(i, j)) continue;
      const kind = plan.kind(i, j);
      // the pond on the green has grassy banks; the sea gets rocks wherever there is no beach
      const pond = i >= 12 && i <= 21 && j >= 24 && j <= 32;
      style[j * N + i] = kind === "sand" ? SAND : pond ? BANK : ROCK;
    }
  }
  const landAt = (i: number, j: number) => (i < 0 || j < 0 || i >= N || j >= N ? 0 : land[j * N + i]);

  /* ---- how much land there is round each corner of the fine grid, blurred: its half-way line is a rounded coast */
  const blur = (src: Float32Array, size: number, r: number) => {
    const tmp = new Float32Array(src.length);
    const pass = (from: Float32Array, to: Float32Array, stride: number, other: number) => {
      for (let a = 0; a < size; a++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += from[a * other + Math.min(size - 1, Math.max(0, k)) * stride];
        for (let b = 0; b < size; b++) {
          to[a * other + b * stride] = sum / (r * 2 + 1);
          sum += from[a * other + Math.min(size - 1, b + r + 1) * stride] - from[a * other + Math.max(0, b - r) * stride];
        }
      }
    };
    pass(src, tmp, 1, size);
    pass(tmp, src, size, 1);
  };
  const soft = new Float32Array(W * W);
  for (let gz = 0; gz < W; gz++) {
    for (let gx = 0; gx < W; gx++) {
      // a corner of the fine grid touches up to four tiles
      const i1 = Math.floor(gx / PER);
      const j1 = Math.floor(gz / PER);
      const i0 = gx % PER === 0 ? i1 - 1 : i1;
      const j0 = gz % PER === 0 ? j1 - 1 : j1;
      soft[gz * W + gx] = (landAt(i0, j0) + landAt(i1, j0) + landAt(i0, j1) + landAt(i1, j1)) / 4;
    }
  }
  blur(soft, W, 5);
  blur(soft, W, 5);
  // shelter: the same over a much wider reach, on the coarse grid
  const shelter = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) shelter[k] = land[k];
  blur(shelter, N, 3);
  blur(shelter, N, 3);
  const shelterAt = (x: number, z: number) => {
    const fx = Math.min(N - 1.001, Math.max(0, (x + HALF) / TILE - 0.5));
    const fz = Math.min(N - 1.001, Math.max(0, (z + HALF) / TILE - 0.5));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = shelter[j * N + i] + (shelter[j * N + i + 1] - shelter[j * N + i]) * tx;
    const b = shelter[(j + 1) * N + i] + (shelter[(j + 1) * N + i + 1] - shelter[(j + 1) * N + i]) * tx;
    return a + (b - a) * tz;
  };

  /* ---- the height of the sea bed at every corner near a soft shore, and the water's map */
  const height = new Float32Array(W * W).fill(DEEP);
  const kindAt = new Uint8Array(W * W);
  const depthT = new Float32Array(W * W).fill(1);
  const map = new Uint8Array(W * W * 4);
  for (let gz = 0; gz < W; gz++) {
    for (let gx = 0; gx < W; gx++) {
      const at = gz * W + gx;
      const x = gx * F - HALF;
      const z = gz * F - HALF;
      const b = soft[at];
      let red = 1;
      let green = 1;
      if (b > 0.002) {
        // the nearest soft land and the nearest walled land, among the tiles around
        const ti = Math.floor(gx / PER);
        const tj = Math.floor(gz / PER);
        let dSoft = 99;
        let dHard = 99;
        let near = NONE;
        for (let j = tj - 2; j <= tj + 2; j++) {
          for (let i = ti - 2; i <= ti + 2; i++) {
            if (!landAt(i, j)) continue;
            const x0 = i * TILE - HALF;
            const z0 = j * TILE - HALF;
            const dx = Math.max(x0 - x, 0, x - x0 - TILE);
            const dz = Math.max(z0 - z, 0, z - z0 - TILE);
            const d = Math.hypot(dx, dz);
            const s = style[j * N + i];
            if (s !== NONE) {
              if (d < dSoft) {
                dSoft = d;
                near = s;
              }
            } else if (d < dHard) dHard = d;
          }
        }
        const t = Math.min(1, Math.max(-0.3, (0.5 - b) * 2));
        if (near !== NONE && dSoft < 30) {
          const out = Math.max(0, t);
          let h: number;
          if (near === SAND) h = -0.3 - 4.4 * out;
          else if (near === BANK) h = -0.25 - 3.4 * out;
          else {
            // rocks: a broad apron of lumps, some standing out of the water, some under it
            const lumps = Math.abs(noise(x / 3.3, z / 3.3, 21) * 2 - 1) * 0.8 + noise(x / 8, z / 8, 22) * 0.7 - 0.45;
            const bell = smoothstep(-0.1, 0.1, t) * (1 - smoothstep(0.45, 0.95, t));
            h = -0.35 - 2.3 * out - 2.2 * out * out + lumps * 1.5 * bell;
          }
          h *= smoothstep(0, near === ROCK ? 1.1 : 1.4, dSoft);
          // next to a wall the bed falls away: the wall goes straight down
          const walled = Math.min(1, Math.max(0, (dSoft - dHard + 1) / 5));
          height[at] = h + (DEEP - h) * walled;
          kindAt[at] = near;
          depthT[at] = out + (1 - out) * walled;
          red = depthT[at];
        }
        green = Math.min(1, dHard / 8);
        if (dSoft <= 0) {
          // on the edge of the land itself: the bed starts level with the ground
          height[at] = 0;
          if (dHard > 0) red = 0;
        }
        if (dHard <= 0) {
          green = 0;
          if (dSoft > 0) height[at] = DEEP;
        }
      }
      map[at * 4] = Math.round(red * 255);
      map[at * 4 + 1] = Math.round(green * 255);
      map[at * 4 + 2] = Math.round(smoothstep(0.5, 0.72, shelterAt(x, z)) * 255);
      map[at * 4 + 3] = 255;
    }
  }

  /* ---- the sea bed: two triangles for every fine square that can be seen through the water */
  const sandCell = atlas.add("sandA", paint.sand(true));
  const rockCell = atlas.add("rock", paint.rock);
  const grassCell = atlas.add("grassB", paint.grass(false));
  const dry: Rgb = [1, 1, 1];
  const wetSand = lin("#b9a98a");
  const mud = lin("#8a7a5a");
  const weed = lin("#5d6b5a");
  const colorOf = (s: number, h: number, x: number, z: number): Rgb => {
    // darker where the water reaches, darker still below it
    const wet = smoothstep(SEA + 0.75, SEA + 0.1, h);
    const k = 0.9 + 0.2 * noise(x / 9, z / 9, 23);
    const to = s === SAND ? wetSand : s === BANK ? mud : weed;
    // rocks come warm and cool
    const warm = s === ROCK ? (noise(x / 14, z / 14, 24) - 0.5) * 0.3 : 0;
    return [(dry[0] + (to[0] - dry[0]) * wet) * k * (1 + warm), (dry[1] + (to[1] - dry[1]) * wet) * k, (dry[2] + (to[2] - dry[2]) * wet) * k * (1 - warm)];
  };
  const hAt = (gx: number, gz: number) => height[Math.min(W - 1, Math.max(0, gz)) * W + Math.min(W - 1, Math.max(0, gx))];
  for (let tj = 0; tj < N; tj++) {
    for (let ti = 0; ti < N; ti++) {
      if (landAt(ti, tj)) continue;
      const bridge = plan.kind(ti, tj) === "bridge";
      const batch = ground.at(ti * TILE - HALF + 8, tj * TILE - HALF + 8);
      for (let cz = 0; cz < PER; cz++) {
        for (let cx = 0; cx < PER; cx++) {
          const gx = ti * PER + cx;
          const gz = tj * PER + cz;
          const corners = [
            [gx, gz],
            [gx, gz + 1],
            [gx + 1, gz + 1],
            [gx + 1, gz],
          ];
          let top = DEEP;
          let s = NONE;
          for (const [a, b] of corners) {
            top = Math.max(top, height[b * W + a]);
            s = s || kindAt[b * W + a];
          }
          if (top < -3.4 || s === NONE) continue;
          const cell = s === SAND ? sandCell : s === BANK ? grassCell : rockCell;
          const surf = s === ROCK ? SURF.rock : SURF.sand;
          const pts: V3[] = [];
          const cols: Rgb[] = [];
          const uvs: number[] = [];
          const nors: V3[] = [];
          for (const [a, b] of corners) {
            // nothing may poke through the deck of a bridge
            const h = bridge ? Math.min(height[b * W + a], -1) : height[b * W + a];
            let x = a * F - HALF;
            let z = b * F - HALF;
            if (s === ROCK && height[b * W + a] !== 0) {
              // rocks do not lie in rows: every corner but those on the edge of the land is nudged aside
              x += (hash(a, b, 31) - 0.5) * 1.5;
              z += (hash(a, b, 32) - 0.5) * 1.5;
            }
            pts.push([x, h, z]);
            cols.push(colorOf(s, h, x, z));
            uvs.push((a - ti * PER) * F, (b - tj * PER) * F);
            const nx = hAt(a - 1, b) - hAt(a + 1, b);
            const nz = hAt(a, b - 1) - hAt(a, b + 1);
            const len = Math.hypot(nx, F * 2, nz);
            nors.push([nx / len, (F * 2) / len, nz / len]);
          }
          if (s === ROCK) {
            // rocks keep their facets: two flat triangles, cut the way that follows the slope best
            const flip = Math.abs(pts[0][1] - pts[2][1]) > Math.abs(pts[1][1] - pts[3][1]);
            const order = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
            for (let t = 0; t < 2; t++) {
              const [p, q, r] = [pts[order[t * 3]], pts[order[t * 3 + 1]], pts[order[t * 3 + 2]]];
              const ux = q[0] - p[0];
              const uy = q[1] - p[1];
              const uz = q[2] - p[2];
              const vx = r[0] - p[0];
              const vy = r[1] - p[1];
              const vz = r[2] - p[2];
              const nx = uy * vz - uz * vy;
              const ny = uz * vx - ux * vz;
              const nz = ux * vy - uy * vx;
              const len = Math.hypot(nx, ny, nz) || 1;
              const shade = 0.78 + 0.4 * hash(gx, gz, 30 + t);
              const ids = [0, 1, 2].map((k) => {
                const n = order[t * 3 + k];
                const c = cols[n];
                return batch.vert(pts[n][0], pts[n][1], pts[n][2], nx / len, ny / len, nz / len, cell.u0 + (uvs[n * 2] / 16) * cell.du, cell.v0 - (uvs[n * 2 + 1] / 16) * cell.dv, c[0] * shade, c[1] * shade, c[2] * shade, 1, surf);
              });
              batch.tri(ids[0], ids[1], ids[2]);
            }
          } else {
            const ids = [0, 1, 2, 3].map((n) => {
              const c = cols[n];
              return batch.vert(pts[n][0], pts[n][1], pts[n][2], nors[n][0], nors[n][1], nors[n][2], cell.u0 + (uvs[n * 2] / 16) * cell.du, cell.v0 - (uvs[n * 2 + 1] / 16) * cell.dv, c[0], c[1], c[2], 1, surf);
            });
            batch.tri(ids[0], ids[1], ids[2]);
            batch.tri(ids[0], ids[2], ids[3]);
          }
        }
      }
    }
  }

  /* ---- quay walls: wherever walled land meets water, a face of stone going down */
  const quay = atlas.add("quay", paint.quay);
  const timber = atlas.add("timber", paint.timber);
  const stoneTop: Rgb = [1, 1, 1];
  const stoneLow = lin("#9fb0b8");
  const wood = lin("#d8c8b4");
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!landAt(i, j) || plan.soft(i, j)) continue;
      const x0 = i * TILE - HALF;
      const z0 = j * TILE - HALF;
      const x1 = x0 + TILE;
      const z1 = z0 + TILE;
      const batch = ground.at(x0 + 8, z0 + 8);
      DIRS.forEach(([di, dj], d) => {
        if (landAt(i + di, j + dj)) return;
        const [ax, az, bx, bz] = d === 0 ? [x1, z0, x0, z0] : d === 1 ? [x1, z1, x1, z0] : d === 2 ? [x0, z1, x1, z1] : [x0, z0, x0, z1];
        if (plan.pier(i, j)) {
          // the pier stands on piles: a board along the edge, and posts going down into the water
          batch.quad(
            [
              [ax, 0, az],
              [ax, -0.7, az],
              [bx, -0.7, bz],
              [bx, 0, bz],
            ],
            timber,
            [0, 0, 0, 0.7, 16, 0.7, 16, 0],
            wood,
            SURF.wood,
          );
          for (let k = 0; k < 4; k++) {
            const t = (k + 0.5) / 4;
            const px = ax + (bx - ax) * t - di * 0.45;
            const pz = az + (bz - az) * t - dj * 0.45;
            batch.box(px - 0.28, WALL, pz - 0.28, px + 0.28, -0.7, pz + 0.28, timber, wood, SURF.wood, "tb", 0.35);
          }
          return;
        }
        batch.quad(
          [
            [ax, 0, az],
            [ax, WALL, az],
            [bx, WALL, bz],
            [bx, 0, bz],
          ],
          quay,
          [0, 0, 0, -WALL, 16, -WALL, 16, 0],
          [stoneTop, stoneLow, stoneLow, stoneTop],
          SURF.stone,
        );
      });
    }
  }
  return { map, mapSize: W };
}
