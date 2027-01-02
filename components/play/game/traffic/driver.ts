/**
 * The AI driver: it works the pedals and the wheel of a vehicle that drives with real dynamics, for Traffic Control,
 * rivals, convoys and anyone a ticket puts in a car.
 *
 * Whatever the plan, the driver ends up with a line of points to follow (lanes and the curves between them, a route
 * it was given, or simply the thing it is after), looks a little way along it to steer, and takes its speed from how
 * sharply the line bends ahead and how far the brakes need. On top of that it watches for walls, vehicles and robots
 * in its way and goes round or slows, and backs out when it is stuck.
 */
import type { DrivePlan, Driver, Game, Lane, Rng, Vehicle } from "../types";
import { clamp, damp, lerp, turn } from "../util";
import { Arc, lanePoint, type Net, type Spot } from "./net";

const CAP = 220;
const BIG = 1e9;
/** How far to one side a driver moves to go round something. */
const SIDE = 3.1;

const spot: Spot = { x: 0, z: 0, tx: 0, tz: 1 };
const arc = new Arc();
const join: { lane: Lane | null; s: number; dist: number } = { lane: null, s: 0, dist: 0 };
/** the junctions of a way by road */
const hops = new Int16Array(128);

export class Pilot implements Driver {
  readonly vehicle: Vehicle;
  aggression: number;
  arrived = false;
  /** released, or its vehicle is lost or taken: the owner drops it */
  gone = false;
  /** for the owner: seconds since it last had to back out of somewhere, and how often it has */
  stuckFor = 0;
  worstStuck = 0;

  private want: DrivePlan;
  private fresh = true;

  /* the line to follow */
  private readonly px = new Float32Array(CAP);
  private readonly pz = new Float32Array(CAP);
  /** how tight the line bends at each point (the radius of the curve), and how far before the point the bend begins */
  private readonly rad = new Float32Array(CAP);
  private readonly cut = new Float32Array(CAP);
  /** a stop line: the junction whose lights rule it, and the heading they are read with */
  private readonly sigNode = new Int16Array(CAP);
  private readonly sigHead = new Float32Array(CAP);
  /** the junction at the end of a lane, lights or none: a careful driver gives way there */
  private readonly endNode = new Int16Array(CAP);
  private n = 0;
  private at = 0;
  private t = 0;
  private looped = false;
  private ended = false;
  /** the line was cut short because it did not fit: plan again near its end */
  private partial = false;
  private tail: Lane | null = null;
  private roadBound = false;

  /* what the last look along the line found */
  private aimX = 0;
  private aimZ = 0;
  private pathLimit = BIG;
  private offPath = 0;

  /* the chase */
  private lastTx = 0;
  private lastTz = 0;
  private tvx = 0;
  private tvz = 0;
  private seenTarget = false;
  private los = false;
  private losT = 0;
  private planT = 0;
  private goalX = 0;
  private goalZ = 0;
  private quarry: Vehicle | null = null;
  private quarryT = 0;
  private tgtOnRoad = true;
  /** straight at the target, not by road */
  private direct = false;

  /* sensing */
  private wallC = BIG;
  /** what stands ahead is water, not a wall */
  private wetC = false;
  /** a road lies under the wheels */
  private onRoad = true;
  private wallL = BIG;
  private wallR = BIG;
  private rayTurn = 0;
  private gapC = BIG;
  private gapL = BIG;
  private gapR = BIG;
  private speedC = 0;
  private softC = false;
  /** the vehicle that is in the way, when it is one */
  private vehC: Vehicle | null = null;
  /** a red light rules the line ahead: nobody goes round a queue that waits for it */
  private redAhead = false;
  private homeBlocked = false;
  private range = 20;
  private bias = 0;
  private heldT = 0;
  /** what is dead ahead: how far to the left its middle is, and how far clear of its middle the driver has to pass */
  private latC = 0;
  /** the turn being steered, in radians for each metre, and how far ahead the point steered for is */
  private curve = 0;
  private curveFar = 0;
  private widC = 0;

  /* getting unstuck */
  private stuck = 0;
  private backT = 0;
  private backs = 0;
  private lastSteer = 0;
  /** how far it has turned at full lock without a break, in radians */
  private spun = 0;
  private lastHead = 0;
  private sliding = false;

  /* tuning, refreshed now and then */
  private limitHere = 14;
  private limitT = 0;
  private aLat = 10;
  private brake = 8;
  private replanT = 0;

  constructor(
    private readonly g: Game,
    private readonly net: Net,
    private readonly rng: Rng,
    v: Vehicle,
    plan: DrivePlan,
    aggression: number,
    private readonly dropped: (p: Pilot) => void,
  ) {
    this.vehicle = v;
    this.want = plan;
    this.aggression = aggression;
    this.limitT = (v.id % 5) * 0.1;
    this.losT = (v.id % 7) * 0.03;
  }

  get plan() {
    return this.want;
  }
  set plan(p: DrivePlan) {
    this.want = p;
    this.fresh = true;
    this.arrived = false;
    this.seenTarget = false;
  }

  /** The driver lets go: the vehicle is left braking, with nobody in it. */
  release() {
    if (this.gone) return;
    this.gone = true;
    const v = this.vehicle;
    if (v.driver === "ai") {
      this.halt();
      v.driver = "none";
    }
    this.dropped(this);
  }

  /** Let go without a word: the vehicle has another owner now, or none. */
  drop() {
    this.gone = true;
  }

  /* ------------------------------------------------------------ the line */

  private push(x: number, z: number, node = -1, heading = 0, end = -1) {
    if (this.n >= CAP) return;
    const i = this.n++;
    this.endNode[i] = end;
    this.px[i] = x;
    this.pz[i] = z;
    this.rad[i] = BIG;
    this.cut[i] = 0;
    this.sigNode[i] = node;
    this.sigHead[i] = heading;
    if (i >= 2) this.bend(i - 2, i - 1, i);
  }

  /** How tight the line turns at point i, between its neighbours a and b. */
  private bend(a: number, i: number, b: number) {
    const ax = this.px[i] - this.px[a];
    const az = this.pz[i] - this.pz[a];
    const bx = this.px[b] - this.px[i];
    const bz = this.pz[b] - this.pz[i];
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    if (la < 0.05 || lb < 0.05) {
      this.rad[i] = BIG;
      return;
    }
    const angle = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    if (angle < 0.04) {
      this.rad[i] = BIG;
      return;
    }
    // the curve starts this far before the corner and ends this far after it: the bolder the driver, the wider the cut
    const c = Math.min(la / 2, lb / 2, 6 + 5 * this.aggression);
    this.cut[i] = c;
    this.rad[i] = c / Math.tan(Math.min(angle, 3) / 2);
  }

