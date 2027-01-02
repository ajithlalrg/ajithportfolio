/** The camera on foot: over Kit's shoulder, turned by the look input, kept out of walls. */
import * as THREE from "three";
import { SEA } from "../config";
import type { Game } from "../types";
import { clamp, clamp01, damp, turn } from "../util";
import { Spring, clearTo, sight, type View } from "./rig";

/** The three distances the view key steps through: normal, wide, close. */
const VIEWS = [
  { dist: 4.5, side: 0.75, up: 1.55, fov: 58 },
  { dist: 7, side: 0.6, up: 1.7, fov: 60 },
  { dist: 2.9, side: 0.7, up: 1.5, fov: 56 },
];
/**
 * An upright phone sees a narrow slice: at the same distance Kit fills the left half of it and is cut by the edge.
 * So there the camera stands further back and the shoulder comes in.
 */
const UPRIGHT_BACK = 1.4;
const UPRIGHT_SIDE = 0.66;
/** The view looks a little down by itself, and may be tilted between these (radians, up is positive). */
const REST = -0.16;
const DOWN = -1.15;
const UP = 0.6;
/** After this long without a look, a running Kit pulls the camera back behind. */
const PATIENCE = 0.9;
/** How fast it comes round, in radians a second, when Kit runs straight across the view. */
const COME_ROUND = 1;
/** Never nearer to a wall than this, nor nearer to Kit than that. */
const OFF_WALL = 0.3;
const NEAREST = 0.55;
/** Squeezed nearer than this, the camera rises to look over Kit's head instead of into the back of it. */
const OVERHEAD = 1.7;
/**
 * Feelers to either side of the line of sight, as [angle, weight]: a wall that one of them finds is about to be in
 * the way, and the camera starts to come in before it is, so that rounding a corner is a glide and not a cut.
 */
const FEELERS: readonly (readonly [number, number])[] = [
  [0.35, 0.7],
  [-0.35, 0.7],
  [0.75, 0.35],
  [-0.75, 0.35],
];
/** Moved further than this in one frame: Kit was put somewhere else, and the camera goes along at once. */
const JUMP = 12;

