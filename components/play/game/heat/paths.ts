/**
 * How a unit finds its way: straight at its goal when nothing stands between, and round by the streets when something
 * does. The traffic part does the driving; what it is given to chase is the next point worth aiming at.
 */
import { LANE } from "../config";
import type { Game, Lane, Pose, Vec2 } from "../types";

/** How far ahead a unit may aim, in metres: further than this the line is not worth testing. */
const REACH = 95;
/** Turning round in the road costs this many metres when two ways are compared. */
const ABOUT = 45;

export interface Paths {
  /** A car can drive from a to b in a straight line: no wall, no water, no ramp. */
  open(ax: number, az: number, bx: number, bz: number): boolean;
  /** The way by road, in the left lane: the first point is where it starts, the last the goal. */
  way(x: number, z: number, heading: number, gx: number, gz: number): Vec2[];
  length(path: readonly Vec2[]): number;
  /** The furthest point of a way that can be aimed at from (x, z), not before from. */
  next(path: readonly Vec2[], from: number, x: number, z: number): number;
  /** A place on the road the given distance ahead, going straight on at the junctions. In the middle of the road; null where the road ends. */
  onward(x: number, z: number, heading: number, metres: number): Pose | null;
  /** The middle of every bridge. */
  readonly bridges: readonly Pose[];
}