  private pushLaneEnd(lane: Lane) {
    const node = this.net.roads.nodes[lane.to];
    this.push(lane.bx, lane.bz, node.signal ? lane.to : -1, lane.heading, node.out.length < 3 ? -1 : lane.to);
  }

  private pushArc(from: Lane, to: Lane) {
    arc.set(from, to);
    // the careful keep to the curve of the lane; the bold cut straight across the junction, which is the wider and faster turn
    const bend = Math.abs(arc.turn);
    if (bend > 0.3 && (this.aggression <= 0.6 || bend > 2)) {
      for (let k = 1; k <= 3; k++) {
        arc.at(k / 4, spot);
        this.push(spot.x, spot.z);
      }
    }
    this.push(to.ax, to.az);
  }

  /** From the middle of a junction: the curve from where the vehicle is, the way it points, onto the lane out. */
  private pushOut(to: Lane) {
    const v = this.vehicle;
    arc.setFrom(v.x, v.z, v.heading, to);
    if (Math.abs(arc.turn) > 0.3 && Math.hypot(to.ax - v.x, to.az - v.z) > 6) {
      for (let k = 1; k <= 3; k++) {
        arc.at(k / 4, spot);
        this.push(spot.x, spot.z);
      }
    }
    this.push(to.ax, to.az);
  }

  /** Starts a line on the lane that runs the vehicle's way. */
  private startOnLane(flip: boolean): Lane | null {
    const v = this.vehicle;
    this.n = 0;
    this.at = 0;
    this.t = 0;
    this.looped = false;
    this.ended = false;
    this.partial = false;
    this.tail = null;
    this.roadBound = true;
    this.push(v.x, v.z);
    if (!this.net.laneFor(v.x, v.z, flip ? v.heading + Math.PI : v.heading, join) || !join.lane) return null;
    const lane = join.lane;
    // a little way on, so that it slides onto the lane instead of turning square to it
    const s0 = join.s + 6 + Math.abs(v.speed) * 0.7 + join.dist * 0.8;
    if (lane.length - s0 > 12) {
      lanePoint(lane, s0, spot);
      this.push(spot.x, spot.z);
    }
    return lane;
  }

  /** Where to run to: the way on that ends farthest from what is being fled. */
  private fleeNext(lane: Lane, fx: number, fz: number): Lane {
    const lanes = this.net.roads.lanes;
    let best = lanes[lane.next[0]];
    let most = -BIG;
    for (const id of lane.next) {
      const l = lanes[id];
      let score = Math.hypot(l.bx - fx, l.bz - fz) + this.rng() * 12;
      if (this.net.bad[id]) score -= 400;
      if (Math.abs(turn(lane.heading, l.heading)) < 0.3) score += 14;
      if (score > most) {
        most = score;
        best = l;
      }
    }
    return best;
  }

  /** Keeps a wandering or fleeing line a few lanes long. */
  private extend() {
    const plan = this.want;
    if (!this.tail) return;
    if (this.n > CAP - 8) {
      // out of room: what lies behind is dropped
      const keep = Math.max(0, this.at - 1);
      if (keep > 0) {
        this.px.copyWithin(0, keep, this.n);
        this.pz.copyWithin(0, keep, this.n);
        this.rad.copyWithin(0, keep, this.n);
        this.cut.copyWithin(0, keep, this.n);
        this.sigNode.copyWithin(0, keep, this.n);
        this.endNode.copyWithin(0, keep, this.n);
        this.sigHead.copyWithin(0, keep, this.n);
        this.n -= keep;
        this.at -= keep;
      }
    }
    let from: { x: number; z: number } | null = null;
    while (this.n - this.at < 14 && this.n < CAP - 8) {
      let next: Lane;
      if (plan.mode === "flee") {
        from ??= plan.from();
        next = this.fleeNext(this.tail, from.x, from.z);
      } else next = this.net.pickNext(this.tail, this.rng);
      this.pushArc(this.tail, next);
      this.pushLaneEnd(next);
      this.tail = next;
    }
  }

  private buildLanes(flip: boolean) {
    const v = this.vehicle;
    const box = flip ? -1 : this.net.boxAt(v.x, v.z);
    if (box >= 0) {
      // put down in the middle of a junction: out of it by the street that lies most nearly ahead. (The lane that led
      // in ends behind the vehicle; a line begun there would have it turn back for a point it has already passed.)
      const lanes = this.net.roads.lanes;
      let out: Lane | null = null;
      let least = BIG;
      for (const id of this.net.roads.nodes[box].out) {
        const off = Math.abs(turn(v.heading, lanes[id].heading)) + (this.net.bad[id] ? 4 : 0);
        if (off < least) {
          least = off;
          out = lanes[id];
        }
      }
      if (out) {
        this.n = 0;
        this.at = 0;
        this.t = 0;
        this.looped = false;
        this.ended = false;
        this.partial = false;
        this.roadBound = true;
        this.push(v.x, v.z);
        this.pushOut(out);
        this.pushLaneEnd(out);
        this.tail = out;
        this.extend();
        return;
      }
    }
    const lane = this.startOnLane(flip);
    if (!lane) return;
    this.pushLaneEnd(lane);
    this.tail = lane;
    this.extend();
  }

