/**
 * Collects triangles for one merged mesh. Everything the world draws is static, so it is gathered here once and
 * handed to the graphics card as a few big buffers.
 */
import * as THREE from "three";
import type { Cell } from "./atlas";

export type Rgb = readonly [number, number, number];
export type V3 = readonly [number, number, number];
/** How a surface takes the light: roughness when dry, and how much of a mirror rain makes of it (0..1). */
export type Surf = readonly [number, number];

export const SURF = {
  asphalt: [0.92, 1] as Surf,
  pavement: [0.86, 0.55] as Surf,
  paving: [0.8, 0.6] as Surf,
  concrete: [0.88, 0.7] as Surf,
  grass: [1, 0.08] as Surf,
  sand: [1, 0.2] as Surf,
  wood: [0.78, 0.5] as Surf,
  stone: [0.9, 0.4] as Surf,
  rock: [0.95, 0.35] as Surf,
  metal: [0.45, 0.3] as Surf,
  paint: [0.6, 0.5] as Surf,
};

export const WHITE: Rgb = [1, 1, 1];

export class Batch {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private surf: number[] = [];
  private idx: number[] = [];
  count = 0;

  get triangles() {
    return this.idx.length / 3;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, r: number, g: number, b: number, a: number, s: Surf) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(r, g, b, a);
    this.surf.push(s[0], s[1]);
    return this.count++;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /**
   * A flat rectangle of ground showing (part of) a cell of the atlas.
   * part: the piece of the 16 m tile it covers, as [x0, z0, x1, z1] in tile metres; turn: quarter turns of the picture.
   */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, cell: Cell, turn: number, part: readonly [number, number, number, number], tint: (x: number, z: number) => Rgb, s: Surf, alpha = 1) {
    const put = (x: number, z: number, lx: number, lz: number) => {
      let cx = lx;
      let cz = lz;
      if (turn === 1) {
        cx = lz;
        cz = 16 - lx;
      } else if (turn === 2) {
        cx = 16 - lx;
        cz = 16 - lz;
      } else if (turn === 3) {
        cx = 16 - lz;
        cz = lx;
      }
      const c = tint(x, z);
      return this.vert(x, y, z, 0, 1, 0, cell.u0 + (cx / 16) * cell.du, cell.v0 - (cz / 16) * cell.dv, c[0], c[1], c[2], alpha, s);
    };
    const a = put(x0, z0, part[0], part[1]);
    const b = put(x0, z1, part[0], part[3]);
    const c = put(x1, z1, part[2], part[3]);
    const d = put(x1, z0, part[2], part[1]);
    this.idx.push(a, b, c, a, c, d);
  }

  /**
   * Any four-cornered face. Corners go round so that the face looks towards whoever sees them turn anticlockwise.
   * uv: the cell position (in the cell's 16 m) of each corner.
   */
  quad(p: readonly [V3, V3, V3, V3], cell: Cell, uv: readonly number[], colors: Rgb | readonly [Rgb, Rgb, Rgb, Rgb], s: Surf, alpha = 1, facing?: V3) {
    const [a, b, c] = p;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    // facing: which way the face must look, for callers who would rather not work out which way round to go
    const back = facing !== undefined && nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
    if (back) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const first = this.count;
    for (let k = 0; k < 4; k++) {
      const q = p[k];
      const color = (typeof colors[0] === "number" ? colors : colors[k]) as Rgb;
      this.vert(q[0], q[1], q[2], nx, ny, nz, cell.u0 + (uv[k * 2] / 16) * cell.du, cell.v0 - (uv[k * 2 + 1] / 16) * cell.dv, color[0], color[1], color[2], alpha, s);
    }
    if (back) this.idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
    else this.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** A flat patch lying on the ground: corners as x, z pairs going round either way; alphas fade its corners out. */
  patch(pts: readonly number[], y: number, cell: Cell, uv: readonly number[], color: Rgb, s: Surf, alphas?: readonly number[]) {
    const up = (pts[3] - pts[1]) * (pts[4] - pts[0]) - (pts[2] - pts[0]) * (pts[5] - pts[1]) >= 0;
    const first = this.count;
    for (let k = 0; k < 4; k++) {
      this.vert(pts[k * 2], y, pts[k * 2 + 1], 0, 1, 0, cell.u0 + (uv[k * 2] / 16) * cell.du, cell.v0 - (uv[k * 2 + 1] / 16) * cell.dv, color[0], color[1], color[2], alphas ? alphas[k] : 1, s);
    }
    if (up) this.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    else this.idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }

  /**
   * A box with its sides along the axes. The picture runs round the sides at `scale` metres of cell per metre of box.
   * skip: faces to leave out ("t" top, "b" bottom).
   */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cell: Cell, color: Rgb, s: Surf, skip = "", shade = 0.72) {
    const lo: Rgb = [color[0] * shade, color[1] * shade, color[2] * shade];
    const h = Math.min(15.9, y1 - y0);
    const side = (a: V3, b: V3) => {
      const u1 = Math.min(15.9, Math.hypot(b[0] - a[0], b[2] - a[2]));
      this.quad(
        [
          [a[0], y1, a[2]],
          [a[0], y0, a[2]],
          [b[0], y0, b[2]],
          [b[0], y1, b[2]],
        ],
        cell,
        [0.05, 0.05, 0.05, h, u1, h, u1, 0.05],
        [color, lo, lo, color],
        s,
      );
    };
    side([x0, 0, z1], [x1, 0, z1]); // south
    side([x1, 0, z0], [x0, 0, z0]); // north
    side([x1, 0, z1], [x1, 0, z0]); // east
    side([x0, 0, z0], [x0, 0, z1]); // west
    const w = Math.min(15.9, x1 - x0);
    const d = Math.min(15.9, z1 - z0);
    if (!skip.includes("t")) {
      this.quad(
        [
          [x0, y1, z0],
          [x0, y1, z1],
          [x1, y1, z1],
          [x1, y1, z0],
        ],
        cell,
        [0.05, 0.05, 0.05, d, w, d, w, 0.05],
        color,
        s,
      );
    }
    if (!skip.includes("b")) {
      this.quad(
        [
          [x0, y0, z1],
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y0, z1],
        ],
        cell,
        [0.05, d, 0.05, 0.05, w, 0.05, w, d],
        lo,
        s,
      );
    }
  }

  /** A bar of w by h between any two points: rails, cables, the ribs of an arch. No end caps: its ends are buried. */
  beam(a: V3, b: V3, w: number, h: number, cell: Cell, color: Rgb, s: Surf) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    // "side" lies flat and square to the bar; "up" is square to both
    let sx = dz;
    let sz = -dx;
    const flat = Math.hypot(sx, sz);
    if (flat < 1e-4) {
      sx = 1;
      sz = 0;
    } else {
      sx /= flat;
      sz /= flat;
    }
    let ux = (-sz * dy) / len;
    let uy = (sz * dx - sx * dz) / len;
    let uz = (sx * dy) / len;
    if (uy < 0) {
      // keep "up" pointing up, so that the faces keep looking outwards
      sx = -sx;
      sz = -sz;
      ux = -ux;
      uy = -uy;
      uz = -uz;
    }
    const hx = sx * (w / 2);
    const hz = sz * (w / 2);
    const vx = ux * (h / 2);
    const vy = uy * (h / 2);
    const vz = uz * (h / 2);
    const corner = (p: V3, i: number, j: number): V3 => [p[0] + hx * i + vx * j, p[1] + vy * j, p[2] + hz * i + vz * j];
    const l = Math.min(15.9, len);
    const uv = [0.05, 0.05, 0.05, 0.6, l, 0.6, l, 0.05] as const;
    const lo: Rgb = [color[0] * 0.7, color[1] * 0.7, color[2] * 0.7];
    const faces: [number, number, number, number, Rgb][] = [
      [-1, 1, 1, 1, color], // top
      [1, -1, -1, -1, lo], // bottom
      [1, 1, 1, -1, color],
      [-1, -1, -1, 1, color],
    ];
    for (const [i0, j0, i1, j1, c] of faces) {
      const p0 = corner(a, i0, j0);
      const p1 = corner(a, i1, j1);
      const p2 = corner(b, i1, j1);
      const p3 = corner(b, i0, j0);
      this.quad([p0, p1, p2, p3], cell, uv, c, s);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    g.setAttribute("surf", new THREE.Float32BufferAttribute(this.surf, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    // the lists are only needed until the buffers are made
    this.pos = this.nor = this.uv = this.col = this.surf = this.idx = [];
    return g;
  }
}

/** One batch for each square of the map, so that squares out of sight are not drawn. */
export class Chunks {
  readonly list: Batch[] = [];
  constructor(
    private readonly per: number,
    private readonly half: number,
    /** metres across one square */
    private readonly size: number,
  ) {
    for (let k = 0; k < per * per; k++) this.list.push(new Batch());
  }
  at(x: number, z: number) {
    const cx = Math.min(this.per - 1, Math.max(0, Math.floor((x + this.half) / this.size)));
    const cz = Math.min(this.per - 1, Math.max(0, Math.floor((z + this.half) / this.size)));
    return this.list[cz * this.per + cx];
  }
}
