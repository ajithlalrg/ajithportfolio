/**
 * Geometry for the buildings: boxes, walls, roofs, tubes and drums written straight into a few big buffers, one per
 * square of the map, so that a whole neighbourhood is one draw call.
 *
 * A vertex carries its place, its normal, a colour (as sRGB bytes), a texture coordinate and four bytes of "info":
 * the texture layer, a seed (which windows are lit), the share of windows lit at night, and how it glows (see material.ts).
 */
import * as THREE from "three";

/** Side of a square of the map that is drawn as one mesh, in metres. */
export const CHUNK = 128;

/** Faces of a box: front is +Z of the frame, right is +X. */
export const F = 1;
export const B = 2;
export const R = 4;
export const L = 8;
export const T = 16;
export const D = 32;
export const SIDES = F | B | R | L;
export const ALL = SIDES | T;

/** How a surface glows: nothing, its own colour (steady or blinking), or the texture drawn on it (a lit sign). */
export const glowSteady = (strength: number) => Math.max(1, Math.min(100, Math.round(strength * 50)));
export const glowBlink = (strength: number) => 100 + Math.max(1, Math.min(100, Math.round(strength * 50)));
export const glowSign = (strength: number) => 200 + Math.max(1, Math.min(55, Math.round(strength * 25)));

export class Buf {
  pos = new Float32Array(3 * 2048);
  nor = new Int8Array(3 * 2048);
  col = new Uint8Array(3 * 2048);
  uv = new Float32Array(2 * 2048);
  info = new Uint8Array(4 * 2048);
  idx = new Uint32Array(3 * 2048);
  nv = 0;
  ni = 0;
  maxY = 0;