  /**
   * The way by road to a place, then the last stretch straight. The line runs along the lanes and round the curves
   * between them. turnBack: the driver may turn round in the street when the way on is much the longer one.
   */
  private buildGoto(tx: number, tz: number, turnBack: boolean) {
    const v = this.vehicle;
    const net = this.net;
    const roads = net.roads;
    const lanes = roads.lanes;
    this.goalX = tx;
    this.goalZ = tz;
    this.n = 0;
    this.at = 0;
    this.t = 0;
    this.looped = false;
    this.ended = false;
    this.partial = false;
    this.tail = null;
    this.roadBound = true;
    this.push(v.x, v.z);
    const end = roads.nearestLane(tx, tz);
    if (!end || Math.hypot(tx - v.x, tz - v.z) < 14) {
      this.roadBound = false;
      this.push(tx, tz);
      return;
    }
    // a place in the middle of a junction is reached by whichever street comes to it first
    const box = net.boxAt(tx, tz);
    // the last lane can be reached from either of its ends: along it from its start, or back along the other side from its far end
    const endS = end.t * end.lane.length;
    const back = net.opp[end.lane.id] >= 0 ? lanes[net.opp[end.lane.id]] : null;

    // where the line starts: in a junction, from the junction itself; on a street, along the lane that runs the vehicle's way
    let lane: Lane | null = null;
    let from = net.boxAt(v.x, v.z);
    if (from < 0) {
      if (!net.laneFor(v.x, v.z, v.heading, join) || !join.lane) {
        this.roadBound = false;
        this.push(tx, tz);
        return;
      }
      lane = join.lane;
      let s = join.s;
      const ahead = lane === end.lane && endS > s + 4;
      if (turnBack && !ahead && box < 0 && net.opp[lane.id] >= 0) {
        // would turning round be much the shorter way?
        const other = lanes[net.opp[lane.id]];
        net.spread(lane.to);
        const on = lane.length - s + Math.min(net.cost[end.lane.from] + endS, back ? net.cost[end.lane.to] + end.lane.length - endS : Infinity);
        net.spread(other.to);
        const round = s + Math.min(net.cost[end.lane.from] + endS, back ? net.cost[end.lane.to] + end.lane.length - endS : Infinity);
        if (round + 60 < on || (other === end.lane && endS > other.length - s)) {
          lane = other;
          s = other.length - s;
        }
      }
      if (box < 0 && lane === end.lane && endS > s + 4) {
        // it is just up the street
        lanePoint(lane, endS, spot);
        this.push(spot.x, spot.z);
        if (Math.hypot(tx - spot.x, tz - spot.z) > 1.5) this.push(tx, tz);
        return;
      }
      // a little way on, so that it slides onto the lane instead of turning square to it (with too little lane left for
      // that, straight to its end: a point just short of the end would make the bend there look tighter than it is)
      const s0 = s + 6 + Math.abs(v.speed) * 0.7 + join.dist * 0.8;
      if (lane.length - s0 > 12) {
        lanePoint(lane, s0, spot);
        this.push(spot.x, spot.z);
      }
      this.pushLaneEnd(lane);
      from = lane.to;
    }

    net.spread(from);
    if (box >= 0) {
      const count = net.trace(box, hops);
      for (let i = 1; i < count; i++) {
        const next = net.laneBetween(hops[i - 1], hops[i]);
        if (!next) break;
        if (this.n > CAP - 12) {
          this.partial = true;
          return;
        }
        if (lane) this.pushArc(lane, next);
        else this.pushOut(next);
        lane = next;
        this.pushLaneEnd(next);
      }
      this.push(tx, tz);
      return;
    }
    const viaStart = net.cost[end.lane.from] + endS;
    const viaFar = back ? net.cost[end.lane.to] + end.lane.length - endS : Infinity;
    if (!(Math.min(viaStart, viaFar) < Infinity)) {
      // no way by road: straight at it
      this.n = 1;
      this.roadBound = false;
      this.push(tx, tz);
      return;
    }
    const last = viaStart <= viaFar || !back ? end.lane : back;
    const lastS = last === end.lane ? endS : end.lane.length - endS;
    const count = net.trace(last.from, hops);
    for (let i = 1; i <= count; i++) {
      // the lane from one junction to the next, and after the last junction the lane the place is on
      const next: Lane | null = i < count ? net.laneBetween(hops[i - 1], hops[i]) : last;
      if (!next) break;
      if (this.n > CAP - 12) {
        this.partial = true;
        return;
      }
      if (lane) this.pushArc(lane, next);
      else this.pushOut(next);
      lane = next;
      if (i < count) this.pushLaneEnd(next);
    }
    // along the last lane as far as the place, then off it to the place itself
    if (lastS > 1.5) {
      lanePoint(last, lastS, spot);
      this.push(spot.x, spot.z);
    }
    if (Math.hypot(tx - this.px[this.n - 1], tz - this.pz[this.n - 1]) > 1.5) this.push(tx, tz);
  }

