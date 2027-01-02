/**
 * The tools the vehicle models are made with: a mesher that collects flat-shaded triangles with a colour and a
 * surface finish per vertex, a loft that turns a car's side profile into a body with wheel arches, the wheel, and
 * the small textures for glows, beams and ground shadows.
 */
import * as THREE from "three";
import { canvas2d } from "../draw";
import { clamp01, lerp } from "../util";

export type P = [number, number, number];
/** How a surface answers light: roughness, metalness, and how much clear lacquer lies over it. */
export type Surf = readonly [rough: number, metal: number, coat: number];
/** What a face is made of. mask: 0 keeps its own colour, 1 takes the vehicle's paint, 2 its second colour. */
export interface Mat {
  r: number;
  g: number;
  b: number;
  mask: 0 | 1 | 2;
  surf: Surf;
}

export const S_PAINT: Surf = [0.4, 0.3, 1];
export const S_GLASS: Surf = [0.16, 0.55, 0.4];
export const S_TRIM: Surf = [0.72, 0.1, 0];
export const S_RUBBER: Surf = [0.95, 0, 0];
export const S_CHROME: Surf = [0.18, 1, 0];
export const S_GLOSS: Surf = [0.3, 0.1, 0.6];

const tmpColor = new THREE.Color();
export const mat = (hex: string, surf: Surf = S_TRIM): Mat => {
  tmpColor.set(hex);
  return { r: tmpColor.r, g: tmpColor.g, b: tmpColor.b, mask: 0, surf };
};
export const PAINT: Mat = { r: 1, g: 1, b: 1, mask: 1, surf: S_PAINT };
export const SECOND: Mat = { r: 1, g: 1, b: 1, mask: 2, surf: S_PAINT };
export const GLASS = mat("#0b1524", S_GLASS);
export const TRIM = mat("#1a1d29");
export const BLACK = mat("#08090d", S_RUBBER);
export const CHROME = mat("#cfd4de", S_CHROME);
export const STEEL = mat("#7d8494", [0.4, 0.8, 0]);
export const SEAT = mat("#2a2d3c", S_RUBBER);
export const dim = (m: Mat, k: number): Mat => ({ ...m, r: m.r * k, g: m.g * k, b: m.b * k });

/** The geometry of one kind of vehicle, shared by every vehicle of that kind: only the colours are per vehicle. */
export interface Template {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  surf: THREE.BufferAttribute;
  tone: Float32Array;
  mask: Uint8Array;
  triangles: number;
}

/** Collects triangles. Faces are flat: every triangle brings its own three corners and its own normal. */
export class Mesher {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly srf: number[] = [];
  readonly msk: number[] = [];
  /** Faces get a little darker towards the ground, between these heights: a cheap stand-in for the shade under a body. */
  shadeFrom = 0.15;
  shadeTo = 0.95;

  get triangles() {
    return this.pos.length / 9;
  }

