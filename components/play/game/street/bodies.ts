/**
 * What happens to a piece of furniture that is hit: it becomes a small rigid body, a box that flies, spins, bounces on
 * its corners and comes to rest. Later, when nobody is looking, it stands in its old place again.
 */
import * as THREE from "three";
import { SEA } from "../config";
import type { Game } from "../types";
import type { Field, Item } from "./field";

interface Body {
  item: Item | null;
  /** middle of the box, and how it is turned */
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
  readonly v: THREE.Vector3;
  readonly w: THREE.Vector3;
  readonly half: THREE.Vector3;
  readonly home: Float32Array;
  scale: number;
  tall: number;
  still: number;
  age: number;
  restAt: number;
  hitAt: number;
  sunk: boolean;
}
const PULL = 21;
const BOUNCE = 0.34;
const GRIP = 0.55;
/** So many pieces can be out of place at once; then the one that has lain longest goes home early. */
const MOST = 96;
const HOME_AFTER = 24;
/** The second number of a lamp that is out (see material.ts). */
export const OUT = -2;

const r = new THREE.Vector3();
const point = new THREE.Vector3();
const push = new THREE.Vector3();
const turn = new THREE.Vector3();
const dq = new THREE.Quaternion();
const mat = new THREE.Matrix4();
const foot = new THREE.Vector3();
const size = new THREE.Vector3();
const spot = { x: 0, z: 0 };

export class Bodies {
  readonly live: Body[] = [];
  private readonly spare: Body[] = [];
  private tick = 0;

  constructor(
    private readonly g: Game,
    private readonly field: Field,
  ) {}

  of(item: Item): Body | undefined {
    return this.live.find((b) => b.item === item);
  }

  private take(item: Item): Body {
    if (this.live.length >= MOST) {
      let oldest: Body | null = null;
      for (const b of this.live) if (b.item?.state === "rest" && !b.item.added && (!oldest || b.restAt < oldest.restAt)) oldest = b;
      if (oldest) this.restore(oldest);
    }
    const b: Body = this.spare.pop() ?? {
      item: null,
      p: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      v: new THREE.Vector3(),
      w: new THREE.Vector3(),
      half: new THREE.Vector3(),
      home: new Float32Array(16),
      scale: 1,
      tall: 1,
      still: 0,
      age: 0,
      restAt: 0,
      hitAt: 0,
      sunk: false,
    };
    const m = item.matrix;
    b.item = item;
    b.home.set(m);
    b.scale = Math.hypot(m[0], m[2]);
    b.tall = Math.hypot(m[4], m[5], m[6]);
    const [hx, hy, hz] = item.kind.spec.half;
    b.half.set(hx * b.scale, hy * b.tall, hz * b.scale);
    b.q.setFromAxisAngle(r.set(0, 1, 0), item.heading);
    b.p.set(m[12], m[13] + b.half.y, m[14]);
    b.age = b.still = 0;
    b.sunk = false;
    this.live.push(b);
    return b;
  }

  /** Sends a piece off with a velocity; spin is in radians a second. */
  launch(item: Item, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number) {
    let b = this.of(item);
    if (item.state !== "fly") {
      if (!b) b = this.take(item);
      this.field.leave(item);
      item.state = "fly";
      item.kind.flying.push(item);
      this.field.dirty = true;
    }
    if (!b) return;
    b.v.set(vx, vy, vz);
    b.w.set(sx, sy, sz);
    b.still = b.age = 0;
    b.hitAt = this.g.time;
  }
  /** Seconds since a piece in the air was last struck: a car that stays in contact strikes it once. */
  since(item: Item) {
    const b = this.of(item);
    return b ? this.g.time - b.hitAt : Infinity;
  }

  private settle(b: Body) {
    const item = b.item;
    if (!item) return;
    const list = item.kind.flying;
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
    item.state = "rest";
    item.x = b.p.x;
    item.z = b.p.z;
    b.restAt = this.g.time;
    if (!b.sunk) this.field.enter(item);
    this.field.dirty = true;
  }
  /** Back where it belongs, standing. */
  private restore(b: Body) {
    const item = b.item;
    const i = this.live.indexOf(b);
    if (i >= 0) this.live.splice(i, 1);
    this.spare.push(b);
    b.item = null;
    if (!item) return;
    if (item.state === "fly") {
      const k = item.kind.flying.indexOf(item);
      if (k >= 0) item.kind.flying.splice(k, 1);
    } else this.field.leave(item);
    item.matrix.set(b.home);
    item.x = item.homeX;
    item.z = item.homeZ;
    item.state = "stand";
    if (item.b === OUT) item.b = -1;
    this.field.enter(item);
  }
  /** Lets go of a piece that is being taken away for good. */
  forget(item: Item) {
    const b = this.of(item);
    if (!b) return;
    const k = item.kind.flying.indexOf(item);
    if (k >= 0) item.kind.flying.splice(k, 1);
    this.live.splice(this.live.indexOf(b), 1);
    b.item = null;
    this.spare.push(b);
  }