  room(verts: number, indices: number) {
    if ((this.nv + verts) * 3 > this.pos.length) {
      const n = Math.max(this.pos.length / 3, verts) * 2;
      this.pos = grow(this.pos, new Float32Array(n * 3));
      this.nor = grow(this.nor, new Int8Array(n * 3));
      this.col = grow(this.col, new Uint8Array(n * 3));
      this.uv = grow(this.uv, new Float32Array(n * 2));
      this.info = grow(this.info, new Uint8Array(n * 4));
    }
    if (this.ni + indices > this.idx.length) this.idx = grow(this.idx, new Uint32Array(Math.max(this.idx.length, indices) * 2));
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const n = this.nv;
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(this.nor.slice(0, n * 3), 3, true));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col.slice(0, n * 3), 3, true));
    geo.setAttribute("uv", new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(this.info.slice(0, n * 4), 4, true));
    geo.setIndex(new THREE.BufferAttribute(n > 65535 ? this.idx.slice(0, this.ni) : Uint16Array.from(this.idx.subarray(0, this.ni)), 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

function grow<A extends Float32Array | Int8Array | Uint8Array | Uint32Array>(from: A, to: A): A {
  to.set(from);
  return to;
}

export class Builder {
  /** One buffer per square of the map, by key. */
  readonly chunks = new Map<number, Buf>();
  buf: Buf;

  // the frame: local (x, y, z) is turned by a heading about Y and moved to (ox, oy, oz)
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private c = 1;
  private s = 0;

  // the pen
  private r = 255;
  private g = 255;
  private b = 255;
  private lay = 0;
  private su = 4;
  private sv = 4;
  private fit = false;
  private capLay = -1;
  private capHex = -1;
  private seed = 0;
  private lit = 0;
  private mode = 0;
  private aoMul = 1;
  private faces = 0;

  // the texture coordinates of the next quad
  private u0 = 0;
  private v0 = 0;
  private u1 = 1;
  private v1 = 1;

  constructor(single?: Buf) {
    this.buf = single ?? new Buf();
  }

  /** Everything that follows goes into the square of the map that holds this point. */
  target(x: number, z: number): this {
    const key = (Math.floor(z / CHUNK) + 64) * 128 + Math.floor(x / CHUNK) + 64;
    let buf = this.chunks.get(key);
    if (!buf) this.chunks.set(key, (buf = new Buf()));
    this.buf = buf;
    return this;
  }

  frame(ox: number, oy: number, oz: number, heading = 0): this {
    this.ox = ox;
    this.oy = oy;
    this.oz = oz;
    this.c = Math.cos(heading);
    this.s = Math.sin(heading);
    return this;
  }
  /** A local point in the world, for obstacles and for the list of roofs. */
  worldX(x: number, z: number) {
    return this.ox + x * this.c + z * this.s;
  }
  worldZ(x: number, z: number) {
    return this.oz - x * this.s + z * this.c;
  }
  get baseY() {
    return this.oy;
  }

  ink(hex: number): this {
    this.r = (hex >> 16) & 255;
    this.g = (hex >> 8) & 255;
    this.b = hex & 255;
    return this;
  }
  /** layer: which picture; su, sv: metres one picture covers across and up; fit: a whole number of windows on every face. */
  tex(layer: number, su = 4, sv = 4, fit = false): this {
    this.lay = layer;
    this.su = su;
    this.sv = sv;
    this.fit = fit;
    return this;
  }
  /** What the top of a box is made of: -1 for "like its sides" (plain, when the sides are windows). */
  cap(layer = -1, hex = -1): this {
    this.capLay = layer;
    this.capHex = hex;
    return this;
  }
  /** seed 0..1: which windows are lit; lit 0..1: how many of them at night. */
  light(seed: number, lit: number): this {
    this.seed = Math.round(seed * 255) & 255;
    this.lit = Math.round(Math.min(1, Math.max(0, lit)) * 255);
    return this;
  }
  glow(mode = 0): this {
    this.mode = mode;
    return this;
  }
  /** The feet of what follows are this much darker than its head: a cheap shadow where walls meet the ground. */
  ao(mul = 1): this {
    this.aoMul = mul;
    return this;
  }

  get triangles() {
    let n = this.chunks.size ? 0 : this.buf.ni;
    for (const b of this.chunks.values()) n += b.ni;
    return n / 3;
  }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, shade: number) {
    const buf = this.buf;
    const i = buf.nv++;
    const wy = this.oy + y;
    buf.pos[i * 3] = this.ox + x * this.c + z * this.s;
    buf.pos[i * 3 + 1] = wy;
    buf.pos[i * 3 + 2] = this.oz - x * this.s + z * this.c;
    if (wy > buf.maxY) buf.maxY = wy;
    buf.nor[i * 3] = Math.round((nx * this.c + nz * this.s) * 127);
    buf.nor[i * 3 + 1] = Math.round(ny * 127);
    buf.nor[i * 3 + 2] = Math.round((-nx * this.s + nz * this.c) * 127);
    buf.col[i * 3] = this.r * shade;
    buf.col[i * 3 + 1] = this.g * shade;
    buf.col[i * 3 + 2] = this.b * shade;
    buf.uv[i * 2] = u;
    buf.uv[i * 2 + 1] = v;
    buf.info[i * 4] = this.lay;
    buf.info[i * 4 + 1] = this.seed;
    buf.info[i * 4 + 2] = this.lit;
    buf.info[i * 4 + 3] = this.mode;
    return i;
  }

  /** Sets the texture coordinates for a face w metres across and h metres up. */
  private span(w: number, h: number) {
    if (this.fit) {
      // windows: two across and two up in every picture, and a different part of the pattern on every face
      const n = this.faces++;
      this.u0 = (n * 7) % 16;
      this.v0 = (n * 5) % 16;
      this.u1 = this.u0 + Math.max(1, Math.round((w * 2) / this.su)) / 2;
      this.v1 = this.v0 + Math.max(1, Math.round((h * 2) / this.sv)) / 2;
    } else {
      this.u0 = 0;
      this.v0 = 0;
      this.u1 = w / this.su;
      this.v1 = h / this.sv;
    }
  }
  /** Explicit texture coordinates for the next raw quad. */
  uvs(u0: number, v0: number, u1: number, v1: number): this {
    this.u0 = u0;
    this.v0 = v0;
    this.u1 = u1;
    this.v1 = v1;
    return this;
  }

  /** a, b, c, d go round anticlockwise seen from outside, a and b at the foot. Uses the coordinates set by span or uvs. */
  raw(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): this {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = dx - ax;
    const e2y = dy - ay;
    const e2z = dz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const buf = this.buf;
    buf.room(4, 6);
    const ao = this.aoMul;
    const i = this.vert(ax, ay, az, nx, ny, nz, this.u0, this.v0, ao);
    this.vert(bx, by, bz, nx, ny, nz, this.u1, this.v0, ao);
    this.vert(cx, cy, cz, nx, ny, nz, this.u1, this.v1, 1);
    this.vert(dx, dy, dz, nx, ny, nz, this.u0, this.v1, 1);
    const k = buf.ni;
    buf.idx[k] = i;
    buf.idx[k + 1] = i + 1;
    buf.idx[k + 2] = i + 2;
    buf.idx[k + 3] = i;
    buf.idx[k + 4] = i + 2;
    buf.idx[k + 5] = i + 3;
    buf.ni += 6;
    return this;
  }

  /** Any flat four-sided piece, textured by its own size. */
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): this {
    this.span(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(dx - ax, dy - ay, dz - az));
    return this.raw(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  }

  /** A standing wall from a to b: its face is to the right of that walk (seen from above, with +Z down the page). */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number): this {
    this.span(Math.hypot(bx - ax, bz - az), y1 - y0);
    return this.raw(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
  }

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): this {
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const buf = this.buf;
    buf.room(3, 3);
    const w = Math.hypot(e1x, e1y, e1z) / this.su;
    const h = Math.hypot(e2x, e2y, e2z) / this.sv;
    const i = this.vert(ax, ay, az, nx, ny, nz, 0, 0, this.aoMul);
    this.vert(bx, by, bz, nx, ny, nz, w, 0, this.aoMul);
    this.vert(cx, cy, cz, nx, ny, nz, w / 2, h, 1);
    buf.idx[buf.ni++] = i;
    buf.idx[buf.ni++] = i + 1;
    buf.idx[buf.ni++] = i + 2;
    return this;
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces = ALL): this {
    const w = x1 - x0;
    const h = y1 - y0;
    const d = z1 - z0;
    if (faces & F) {
      this.span(w, h);
      this.raw(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    }
    if (faces & B) {
      this.span(w, h);
      this.raw(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0);
    }
    if (faces & R) {
      this.span(d, h);
      this.raw(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1);
    }
    if (faces & L) {
      this.span(d, h);
      this.raw(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0);
    }
    if (faces & (T | D)) {
      // the lid: never windows, and never darkened at one end
      const lay = this.lay;
      const fit = this.fit;
      const ao = this.aoMul;
      const r = this.r;
      const g = this.g;
      const b = this.b;
      const mode = this.mode;
      this.fit = false;
      this.aoMul = 1;
      if (this.capLay >= 0) this.lay = this.capLay;
      else if (fit) this.lay = 0;
      if (this.capHex >= 0) this.ink(this.capHex);
      if (fit || this.capLay >= 0) this.mode = 0;
      this.uvs(0, 0, w / 4, d / 4);
      if (faces & T) this.raw(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0);
      if (faces & D) this.raw(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
      this.lay = lay;
      this.fit = fit;
      this.aoMul = ao;
      this.r = r;
      this.g = g;
      this.b = b;
      this.mode = mode;
    }
    return this;
  }

  /** Four leaning sides between a rectangle at y0 and another at y1, with a lid: hips, crowns, mansards, hoppers. */
  taper(x0: number, z0: number, x1: number, z1: number, y0: number, X0: number, Z0: number, X1: number, Z1: number, y1: number, lid = true): this {
    const h = y1 - y0;
    this.span(x1 - x0, Math.hypot(h, Z1 - z1));
    this.raw(x0, y0, z1, x1, y0, z1, X1, y1, Z1, X0, y1, Z1);
    this.span(x1 - x0, Math.hypot(h, Z0 - z0));
    this.raw(x1, y0, z0, x0, y0, z0, X0, y1, Z0, X1, y1, Z0);
    this.span(z1 - z0, Math.hypot(h, X1 - x1));
    this.raw(x1, y0, z1, x1, y0, z0, X1, y1, Z0, X1, y1, Z1);
    this.span(z1 - z0, Math.hypot(h, X0 - x0));
    this.raw(x0, y0, z0, x0, y0, z1, X0, y1, Z1, X0, y1, Z0);
    if (lid && X1 - X0 > 0.01 && Z1 - Z0 > 0.01) {
      this.uvs(0, 0, (X1 - X0) / 4, (Z1 - Z0) / 4);
      this.raw(X0, y1, Z1, X1, y1, Z1, X1, y1, Z0, X0, y1, Z0);
    }
    return this;
  }

  /** The two slopes of a pitched roof over a rectangle. alongX: the ridge runs along x. over: how far the eaves stick out. */
  gable(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, alongX: boolean, over = 0.4): this {
    if (alongX) {
      const zm = (z0 + z1) / 2;
      const drop = ((y1 - y0) * over) / ((z1 - z0) / 2);
      const run = Math.hypot(y1 - y0 + drop, (z1 - z0) / 2 + over);
      this.span(x1 - x0 + over * 2, run);
      this.raw(x0 - over, y0 - drop, z1 + over, x1 + over, y0 - drop, z1 + over, x1 + over, y1, zm, x0 - over, y1, zm);
      this.span(x1 - x0 + over * 2, run);
      this.raw(x1 + over, y0 - drop, z0 - over, x0 - over, y0 - drop, z0 - over, x0 - over, y1, zm, x1 + over, y1, zm);
    } else {
      const xm = (x0 + x1) / 2;
      const drop = ((y1 - y0) * over) / ((x1 - x0) / 2);
      const run = Math.hypot(y1 - y0 + drop, (x1 - x0) / 2 + over);
      this.span(z1 - z0 + over * 2, run);
      this.raw(x1 + over, y0 - drop, z1 + over, x1 + over, y0 - drop, z0 - over, xm, y1, z0 - over, xm, y1, z1 + over);
      this.span(z1 - z0 + over * 2, run);
      this.raw(x0 - over, y0 - drop, z0 - over, x0 - over, y0 - drop, z1 + over, xm, y1, z1 + over, xm, y1, z0 - over);
    }
    return this;
  }
  /** The two triangles of wall under a pitched roof. */
  gableEnds(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, alongX: boolean): this {
    if (alongX) {
      const zm = (z0 + z1) / 2;
      this.tri(x1, y0, z1, x1, y0, z0, x1, y1, zm);
      this.tri(x0, y0, z0, x0, y0, z1, x0, y1, zm);
    } else {
      const xm = (x0 + x1) / 2;
      this.tri(x0, y0, z1, x1, y0, z1, xm, y1, z1);
      this.tri(x1, y0, z0, x0, y0, z0, xm, y1, z0);
    }
    return this;
  }

  /** A drum or a cone standing at (cx, cz): radius r0 at y0 and r1 at y1, with smooth sides. */
  drum(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, segs = 12, lid = true): this {
    const buf = this.buf;
    buf.room((segs + 1) * 2 + (lid ? segs + 1 : 0), segs * 6 + (lid ? segs * 3 : 0));
    const round = Math.PI * (r0 + r1);
    let cols = round / this.su;
    let rows = (y1 - y0) / this.sv;
    let u0 = 0;
    let v0 = 0;
    if (this.fit) {
      const n = this.faces++;
      u0 = (n * 7) % 16;
      v0 = (n * 5) % 16;
      cols = Math.max(1, Math.round((round * 2) / this.su)) / 2;
      rows = Math.max(1, Math.round(((y1 - y0) * 2) / this.sv)) / 2;
    }
    const slope = (r0 - r1) / Math.max(0.001, y1 - y0);
    const nl = Math.hypot(1, slope);
    const first = buf.nv;
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const sx = Math.sin(a);
      const sz = Math.cos(a);
      const u = u0 + (k / segs) * cols;
      this.vert(cx + sx * r0, y0, cz + sz * r0, sx / nl, slope / nl, sz / nl, u, v0, this.aoMul);
      this.vert(cx + sx * r1, y1, cz + sz * r1, sx / nl, slope / nl, sz / nl, u, v0 + rows, 1);
    }
    for (let k = 0; k < segs; k++) {
      const i = first + k * 2;
      buf.idx[buf.ni++] = i;
      buf.idx[buf.ni++] = i + 2;
      buf.idx[buf.ni++] = i + 3;
      buf.idx[buf.ni++] = i;
      buf.idx[buf.ni++] = i + 3;
      buf.idx[buf.ni++] = i + 1;
    }
    if (lid && r1 > 0.01) {
      const lay = this.lay;
      const mode = this.mode;
      if (this.fit) {
        this.lay = this.capLay >= 0 ? this.capLay : 0;
        this.mode = 0;
      }
      const centre = this.vert(cx, y1, cz, 0, 1, 0, 0.5, 0.5, 1);
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        this.vert(cx + Math.sin(a) * r1, y1, cz + Math.cos(a) * r1, 0, 1, 0, 0.5 + Math.sin(a) * 0.5, 0.5 + Math.cos(a) * 0.5, 1);
      }
      for (let k = 0; k < segs; k++) {
        buf.idx[buf.ni++] = centre;
        buf.idx[buf.ni++] = centre + 1 + k;
        buf.idx[buf.ni++] = centre + 1 + ((k + 1) % segs);
      }
      this.lay = lay;
      this.mode = mode;
    }
    return this;
  }

  /** A square bar from a to b, t thick: cranes, masts, rails, spokes. No end caps. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number): this {
    let dx = bx - ax;
    let dy = by - ay;
    let dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    // two directions square to the bar: one level where it can be, the other square to both
    let px = -dz;
    let py = 0;
    let pz = dx;
    const pl = Math.hypot(px, pz);
    if (pl < 0.001) {
      px = 1;
      pz = 0;
    } else {
      px /= pl;
      pz /= pl;
    }
    const qx = dy * pz - dz * py;
    const qy = dz * px - dx * pz;
    const qz = dx * py - dy * px;
    const h = t / 2;
    px *= h;
    pz *= h;
    py = 0;
    const sx = qx * h;
    const sy = qy * h;
    const sz = qz * h;
    // corners round the bar: +p+q, -p+q, -p-q, +p-q
    const ox = [px + sx, -px + sx, -px - sx, px - sx];
    const oy = [sy, sy, -sy, -sy];
    const oz = [pz + sz, -pz + sz, -pz - sz, pz - sz];
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      this.uvs(0, 0, t / this.su, len / this.sv);
      this.raw(ax + ox[k], ay + oy[k], az + oz[k], ax + ox[n], ay + oy[n], az + oz[n], bx + ox[n], by + oy[n], bz + oz[n], bx + ox[k], by + oy[k], bz + oz[k]);
    }
    return this;
  }

  /** A sign: one strip of one layer of the sign pictures, on a standing board from a to b (face to the right of that walk). */
  sign(layer: number, v0: number, v1: number, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, strength = 1): this {
    const lay = this.lay;
    const mode = this.mode;
    const ao = this.aoMul;
    const r = this.r;
    const g = this.g;
    const b = this.b;
    this.lay = layer;
    this.mode = glowSign(strength);
    this.aoMul = 1;
    this.r = this.g = this.b = 255;
    this.uvs(0, v0, 1, v1);
    this.raw(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    this.lay = lay;
    this.mode = mode;
    this.aoMul = ao;
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
}