  /** (hx, hy, hz) is a direction the face should look towards: the corners are put in the order that makes it so. */
  tri(a: P, b: P, c: P, m: Mat, hx = 0, hy = 0, hz = 0) {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len;
    ny /= len;
    nz /= len;
    let second = b;
    let third = c;
    if (nx * hx + ny * hy + nz * hz < 0) {
      second = c;
      third = b;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    for (const p of [a, second, third]) {
      const k = lerp(0.74, 1, clamp01((p[1] - this.shadeFrom) / (this.shadeTo - this.shadeFrom)));
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(m.r * k, m.g * k, m.b * k);
      this.srf.push(m.surf[0], m.surf[1], m.surf[2]);
      this.msk.push(m.mask);
    }
  }

  quad(a: P, b: P, c: P, d: P, m: Mat, hx = 0, hy = 0, hz = 0) {
    this.tri(a, b, c, m, hx, hy, hz);
    this.tri(a, c, d, m, hx, hy, hz);
  }

  /**
   * A box around (cx, cy, cz). Its top can be narrower (topX, topZ scale the top face), moved along the length
   * (shift) and the whole can be tipped about the cross axis (pitch, radians: positive tips the front down).
   */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, m: Mat, o: { topX?: number; topZ?: number; shift?: number; pitch?: number; top?: Mat; open?: boolean } = {}) {
    const tx = o.topX ?? 1;
    const tz = o.topZ ?? 1;
    const shift = o.shift ?? 0;
    const cos = Math.cos(o.pitch ?? 0);
    const sin = Math.sin(o.pitch ?? 0);
    const corner = (x: number, y: number, z: number): P => [cx + x, cy + y * cos - z * sin, cz + y * sin + z * cos];
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const b0 = corner(-hx, -hy, -hz);
    const b1 = corner(hx, -hy, -hz);
    const b2 = corner(hx, -hy, hz);
    const b3 = corner(-hx, -hy, hz);
    const t0 = corner(-hx * tx, hy, -hz * tz + shift);
    const t1 = corner(hx * tx, hy, -hz * tz + shift);
    const t2 = corner(hx * tx, hy, hz * tz + shift);
    const t3 = corner(-hx * tx, hy, hz * tz + shift);
    this.quad(t0, t1, t2, t3, o.top ?? m, 0, cos, sin);
    if (!o.open) this.quad(b0, b1, b2, b3, m, 0, -cos, -sin);
    this.quad(b0, b1, t1, t0, m, 0, sin, -cos);
    this.quad(b3, b2, t2, t3, m, 0, -sin, cos);
    this.quad(b1, b2, t2, t1, m, 1, 0, 0);
    this.quad(b0, b3, t3, t0, m, -1, 0, 0);
  }

  /** A bar of w by h from a to b: tubes, struts, rails. */
  bar(a: P, b: P, w: number, h: number, m: Mat) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    const ax = dx / len;
    const ay = dy / len;
    const az = dz / len;
    // a side direction square to the bar: across the vehicle where that works, along it for a bar that runs across
    let sx = Math.abs(ax) > 0.9 ? 0 : 1;
    let sy = 0;
    let sz = Math.abs(ax) > 0.9 ? 1 : 0;
    const dot = sx * ax + sy * ay + sz * az;
    sx -= ax * dot;
    sy -= ay * dot;
    sz -= az * dot;
    const sl = Math.hypot(sx, sy, sz);
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const ux = ay * sz - az * sy;
    const uy = az * sx - ax * sz;
    const uz = ax * sy - ay * sx;
    const at = (p: P, s: number, u: number): P => [p[0] + (sx * s * w) / 2 + (ux * u * h) / 2, p[1] + (sy * s * w) / 2 + (uy * u * h) / 2, p[2] + (sz * s * w) / 2 + (uz * u * h) / 2];
    const sides: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [s0, u0] = sides[i];
      const [s1, u1] = sides[(i + 1) % 4];
      this.quad(at(a, s0, u0), at(a, s1, u1), at(b, s1, u1), at(b, s0, u0), m, sx * (s0 + s1) + ux * (u0 + u1), sy * (s0 + s1) + uy * (u0 + u1), sz * (s0 + s1) + uz * (u0 + u1));
    }
    this.quad(at(a, -1, -1), at(a, 1, -1), at(a, 1, 1), at(a, -1, 1), m, -ax, -ay, -az);
    this.quad(at(b, -1, -1), at(b, 1, -1), at(b, 1, 1), at(b, -1, 1), m, ax, ay, az);
  }

  /** The same box on both sides of the vehicle. */
  pair(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, m: Mat, o?: Parameters<Mesher["box"]>[7]) {
    this.box(cx, cy, cz, sx, sy, sz, m, o);
    this.box(-cx, cy, cz, sx, sy, sz, m, o);
  }

  finish(): Template {
    return {
      position: new THREE.Float32BufferAttribute(this.pos, 3),
      normal: new THREE.Float32BufferAttribute(this.nor, 3),
      surf: new THREE.Float32BufferAttribute(this.srf, 3),
      tone: Float32Array.from(this.col),
      mask: Uint8Array.from(this.msk),
      triangles: this.triangles,
    };
  }
}

