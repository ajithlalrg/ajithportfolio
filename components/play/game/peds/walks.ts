/**
 * The ways robots walk: the pavements on both sides of every street, joined round the corners and over the zebra
 * crossings. The points are the places where a walker has to make up its mind; a link is the straight way between two.
 */
import { PAVEMENT } from "../config";
import type { Game, Lane, Vec2 } from "../types";

export interface Stop {
  readonly id: number;
  x: number;
  z: number;
  links: Link[];
}
export interface Link {
  from: Stop;
  to: Stop;
  length: number;
  kind: "street" | "corner" | "cross";
  /** for a crossing: the junction it belongs to and the heading of the street it goes over */
  node: number;
  heading: number;
}
export interface Walks {
  readonly stops: Stop[];
  /** one entry for each stretch of pavement along a street, in one direction */
  readonly streets: Link[];
  /** The nearest stop that can be walked to in a straight line (or simply the nearest when none can). */
  nearest(x: number, z: number, y?: number): Stop | null;
  /** A straight walk from a to b meets neither a wall nor water. */
  free(ax: number, az: number, bx: number, bz: number, y?: number): boolean;
  /** The way from a to b by the pavements, without a; empty when there is none. */
  route(ax: number, az: number, bx: number, bz: number): Vec2[];
}

/** From the middle of a junction to the middle of the zebra on each of its streets. */
const ZEBRA = 10.8;
/** Robots keep off the race track: this is the southern shore of its island. */
const TRACK_Z = -410;
/** half the width a robot needs */
const WIDE = 0.34;

