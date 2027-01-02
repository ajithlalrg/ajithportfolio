/**
 * The flat ground: every tile of the plan becomes a patch of the atlas, and what lies over it
 * (coping stones, lawn edges, blown sand, paths, mosaics) goes into a second set of meshes drawn on top.
 */
import { N } from "../city";
import { TILE } from "../config";
import type { Atlas, Cell } from "./atlas";
import { SURF, type Batch, type Chunks, type Rgb, type Surf } from "./batch";
import * as paint from "./paint";
import { DIRS, hash, lin, noise, type Plan } from "./plan";

const WHOLE = [0, 0, 16, 16] as const;

/** Slow changes of tone over the whole map, so that no two blocks are quite the same colour. */
function tone(x: number, z: number) {
  return 0.86 + 0.2 * noise(x / 90, z / 90, 1) + 0.06 * noise(x / 23, z / 23, 2);
}
const tinted =
  (base: Rgb, hue = 0) =>
  (x: number, z: number): Rgb => {
    const t = tone(x, z);
    const h = hue ? (noise(x / 60, z / 60, 3) - 0.5) * hue : 0;
    return [base[0] * t * (1 + h), base[1] * t, base[2] * t * (1 - h)];
  };

const LOT_TINT: Record<string, Rgb> = {
  oldtown: lin("#fff1e0"),
  downtown: lin("#eef2ff"),
  techpark: lin("#f0f6ff"),
  heights: lin("#fff0d8"),
  docks: lin("#e4e6ea"),
  boardwalk: lin("#ffe4dc"),
  circuit: lin("#f4f4f4"),
};

