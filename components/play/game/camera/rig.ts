/** What the camera's behaviours share: the shape of a view, the test for walls in the way, and the shake. */
import type * as THREE from "three";
import type { PhysicsApi } from "../types";

/** Where a behaviour wants the camera this frame. */
export interface View {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** vertical field of view, in degrees */
  fov: number;
  /** a lean about the line of sight: positive tips the top of the picture to the left */
  roll: number;
}

/** Room kept between the line of sight and the top of anything it passes over. */
const OVER = 0.25;
/** Half the width of the lens, near enough: a wall this close to the line of sight would be cut open by it. */
const WHISKER = 0.35;

/**
 * How much of the way from a to b is free of walls: 1 when nothing is in the way.
 * The obstacles are flat shapes with a height, and a ray only tells the first one taller than a given height.
 * So the line is tried at its lowest point first; whatever it meets is then asked again at the height the line
 * really has there, and anything it clears is stepped over.
 */
export function clearTo(physics: PhysicsApi, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  let y = Math.min(ay, by) - 0.1;
  let last = 1;
  for (let i = 0; i < 4; i++) {
    const hit = physics.ray(ax, az, bx, bz, y);
    if (!hit) return 1;
    last = hit.t;
    // a line that comes down towards the camera can be met further on by something lower: the first thing in the way counts
    if (by <= ay) return hit.t;
    const here = ay + (by - ay) * hit.t - OVER;
    if (here <= y) return hit.t;
    y = here;
  }
  return last;
}

/**
 * The same, for a lens rather than a line: three lines side by side, so that the camera also keeps clear of a
 * corner it passes. Something that only the middle line meets is a post or a trunk: thin things like that
 * are looked past, because a camera that ducks in for every lamp post is worse than one that brushes it.
 */
export function sight(physics: PhysicsApi, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const mid = clearTo(physics, ax, ay, az, bx, by, bz);
  if (len < 0.05) return mid;
  const sx = (dz / len) * WHISKER;
  const sz = (-dx / len) * WHISKER;
  const one = clearTo(physics, ax + sx, ay, az + sz, bx + sx, by, bz + sz);
  const two = clearTo(physics, ax - sx, ay, az - sz, bx - sx, by, bz - sz);
  const sides = Math.min(one, two);
  return mid < sides - 0.12 ? sides : Math.min(mid, sides);
}

/** A weight on a spring: it is kicked, swings back and settles. Used for the lurch of a crash and the dip of a landing. */
export class Spring {
  value = 0;
  speed = 0;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  kick(speed: number) {
    this.speed += speed;
  }
  update(dt: number) {
    this.speed += (-this.stiffness * this.stiffness * this.value - 2 * this.damping * this.stiffness * this.speed) * dt;
    this.value += this.speed * dt;
    return this.value;
  }
  reset() {
    this.value = 0;
    this.speed = 0;
  }
}

/** A smooth wobble between -1 and 1 that never quite repeats: two waves that do not fit each other. */
const wobble = (t: number, seed: number) => Math.sin(t * 27 + seed * 12.9) * 0.6 + Math.sin(t * 61 + seed * 4.1) * 0.4;

/**
 * Shake as "trauma": hits add to it, it drains by itself, and the picture shakes with its square, so a small
 * knock is a shiver and a big one throws the view about.
 */
export class Shake {
  trauma = 0;
  /** a level it will not drop below while something keeps rattling (the boost) */
  floor = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  x = 0;
  y = 0;
  private t = 0;

  add(amount: number) {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }
  /** scale: 0 when the player has switched shake off. */
  update(dt: number, scale: number) {
    this.t += dt;
    const level = Math.max(this.trauma, this.floor);
    const s = level * level * scale;
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    if (s <= 0.0001) {
      this.yaw = this.pitch = this.roll = this.x = this.y = 0;
      return;
    }
    const t = this.t;
    this.yaw = s * 0.038 * wobble(t, 1);
    this.pitch = s * 0.034 * wobble(t, 2);
    this.roll = s * 0.045 * wobble(t, 3);
    this.x = s * 0.14 * wobble(t, 4);
    this.y = s * 0.12 * wobble(t, 5);
  }
}