/* --------------------------------------------------------------------- lamps */

export type LampRole = "head" | "tail" | "reverse" | "sirenA" | "sirenB" | "sign";
/** Where a lamp throws its glow from, and which way it faces along the length (1 ahead, -1 behind, 0 all round). */
export interface Flare {
  role: LampRole;
  x: number;
  y: number;
  z: number;
  face: number;
  size: number;
}
export interface LampTemplate {
  position: THREE.BufferAttribute;
  /** which lamp every corner belongs to, as an index into ROLES */
  role: Uint8Array;
  flares: Flare[];
  triangles: number;
}
export const ROLES: LampRole[] = ["head", "tail", "reverse", "sirenA", "sirenB", "sign"];

/** Collects the lenses of a vehicle: they are drawn unlit, so that they can glow. */
export class Lamps {
  private readonly pos: number[] = [];
  private readonly role: number[] = [];
  readonly flares: Flare[] = [];

  /** A lens: a small box. flare: also a glow in the air around it, this many metres across. */
  add(role: LampRole, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, flare = 0) {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const c: P[] = [];
    for (const z of [-hz, hz]) for (const y of [-hy, hy]) for (const x of [-hx, hx]) c.push([cx + x, cy + y, cz + z]);
    const faces = [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [1, 3, 7, 5],
      [0, 4, 6, 2],
    ];
    for (const f of faces) {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const p = c[f[i]];
        this.pos.push(p[0], p[1], p[2]);
        this.role.push(ROLES.indexOf(role));
      }
    }
    if (flare > 0) this.flares.push({ role, x: cx, y: cy, z: cz, face: role === "head" ? 1 : role === "tail" || role === "reverse" ? -1 : 0, size: flare });
  }

  /** The same lens on both sides. */
  pair(role: LampRole, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, flare = 0) {
    this.add(role, cx, cy, cz, sx, sy, sz, flare);
    this.add(role, -cx, cy, cz, sx, sy, sz, flare);
  }

  finish(): LampTemplate {
    return { position: new THREE.Float32BufferAttribute(this.pos, 3), role: Uint8Array.from(this.role), flares: this.flares, triangles: this.pos.length / 9 };
  }
}

/* ---------------------------------------------------------------------- loft */

/** One station of a side profile, from the tail (negative z) to the nose. */
export interface Key {
  z: number;
  /** height of the bonnet, boot or roof here */
  top: number;
  /** half the width of the body */
  w: number;
  /** given on stations under the roof: the height of the window sills, and half the width of the roof */
  belt?: number;
  wTop?: number;
  /** height of the underside here (the ends of a body rise towards the bumpers) */
  low?: number;
}
export interface Arch {
  /** the wheel's middle along the length, and its radius */
  z: number;
  r: number;
}
export type Segment = "body" | "screen" | "cabin" | "pillar";
export interface Shape {
  keys: Key[];
  /** height of the underside between the wheels */
  sill: number;
  arches: Arch[];
  /** how far the wheel wells reach in from the side */
  well: number;
  /** where roof pillars stand between the side windows */
  pillars?: number[];
  /** how much the middle of the roof and the bonnet rise above their edges */
  crown?: number;
  /** half the width of a stripe down the middle */
  stripe?: number;
  /** how deep the two bevels are that round the edge of the bonnet into the flank */
  cham?: number;
  /** Colour rules of this kind: band 0..7 counts from the middle of the roof down to the floor. */
  paint?: (band: number, z: number, seg: Segment) => Mat | undefined;
  capRear?: Mat;
  capFront?: Mat;
}
export interface Profile {
  top: number;
  belt: number;
  w: number;
  wTop: number;
  low: number;
}

const ARCH_GAP = 0.075;

