/**
 * Puts together the model of one piece of street furniture from simple solids. A vertex carries, besides its place and
 * colour, four numbers the shared material reads (see material.ts): how much of the piece's own tint it takes, how it
 * glows, how far it sways in the wind, and which of the piece's two signs (if any) is drawn on it.
 */
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type P3 = [number, number, number];
/** Values for Paint.glow: a lamp that follows the night is 0..9; these mean something else. */
export const BLINK = 10;
/** the three lenses of a traffic light: red, amber, green */
export const LENS = 20;

export interface Paint {
  /** 0..1: how much of the tint given to each piece is mixed in */
  tint?: number;
  glow?: number;
  /** metres at the full strength of the wind */
  sway?: number;
  /** the colour at the bottom, when it runs from one to the other */
  under?: string;
  rx?: number;
  ry?: number;
  rz?: number;
  /** faces or sides */
  seg?: number;
  cap?: boolean;
  /** lumps on a ball, as a share of its size */
  rough?: number;
}

const colorA = new THREE.Color();
const colorB = new THREE.Color();
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

export class Shape {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private fx: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  private frame = new THREE.Matrix4();
  private turn = new THREE.Matrix3();

  /** Everything added from now on is placed in this frame. */
  at(x = 0, y = 0, z = 0, ry = 0) {
    this.frame.makeRotationY(ry).setPosition(x, y, z);
    this.turn.getNormalMatrix(this.frame);
    return this;
  }

  private add(geo: THREE.BufferGeometry, color: string, p: Paint) {
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const base = this.pos.length / 3;
    colorA.set(color);
    colorB.set(p.under ?? color);
    geo.computeBoundingBox();
    const box = geo.boundingBox as THREE.Box3;
    const high = Math.max(1e-4, box.max.y - box.min.y);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const t = (v.y - box.min.y) / high;
      this.col.push(colorB.r + (colorA.r - colorB.r) * t, colorB.g + (colorA.g - colorB.g) * t, colorB.b + (colorA.b - colorB.b) * t);
      v.applyMatrix4(this.frame);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, i).applyMatrix3(this.turn).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.fx.push(p.tint ?? 0, p.glow ?? 0, p.sway ?? 0, 0);
      this.uv.push(0, 0);
    }
    const index = geo.getIndex();
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i++) this.idx.push(base + (index ? index.getX(i) : i));
    geo.dispose();
    return this;
  }
  private place(geo: THREE.BufferGeometry, x: number, y: number, z: number, p: Paint) {
    e.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    return geo.applyMatrix4(m4.compose(v.set(x, y, z), q.setFromEuler(e), s.set(1, 1, 1)));
  }

  /** A box: x and z are its middle, y its underside (the turn is about its middle). */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, p: Paint = {}) {
    return this.add(this.place(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, p), color, p);
  }
  /** A drum or a cone standing on y. */
  drum(x: number, y: number, z: number, r0: number, r1: number, h: number, color: string, p: Paint = {}) {
    return this.add(this.place(new THREE.CylinderGeometry(r1, r0, h, p.seg ?? 8, 1, !(p.cap ?? true)), x, y + h / 2, z, p), color, p);
  }
  /** A round bar from a to b. */
  bar(a: P3, b: P3, r: number, color: string, p: Paint = {}, r1 = r) {
    const from = new THREE.Vector3(...a);
    const way = new THREE.Vector3(...b).sub(from);
    const len = way.length();
    const geo = new THREE.CylinderGeometry(r1, r, len, p.seg ?? 5, 1, !(p.cap ?? false));
    q.setFromUnitVectors(UP, way.normalize());
    geo.applyMatrix4(m4.compose(from.addScaledVector(way, len / 2), q, s.set(1, 1, 1)));
    return this.add(geo, color, p);
  }
  /** A ball, squashed to three radii; rough makes it a clump of leaves. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: string, p: Paint = {}, detail = 1) {
    // the smallest balls (bulbs, fruit, flowers) make do with eight faces
    let geo: THREE.BufferGeometry = detail > 0 ? new THREE.IcosahedronGeometry(1, detail) : new THREE.OctahedronGeometry(1, 0);
    geo.deleteAttribute("uv");
    if (detail > 0) geo = mergeVertices(geo, 1e-3);
    const pos = geo.getAttribute("position");
    const rough = p.rough ?? 0;
    if (rough) {
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const k = 1 + rough * (Math.sin(v.x * 7.1 + x * 3 + 1) * Math.sin(v.y * 6.3 + y * 2) + Math.sin(v.z * 8.7 + z * 5) * 0.7);
        pos.setXYZ(i, v.x * k, v.y * k, v.z * k);
      }
    }
    return this.add(geo.applyMatrix4(m4.compose(v.set(x, y, z), q.identity(), s.set(rx, ry, rz))), color, p);
  }
  ring(x: number, y: number, z: number, r: number, tube: number, color: string, p: Paint = {}) {
    return this.add(this.place(new THREE.TorusGeometry(r, tube, 5, p.seg ?? 14).rotateX(Math.PI / 2), x, y, z, p), color, p);
  }
  /** A turned shape: pairs of radius and height, from the bottom up. */
  lathe(x: number, z: number, profile: [number, number][], color: string, p: Paint = {}) {
    const geo = new THREE.LatheGeometry(
      profile.map(([r, h]) => new THREE.Vector2(r, h)),
      p.seg ?? 16,
    );
    if (p.rough) {
      const pos = geo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const a = Math.atan2(v.x, v.z);
        const k = 1 + p.rough * Math.sin(a * 3 + v.y * 2.3) + p.rough * 0.6 * Math.sin(a * 5 - v.y * 4.1);
        pos.setXYZ(i, v.x * k, v.y, v.z * k);
      }
    }
    return this.add(this.place(geo, x, 0, z, p), color, p);
  }
  /** A flat piece with four corners, anticlockwise as seen from its front. */
  quad(a: P3, b: P3, c: P3, d: P3, color: string, p: Paint = {}) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeVertexNormals();
    return this.add(geo, color, p);
  }
  /** A sign: the same four corners (from the bottom left), showing the piece's first or second picture. */
  sign(a: P3, b: P3, c: P3, d: P3, which: 1 | 2, glow = 0) {
    const first = this.pos.length / 3;
    this.quad(a, b, c, d, "#ffffff", { glow });
    [0, 0, 1, 0, 1, 1, 0, 1].forEach((n, i) => (this.uv[first * 2 + i] = n));
    for (let i = 0; i < 4; i++) this.fx[(first + i) * 4 + 3] = which;
    return this;
  }

  get triangles() {
    return this.idx.length / 3;
  }
  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute("aFx", new THREE.Float32BufferAttribute(this.fx, 4));
    geo.setIndex(this.idx);
    return geo;
  }
}
