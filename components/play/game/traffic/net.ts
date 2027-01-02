/**
 * What the traffic and the AI driver both need to know about the road graph: which lanes to keep off, the lane that
 * runs the other way, and the curve that carries a vehicle through a junction from one lane onto the next.
 */
import type { Game, Lane, Rng, RoadGraph } from "../types";
import { turn } from "../util";

/** A point of a path and the way it runs there (a unit vector). */
export interface Spot {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

/** The way through a junction, from the end of one lane to the start of the next: one smooth curve. */
export class Arc {
  x0 = 0;
  z0 = 0;
  x1 = 0;
  z1 = 0;
  x2 = 0;
  z2 = 0;
  x3 = 0;
  z3 = 0;
  length = 0;
  /** how far the heading swings over it: left is positive */
  turn = 0;

  set(from: Lane, to: Lane) {
    this.shape(from.bx, from.bz, from.heading, to);
  }

  /** The same kind of curve from anywhere: a car that is already in the junction takes another way out of it. */
  setFrom(x: number, z: number, heading: number, to: Lane) {
    this.shape(x, z, heading, to);
  }

  copy(o: Arc) {
    this.x0 = o.x0;
    this.z0 = o.z0;
    this.x1 = o.x1;
    this.z1 = o.z1;
    this.x2 = o.x2;
    this.z2 = o.z2;
    this.x3 = o.x3;
    this.z3 = o.z3;
    this.length = o.length;
    this.turn = o.turn;
  }

  private shape(sx: number, sz: number, ha: number, to: Lane) {
    const hb = to.heading;
    this.x0 = sx;
    this.z0 = sz;
    this.x3 = to.ax;
    this.z3 = to.az;
    this.turn = turn(ha, hb);
    const bend = Math.abs(this.turn);
    const d = Math.hypot(this.x3 - this.x0, this.z3 - this.z0);
    // handles a third of the way out for a straight line, a little more for a quarter circle, two thirds to come right round
    const k = d * (bend < 1.6 ? 0.333 + 0.06 * (bend / 1.571) : 0.39 + 0.277 * ((bend - 1.571) / 1.571));
    this.x1 = this.x0 + Math.sin(ha) * k;
    this.z1 = this.z0 + Math.cos(ha) * k;
    this.x2 = this.x3 - Math.sin(hb) * k;
    this.z2 = this.z3 - Math.cos(hb) * k;
    let length = 0;
    let px = this.x0;
    let pz = this.z0;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const u = 1 - t;
      const x = u * u * u * this.x0 + 3 * u * u * t * this.x1 + 3 * u * t * t * this.x2 + t * t * t * this.x3;
      const z = u * u * u * this.z0 + 3 * u * u * t * this.z1 + 3 * u * t * t * this.z2 + t * t * t * this.z3;
      length += Math.hypot(x - px, z - pz);
      px = x;
      pz = z;
    }
    this.length = Math.max(0.5, length);
  }

  /** The point a share t (0..1) of the way round. */
  at(t: number, out: Spot) {
    const u = 1 - t;
    out.x = u * u * u * this.x0 + 3 * u * u * t * this.x1 + 3 * u * t * t * this.x2 + t * t * t * this.x3;
    out.z = u * u * u * this.z0 + 3 * u * u * t * this.z1 + 3 * u * t * t * this.z2 + t * t * t * this.z3;
    const dx = 3 * u * u * (this.x1 - this.x0) + 6 * u * t * (this.x2 - this.x1) + 3 * t * t * (this.x3 - this.x2);
    const dz = 3 * u * u * (this.z1 - this.z0) + 6 * u * t * (this.z2 - this.z1) + 3 * t * t * (this.z3 - this.z2);
    const len = Math.hypot(dx, dz) || 1;
    out.tx = dx / len;
    out.tz = dz / len;
  }
}

/** The point s metres along a lane (it may lie beyond either end: the line simply carries on). */
export function lanePoint(lane: Lane, s: number, out: Spot) {
  out.tx = Math.sin(lane.heading);
  out.tz = Math.cos(lane.heading);
  out.x = lane.ax + out.tx * s;
  out.z = lane.az + out.tz * s;
}

export interface Net {
  readonly roads: RoadGraph;
  /** 1 for lanes the traffic keeps off: they lead only to a dead end, over a ramp or round the race track */
  readonly bad: Uint8Array;
  /** the lane that runs the other way along the same stretch, or -1 */
  readonly opp: Int16Array;
  /** how many keep-out zones cover each lane just now */
  readonly closed: Uint8Array;
  laneBetween(from: number, to: number): Lane | null;
  /** The junction whose middle is here, or -1. */
  nodeAt(x: number, z: number): number;
  /** The lane to join from a place, facing a way: the one that runs with the heading. s is metres along it. */
  laneFor(x: number, z: number, heading: number, out: { lane: Lane | null; s: number; dist: number }): boolean;
  /** Where to go at the far end of a lane: straight on more often than not, and never onto a lane to keep off if there is another. */
  pickNext(lane: Lane, rng: Rng): Lane;
  /** The junction whose box (the 16 m square of road) holds this point, or -1. */
  boxAt(x: number, z: number): number;
  /** Works out the shortest way by road from one junction to every other: read the result with cost and trace. */
  spread(from: number): void;
  /** metres by road from the junction given to spread to each junction (Infinity where there is no way) */
  readonly cost: Float32Array;
  /** The junctions on the way to one, first to last, written into out. Returns how many (0 when there is no way). */
  trace(to: number, out: Int16Array): number;
}