export function buildWalks(g: Game): Walks {
  const { nodes, lanes } = g.world.roads;
  const stops: Stop[] = [];
  const streets: Link[] = [];
  const probe = { x: 0, z: 0 };

  const stop = (x: number, z: number): Stop | null => {
    probe.x = x;
    probe.z = z;
    // something may stand on the spot: a little to the side is as good, further off is not
    g.physics.resolve(probe, WIDE, 0, 0.3);
    if (Math.hypot(probe.x - x, probe.z - z) > 1.2 || g.world.isWater(probe.x, probe.z)) return null;
    const s = { id: stops.length, x: probe.x, z: probe.z, links: [] };
    stops.push(s);
    return s;
  };
  const join = (a: Stop | null, b: Stop | null, kind: Link["kind"], node = -1, heading = 0) => {
    if (!a || !b) return;
    const length = Math.hypot(a.x - b.x, a.z - b.z);
    const there: Link = { from: a, to: b, length, kind, node, heading };
    const back: Link = { from: b, to: a, length, kind, node, heading };
    a.links.push(there);
    b.links.push(back);
    if (kind === "street") streets.push(there, back);
  };

  // the two stops where each lane's own side of the street meets the crossings at its ends
  const atStart = new Map<number, Stop | null>();
  const atEnd = new Map<number, Stop | null>();
  const spot = (lane: Lane, end: boolean) => {
    const node = nodes[end ? lane.to : lane.from];
    const other = nodes[end ? lane.from : lane.to];
    const along = Math.min(ZEBRA, Math.hypot(other.x - node.x, other.z - node.z) / 2 - 0.6) * (end ? -1 : 1);
    const s = Math.sin(lane.heading);
    const c = Math.cos(lane.heading);
    return stop(node.x + s * along + c * PAVEMENT, node.z + c * along - s * PAVEMENT);
  };
  const walked = (lane: Lane) => nodes[lane.from].z > TRACK_Z && nodes[lane.to].z > TRACK_Z;
  for (const lane of lanes) {
    if (!walked(lane)) continue;
    const a = spot(lane, false);
    const b = spot(lane, true);
    atStart.set(lane.id, a);
    atEnd.set(lane.id, b);
    join(a, b, "street");
  }
  for (const node of nodes) {
    if (node.z <= TRACK_Z) continue;
    // the streets that leave here, by the way they point: 0 south, 1 east, 2 north, 3 west
    const out: (Lane | null)[] = [null, null, null, null];
    for (const id of node.out) if (walked(lanes[id])) out[Math.round(lanes[id].heading / (Math.PI / 2) + 4) % 4] = lanes[id];
    const back = (lane: Lane) => node.in.find((id) => lanes[id].from === lane.to && lanes[id].to === lane.from && Math.abs(Math.cos(lanes[id].heading) + Math.cos(lane.heading)) < 0.01);
    // corner k lies between street k and street k + 1
    const corner = out.map((_, k) => {
      const h = (k * Math.PI) / 2 + Math.PI / 4;
      const r = PAVEMENT * Math.SQRT2;
      return stop(node.x + Math.sin(h) * r, node.z + Math.cos(h) * r);
    });
    for (let k = 0; k < 4; k++) {
      const lane = out[k];
      const before = corner[(k + 3) % 4];
      const after = corner[k];
      if (!lane) {
        join(before, after, "corner");
        continue;
      }
      // left of a street going away lies the next corner; the pavement across belongs to the lane that comes back
      const left = atStart.get(lane.id) ?? null;
      const id = back(lane);
      const right = id === undefined ? null : (atEnd.get(id) ?? null);
      join(left, after, "corner");
      join(right, before, "corner");
      join(left, right, "cross", node.id, lane.heading);
    }
  }

  const free: Walks["free"] = (ax, az, bx, bz, y = 0) => {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.05) return true;
    const sx = ((bz - az) / length) * WIDE;
    const sz = (-(bx - ax) / length) * WIDE;
    if (!g.physics.clear(ax + sx, az + sz, bx + sx, bz + sz, y + 0.45) || !g.physics.clear(ax - sx, az - sz, bx - sx, bz - sz, y + 0.45)) return false;
    const n = Math.ceil(length / 4);
    for (let k = 1; k <= n; k++) if (g.world.isWater(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return false;
    return true;
  };
  const nearest: Walks["nearest"] = (x, z, y = 0) => {
    const near: { s: Stop; d: number }[] = [];
    for (const s of stops) {
      if (!s.links.length) continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (near.length === 8 && d >= near[7].d) continue;
      let i = near.length;
      while (i > 0 && near[i - 1].d > d) i--;
      near.splice(i, 0, { s, d });
      if (near.length > 8) near.pop();
    }
    return (near.find((n) => free(x, z, n.s.x, n.s.z, y)) ?? near[0])?.s ?? null;
  };

  const cost = new Float32Array(stops.length);
  const came = new Int32Array(stops.length);
  const route: Walks["route"] = (ax, az, bx, bz) => {
    const start = nearest(ax, az);
    const goal = nearest(bx, bz);
    if (!start || !goal) return [];
    cost.fill(Infinity);
    came.fill(-1);
    cost[start.id] = 0;
    const open: Stop[] = [start];
    const guess = (s: Stop) => Math.hypot(s.x - goal.x, s.z - goal.z);
    while (open.length) {
      let best = 0;
      for (let k = 1; k < open.length; k++) if (cost[open[k].id] + guess(open[k]) < cost[open[best].id] + guess(open[best])) best = k;
      const here = open.splice(best, 1)[0];
      if (here === goal) break;
      for (const l of here.links) {
        const c = cost[here.id] + l.length;
        if (c >= cost[l.to.id]) continue;
        cost[l.to.id] = c;
        came[l.to.id] = here.id;
        if (!open.includes(l.to)) open.push(l.to);
      }
    }
    if (start !== goal && came[goal.id] < 0) return [];
    const path: Vec2[] = [{ x: bx, z: bz }];
    for (let id = goal.id; id >= 0; id = id === start.id ? -1 : came[id]) path.push({ x: stops[id].x, z: stops[id].z });
    path.reverse();
    // no need to walk back to the first stop when the second can be seen from here, nor on past the goal
    while (path.length > 1 && free(ax, az, path[1].x, path[1].z)) path.shift();
    return path;
  };
  return { stops, streets, nearest, free, route };
}