/** The profile at any point along the length, between the stations. */
export function profileAt(shape: Shape, z: number): Profile {
  const keys = shape.keys;
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1].z) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const t = clamp01((z - a.z) / Math.max(1e-6, b.z - a.z));
  const belt = (k: Key) => k.belt ?? k.top - (shape.cham ?? 0.065);
  const wTop = (k: Key) => k.wTop ?? k.w - 0.09;
  const low = (k: Key) => k.low ?? shape.sill;
  return { top: lerp(a.top, b.top, t), belt: lerp(belt(a), belt(b), t), w: lerp(a.w, b.w, t), wTop: lerp(wTop(a), wTop(b), t), low: lerp(low(a), low(b), t) };
}

function segmentAt(shape: Shape, z: number): Segment {
  const keys = shape.keys;
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1].z) i++;
  const a = keys[i].belt !== undefined;
  const b = keys[i + 1].belt !== undefined;
  if (a && b) return shape.pillars?.some((p) => Math.abs(p - z) < 0.05) ? "pillar" : "cabin";
  return a || b ? "screen" : "body";
}

/**
 * Builds a body from its side profile: a ring of nine points at every station (roof middle, roof edge, window sill,
 * shoulder, side, sill, floor), joined along the length. Stations are added around each wheel so that the lower edge
 * of the side follows the arch.
 */
export function loft(m: Mesher, shape: Shape) {
  const keys = shape.keys;
  const zs: number[] = keys.map((k) => k.z);
  const first = keys[0].z;
  const last = keys[keys.length - 1].z;
  const extra: number[] = [];
  for (const arch of shape.arches) {
    const ra = arch.r + ARCH_GAP;
    const base = profileAt(shape, arch.z).low;
    const from = Math.asin(Math.max(-1, Math.min(1, (base - arch.r) / ra)));
    const steps = 6;
    for (let k = 0; k <= steps; k++) extra.push(arch.z + ra * Math.cos(from + ((Math.PI - 2 * from) * k) / steps));
    // a station just outside each end, so that the well closes with a wall there and not with a long dark slope
    const half = ra * Math.cos(from);
    extra.push(arch.z - half - 0.035, arch.z + half + 0.035);
  }
  for (const p of shape.pillars ?? []) extra.push(p - 0.05, p + 0.05);
  for (const z of extra) if (z > first + 0.02 && z < last - 0.02 && !zs.some((o) => Math.abs(o - z) < 0.02)) zs.push(z);
  zs.sort((p, q) => p - q);

  const crown = shape.crown ?? 0.03;
  const ring = (z: number): P[] => {
    const p = profileAt(shape, z);
    const shoulder = p.belt - (shape.cham ?? 0.065);
    let arch = 0;
    for (const a of shape.arches) {
      const ra = a.r + ARCH_GAP;
      const dz = z - a.z;
      if (Math.abs(dz) < ra) arch = Math.max(arch, Math.min(a.r + Math.sqrt(ra * ra - dz * dz), shoulder - 0.03));
    }
    const inArch = arch > p.low + 0.01;
    const low = Math.max(p.low, arch);
    const x1 = Math.min(shape.stripe ?? p.wTop * 0.5, p.wTop - 0.1);
    return [
      [0, p.top + crown, z],
      [x1, p.top + crown * 0.8, z],
      [p.wTop - 0.07, p.top + crown * 0.2, z],
      [p.wTop, p.top, z],
      [p.w - 0.02, p.belt, z],
      [p.w, shoulder, z],
      [p.w - (inArch ? 0 : 0.03), Math.max(p.low + 0.09, arch), z],
      [p.w - (inArch ? shape.well : 0.08), low, z],
      [0, low, z],
    ];
  };
  const rings = zs.map(ring);
  const flip = (p: P): P => [-p[0], p[1], p[2]];
  const matFor = (band: number, z: number, seg: Segment): Mat => {
    const own = shape.paint?.(band, z, seg);
    if (own) return own;
    if (band === 7) return BLACK;
    if (band === 6) return TRIM;
    if (band === 3 && (seg === "cabin" || seg === "screen")) return GLASS;
    if (band === 3 && seg === "pillar") return TRIM;
    if (band <= 1 && seg === "screen") return GLASS;
    return PAINT;
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const zm = (zs[i] + zs[i + 1]) / 2;
    const seg = segmentAt(shape, zm);
    const mid = (r0[0][1] + r0[8][1]) / 2;
    for (let j = 0; j < 8; j++) {
      const a = r0[j];
      const b = r0[j + 1];
      const c = r1[j + 1];
      const d = r1[j];
      const colour = matFor(j, zm, seg);
      const hx = (a[0] + b[0] + c[0] + d[0]) / 4;
      const hy = (a[1] + b[1] + c[1] + d[1]) / 4 - mid;
      // the roof looks up and the floor looks down, whatever the wheel wells do to the middle height
      const up = j <= 2 ? 1 : j === 7 ? -1 : 0;
      m.quad(a, b, c, d, colour, up ? 0 : hx, up || hy, 0);
      m.quad(flip(a), flip(b), flip(c), flip(d), colour, up ? 0 : -hx, up || hy, 0);
    }
  }
  const cap = (r: P[], dir: number, colour: Mat) => {
    const centre: P = [0, (r[0][1] + r[8][1]) / 2, r[0][2]];
    for (let j = 0; j < 8; j++) {
      m.tri(centre, r[j], r[j + 1], colour, 0, 0, dir);
      m.tri(centre, flip(r[j]), flip(r[j + 1]), colour, 0, 0, dir);
    }
  };
  cap(rings[0], -1, shape.capRear ?? PAINT);
  cap(rings[rings.length - 1], 1, shape.capFront ?? PAINT);
}