export function buildGround(plan: Plan, atlas: Atlas, ground: Chunks, decals: Chunks) {
  const plain = tinted([1, 1, 1]);
  const road = tinted([1, 1, 1]);

  /* ---------------------------------------------------------------- streets */

  /** A stretch of street: three bands across, so that the pavements stay dull when rain polishes the tarmac. */
  const stretch = (b: Batch, x0: number, z0: number, ns: boolean, from: number, to: number, cell: Cell, turn: number, track: boolean) => {
    const bands: [number, number, Surf][] = track
      ? [[0, 16, SURF.asphalt]]
      : [
          [0, 3, SURF.pavement],
          [3, 13, SURF.asphalt],
          [13, 16, SURF.pavement],
        ];
    for (const [a, c, s] of bands) {
      if (ns) b.flat(x0 + a, z0 + from, x0 + c, z0 + to, 0, cell, turn, [a, from, c, to], road, s);
      else b.flat(x0 + from, z0 + a, x0 + to, z0 + c, 0, cell, turn, [from, a, to, c], road, s);
    }
  };

  const streetTile = (i: number, j: number, bridge: boolean) => {
    const x0 = plan.edge(i);
    const z0 = plan.edge(j);
    const b = ground.at(x0 + 8, z0 + 8);
    const m = plan.mask(i, j);
    const fast = plan.ring(i, j);
    const track = plan.circuit(i, j);
    if (plan.node(i, j)) {
      const cell = track ? atlas.add(`tj${m}`, paint.trackJunction(m)) : atlas.add(`j${m}${fast ? "f" : ""}`, paint.junction(m, fast));
      b.flat(x0, z0, x0 + TILE, z0 + TILE, 0, cell, 0, WHOLE, road, SURF.asphalt);
      return;
    }
    const ns = m === 0b0101 || (m & 0b0101) !== 0;
    if (track) {
      // the start line and the grid behind it, on the southern straight
      const grid = j === 10 && i === 58 ? 1 : j === 10 && (i === 57 || i === 56) ? 2 : 0;
      stretch(b, x0, z0, ns, 0, 16, atlas.add(`t${grid}`, paint.trackStraight(grid)), ns ? 0 : 1, true);
      return;
    }
    if (bridge) {
      stretch(b, x0, z0, ns, 0, 16, atlas.add(fast ? "brf" : "br", paint.street({ bridge: true, fast })), ns ? 0 : 1, false);
      return;
    }
    // a crossing and a stop line wherever the street runs into a junction of the town
    const joins = (di: number, dj: number) => plan.node(i + di, j + dj) && !plan.circuit(i + di, j + dj);
    const before = ns ? joins(0, -1) : joins(-1, 0);
    const after = ns ? joins(0, 1) : joins(1, 0);
    const approach = atlas.add(fast ? "appf" : "app", paint.street({ approach: true, fast }));
    const pick = hash(i, j, 11);
    const open = fast
      ? pick < 0.7
        ? atlas.add("fast", paint.street({ fast: true }))
        : atlas.add("fast2", paint.street({ fast: true, worn: true }))
      : pick < 0.5
        ? atlas.add("st", paint.street({}))
        : pick < 0.8
          ? atlas.add("st2", paint.street({ worn: true }))
          : atlas.add("st3", paint.street({ arrows: true }));
    const turnBefore = ns ? 0 : 3;
    const turnAfter = ns ? 2 : 1;
    if (before && after) {
      stretch(b, x0, z0, ns, 0, 8, approach, turnBefore, false);
      stretch(b, x0, z0, ns, 8, 16, approach, turnAfter, false);
    } else if (before) stretch(b, x0, z0, ns, 0, 16, approach, turnBefore, false);
    else if (after) stretch(b, x0, z0, ns, 0, 16, approach, turnAfter, false);
    else stretch(b, x0, z0, ns, 0, 16, open, ns ? 0 : 1, false);
  };

  /* ------------------------------------------------------------ open ground */

  const openTile = (i: number, j: number) => {
    const kind = plan.kind(i, j);
    const x0 = plan.edge(i);
    const z0 = plan.edge(j);
    const b = ground.at(x0 + 8, z0 + 8);
    const lot = plan.lot(i, j);
    const district = plan.city.districts[plan.city.area[j * N + i]].id;
    let cell: Cell;
    let turn = 0;
    let tint = plain;
    let surf: Surf = SURF.paving;
    if (kind === "park") {
      const mown = (j >= 19 && j <= 60 && i >= 12) || j <= 13;
      cell = atlas.add(mown ? "grassA" : "grassB", paint.grass(mown));
      turn = mown ? (i + j) % 2 : Math.floor(hash(i, j, 5) * 4);
      tint = tinted([1, 1, 1], 0.16);
      surf = SURF.grass;
    } else if (kind === "sand") {
      const rippled = hash(i, j, 6) < 0.6;
      cell = atlas.add(rippled ? "sandA" : "sandB", paint.sand(rippled));
      turn = hash(i, j, 7) < 0.5 ? 0 : 2;
      tint = tinted([1, 1, 1], 0.05);
      surf = SURF.sand;
    } else if (kind === "dock") {
      const inner = DIRS.every(([di, dj]) => plan.kind(i + di, j + dj) === "dock" || plan.kind(i + di, j + dj) === "road");
      const pick = hash(i, j, 8);
      const variant = !inner || pick < 0.45 ? 0 : pick < 0.82 ? 1 : 2;
      cell = atlas.add(`dock${variant}`, paint.dock(variant));
      turn = variant === 1 ? (lot >= 0 ? lot % 2 : 0) : Math.floor(hash(i, j, 9) * 4);
      surf = SURF.concrete;
    } else if (kind === "plaza") {
      if (plan.pier(i, j)) {
        cell = atlas.add("planks", paint.planks);
        surf = SURF.wood;
      } else if (j >= 70) cell = atlas.add("sandstone", paint.sandstone);
      else if (j <= 13) cell = atlas.add("apron", paint.apron);
      else if (i >= 22 && i <= 30 && j >= 54 && j <= 57) {
        // the market square: brick round the outside, a harlequin floor within
        const rim = i === 22 || i === 30 || j === 54 || j === 57;
        cell = rim ? atlas.add("weave", paint.weave) : atlas.add("harlequin", paint.harlequin);
      } else {
        cell = atlas.add("fans", paint.fans);
        turn = lot >= 0 ? (lot * 3) % 4 : 0;
        tint = tinted(lin("#fff3e2"));
      }
    } else {
      // building land, paved the way its district likes it
      if (district === "oldtown") cell = atlas.add("setts", paint.setts);
      else if (district === "downtown") cell = atlas.add("flags", paint.flags);
      else if (district === "docks") cell = atlas.add("dock0", paint.dock(0));
      else cell = atlas.add("pavers", paint.pavers);
      turn = lot >= 0 ? lot % 2 : 0;
      tint = tinted(LOT_TINT[district] ?? [1, 1, 1]);
      surf = district === "docks" ? SURF.concrete : SURF.paving;
    }
    b.flat(x0, z0, x0 + TILE, z0 + TILE, 0, cell, turn, WHOLE, tint, surf);
  };

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const kind = plan.kind(i, j);
      if (kind === "water") continue;
      if (kind === "road" || kind === "bridge") streetTile(i, j, kind === "bridge");
      else openTile(i, j);
    }
  }

  /* ------------------------------------------------------------------ edges */

  const stripCell = atlas.add("strips", paint.strips);
  const Y = 0.012;
  /** A band along one side of a tile, from w0 to w1 metres inside it, showing a row of the strips cell. */
  const strip = (i: number, j: number, d: number, w0: number, w1: number, row: readonly [number, number], color: Rgb, s: Surf, flip = false) => {
    const x0 = plan.edge(i);
    const z0 = plan.edge(j);
    const x1 = x0 + TILE;
    const z1 = z0 + TILE;
    // the side, and the way inwards from it
    const [ax, az, bx, bz, nx, nz] = d === 0 ? [x0, z0, x1, z0, 0, 1] : d === 1 ? [x1, z0, x1, z1, -1, 0] : d === 2 ? [x1, z1, x0, z1, 0, -1] : [x0, z1, x0, z0, 1, 0];
    const r0 = flip ? row[1] : row[0];
    const r1 = flip ? row[0] : row[1];
    decals
      .at((ax + bx) / 2, (az + bz) / 2)
      .patch([ax + nx * w0, az + nz * w0, bx + nx * w0, bz + nz * w0, bx + nx * w1, bz + nz * w1, ax + nx * w1, az + nz * w1], Y, stripCell, [0, r0, 16, r0, 16, r1, 0, r1], color, s);
  };
  const stone = lin("#ffffff");
  const brown = lin("#8a6a4c");
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const kind = plan.kind(i, j);
      if (kind === "water" || kind === "bridge") continue;
      DIRS.forEach(([di, dj], d) => {
        const other = plan.kind(i + di, j + dj);
        if (other === kind) return;
        if (other === "water") {
          if (plan.soft(i, j)) return;
          if (plan.pier(i, j)) strip(i, j, d, 0, 0.5, paint.STRIPS.edging, brown, SURF.wood);
          else {
            strip(i, j, d, 0, 0.8, paint.STRIPS.cap, stone, SURF.stone);
            if (kind === "dock") strip(i, j, d, 0.95, 1.6, paint.STRIPS.hazard, stone, SURF.paint);
          }
          return;
        }
        if (other === "bridge") return;
        if (other === "sand") strip(i, j, d, 0, 3, paint.STRIPS.spill, stone, SURF.sand);
        else if (kind === "park") strip(i, j, d, 0, 0.5, paint.STRIPS.edging, stone, SURF.stone);
      });
    }
  }

  /* ------------------------------------------------------ paths and mosaics */

  /** A ribbon along a line of points: cut into 2 m pieces so that the picture of the path repeats without a seam. */
  const ribbon = (pts: [number, number][], width: number, color: Rgb) => {
    const STEP = 2;
    // walk the line, dropping a point every STEP metres
    const walk: [number, number][] = [pts[0]];
    let carry = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1];
      const [bx, bz] = pts[k];
      const len = Math.hypot(bx - ax, bz - az);
      let at = STEP - carry;
      while (at <= len) {
        walk.push([ax + ((bx - ax) * at) / len, az + ((bz - az) * at) / len]);
        at += STEP;
      }
      carry = len - (at - STEP);
    }
    const n = walk.length;
    const left = (k: number): [number, number] => {
      const a = walk[Math.max(0, k - 1)];
      const c = walk[Math.min(n - 1, k + 1)];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      return [(dz / len) * (width / 2), (-dx / len) * (width / 2)];
    };
    const [r0, r1] = paint.STRIPS.path;
    for (let k = 0; k + 1 < n; k++) {
      const a = walk[k];
      const c = walk[k + 1];
      const la = left(k);
      const lc = left(k + 1);
      const u = (k % 8) * STEP;
      decals
        .at(a[0], a[1])
        .patch([a[0] + la[0], a[1] + la[1], c[0] + lc[0], c[1] + lc[1], c[0] - lc[0], c[1] - lc[1], a[0] - la[0], a[1] - la[1]], Y + 0.004, stripCell, [u, r0, u + STEP, r0, u + STEP, r1, u, r1], color, SURF.sand);
    }
  };
  const oval = (cx: number, cz: number, rx: number, rz: number, parts = 48): [number, number][] => {
    const out: [number, number][] = [];
    for (let k = 0; k <= parts; k++) out.push([cx + Math.cos((k / parts) * Math.PI * 2) * rx, cz + Math.sin((k / parts) * Math.PI * 2) * rz]);
    return out;
  };
  const rosetteCell = atlas.add("rosette", paint.rosette);
  const mosaic = (x: number, z: number, size: number, color: Rgb) => {
    const h = size / 2;
    decals.at(x, z).patch([x - h, z - h, x - h, z + h, x + h, z + h, x + h, z - h], Y + 0.008, rosetteCell, [0, 0, 0, 16, 16, 16, 16, 0], color, SURF.paving);
  };
  const gravel = lin("#fff6e6");
  // Central Park: a walk down the middle, one across, and a loop round both
  ribbon(
    [
      [-127, -64],
      [31, -64],
    ],
    3.2,
    gravel,
  );
  ribbon(
    [
      [-48, -95],
      [-48, -33],
    ],
    3.2,
    gravel,
  );
  ribbon(oval(-48, -64, 62, 23), 2.6, gravel);
  mosaic(-48, -64, 20, stone);
  // the Green: round the pond, and out to the four streets
  ribbon(oval(-368, -184, 50, 40), 2.6, gravel);
  for (const [ax, az, bx, bz] of [
    [-447, -184, -418, -184],
    [-318, -184, -305, -184],
    [-368, -255, -368, -224],
    [-368, -144, -368, -113],
  ]) {
    ribbon(
      [
        [ax, az],
        [bx, bz],
      ],
      2.6,
      gravel,
    );
  }
  // the little square between the Heights and Downtown: corner to corner
  ribbon(
    [
      [-286, -14],
      [-226, 46],
    ],
    2.6,
    gravel,
  );
  ribbon(
    [
      [-226, -14],
      [-286, 46],
    ],
    2.6,
    gravel,
  );
  mosaic(-256, 16, 14, stone);
  // the middle of the market square
  mosaic(-216, 256, 26, lin("#fff4ea"));
}