export function createPaths(g: Game): Paths {
  const { roads } = g.world;

  const open: Paths["open"] = (ax, az, bx, bz) => {
    const dx = bx - ax;
    const dz = bz - az;
    const long = Math.hypot(dx, dz);
    if (long < 0.5) return true;
    const steps = Math.ceil(long / 5);
    for (let i = 1; i <= steps; i++) {
      const x = ax + (dx * i) / steps;
      const z = az + (dz * i) / steps;
      // the physics know nothing of water, and nobody follows over a ramp
      if (g.world.isWater(x, z) || g.world.ground(x, z) > 0.25) return false;
    }
    // once for each side of the car, a little wider than it is
    const ox = (dz / long) * 1.2;
    const oz = (-dx / long) * 1.2;
    return g.physics.clear(ax + ox, az + oz, bx + ox, bz + oz, 0.35) && g.physics.clear(ax - ox, az - oz, bx - ox, bz - oz, 0.35);
  };

  /** The lane that runs the other way beside this one. */
  const beside = (lane: Lane): Lane | null => {
    for (const id of roads.nodes[lane.to].out) if (roads.lanes[id].to === lane.from && Math.cos(roads.lanes[id].heading - lane.heading) < -0.9) return roads.lanes[id];
    return null;
  };
  const length: Paths["length"] = (path) => {
    let sum = 0;
    for (let i = 1; i < path.length; i++) sum += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    return sum;
  };
  const along = (lane: Lane, x: number, z: number): Vec2 => {
    const t = Math.min(0.97, Math.max(0.03, ((x - lane.ax) * (lane.bx - lane.ax) + (z - lane.az) * (lane.bz - lane.az)) / Math.max(1, lane.length * lane.length)));
    return { x: lane.ax + (lane.bx - lane.ax) * t, z: lane.az + (lane.bz - lane.az) * t };
  };
  /** The graph gives the middles of the junctions: this moves each to where the left lanes of the two streets cross. */
  const keepLeft = (path: Vec2[]) => {
    const out: Vec2[] = [path[0]];
    for (let i = 1; i < path.length - 1; i++) {
      let x = path[i].x;
      let z = path[i].z;
      const inX = path[i].x - path[i - 1].x;
      const inZ = path[i].z - path[i - 1].z;
      const outX = path[i + 1].x - path[i].x;
      const outZ = path[i + 1].z - path[i].z;
      // streets run along the axes, so each leg moves the point on the axis it does not run along
      const alongX = Math.abs(inX) > Math.abs(inZ);
      const onX = Math.abs(outX) > Math.abs(outZ);
      if (alongX) z -= Math.sign(inX) * LANE;
      else x += Math.sign(inZ) * LANE;
      if (onX !== alongX) {
        if (onX) z -= Math.sign(outX) * LANE;
        else x += Math.sign(outZ) * LANE;
      }
      out.push({ x, z });
    }
    out.push(path[path.length - 1]);
    return out;
  };

  const way: Paths["way"] = (x, z, heading, gx, gz) => {
    const near = roads.nearestLane(x, z);
    if (!near) return [];
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const other = beside(near.lane);
    const withIt = Math.cos(near.lane.heading - heading) >= 0;
    const fore = withIt ? near.lane : (other ?? near.lane);
    const back = withIt ? other : near.lane;
    const a = along(fore, x, z);
    let best = roads.route(a.x, a.z, gx, gz);
    // the other direction is only worth a look when the goal is not ahead
    if (back && ((gx - x) * sin + (gz - z) * cos < 20 || !best.length)) {
      const b = along(back, x, z);
      const round = roads.route(b.x, b.z, gx, gz);
      if (round.length && (!best.length || length(round) + ABOUT < length(best))) best = round;
    }
    if (best.length < 2) return [];
    best[0] = { x, z };
    return keepLeft(best);
  };

  const next: Paths["next"] = (path, from, x, z) => {
    const last = path.length - 1;
    for (let i = Math.min(last, from + 3); i > from; i--) {
      if (Math.hypot(path[i].x - x, path[i].z - z) < REACH && open(x, z, path[i].x, path[i].z)) return i;
    }
    return Math.min(from, last);
  };

  const onward: Paths["onward"] = (x, z, heading, metres) => {
    const near = roads.nearestLane(x, z);
    if (!near || near.dist > 9) return null;
    let lane = near.lane;
    let t = near.t;
    if (Math.cos(lane.heading - heading) < 0) {
      const other = beside(lane);
      if (!other) return null;
      lane = other;
      t = 1 - t;
    }
    // a road across the way the player is going says nothing about what is ahead
    if (Math.cos(lane.heading - heading) < 0.6) return null;
    let left = metres + t * lane.length;
    for (let hops = 0; hops < 8; hops++) {
      if (left <= lane.length) {
        // kept clear of the junctions at both ends
        if (lane.length < 26) return null;
        const at = Math.min(lane.length - 11, Math.max(11, left)) / lane.length;
        // from the lane back to the middle of the road
        return {
          x: lane.ax + (lane.bx - lane.ax) * at - Math.cos(lane.heading) * LANE,
          z: lane.az + (lane.bz - lane.az) * at + Math.sin(lane.heading) * LANE,
          heading: lane.heading,
        };
      }
      left -= lane.length + 16;
      let on: Lane | null = null;
      for (const id of lane.next) if (Math.cos(roads.lanes[id].heading - lane.heading) > 0.9) on = roads.lanes[id];
      if (!on) return null;
      lane = on;
      if (left < 0) left = 0;
    }
    return null;
  };

  const bridges: Pose[] = [];
  for (const lane of roads.lanes) {
    // one direction of each road is enough
    if (lane.from > lane.to) continue;
    const n = Math.ceil(lane.length / 4);
    let first = -1;
    for (let i = 0; i <= n + 1; i++) {
      const t = i / n;
      const wet = i <= n && g.world.tile(lane.ax + (lane.bx - lane.ax) * t, lane.az + (lane.bz - lane.az) * t) === "bridge";
      if (wet && first < 0) first = i;
      if (wet || first < 0) continue;
      const at = (first + i - 1) / 2 / n;
      bridges.push({
        x: lane.ax + (lane.bx - lane.ax) * at - Math.cos(lane.heading) * LANE,
        z: lane.az + (lane.bz - lane.az) * at + Math.sin(lane.heading) * LANE,
        heading: lane.heading,
      });
      first = -1;
    }
  }

  return { open, way, length, next, onward, bridges };
}
