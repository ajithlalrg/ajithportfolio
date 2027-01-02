/**
 * Every piece of street furniture: where it stands, and the meshes that draw it. Each kind is one instanced mesh. The
 * pieces themselves live in a table sorted by squares of the map; when the view has moved a little, the ones worth
 * seeing are copied into the meshes, the nearest first, so that the shadow map can stop after those.
 */
import * as THREE from "three";
import type { Game } from "../types";
import { clamp01 } from "../util";
import type { StreetMaterial } from "./material";
import type { KindSpec } from "./models";
import { Shape } from "./shape";

const CELL = 64;
const CELLS = 24;
const ORIGIN = -CELL * (CELLS / 2);
/** Squares for looking up what is near a point. */
const NEAR = 16;
/** Shadows are worth their cost this far out: those of tall things, and those of what reaches to the knee. */
const SHADE = 78;
const SHADE_LOW = 34;
const LOW = 1.2;
/** Past this the plainer model does, where a kind has one; and past FAR nothing is drawn, whatever the quality. */
const PLAIN = 85;
const FAR = 470;
const FEW = 12;

export interface Item {
  readonly kind: Kind;
  /** where it is now: its foot, for a standing piece */
  x: number;
  z: number;
  readonly homeX: number;
  readonly homeZ: number;
  readonly heading: number;
  readonly matrix: Float32Array;
  readonly tint: readonly [number, number, number];
  a: number;
  b: number;
  state: "stand" | "fly" | "rest" | "gone";
  /** placed by a ticket: it is never put back by itself */
  readonly added: boolean;
  /** how far it reaches from its middle, lying or standing */
  reach: number;
  cell: number;
  near: number;
}
export interface Kind {
  readonly name: string;
  readonly spec: KindSpec;
  readonly mesh: THREE.InstancedMesh;
  readonly triangles: number;
  tints: THREE.InstancedBufferAttribute;
  data: THREE.InstancedBufferAttribute;
  /** the distance this kind is drawn to now */
  far: number;
  total: number;
  /** pieces in the air: always the first ones in the mesh */
  readonly flying: Item[];
  /** scratch for a refill */
  count: number;
  close: number;
  /** how far out it throws a shadow */
  readonly shade: number;
  readonly rest: Item[];
  /** the same pieces from far away */
  plain: Kind | null;
}

const view = new THREE.PerspectiveCamera();
const frustum = new THREE.Frustum();
const clip = new THREE.Matrix4();
const ball = new THREE.Sphere();
const look = new THREE.Vector3();

export class Field {
  readonly kinds = new Map<string, Kind>();
  readonly items: Item[] = [];
  private readonly cells: Item[][] = Array.from({ length: CELLS * CELLS }, () => []);
  private readonly grid = new Map<number, Item[]>();
  /** something changed: fill the meshes again at once */
  dirty = true;
  /** called after each refill with the pieces that are drawn and throw light */
  onLights: (lights: readonly Item[]) => void = () => {};
  private readonly lights: Item[] = [];
  private readonly at = new THREE.Vector3(1e9, 0, 0);
  private readonly dir = new THREE.Vector3();
  private cosTurn = 0;

  constructor(
    private readonly g: Game,
    private readonly mat: StreetMaterial,
    private readonly root: THREE.Object3D,
  ) {
    this.cosTurn = Math.cos(0.055);
  }