  private step(b: Body, dt: number) {
    const g = this.g;
    const { p, q, v, w, half } = b;
    v.y -= PULL * dt;
    p.addScaledVector(v, dt);
    const spin = w.length();
    if (spin > 1e-4) q.premultiply(dq.setFromAxisAngle(turn.copy(w).multiplyScalar(1 / spin), spin * dt)).normalize();
    // fences and walls
    const speed = Math.hypot(v.x, v.z);
    if (speed > 0.8) {
      spot.x = p.x;
      spot.z = p.z;
      const wall = g.physics.resolve(spot, Math.min(half.x, half.z, 0.4), p.y - 0.2, 0);
      if (wall) {
        p.x = spot.x;
        p.z = spot.z;
        const into = v.x * wall.nx + v.z * wall.nz;
        if (into < 0) {
          v.x -= wall.nx * into * 1.4;
          v.z -= wall.nz * into * 1.4;
          w.multiplyScalar(0.7);
        }
      }
    }
    if (g.world.isWater(p.x, p.z) && p.y < 0.4) {
      if (!b.sunk && p.y < SEA) {
        b.sunk = true;
        g.fx.splash(p.x, p.z, 0.8);
      }
      if (b.sunk) {
        // it goes down slowly
        v.multiplyScalar(Math.exp(-3 * dt));
        v.y = Math.max(v.y, -1.4);
        w.multiplyScalar(Math.exp(-2 * dt));
      }
      return p.y < SEA - 3;
    }
    const floor = g.world.ground(p.x, p.z);
    if (p.y - half.length() > floor) return false;
    // the corners that are in the ground each push back
    const inertia = (half.lengthSq() * 2) / 9;
    let deepest = 0;
    let touching = 0;
    for (let i = 0; i < 8; i++) {
      r.set(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z).applyQuaternion(q);
      const deep = floor - (p.y + r.y);
      if (deep <= 0) continue;
      touching++;
      deepest = Math.max(deepest, deep);
      point.crossVectors(w, r).add(v);
      if (point.y >= 0) continue;
      // along the normal
      const arm = (r.x * r.x + r.z * r.z) / inertia;
      const hard = (-(1 + (point.y < -1.6 ? BOUNCE : 0)) * point.y) / (1 + arm);
      push.set(0, hard, 0);
      // and against the slide
      const slide = Math.hypot(point.x, point.z);
      if (slide > 1e-3) {
        const drag = Math.min(GRIP * hard, slide / (1 + r.lengthSq() / inertia));
        push.x = (-point.x / slide) * drag;
        push.z = (-point.z / slide) * drag;
      }
      v.add(push);
      w.addScaledVector(turn.crossVectors(r, push), 1 / inertia);
    }
    if (touching) {
      p.y += deepest * 0.85;
      const calm = Math.exp(-2.4 * dt);
      w.multiplyScalar(calm);
      v.x *= calm;
      v.z *= calm;
      if (v.lengthSq() < 0.28 && w.lengthSq() < 0.9 * (1 + 0.1 / inertia)) b.still += dt;
      else b.still = 0;
      if (b.still > 0.3) return true;
    }
    return b.age > 9;
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i];
      if (b.item?.state !== "fly") continue;
      b.age += dt;
      const n = dt > 0.018 ? 2 : 1;
      let over = false;
      for (let k = 0; k < n && !over; k++) over = this.step(b, dt / n);
      foot.set(0, -b.half.y, 0).applyQuaternion(b.q).add(b.p);
      mat.compose(foot, b.q, size.set(b.scale, b.tall, b.scale));
      mat.toArray(b.item.matrix);
      b.item.x = b.p.x;
      b.item.z = b.p.z;
      if (over) this.settle(b);
    }
    // now and then: what has lain long enough goes home while the player is away or looks elsewhere
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.7;
    const g = this.g;
    const at = g.player.pos;
    const cam = g.camera;
    cam.getWorldDirection(r);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i];
      const item = b.item;
      if (!item || item.state !== "rest" || item.added || g.time - b.restAt < HOME_AFTER) continue;
      const hidden = (x: number, z: number) => {
        const d = Math.hypot(x - at.x, z - at.z);
        if (d > 130) return true;
        const cx = x - cam.position.x;
        const cz = z - cam.position.z;
        return d > 35 && cx * r.x + cz * r.z < 0;
      };
      if (!hidden(item.x, item.z) || !hidden(item.homeX, item.homeZ)) continue;
      // not into a car that stands there now
      const reach = item.reach + 2.6;
      if (g.vehicles.nearest(item.homeX, item.homeZ, reach)) continue;
      this.restore(b);
    }
  }
}