/* --------------------------------------------------------------------- wheel */

/**
 * One wheel for every vehicle: radius 1, width 1, turning about X, its outer face towards +X. It is drawn as
 * instances, scaled to each vehicle's tyres. The face has light and dark wedges so that the spin can be seen.
 */
export function wheelGeometry(): THREE.BufferGeometry {
  const SEG = 14;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const tyre = new THREE.Color("#13141a");
  const wall = new THREE.Color("#1c1d25");
  const light = new THREE.Color("#d9dde6");
  const dark = new THREE.Color("#2a2d38");
  const hub = new THREE.Color("#8d93a3");
  const at = (x: number, r: number, a: number): P => [x, r * Math.cos(a), r * Math.sin(a)];
  const push = (p: P, n: P, c: THREE.Color) => {
    pos.push(p[0], p[1], p[2]);
    nor.push(n[0], n[1], n[2]);
    col.push(c.r, c.g, c.b);
  };
  /** A band between two rings of the profile: round about the axle, flat across. */
  const band = (x0: number, r0: number, x1: number, r1: number, c: (i: number) => THREE.Color, flat?: P) => {
    // the normal of the profile line, pointing away from the axle (or along it for a disc)
    let nx = r1 - r0;
    let nr = -(x1 - x0);
    const len = Math.hypot(nx, nr) || 1;
    nx /= len;
    nr /= len;
    if (nr < 0 || (nr === 0 && flat && nx * flat[0] < 0)) {
      nx = -nx;
      nr = -nr;
    }
    for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * Math.PI * 2;
      const a1 = ((i + 1) / SEG) * Math.PI * 2;
      const n0: P = flat ?? [nx, nr * Math.cos(a0), nr * Math.sin(a0)];
      const n1: P = flat ?? [nx, nr * Math.cos(a1), nr * Math.sin(a1)];
      const p = [at(x0, r0, a0), at(x1, r1, a0), at(x1, r1, a1), at(x0, r0, a1)];
      const ns = [n0, n0, n1, n1];
      // which way round the corners go depends on which way the band faces
      // (a ring that closes on the axle has only one real triangle in each piece: the other would be a line)
      const a = p[r1 === 0 ? 2 : 1];
      const b = p[r1 === 0 ? 3 : 2];
      const fx = (a[1] - p[0][1]) * (b[2] - p[0][2]) - (a[2] - p[0][2]) * (b[1] - p[0][1]);
      const fy = (a[2] - p[0][2]) * (b[0] - p[0][0]) - (a[0] - p[0][0]) * (b[2] - p[0][2]);
      const fz = (a[0] - p[0][0]) * (b[1] - p[0][1]) - (a[1] - p[0][1]) * (b[0] - p[0][0]);
      const order = fx * n0[0] + fy * n0[1] + fz * n0[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (let k = r1 === 0 ? 3 : 0; k < (r0 === 0 ? 3 : 6); k++) push(p[order[k]], ns[order[k]], c(i));
    }
  };
  const all = (c: THREE.Color) => () => c;
  band(-0.5, 0.6, -0.5, 0.9, all(wall), [-1, 0, 0]);
  band(-0.5, 0.9, -0.34, 1, all(tyre));
  band(-0.34, 1, 0.34, 1, all(tyre));
  band(0.34, 1, 0.5, 0.9, all(tyre));
  band(0.5, 0.9, 0.5, 0.6, all(wall), [1, 0, 0]);
  // the rim: a lip that steps in, then a dished face with spokes
  band(0.5, 0.6, 0.34, 0.54, all(light));
  band(0.34, 0.54, 0.4, 0.18, (i) => (i % 2 ? dark : light), [1, 0, 0]);
  band(0.4, 0.18, 0.4, 0, all(hub), [1, 0, 0]);
  band(-0.5, 0.6, -0.5, 0, all(dark), [-1, 0, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/* ------------------------------------------------------------------ textures */

function texture(canvas: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round glow on black, to be added to the picture. */
export function glowTexture() {
  const [canvas, c] = canvas2d(64, 64);
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.18, "rgba(255,255,255,0.75)");
  g.addColorStop(0.45, "rgba(255,255,255,0.2)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = "#000";
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return texture(canvas);
}

/** Two pools of light on the road in front of a vehicle: the near end is the bottom of the picture. */
export function beamTexture() {
  const [canvas, c] = canvas2d(128, 256);
  c.fillStyle = "#000";
  c.fillRect(0, 0, 128, 256);
  c.globalCompositeOperation = "lighter";
  for (const side of [-1, 1]) {
    for (let k = 0; k < 26; k++) {
      const t = k / 25;
      const x = 64 + side * (14 + t * 10);
      const y = 250 - t * 215;
      const r = 12 + t * 44;
      const a = 0.16 * (1 - t) ** 1.5 + 0.012;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,244,214,${a})`);
      g.addColorStop(1, "rgba(255,244,214,0)");
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return texture(canvas);
}

/** The dark patch under a vehicle: it ties the body to the road even where there are no cast shadows. */
export function blobTexture() {
  const [canvas, c] = canvas2d(64, 128);
  c.clearRect(0, 0, 64, 128);
  for (let k = 0; k < 14; k++) {
    const inset = 1 + k * 1.6;
    c.fillStyle = "rgba(255,255,255,0.09)";
    c.beginPath();
    c.roundRect(inset, inset, 64 - inset * 2, 128 - inset * 2, Math.max(2, 20 - k));
    c.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  return t;
}

/** A plain sky to mirror in the paint when the scene has none of its own: bright above, a warm band at the horizon, dark below. */
export function skyTexture() {
  const [canvas, c] = canvas2d(64, 32);
  const g = c.createLinearGradient(0, 0, 0, 32);
  g.addColorStop(0, "#5f9df5");
  g.addColorStop(0.36, "#a9cdff");
  g.addColorStop(0.5, "#e6eefc");
  g.addColorStop(0.54, "#59606f");
  g.addColorStop(1, "#262a35");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 32);
  const t = texture(canvas);
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}