  define(name: string, spec: KindSpec): Kind {
    const shape = new Shape();
    spec.build(shape);
    const geo = shape.build();
    const mesh = new THREE.InstancedMesh(geo, this.mat.material, 0);
    mesh.name = `street ${name}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = !!spec.cast && this.g.quality.shadows;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    const kind: Kind = {
      name,
      spec,
      mesh,
      triangles: shape.triangles,
      tints: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
      data: new THREE.InstancedBufferAttribute(new Float32Array(0), 2),
      far: 0,
      total: 0,
      flying: [],
      count: 0,
      close: 0,
      shade: spec.half[1] * 2 < LOW ? SHADE_LOW : SHADE,
      rest: [],
      plain: null,
    };
    // only what stands near throws a shadow: those are the first in the mesh
    let all = 0;
    mesh.onBeforeShadow = () => {
      all = mesh.count;
      mesh.count = kind.close;
    };
    mesh.onAfterShadow = () => {
      mesh.count = all;
    };
    this.kinds.set(name, kind);
    this.root.add(mesh);
    // no shadow: the shadow map ends before the plain models begin
    if (spec.far) kind.plain = this.define(`${name} far`, { ...spec, build: spec.far, far: undefined, cast: false });
    return kind;
  }

  /** Makes room in a kind's mesh for everything that exists of it. */
  private room(kind: Kind) {
    const size = kind.mesh.instanceMatrix.count;
    if (kind.total <= size) return;
    const n = Math.ceil(kind.total * 1.25) + 8;
    const old = kind.mesh;
    // the old buffers go with their geometry's next upload: tell the renderer to let go of them
    old.dispose();
    old.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    kind.tints = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    kind.data = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    old.geometry.dispose();
    old.geometry.setAttribute("iTint", kind.tints);
    old.geometry.setAttribute("iData", kind.data);
  }

  add(name: string, x: number, y: number, z: number, heading: number, opts: { tint?: readonly [number, number, number]; a?: number; b?: number; scale?: number; tall?: number; added?: boolean } = {}): Item | null {
    const kind = this.kinds.get(name);
    if (!kind) return null;
    const s = opts.scale ?? 1;
    const t = s * (opts.tall ?? 1);
    const c = Math.cos(heading) * s;
    const n = Math.sin(heading) * s;
    const [hx, , hz] = kind.spec.half;
    const item: Item = {
      kind,
      x,
      z,
      homeX: x,
      homeZ: z,
      heading,
      matrix: new Float32Array([c, 0, -n, 0, 0, t, 0, 0, n, 0, c, 0, x, y, z, 1]),
      tint: opts.tint ?? [1, 1, 1],
      a: opts.a ?? -1,
      b: opts.b ?? -1,
      state: "stand",
      added: !!opts.added,
      reach: Math.max(hx, hz),
      cell: -1,
      near: 0,
    };
    kind.total++;
    this.items.push(item);
    this.enter(item);
    this.dirty = true;
    return item;
  }

  private cellOf(x: number, z: number) {
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor((x - ORIGIN) / CELL)));
    const j = Math.min(CELLS - 1, Math.max(0, Math.floor((z - ORIGIN) / CELL)));
    return j * CELLS + i;
  }
  private key(x: number, z: number) {
    return (Math.floor(z / NEAR) + 512) * 1024 + Math.floor(x / NEAR) + 512;
  }
  /** Files a piece under the place it is at now. */
  enter(item: Item) {
    item.cell = this.cellOf(item.x, item.z);
    this.cells[item.cell].push(item);
    item.near = this.key(item.x, item.z);
    const list = this.grid.get(item.near);
    if (list) list.push(item);
    else this.grid.set(item.near, [item]);
    this.dirty = true;
  }
  leave(item: Item) {
    if (item.cell < 0) return;
    const drop = (list: Item[] | undefined) => {
      const i = list?.indexOf(item) ?? -1;
      if (list && i >= 0) {
        list[i] = list[list.length - 1];
        list.pop();
      }
    };
    drop(this.cells[item.cell]);
    drop(this.grid.get(item.near));
    item.cell = -1;
    this.dirty = true;
  }
  erase(item: Item) {
    this.leave(item);
    item.state = "gone";
    item.kind.total--;
    const i = this.items.lastIndexOf(item);
    if (i >= 0) {
      this.items[i] = this.items[this.items.length - 1];
      this.items.pop();
    }
  }

  /** Calls fn for every piece whose middle is within r of a point (a little more may come along: test again). */
  around(x: number, z: number, r: number, fn: (item: Item) => void) {
    const x1 = Math.floor((x + r) / NEAR);
    const z1 = Math.floor((z + r) / NEAR);
    for (let cz = Math.floor((z - r) / NEAR); cz <= z1; cz++) {
      for (let cx = Math.floor((x - r) / NEAR); cx <= x1; cx++) {
        const list = this.grid.get((cz + 512) * 1024 + cx + 512);
        // backwards, because fn may take the piece out of the list
        if (list) for (let i = list.length - 1; i >= 0; i--) if (i < list.length) fn(list[i]);
      }
    }
  }

  private put(kind: Kind, item: Item, i: number, scale: number) {
    const to = kind.mesh.instanceMatrix.array;
    const m = item.matrix;
    const o = i * 16;
    for (let k = 0; k < 12; k++) to[o + k] = m[k] * scale;
    to[o + 12] = m[12];
    to[o + 13] = m[13];
    to[o + 14] = m[14];
    to[o + 15] = 1;
    const tints = kind.tints.array;
    tints[i * 3] = item.tint[0];
    tints[i * 3 + 1] = item.tint[1];
    tints[i * 3 + 2] = item.tint[2];
    const data = kind.data.array;
    data[i * 2] = item.a;
    data[i * 2 + 1] = item.b;
  }
  private upload(attribute: THREE.BufferAttribute, count: number) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  /** Once a frame: the meshes are filled again when the view has changed enough, and pieces in the air every time. */
  update() {
    const g = this.g;
    const cam = g.camera;
    cam.getWorldDirection(look);
    const p = cam.position;
    if (this.dirty || p.distanceToSquared(this.at) > 6 || look.dot(this.dir) < this.cosTurn) {
      this.at.copy(p);
      this.dir.copy(look);
      this.fill();
      return;
    }
    for (const kind of this.kinds.values()) {
      const n = kind.flying.length;
      if (!n) continue;
      for (let i = 0; i < n; i++) this.put(kind, kind.flying[i], i, 1);
      this.upload(kind.mesh.instanceMatrix, n);
    }
  }

  private fill() {
    const g = this.g;
    const draw = g.quality.drawDistance;
    const p = this.at;
    this.dirty = false;
    this.lights.length = 0;
    let most = 0;
    for (const kind of this.kinds.values()) {
      if (kind.plain) kind.plain.total = kind.total;
      this.room(kind);
      kind.far = Math.min(FAR, kind.spec.reach * draw);
      most = Math.max(most, kind.far);
      kind.count = 0;
      kind.rest.length = 0;
      for (const item of kind.flying) this.put(kind, item, kind.count++, 1);
    }
    // a wider view than the real one, so that nothing is missing at the edges until the next refill
    view.copy(g.camera as THREE.PerspectiveCamera, false);
    view.fov = Math.min(150, g.camera.fov + 16);
    view.aspect = g.camera.aspect * 1.08;
    view.updateProjectionMatrix();
    view.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    const i0 = Math.max(0, Math.floor((p.x - most - ORIGIN) / CELL));
    const i1 = Math.min(CELLS - 1, Math.floor((p.x + most - ORIGIN) / CELL));
    const j0 = Math.max(0, Math.floor((p.z - most - ORIGIN) / CELL));
    const j1 = Math.min(CELLS - 1, Math.floor((p.z + most - ORIGIN) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = this.cells[j * CELLS + i];
        if (!list.length) continue;
        const cx = ORIGIN + (i + 0.5) * CELL;
        const cz = ORIGIN + (j + 0.5) * CELL;
        // the nearest this square can be, and whether it is in view; what is just behind the camera still throws shadows
        const gap = Math.hypot(Math.max(0, Math.abs(cx - p.x) - CELL / 2), Math.max(0, Math.abs(cz - p.z) - CELL / 2));
        if (gap > most) continue;
        ball.center.set(cx, 2, cz);
        ball.radius = CELL * 0.75;
        const seen = frustum.intersectsSphere(ball);
        if (!seen && gap > 30) continue;
        for (const item of list) {
          const kind = item.kind;
          const dx = item.x - p.x;
          const dz = item.z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > kind.far * kind.far) continue;
          if (!seen && d2 > 1400) continue;
          if (kind.spec.pool && item.state === "stand") this.lights.push(item);
          if (d2 < kind.shade * kind.shade) {
            // it grows out of the ground at the limit of its distance, so that nothing pops up
            this.put(kind, item, kind.count++, clamp01((kind.far - Math.sqrt(d2)) / (kind.far * 0.1)));
          } else if (kind.plain && d2 > PLAIN * PLAIN) kind.plain.rest.push(item);
          else kind.rest.push(item);
        }
      }
    }
    // a handful of far ones is not worth a draw call of its own
    for (const kind of this.kinds.values()) {
      const far = kind.plain?.rest;
      if (!far?.length || far.length > FEW) continue;
      for (const item of far) kind.rest.push(item);
      far.length = 0;
    }
    for (const kind of this.kinds.values()) {
      kind.close = kind.count;
      for (const item of kind.rest) this.put(kind, item, kind.count++, clamp01((kind.far - Math.hypot(item.x - p.x, item.z - p.z)) / (kind.far * 0.1)));
      const mesh = kind.mesh;
      mesh.count = kind.count;
      mesh.visible = kind.count > 0;
      if (!kind.count) continue;
      this.upload(mesh.instanceMatrix, kind.count);
      this.upload(kind.tints, kind.count);
      this.upload(kind.data, kind.count);
    }
    this.onLights(this.lights);
  }

  shadows(on: boolean) {
    for (const kind of this.kinds.values()) kind.mesh.castShadow = on && !!kind.spec.cast;
    this.dirty = true;
  }
  dispose() {
    for (const kind of this.kinds.values()) {
      this.root.remove(kind.mesh);
      kind.mesh.geometry.dispose();
      kind.mesh.dispose();
    }
    this.kinds.clear();
    this.items.length = 0;
    this.grid.clear();
    for (const list of this.cells) list.length = 0;
  }
}