  private buildRoute(points: readonly { x: number; z: number }[], loop: boolean) {
    const v = this.vehicle;
    this.n = 0;
    this.at = 0;
    this.t = 0;
    this.ended = false;
    this.partial = false;
    this.tail = null;
    this.roadBound = false;
    this.looped = false;
    if (!loop) this.push(v.x, v.z);
    const room = CAP - this.n;
    const step = Math.max(1, Math.ceil(points.length / room));
    for (let i = 0; i < points.length; i += step) this.push(points[i].x, points[i].z);
    if (!loop || this.n < 3) return;
    this.looped = true;
    const n = this.n;
    this.bend(n - 1, 0, 1);
    this.bend(n - 2, n - 1, 0);
    // join the lap at the stretch that lies nearest
    let best = 0;
    let least = BIG;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = this.px[j] - this.px[i];
      const dz = this.pz[j] - this.pz[i];
      const l2 = dx * dx + dz * dz || 1;
      const t = clamp(((v.x - this.px[i]) * dx + (v.z - this.pz[i]) * dz) / l2, 0, 1);
      const d = Math.hypot(v.x - this.px[i] - dx * t, v.z - this.pz[i] - dz * t);
      if (d < least) {
        least = d;
        best = i;
      }
    }
    this.at = best;
  }

  private build() {
    const plan = this.want;
    this.ended = false;
    this.replanT = 1;
    if (plan.mode === "wander") this.buildLanes(false);
    else if (plan.mode === "flee") {
      // the wrong way to run is towards it
      const v = this.vehicle;
      const f = plan.from();
      const dx = f.x - v.x;
      const dz = f.z - v.z;
      const aheadOf = dx * Math.sin(v.heading) + dz * Math.cos(v.heading);
      this.buildLanes(aheadOf > 0 && Math.hypot(dx, dz) < 90);
    } else if (plan.mode === "goto") this.buildGoto(plan.x, plan.z, this.aggression >= 0.5);
    else if (plan.mode === "route") this.buildRoute(plan.points, Boolean(plan.loop));
    else {
      this.n = 0;
      this.tail = null;
    }
  }

  private nextIndex(i: number) {
    return this.looped ? (i + 1) % this.n : i + 1 < this.n ? i + 1 : -1;
  }

  /**
   * Finds where the vehicle is along the line, the point to steer for a little way on, and the most speed that the
   * bends, stop lines and the end of the line allow. stop: the line ends in a halt.
   */
  private along(ld: number, stop: boolean, careful: boolean) {
    const v = this.vehicle;
    const px = this.px;
    const pz = this.pz;
    this.pathLimit = BIG;
    this.redAhead = false;
    if (this.n < 2) {
      this.aimX = v.x;
      this.aimZ = v.z;
      this.ended = true;
      return;
    }
    for (let k = 0; k < 10; k++) {
      const i = this.at;
      const j = this.nextIndex(i);
      if (j < 0) {
        this.ended = true;
        this.t = 1;
        break;
      }
      const dx = px[j] - px[i];
      const dz = pz[j] - pz[i];
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-4 ? ((v.x - px[i]) * dx + (v.z - pz[i]) * dz) / l2 : 1;
      if (t < 1) {
        this.t = Math.max(0, t);
        break;
      }
      if (this.nextIndex(j) < 0) {
        this.ended = true;
        this.t = 1;
        break;
      }
      this.at = j;
    }
    let i = this.at;
    let j = this.nextIndex(i);
    if (j < 0) {
      this.aimX = px[i];
      this.aimZ = pz[i];
      return;
    }
    let fromX = px[i] + (px[j] - px[i]) * this.t;
    let fromZ = pz[i] + (pz[j] - pz[i]) * this.t;
    this.offPath = Math.hypot(v.x - fromX, v.z - fromZ);
    if (this.t <= 0 && this.offPath > 1.5) {
      // it is not beside the stretch it was on at all (knocked on, or put down part way round a bend): take the line up
      // again at the nearest stretch a little further on, or it would turn for ever about a point that is already behind it
      let a = i;
      for (let k = 0; k < 6; k++) {
        a = this.nextIndex(a);
        const b = a < 0 ? -1 : this.nextIndex(a);
        if (b < 0) break;
        const dx = px[b] - px[a];
        const dz = pz[b] - pz[a];
        const l2 = dx * dx + dz * dz;
        const t = l2 > 1e-4 ? clamp(((v.x - px[a]) * dx + (v.z - pz[a]) * dz) / l2, 0, 1) : 0;
        const far = Math.hypot(v.x - px[a] - dx * t, v.z - pz[a] - dz * t);
        if (far < this.offPath - 1) {
          this.offPath = far;
          this.at = a;
          this.t = t;
        }
      }
      i = this.at;
      j = this.nextIndex(i);
      fromX = px[i] + (px[j] - px[i]) * this.t;
      fromZ = pz[i] + (pz[j] - pz[i]) * this.t;
    }
    // still coming out of the bend just passed: its speed holds until the car is straight again
    if (this.rad[i] < BIG && Math.hypot(fromX - px[i], fromZ - pz[i]) < this.cut[i] + 4) this.pathLimit = Math.sqrt(this.aLat * this.rad[i]) + 1.5;
    const sp = Math.max(0, v.speed);
    const planFor = (sp * sp) / (2 * this.brake) + 30;
    const half = v.spec.length / 2;
    let d = 0;
    let found = false;
    let dirX = 0;
    let dirZ = 0;
    for (let k = 0; k < 18 && j >= 0; k++) {
      const sx = px[j] - fromX;
      const sz = pz[j] - fromZ;
      const len = Math.hypot(sx, sz);
      if (len > 0.01) {
        dirX = sx / len;
        dirZ = sz / len;
      }
      if (!found && d + len >= ld) {
        const f = len > 0.01 ? (ld - d) / len : 0;
        this.aimX = fromX + sx * f;
        this.aimZ = fromZ + sz * f;
        found = true;
      }
      d += len;
      const after = this.nextIndex(j);
      if (after < 0) {
        if (stop) this.pathLimit = Math.min(this.pathLimit, Math.sqrt(2 * this.brake * 0.7 * Math.max(0, d - 0.8)));
      } else {
        if (this.rad[j] < BIG) this.pathLimit = Math.min(this.pathLimit, Math.sqrt(this.aLat * this.rad[j] + 2 * this.brake * Math.max(0, d - this.cut[j])));
        if (careful && this.sigNode[j] >= 0) {
          const room = d - half - 1.6;
          const light = this.net.roads.signal(this.sigNode[j], this.sigHead[j]);
          // amber means stop when there is room to, and go when there is not
          if (room > -2.5 && (light === "red" || (light === "amber" && room > (sp * sp) / (2 * this.brake)))) {
            this.pathLimit = Math.min(this.pathLimit, Math.sqrt(2 * this.brake * 0.6 * Math.max(0, room)));
            this.redAhead = true;
          }
        }
        if (careful && this.endNode[j] >= 0) {
          // whoever is crossing goes first and, where there are no lights, whoever is about to
          const room = d - half - 1.6;
          if (room > -1.5 && room < (sp * sp) / (2 * this.brake) + 12 && this.crossing(this.endNode[j], this.sigHead[j])) {
            this.pathLimit = Math.min(this.pathLimit, Math.sqrt(2 * this.brake * 0.6 * Math.max(0, room)));
            this.redAhead = true;
          }
        }
      }
      if (found && d > planFor) break;
      fromX = px[j];
      fromZ = pz[j];
      i = j;
      j = after;
    }
    if (!found) {
      // the line is shorter than the look ahead: aim on past its end, the way it was going
      this.aimX = fromX + dirX * (ld - d);
      this.aimZ = fromZ + dirZ * (ld - d);
    }
  }

  /* --------------------------------------------------------------- sensing */

  /** Is anyone crossing this junction, or about to, whose way is not along the road the driver arrives by? */
  private crossing(nodeId: number, heading: number) {
    const node = this.net.roads.nodes[nodeId];
    const v = this.vehicle;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    for (const o of this.g.vehicles.all) {
      if (o === v || o.dead) continue;
      const sp2 = o.vx * o.vx + o.vz * o.vz;
      if (sp2 < 1) continue;
      if (Math.abs(o.vx * fx + o.vz * fz) > 0.8 * Math.sqrt(sp2)) continue;
      const dx = o.x - node.x;
      const dz = o.z - node.z;
      if (dx > -9.5 && dx < 9.5 && dz > -9.5 && dz < 9.5) return true;
      // faster than a car that is only pulling away: where will it be in one, two, three seconds?
      // (with lights, whoever is still on the way in has a red one)
      if (sp2 < 16 || node.signal) continue;
      for (let t = 1; t <= 3; t++) {
        const ax = dx + o.vx * t;
        const az = dz + o.vz * t;
        if (ax > -9.5 && ax < 9.5 && az > -9.5 && az < 9.5) return true;
      }
    }
    return false;
  }

  /** One ray a frame, by turns ahead, ahead-left and ahead-right: what stands in the way, and on which side. */
  private look(sp: number) {
    const v = this.vehicle;
    const reach = clamp(Math.abs(sp) * 1.05 + 6, 8, 36);
    const which = this.rayTurn++ % 3;
    const a = v.heading + (which === 1 ? 0.4 : which === 2 ? -0.4 : 0);
    const len = which === 0 ? reach : reach * 0.62;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    const hit = this.g.physics.ray(v.x, v.z, v.x + sin * len, v.z + cos * len, v.y + 0.5);
    let d = hit ? hit.t * len : BIG;
    // to a driver the water's edge is a wall as well
    const world = this.g.world;
    let wet = false;
    for (let s = 2; s <= len && s < d + 2; s += 2) {
      if (!world.isWater(v.x + sin * s, v.z + cos * s)) continue;
      // it begins somewhere in the last step
      d = s - 2;
      wet = true;
      break;
    }
    if (which === 0) this.wetC = wet;
    if (which === 0) this.wallC = d;
    else if (which === 1) this.wallL = d;
    else this.wallR = d;
  }

  /** Something a metres ahead and l metres to the left, so long and so wide, moving at this speed the same way. */
  private see(a: number, l: number, oLong: number, oLat: number, speed: number, o: Vehicle | null) {
    const v = this.vehicle;
    const half = v.spec.length / 2;
    const w = v.spec.width / 2 + oLat + 0.45;
    const gap = a - half - oLong;
    if (gap > this.range) return;
    // measured from the curve the vehicle is steering along, not from the way its nose points: in a bend those differ.
    // What is right in front of the nose counts either way: the body swings wider than the curve.
    const straight = l;
    if (a > 0) {
      const near = Math.min(a, this.curveFar);
      l -= this.curve * near * (near / 2 + (a - near));
    }
    // still beside the line the driver left to go round it
    if (a > -(half + oLong + 2) && Math.abs(l + this.bias) < w) this.homeBlocked = true;
    if (a < 0.3) return;
    if ((Math.abs(l) < w || (gap < 5 && Math.abs(straight) < w)) && gap < this.gapC) {
      this.gapC = gap;
      this.speedC = speed;
      this.softC = o === null;
      this.vehC = o;
      this.latC = l;
      this.widC = w;
    }
    if (Math.abs(l - SIDE) < w && gap < this.gapL) this.gapL = gap;
    if (Math.abs(l + SIDE) < w && gap < this.gapR) this.gapR = gap;
  }

  private scan(sp: number, skip: Vehicle | null, steerNow: number) {
    const g = this.g;
    const v = this.vehicle;
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    // in a turn what lies dead ahead is not what lies on the way
    this.range = clamp(10 + Math.abs(sp) * 1.7, 12, 80) * (1 - 0.6 * Math.min(1, Math.abs(steerNow)));
    this.gapC = this.gapL = this.gapR = BIG;
    this.speedC = 0;
    this.softC = false;
    this.vehC = null;
    this.homeBlocked = false;
    const reach = this.range + 10;
    for (const o of g.vehicles.all) {
      if (o === v || o === skip) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      if (dx > reach || dx < -reach || dz > reach || dz < -reach || Math.abs(o.y - v.y) > 2.5) continue;
      const cs = Math.abs(Math.cos(o.heading - v.heading));
      const sn = Math.abs(Math.sin(o.heading - v.heading));
      this.see(dx * fx + dz * fz, dx * fz - dz * fx, (o.spec.length * cs + o.spec.width * sn) / 2, (o.spec.length * sn + o.spec.width * cs) / 2, o.vx * fx + o.vz * fz, o);
    }
    for (const p of g.peds.all) {
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      if (dx > reach || dx < -reach || dz > reach || dz < -reach || p.state === "ride") continue;
      this.see(dx * fx + dz * fz, dx * fz - dz * fx, 0.45, 0.45, 0, null);
    }
    const player = g.player;
    if (player.mode === "foot") {
      const dx = player.pos.x - v.x;
      const dz = player.pos.z - v.z;
      if (Math.abs(dx) < reach && Math.abs(dz) < reach && Math.abs(player.pos.y - v.y) < 2.5) this.see(dx * fx + dz * fz, dx * fz - dz * fx, 0.45, 0.45, 0, null);
    }
  }

  /** True when a vehicle stands clear of the next stretch of the line being driven. */
  private clearOfLine(o: Vehicle) {
    const v = this.vehicle;
    if (this.n < 2) return false;
    const need = v.spec.width / 2 + Math.hypot(o.spec.length, o.spec.width) / 2 + 0.5;
    let run = 0;
    let ax = v.x;
    let az = v.z;
    for (let i = this.at + 1; i < this.n && run < 18; i++) {
      const dx = this.px[i] - ax;
      const dz = this.pz[i] - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-6 ? clamp(((o.x - ax) * dx + (o.z - az) * dz) / len2, 0, 1) : 0;
      if (Math.hypot(o.x - ax - dx * t, o.z - az - dz * t) < need) return false;
      run += Math.sqrt(len2);
      ax = this.px[i];
      az = this.pz[i];
    }
    return run > 0;
  }

  /* --------------------------------------------------------------- controls */

  private halt() {
    const v = this.vehicle;
    const c = v.controls;
    const sp = v.speed;
    // the brake pedal is reverse too once the car has stopped: it is held only while the car still rolls on
    c.throttle = sp < -0.8 ? 0.6 : 0;
    c.brake = sp > 0.6 ? 1 : 0;
    c.handbrake = Math.abs(sp) < 2.5;
    c.steer = 0;
    c.boost = false;
  }

  private tune(dt: number) {
    const v = this.vehicle;
    const a = this.aggression;
    const wet = clamp(this.g.env.wet, 0, 1);
    this.limitT -= dt;
    if (this.limitT <= 0) {
      this.limitT = 0.5;
      const near = this.net.roads.nearestLane(v.x, v.z);
      this.limitHere = near && near.dist < 10 ? near.lane.limit : 11;
      this.onRoad = near !== null && near.dist < 9;
    }
    // how hard the tyres are asked to turn and stop: a careful driver keeps well inside what they can do
    this.aLat = v.spec.grip * 2 * lerp(0.4, 0.78, a) * (1 - 0.3 * wet);
    this.brake = v.spec.brake * lerp(0.42, 0.72, a) * (1 - 0.25 * wet);
  }

  /** The most speed the driver would take here with nothing in the way. */
  private cruise(planSpeed: number | undefined) {
    const v = this.vehicle;
    const a = this.aggression;
    const wet = clamp(this.g.env.wet, 0, 1);
    const free = planSpeed && planSpeed > 0 ? Math.min(planSpeed, v.spec.topSpeed) : lerp(this.limitHere, v.spec.topSpeed, a * a);
    return free * (1 - wet * lerp(0.2, 0.06, a));
  }

  /** Steers for a point and holds a speed, going round or slowing for whatever is in the way. */
  private steerFor(aimX: number, aimZ: number, vmax: number, dt: number, skip: Vehicle | null, mayBoost: boolean) {
    const v = this.vehicle;
    const c = v.controls;
    const a = this.aggression;
    const sp = v.speed;
    const h = v.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const half = v.spec.length / 2;

    if (v.airborne) {
      c.steer = 0;
      c.brake = 0;
      c.handbrake = false;
      c.boost = false;
      this.stuck = 0;
      return;
    }

    this.look(sp);
    const aimFar = Math.max(4, Math.hypot(aimX - v.x, aimZ - v.z));
    // only the bold look round the bend: they arrive fast enough to need it. At a careful pace what matters is what is in
    // front of the nose, and a car waiting at its line beside the bend is not in the way.
    this.curve = a >= 0.6 ? clamp((2 * Math.sin(turn(h, Math.atan2(aimX - v.x, aimZ - v.z)))) / aimFar, -0.15, 0.15) : 0;
    this.curveFar = aimFar;
    this.scan(sp, skip, this.lastSteer);
    // a careful driver part way round a bend: a vehicle standing beside the line it drives (at its own stop line, say) is
    // not in its way, though the nose points at it for a moment. Waiting for that one would leave both standing.
    if (a < 0.3 && this.vehC && this.gapC < 9 && Math.abs(sp) < 5 && Math.abs(this.speedC) < 1 && this.clearOfLine(this.vehC)) this.gapC = BIG;

    /* ---- whatever is ahead: round it, or slow for it */
    let biasWant = 0;
    if (this.gapC < this.range) {
      const lead = Math.max(0, this.speedC);
      const closing = sp - this.speedC;
      const g0 = this.softC ? 4.5 : 2.4 + (1 - a) * (1.2 + 0.4 * Math.max(0, sp));
      const follow = this.gapC > g0 ? Math.sqrt(lead * lead + 2 * this.brake * 0.8 * (this.gapC - g0)) : Math.max(0, lead - (g0 - this.gapC) * 2);
      // the bold go round anything slower than they mean to go. The careful only round what has stopped and will not move by itself (a robot
      // in the road, a vehicle nobody drives, the player's), and after a wait; a queue of drivers is waited out, for a long while
      const o = this.vehC;
      const left = o === null || o.dead || o.driver !== "ai";
      const may = a >= 0.3 ? closing > 0.5 || vmax - lead > 2 || (Math.abs(this.speedC) < 1 && this.heldT > 0.8) : Math.abs(this.speedC) < 1 && !this.redAhead && this.heldT > (left ? 2.5 : 16);
      let side = 0;
      if (may) {
        if (this.gapR > this.gapC + 6 && this.wallR > 5.5) side = -1;
        else if (this.gapL > this.gapC + 6 && this.wallL > 5.5) side = 1;
      }
      // no lane free beside it (it stands across the street, say): the bold go round whichever end of it is nearer
      let round = 0;
      if (side === 0 && may && a >= 0.6 && this.gapC > 1) {
        const goR = this.latC - this.widC - 0.4;
        const goL = this.latC + this.widC + 0.4;
        const okR = goR > -4.5 && this.wallR > 6 && this.gapR > this.gapC - 1;
        const okL = goL < 4.5 && this.wallL > 6 && this.gapL > this.gapC - 1;
        if (okR && (!okL || -goR <= goL)) round = Math.min(goR, -1);
        else if (okL) round = Math.max(goL, 1);
      }
      if (round !== 0) {
        biasWant = round;
        vmax = Math.min(vmax, follow + 4);
      } else if (side !== 0) {
        biasWant = side * SIDE;
        // no time left to get round: the brakes as well
        if (this.gapC / Math.max(closing, 0.5) < 0.8) vmax = Math.min(vmax, follow + 2 + 4 * a * a);
        else if (a < 0.3) vmax = Math.min(vmax, 5);
      } else vmax = Math.min(vmax, follow);
      if (sp < 1 && vmax < 1.5) this.heldT += dt;
      else if (sp > 3) this.heldT = 0;
      // nose to tail with something that will not move and no way round it: back off and look again
      if (this.heldT > (a >= 0.3 ? 6 : 25) && this.backT <= 0 && !this.redAhead) {
        this.heldT = 0;
        this.stuck = 2;
      }
    } else {
      if (Math.abs(this.bias) > 0.4 && this.homeBlocked) biasWant = Math.sign(this.bias) * SIDE;
      if (sp > 3) this.heldT = 0;
    }
    this.bias = damp(this.bias, biasWant, biasWant === 0 ? 2.5 : 6, dt);
    aimX += fz * this.bias;
    aimZ -= fx * this.bias;
    if (a >= 0.6 && biasWant !== 0 && this.gapC < 14) {
      // close behind it: the wheel is turned for the gap beside it, not for a point far past it
      const reach = Math.max(8, this.gapC + half + 1.5);
      aimX = v.x + fx * reach + fz * this.bias;
      aimZ = v.z + fz * reach - fx * this.bias;
    }

    /* ---- the wheel */
    const dx = aimX - v.x;
    const dz = aimZ - v.z;
    const far = Math.max(0.5, Math.hypot(dx, dz));
    const alpha = turn(h, Math.atan2(dx, dz));
    const turnAbs = Math.abs(alpha);
    const pace = Math.max(Math.abs(sp), 2.5);
    // the turn that carries the car through the point, as a share of the most it can turn at this speed: at speed that is
    // what the tyres hold (about 2 m/s² of sideways pull for each point of grip), not what the wheel could ask for.
    // A little over, because a car's nose drags behind the turn.
    const yawWant = (2 * pace * Math.sin(alpha)) / far;
    const yawMost = Math.min(pace * 0.5, v.spec.steer, (v.spec.grip * 2 * (1 - 0.28 * clamp(this.g.env.wet, 0, 1))) / pace);
    let steer = turnAbs > 1.25 ? Math.sign(alpha) : clamp((1.25 * yawWant) / yawMost, -1, 1);
    // walls to one side push the other way
    const whisker = clamp(Math.abs(sp) * 0.65 + 4, 5, 22);
    if (this.wallL < whisker) steer -= 0.55 * (1 - this.wallL / whisker);
    if (this.wallR < whisker) steer += 0.55 * (1 - this.wallR / whisker);
    steer = clamp(steer, -1, 1);

    /* ---- speed: no faster than the turn to the point can be held, nor than the wall ahead allows */
    if (turnAbs > 0.22) vmax = Math.min(vmax, Math.sqrt((this.aLat * far) / (2 * Math.sin(Math.min(turnAbs, 1.57)))) * 1.1 + 1);
    if (turnAbs > 1.9) vmax = Math.min(vmax, 6);
    // up to a wall at a crawl (the bumper finds it); never up to the water's edge
    if (this.wallC < BIG)
      vmax = Math.min(vmax, this.wetC ? Math.sqrt(2 * this.brake * 0.8 * Math.max(0, this.wallC - half - 3.5)) : Math.sqrt(2 * this.brake * Math.max(0, this.wallC - half - 2.2)) + 1.2);
    const walled = this.wallC - half < (this.wetC ? 4.5 : 2.6);
    if (!(vmax >= 0)) vmax = 0;

    /* ---- stuck: back out with the wheel the other way, then try again */
    if (this.backT > 0) {
      this.backT -= dt;
      const behind = this.g.physics.ray(v.x, v.z, v.x - fx * (half + 2), v.z - fz * (half + 2), v.y + 0.5);
      if (behind || this.backT <= 0) {
        this.backT = 0;
        this.stuck = 0;
      }
      c.throttle = 0;
      c.brake = 1;
      c.handbrake = false;
      c.boost = false;
      c.steer = -Math.sign(alpha || 1) * (this.backs % 3 === 2 ? -1 : 1);
      this.lastSteer = 0;
      return;
    }
    if ((vmax > 1.5 || walled) && Math.abs(sp) < 0.6) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    this.stuckFor = this.stuck;
    if (this.stuck > this.worstStuck) this.worstStuck = this.stuck;
    if (this.stuck > 1.5) {
      this.backs++;
      this.backT = 1.2 + 0.4 * (this.backs % 3);
      this.stuck = 0;
    }

    /* ---- the pedals */
    const err = vmax - sp;
    c.boost = false;
    c.handbrake = false;
    if (vmax < 0.4 && Math.abs(sp) < 1.2) {
      this.halt();
      c.steer = steer;
    } else {
      if (err > 0.4) {
        c.throttle = clamp(err * 0.35, 0.2, lerp(0.55, 1, a));
        c.brake = 0;
      } else if (err < -1 && sp > 0.7) {
        c.throttle = 0;
        // hard on the pedal as soon as the speed is over: the line was planned with brakes that bite at once
        c.brake = clamp(-err / 2.5, 0.15, 1);
      } else {
        c.throttle = err > -0.5 ? 0.14 : 0;
        c.brake = 0;
      }
      // a hairpin at speed: the bold throw the back round
      if (a > 0.6 && sp > 11 && turnAbs > (this.sliding ? 0.7 : 1.5) && this.wallC > 14) {
        this.sliding = true;
        c.handbrake = true;
        c.throttle = Math.max(c.throttle, 0.6);
        c.brake = 0;
      } else this.sliding = false;
      if (mayBoost && a > 0.6 && err > 8 && turnAbs < 0.1 && sp > 14 && this.wallC > 30 && this.gapC > 40) c.boost = true;
      c.steer = steer;
    }
    this.lastSteer = steer;
    // round and round a point it cannot turn tightly enough to reach: the line is begun again from where it is
    if (Math.abs(steer) > 0.9 && Math.abs(sp) > 1) this.spun += Math.abs(turn(this.lastHead, h));
    else if (Math.abs(steer) < 0.5) this.spun = 0;
    this.lastHead = h;
    if (this.spun > 5) {
      this.spun = 0;
      this.fresh = true;
    }
  }

  /** True when nothing solid and no water lies between the vehicle and a point. */
  private clearTo(x: number, z: number) {
    const v = this.vehicle;
    const g = this.g;
    const dx = x - v.x;
    const dz = z - v.z;
    const d = Math.hypot(dx, dz);
    if (d > 120) return false;
    if (!g.physics.clear(v.x, v.z, x, z, v.y + 0.5)) return false;
    // no water anywhere in a strip as wide as the road the vehicle needs
    const steps = Math.ceil(d / 5);
    const ox = (dz / Math.max(d, 0.01)) * 3;
    const oz = (-dx / Math.max(d, 0.01)) * 3;
    for (let i = 1; i <= steps; i++) {
      const px = v.x + (dx * i) / steps;
      const pz = v.z + (dz * i) / steps;
      if (g.world.isWater(px, pz) || g.world.isWater(px + ox, pz + oz) || g.world.isWater(px - ox, pz - oz)) return false;
    }
    return true;
  }

  private chase(plan: Extract<DrivePlan, { mode: "chase" }>, dt: number) {
    const v = this.vehicle;
    const g = this.g;
    const a = this.aggression;
    const sp = v.speed;
    const t = plan.target();
    const tx = t.x;
    const tz = t.z;
    if (!this.seenTarget) {
      this.seenTarget = true;
      this.lastTx = tx;
      this.lastTz = tz;
      this.tvx = this.tvz = 0;
      this.los = false;
      this.losT = 0;
      this.planT = 0;
      this.n = 0;
    }
    // how the target moves, from where it was a frame ago (a long hop is not speed)
    const mx = tx - this.lastTx;
    const mz = tz - this.lastTz;
    if (dt > 1e-4 && mx * mx + mz * mz < 100) {
      this.tvx = damp(this.tvx, mx / dt, 8, dt);
      this.tvz = damp(this.tvz, mz / dt, 8, dt);
    }
    this.lastTx = tx;
    this.lastTz = tz;
    const tSpeed = Math.hypot(this.tvx, this.tvz);
    const dx = tx - v.x;
    const dz = tz - v.z;
    const dist = Math.hypot(dx, dz);

    this.quarryT -= dt;
    if (this.quarryT <= 0) {
      this.quarryT = 0.5;
      this.quarry = g.vehicles.nearest(tx, tz, 3.5, (o) => o !== v);
      const lane = this.net.roads.nearestLane(tx, tz);
      this.tgtOnRoad = lane !== null && lane.dist < 9;
    }
    const quarry = this.quarry;
    // a target on foot is a robot to stop beside, never to run down
    const onFoot = g.player.mode === "foot" && Math.hypot(g.player.pos.x - tx, g.player.pos.z - tz) < 2.5;
    const ram = Boolean(plan.ram) && !onFoot;

    // where to aim: ahead of the target by the time it takes to get there; for a ram, at its rear quarter
    const lead = clamp(dist / Math.max(10, sp + 6), 0, 1.3) * 0.85;
    let aimX = tx + this.tvx * lead;
    let aimZ = tz + this.tvz * lead;
    if (ram && dist < 45 && tSpeed > 2) {
      const hx = this.tvx / tSpeed;
      const hz = this.tvz / tSpeed;
      // the side of it the driver is already on
      const side = -dx * hz + dz * hx > 0 ? 1 : -1;
      aimX += -hx * 1.5 + hz * side * 0.9;
      aimZ += -hz * 1.5 - hx * side * 0.9;
    }

    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.2;
      this.los = this.clearTo(aimX, aimZ) && this.clearTo(tx, tz);
    }

    let vmax = Math.max(this.cruise(plan.speed), plan.speed ? 0 : Math.min(v.spec.topSpeed, tSpeed + 6 + 10 * a + Math.max(0, dist - 20) * 0.5));
    if (onFoot) vmax = Math.min(vmax, Math.max(0, (dist - 6.5) * 0.9));
    else if (ram) {
      if (dist < 30) vmax = Math.min(vmax, tSpeed + 9 + 9 * a);
    } else {
      // following: close up to a few lengths behind and match its speed
      const gapWant = 7 + (1 - a) * 7;
      vmax = Math.min(vmax, dist > gapWant ? tSpeed + (dist - gapWant) * 0.9 : Math.max(0, tSpeed - (gapWant - dist)));
    }

    // the way is open: straight at it, across whatever ground lies between. Not from a street when it is off to one
    // side or behind, though: the street's own bends are the quicker way round then.
    const off = Math.abs(turn(v.heading, Math.atan2(aimX - v.x, aimZ - v.z)));
    // Nor from far back along a street: the line by road knows the bend the target has just taken, and brakes for it in time.
    const streets = this.onRoad && this.tgtOnRoad;
    this.direct = this.los && (!streets || (dist < (this.direct ? 36 : 28) && (off < 1 || dist < 22)));
    if (this.direct) {
      this.n = 0;
      const reach = Math.hypot(aimX - v.x, aimZ - v.z);
      const ld = clamp(reach, 4, 30);
      if (reach > ld) {
        aimX = v.x + ((aimX - v.x) * ld) / reach;
        aimZ = v.z + ((aimZ - v.z) * ld) / reach;
      }
      this.steerFor(aimX, aimZ, vmax, dt, ram || !onFoot ? quarry : null, dist > 18);
      return;
    }
    // out of sight: by road to where it is, planned again as it moves
    this.planT -= dt;
    const moved = Math.hypot(tx - this.goalX, tz - this.goalZ);
    // not in the middle of a bend, though: a line begun there starts with a corner that is not in the street
    const bending = this.pathLimit < 18 && this.planT > -4;
    if (this.n < 2 || this.ended || (this.planT <= 0 && !bending && (moved > 12 || this.offPath > 16))) {
      this.planT = 0.8 + (v.id % 4) * 0.1;
      this.buildGoto(tx, tz, true);
    }
    this.along(clamp(4 + Math.abs(sp) * 0.5, 5.5, 24), false, false);
    this.steerFor(this.aimX, this.aimZ, Math.min(vmax, this.pathLimit), dt, ram || !onFoot ? quarry : null, dist > 30);
  }

  update(dt: number) {
    if (this.gone) return;
    const v = this.vehicle;
    // the player, or another owner, has the wheel now
    if (v.driver !== "ai") {
      this.gone = true;
      this.dropped(this);
      return;
    }
    if (v.dead) {
      const c = v.controls;
      c.throttle = c.brake = c.steer = 0;
      c.boost = c.handbrake = false;
      this.gone = true;
      this.dropped(this);
      return;
    }
    const plan = this.want;
    this.tune(dt);
    if (this.fresh) {
      this.fresh = false;
      this.build();
    }
    this.replanT -= dt;
    const sp = v.speed;
    const careful = this.aggression < 0.35;
    const ld = clamp(4 + Math.abs(sp) * 0.5, 5.5, 24);

    if (plan.mode === "stop") {
      this.halt();
      return;
    }
    if (plan.mode === "chase") {
      this.chase(plan, dt);
      return;
    }
    if (plan.mode === "wander" || plan.mode === "flee") {
      if (!this.tail) {
        // no road to be found: wait where it is, and look again in a while
        this.halt();
        if (this.replanT <= 0) this.fresh = true;
        return;
      }
      this.extend();
      this.along(ld, false, careful);
      if (this.offPath > 18 && this.replanT <= 0) this.fresh = true;
      this.steerFor(this.aimX, this.aimZ, Math.min(this.cruise(plan.mode === "flee" ? plan.speed : undefined), this.pathLimit), dt, null, plan.mode === "flee");
      return;
    }
    if (this.arrived) {
      this.halt();
      return;
    }
    if (plan.mode === "goto") {
      const far = Math.hypot(plan.x - v.x, plan.z - v.z);
      this.along(ld, Boolean(plan.stopAt), careful);
      if (plan.stopAt ? far < 2.4 && Math.abs(sp) < 1.2 : far < 7) {
        this.arrived = true;
        this.halt();
        return;
      }
      // the line ran out short of the place (it was cut to fit, or the vehicle was knocked off it): plan again
      if ((this.ended && far > (plan.stopAt ? 2.4 : 7)) || (this.roadBound && this.offPath > 16)) {
        if (this.replanT <= 0) this.fresh = true;
      }
      let vmax = Math.min(this.cruise(plan.speed), this.pathLimit);
      if (plan.stopAt) {
        // down to a crawl for the last metres, so that it stops on the point and not past it
        vmax = Math.min(vmax, Math.sqrt(2 * this.brake * 0.7 * Math.max(0, far - 1)) + (far > 1.4 ? 1.3 : 0));
        if (this.ended) {
          this.aimX = plan.x;
          this.aimZ = plan.z;
        }
      }
      this.steerFor(this.aimX, this.aimZ, vmax, dt, null, true);
      return;
    }
    // a route that was given
    const loop = Boolean(plan.loop);
    this.along(ld, !loop, false);
    if (!loop) {
      const last = this.n - 1;
      if (this.ended || (this.at >= last - 1 && Math.hypot(this.px[last] - v.x, this.pz[last] - v.z) < 6)) {
        this.arrived = true;
        this.halt();
        return;
      }
    }
    this.steerFor(this.aimX, this.aimZ, Math.min(this.cruise(plan.speed), this.pathLimit), dt, null, true);
  }
}