export function createFoot(g: Game) {
  let view = 0;
  let yaw = 0;
  let pitch = REST;
  let quiet = 9;
  let dist = VIEWS[0].dist;
  let side = VIEWS[0].side;
  let fov = VIEWS[0].fov;
  let placed = false;
  let lastY = 0;
  let fall = 0;
  let grounded = true;
  const pivot = new THREE.Vector3();
  /** the knees give when Kit lands, and the camera with them */
  const dip = new Spring(13, 0.55);

  return {
    get yaw() {
      return yaw;
    },
    cycle() {
      view = (view + 1) % VIEWS.length;
    },
    /** Takes over from another behaviour. facing: keep looking this way (the driver steps out); null: start behind Kit. */
    enter(facing: number | null) {
      placed = false;
      yaw = facing ?? g.player.heading;
      pitch = REST;
      quiet = 0;
    },
    /** Writes the view. True when the camera had to jump (Kit was moved), so that nothing is smoothed across it. */
    update(dt: number, out: View): boolean {
      const p = g.player;
      const input = g.input;
      const v = VIEWS[view];
      const upright = g.camera.aspect < 1;
      const vDist = upright ? v.dist * UPRIGHT_BACK : v.dist;
      const vSide = upright ? v.side * UPRIGHT_SIDE : v.side;
      const hx = p.pos.x;
      const hy = p.pos.y + v.up;
      const hz = p.pos.z;

      const moved = !placed || (pivot.x - hx) ** 2 + (pivot.z - hz) ** 2 > JUMP * JUMP || Math.abs(pivot.y - hy) > JUMP;
      if (moved) {
        if (placed) {
          yaw = p.heading;
          pitch = REST;
        }
        placed = true;
        pivot.set(hx, hy, hz);
        dist = vDist;
        side = vSide;
        lastY = p.pos.y;
        fall = 0;
        dip.reset();
      } else {
        // firm across the ground, softer up and down: a jump is seen leaving the floor
        pivot.x = damp(pivot.x, hx, 22, dt);
        pivot.z = damp(pivot.z, hz, 22, dt);
        pivot.y = damp(pivot.y, hy, p.grounded ? 12 : 7, dt);
      }

      if (dt > 0) {
        const vy = (p.pos.y - lastY) / dt;
        if (p.grounded && !grounded && fall < -5) dip.kick(fall * 0.3);
        if (!p.grounded) fall = vy;
        grounded = p.grounded;
        lastY = p.pos.y;
      }

      const speed = Math.abs(p.speed);
      if (input.lookX !== 0 || input.lookY !== 0) {
        yaw -= input.lookX;
        pitch = clamp(pitch + input.lookY, DOWN, UP);
        quiet = 0;
      } else quiet += dt;
      if (quiet > PATIENCE && speed > 1.5 && !p.frozen) {
        // comes in gently, and not at all when Kit runs straight at the camera: then the player means to
        const ease = clamp01((quiet - PATIENCE) / 0.7);
        yaw += Math.sin(turn(yaw, p.heading)) * COME_ROUND * ease * Math.min(1, speed / 5) * dt;
        pitch = damp(pitch, REST, 0.9 * ease, dt);
      }
      if (yaw > Math.PI * 64 || yaw < -Math.PI * 64) yaw = turn(0, yaw);

      const running = speed > 5.5;
      const cp = Math.cos(pitch);
      const fx = Math.sin(yaw) * cp;
      const fy = Math.sin(pitch);
      const fz = Math.cos(yaw) * cp;
      // right of the view: the camera sits over that shoulder, which leaves the middle of the picture free
      const rx = -Math.cos(yaw);
      const rz = Math.sin(yaw);

      // with a wall at Kit's right there is no room for the shoulder
      const roomSide = sight(g.physics, pivot.x, pivot.y, pivot.z, pivot.x + rx * (vSide + OFF_WALL), pivot.y, pivot.z + rz * (vSide + OFF_WALL));
      const sideWant = roomSide >= 1 ? vSide : Math.max(0, (vSide + OFF_WALL) * roomSide - OFF_WALL);
      side = sideWant < side ? damp(side, sideWant, 30, dt) : damp(side, sideWant, 5, dt);

      const ox = pivot.x + rx * side;
      const oy = pivot.y + dip.update(dt);
      const oz = pivot.z + rz * side;
      const want = vDist + (running ? 0.4 : 0);
      const room = sight(g.physics, ox, oy, oz, ox - fx * want, oy - fy * want, oz - fz * want);
      // off the wall by a hand's width, and where there is no room even for that, most of the way to it
      const hard = room >= 1 ? want : Math.max(Math.min(NEAREST, want * room * 0.75), want * room - OFF_WALL);
      let soft = hard;
      for (const [angle, weight] of FEELERS) {
        const a = yaw + angle;
        let free = clearTo(g.physics, ox, oy, oz, ox - Math.sin(a) * cp * want, oy - fy * want, oz - Math.cos(a) * cp * want);
        if (free >= 1) continue;
        // a wall is also there a little further round; a lamp post is not, and is nothing to duck for
        const b = yaw + angle * 1.3;
        free = Math.max(free, clearTo(g.physics, ox, oy, oz, ox - Math.sin(b) * cp * want, oy - fy * want, oz - Math.cos(b) * cp * want));
        if (free < 1) soft = Math.min(soft, want + (want * free - want) * weight);
      }
      // in at once when the wall is really there, so that it is never seen from inside; out again slowly, so that it does not pump
      if (hard < dist) dist = hard;
      dist = damp(dist, soft, soft < dist ? 9 : 3.5, dt);

      const cx = ox - fx * dist;
      const cz = oz - fz * dist;
      let cy = oy - fy * dist + clamp01((OVERHEAD - dist) / 1.1) * 0.6;
      const floor = Math.max(g.physics.support(cx, cz, cy, 0.4), SEA + 0.2);
      if (cy < floor + 0.3) cy = floor + 0.3;

      out.pos.set(cx, cy, cz);
      out.look.set(cx + fx * 12, cy + fy * 12, cz + fz * 12);
      fov = damp(fov, v.fov + (running ? 7 : 0), 5, dt);
      out.fov = fov;
      out.roll = 0;
      return moved;
    },
  };
}