export function makeNet(g: Game): Net {
  const roads = g.world.roads;
  const { lanes, nodes } = roads;
  const bad = new Uint8Array(lanes.length);
  const opp = new Int16Array(lanes.length).fill(-1);
  const closed = new Uint8Array(lanes.length);
  const byEnds = new Map<number, Lane>();
  const byPlace = new Map<number, number>();
  const place = (x: number, z: number) => Math.round(x + 4096) * 16384 + Math.round(z + 4096);
  for (const n of nodes) byPlace.set(place(n.x, n.z), n.id);
  for (const l of lanes) byEnds.set(l.from * 4096 + l.to, l);
  for (const l of lanes) opp[l.id] = byEnds.get(l.to * 4096 + l.from)?.id ?? -1;

  for (const l of lanes) {
    const end = nodes[l.to];
    // a dead end: the only way on is the way back
    if (end.out.length === 1 && lanes[end.out[0]].to === l.from) bad[l.id] = 1;
    // the race track is for racing
    if (g.world.districtAt((l.ax + l.bx) / 2, (l.az + l.bz) / 2).id === "circuit") bad[l.id] = 1;
    // a jump stands on it
    const sin = Math.sin(l.heading);
    const cos = Math.cos(l.heading);
    for (let s = 0; s <= l.length && !bad[l.id]; s += 2) if (g.world.ground(l.ax + sin * s, l.az + cos * s) > 0.05) bad[l.id] = 1;
  }
  // and every lane from which all the ways on are bad
  for (let changed = true; changed;) {
    changed = false;
    for (const l of lanes) {
      if (bad[l.id] || !l.next.length) continue;
      if (l.next.every((id) => bad[id])) {
        bad[l.id] = 1;
        changed = true;
      }
    }
  }

  const cost = new Float32Array(nodes.length);
  const came = new Int16Array(nodes.length);
  const done = new Uint8Array(nodes.length);
  let spreadFrom = -1;

  return {
    roads,
    bad,
    opp,
    closed,
    cost,
    boxAt(x, z) {
      // junctions sit in the middle of a tile
      const id = byPlace.get(place(Math.floor(x / 16) * 16 + 8, Math.floor(z / 16) * 16 + 8));
      return id === undefined ? -1 : id;
    },
    spread(from) {
      // the graph is small: the plain search, with nothing made on the way
      cost.fill(Infinity);
      came.fill(-1);
      done.fill(0);
      cost[from] = 0;
      spreadFrom = from;
      for (;;) {
        let here = -1;
        let least = Infinity;
        for (let i = 0; i < cost.length; i++) {
          if (!done[i] && cost[i] < least) {
            least = cost[i];
            here = i;
          }
        }
        if (here < 0) break;
        done[here] = 1;
        for (const id of nodes[here].out) {
          const lane = lanes[id];
          const c = least + lane.length + 16;
          if (c < cost[lane.to]) {
            cost[lane.to] = c;
            came[lane.to] = here;
          }
        }
      }
    },
    trace(to, out) {
      if (spreadFrom < 0 || !(cost[to] < Infinity)) return 0;
      let n = 0;
      for (let id = to; id >= 0 && n < out.length; id = came[id]) out[n++] = id;
      // it was written back to front
      for (let a = 0, b = n - 1; a < b; a++, b--) {
        const t = out[a];
        out[a] = out[b];
        out[b] = t;
      }
      return out[0] === spreadFrom ? n : 0;
    },
    laneBetween: (from, to) => byEnds.get(from * 4096 + to) ?? null,
    nodeAt: (x, z) => byPlace.get(place(x, z)) ?? -1,
    laneFor(x, z, heading, out) {
      const near = roads.nearestLane(x, z);
      if (!near) {
        out.lane = null;
        return false;
      }
      let lane = near.lane;
      let s = near.t * lane.length;
      if (Math.cos(heading - lane.heading) < -0.15 && opp[lane.id] >= 0) {
        // facing against it: the other side of the road is the one to take
        lane = lanes[opp[lane.id]];
        s = lane.length - s;
      }
      out.lane = lane;
      out.s = s;
      out.dist = near.dist;
      return true;
    },
    pickNext(lane, rng) {
      const next = lane.next;
      if (next.length === 1) return lanes[next[0]];
      let total = 0;
      for (const id of next) total += weight(lane, lanes[id], bad, closed);
      if (total <= 0) return lanes[next[Math.floor(rng() * next.length)]];
      let roll = rng() * total;
      for (const id of next) {
        roll -= weight(lane, lanes[id], bad, closed);
        if (roll <= 0) return lanes[id];
      }
      return lanes[next[next.length - 1]];
    },
  };
}

function weight(from: Lane, to: Lane, bad: Uint8Array, closed: Uint8Array) {
  if (bad[to.id] || closed[to.id]) return 0;
  return Math.abs(turn(from.heading, to.heading)) < 0.3 ? 2.2 : 1;
}
