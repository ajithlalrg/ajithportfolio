/**
 * The city's traffic. Each car is moved along its lane by the sums below (the vehicles part only draws it and lets
 * things hit it): it holds a speed, slows for the bend at the next junction, stops at the line for a red light or a
 * busy junction, keeps a gap to whatever is in its way, and goes round what will not move. A car that is hit becomes
 * a body of its own; its driver stops, collects itself, and drives back onto a lane.
 */
import type { Game, Lane, Rng, Vehicle } from "../types";
import { clamp, damp, seeded, turn } from "../util";
import type { Pilot } from "./driver";
import { movingKind, paintFor } from "./mix";
import { Arc, lanePoint, type Net, type Spot } from "./net";
import type { View } from "./view";

const MAX = 40;
/** Probes: points along the way ahead, this far apart, that anything in the way is tested against. */
const STEP = 3;
const PROBES = 15;
/** Distances from the player: nothing appears nearer than this in view, or this when out of sight; beyond the last a car is taken away. */
const SHOW_FAR = 130;
const SHOW_HIDDEN = 60;
const RING = 215;
const GONE = 245;
const RECYCLE = 150;

const FREE = 0;
const LANE = 1;
const WOKEN = 2;
const RECOVER = 3;

/** What holds a car up, for the tests and for its patience. */
const NOTHING = 0;
const RED = 1;
const BUSY = 2;
const FULL = 3;
const QUEUE = 4;
const BLOCK = 5;
const ROBOT = 6;
const ZONE = 7;
const WHY = ["", "red", "junction", "no room", "queue", "blocked", "robot", "closed"];

export interface Zone {
  x: number;
  z: number;
  r: number;
  until: number;
  lanes: number[];
}

export interface AmbientHost {
  g: Game;
  net: Net;
  view: View;
  zones: Zone[];
  /** Puts the driver that brings a knocked car back to its lane in it. */
  pilot(v: Vehicle): Pilot;
  /** A car the traffic has let go of for good: someone took it, or its driver gave up. */
  loose(v: Vehicle): void;
}

class Car {
  v: Vehicle | null = null;
  state = FREE;
  lane: Lane;
  next: Lane;
  readonly arc = new Arc();
  inArc = false;
  /** it has the junction ahead: it will not stop at the line */
  committed = false;
  commitAt = 0;
  lockNode = -1;
  lockWide = false;
  s = 0;
  speed = 0;
  /** how this driver takes the limit, and how hard it pulls away */
  pace = 1;
  accel = 2.5;
  halfLen = 2.2;
  halfWid = 0.95;
  /** sideways from the middle of the lane, left positive: where it is and where it is going */
  off = 0;
  offWant = 0;
  slope = 0;
  yawFix = 0;
  still = 0;
  why = NOTHING;
  blockT = 0;
  patience = 4;
  hornAt = 0;
  passT = 0;
  passing = false;
  passEnd = 0;
  /** when it last made headway on the way round */
  passAt = 0;
  passRef: Vehicle | null = null;
  /** the pass carries on into the junction: the car straightens up inside it, not before it */
  passThrough = false;
  asideUntil = 0;
  /** it saw the car in front go round something: it will not wait long before it follows */
  eagerUntil = 0;
  hurryUntil = 0;
  yieldUntil = 0;
  wokeAt = 0;
  calm = 3;
  honked = false;
  pilot: Pilot | null = null;
  recoverAt = 0;
  checkT = 0;
  bornAt = 0;
  /** the probes of this frame, and the stretches between them */
  readonly px = new Float32Array(PROBES + 1);
  readonly pz = new Float32Array(PROBES + 1);
  readonly ux = new Float32Array(PROBES);
  readonly uz = new Float32Array(PROBES);
  readonly len = new Float32Array(PROBES);
  probes = 0;

  constructor(lane: Lane) {
    this.lane = this.next = lane;
  }
}

export interface SpawnNote {
  t: number;
  dist: number;
  inFrame: boolean;
  behindWall: boolean;
  kind: string;
}

export class Ambient {
  readonly cars: Car[] = [];
  count = 0;
  /** where and how each car appeared, for the tests */
  readonly notes: SpawnNote[] = [];
  removedInSight = 0;
  forced = 0;

  private readonly g: Game;
  private readonly net: Net;
  private readonly view: View;
  private readonly rng: Rng = seeded(61803);
  private readonly bySlot = new Map<Vehicle, Car>();
  private readonly lockCount: Uint8Array;
  private readonly lockWide: Uint8Array;
  private readonly lockA: Int16Array;
  private readonly lockB: Int16Array;
  /** whose turn is next at a junction: the lane of a car that has waited its share, and when it last asked */
  private readonly claim: Int16Array;
  private readonly claimAt: Float32Array;
  private readonly nearLanes: Lane[] = [];
  private readonly sirens: Vehicle[] = [];
  private nearT = 0;
  private sirenT = 0;
  private spawnT = 0;
  private cullT = 0;
  private cullAt = 0;
  private burst = 2;
  private hornAt = -9;
  private readonly spot: Spot = { x: 0, z: 0, tx: 0, tz: 1 };
  private readonly spare = new Arc();

  /* what the last look along a car's way found */
  private hitGap = 0;
  private hitSpeed = 0;
  private hitVeh: Vehicle | null = null;
  private hitRobot = false;
  private hitX = 0;
  private hitZ = 0;
  private hitLong = 0;
  private hitLat = 0;

  constructor(private readonly host: AmbientHost) {
    this.g = host.g;
    this.net = host.net;
    this.view = host.view;
    const lanes = this.net.roads.lanes;
    const n = this.net.roads.nodes.length;
    this.lockCount = new Uint8Array(n);
    this.lockWide = new Uint8Array(n);
    this.lockA = new Int16Array(n).fill(-1);
    this.lockB = new Int16Array(n).fill(-1);
    this.claim = new Int16Array(n).fill(-1);
    this.claimAt = new Float32Array(n).fill(-99);
    if (lanes.length) for (let i = 0; i < MAX; i++) this.cars.push(new Car(lanes[0]));
  }

  /* ------------------------------------------------------------------ the way */

  /** The point d metres further along a car's way (the middle of its lane: the sideways offset is left out). */
  private ahead(c: Car, d: number, out: Spot) {
    let s = c.s + d;
    if (!c.inArc) {
      const length = c.lane.length;
      if (s <= length) {
        lanePoint(c.lane, s, out);
        return;
      }
      s -= length;
    }
    if (s <= c.arc.length) c.arc.at(s / c.arc.length, out);
    else lanePoint(c.next, s - c.arc.length, out);
  }

  /** Where the sideways offset will be after ds more metres: it eases over, never steeper than a car can swing. */
  private ease(off: number, want: number, ds: number) {
    return off + clamp((want - off) * (1 - Math.exp(-0.5 * ds)), -0.8 * ds, 0.8 * ds);
  }

  private setProbes(c: Car, reach: number) {
    const spot = this.spot;
    const d0 = Math.max(0, c.halfLen - c.halfWid - 0.35);
    const n = clamp(Math.ceil(reach / STEP), 3, PROBES);
    const toArc = c.inArc ? 0 : c.lane.length - c.s;
    // how far along the road the car is, counted on from its lane into the junction
    const at = c.inArc ? c.lane.length + c.s : c.s;
    const through = c.passing && c.passThrough;
    let off = c.off;
    for (let k = 0; k <= n; k++) {
      const d = d0 + k * STEP;
      if (k > 0) {
        // the offset goes back to nothing once past what is being gone round, and through a junction
        const want = (!through && d > toArc - 6) || (c.passing && at + d > c.passEnd) ? 0 : c.offWant;
        // in short steps, as the car itself will move: a guess that swung over sooner than the car can would call a tight way clear
        if (want - off > 1.5 || off - want > 1.5) for (let q = 0; q < 3; q++) off = this.ease(off, want, STEP / 3);
        else off = this.ease(off, want, STEP);
      }
      this.ahead(c, d, spot);
      c.px[k] = spot.x + spot.tz * off;
      c.pz[k] = spot.z - spot.tx * off;
      if (k > 0) {
        const dx = c.px[k] - c.px[k - 1];
        const dz = c.pz[k] - c.pz[k - 1];
        const len = Math.hypot(dx, dz) || 1;
        c.len[k - 1] = len;
        c.ux[k - 1] = dx / len;
        c.uz[k - 1] = dz / len;
      }
    }
    c.probes = n;
  }

  /** How far along the probes a circle is first met: metres from the first probe, or -1. */
  private sweep(c: Car, cx: number, cz: number, r: number) {
    const reach = c.halfWid + 0.35 + r;
    const r2 = reach * reach;
    let walked = 0;
    for (let k = 0; k < c.probes; k++) {
      const len = c.len[k];
      const rx = cx - c.px[k];
      const rz = cz - c.pz[k];
      const a = rx * c.ux[k] + rz * c.uz[k];
      if (a > -reach && a < len + reach) {
        const l = rx * c.uz[k] - rz * c.ux[k];
        const l2 = l * l;
        if (l2 < r2) {
          const enter = a - Math.sqrt(r2 - l2);
          if (enter <= len && (enter >= 0 || k === 0 || a >= 0)) return walked + Math.max(0, enter);
        }
      }
      walked += len;
    }
    return -1;
  }

  /** Looks along the probes for the nearest vehicle or robot in the way. Returns false when the way is clear. */
  private sense(c: Car, reach: number, skip: Vehicle | null) {
    const g = this.g;
    const v = c.v;
    if (!v) return false;
    let best = 1e9;
    this.hitVeh = null;
    this.hitRobot = false;
    const box = reach + 9;
    for (const o of g.vehicles.all) {
      if (o === v || o === skip) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      if (dx > box || dx < -box || dz > box || dz < -box || Math.abs(o.y - v.y) > 2.5) continue;
      // the other vehicle as a row of circles along its body
      const ol = o.spec.length;
      // what is being gone round was measured for room before the car set off: a hair's breadth is enough on the way past
      const r = o.spec.width / 2 - (o === c.passRef ? 0.3 : 0);
      const n = ol > 5.5 ? 4 : ol > 2.6 ? 3 : 1;
      const span = Math.max(0, ol / 2 - r);
      const sin = Math.sin(o.heading);
      const cos = Math.cos(o.heading);
      for (let i = 0; i < n; i++) {
        const along = n === 1 ? 0 : -span + (2 * span * i) / (n - 1);
        const d = this.sweep(c, o.x + sin * along, o.z + cos * along, r);
        if (d >= 0 && d < best) {
          best = d;
          this.hitVeh = o;
          this.hitRobot = false;
        }
      }
    }
    for (const p of g.peds.all) {
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      if (dx > box || dx < -box || dz > box || dz < -box || p.state === "ride") continue;
      const d = this.sweep(c, p.x, p.z, 0.75);
      if (d >= 0 && d < best) {
        best = d;
        this.hitVeh = null;
        this.hitRobot = true;
        this.hitX = p.x;
        this.hitZ = p.z;
      }
    }
    const player = g.player;
    if (player.mode === "foot" && Math.abs(player.pos.y - v.y) < 2.5) {
      const d = this.sweep(c, player.pos.x, player.pos.z, 0.75);
      if (d >= 0 && d < best) {
        best = d;
        this.hitVeh = null;
        this.hitRobot = true;
        this.hitX = player.pos.x;
        this.hitZ = player.pos.z;
      }
    }
    if (best > reach) return false;
    this.hitGap = best;
    const o = this.hitVeh;
    if (o) {
      // how fast it goes the car's own way, and how much room it takes along and across the lane
      const sin = Math.sin(v.heading);
      const cos = Math.cos(v.heading);
      this.hitSpeed = o.vx * sin + o.vz * cos;
      const cs = Math.abs(Math.cos(o.heading - c.lane.heading));
      const sn = Math.abs(Math.sin(o.heading - c.lane.heading));
      this.hitX = o.x;
      this.hitZ = o.z;
      this.hitLong = (o.spec.length * cs + o.spec.width * sn) / 2;
      this.hitLat = (o.spec.length * sn + o.spec.width * cs) / 2;
    } else {
      this.hitSpeed = 0;
      // a robot is given a wide berth
      this.hitLong = this.hitLat = 0.9;
    }
    return true;
  }

  /* ---------------------------------------------------------------- junctions */

  private lockFree(node: number, lane: Lane, wide: boolean) {
    // someone has waited long enough for this junction: nobody else goes in ahead of them
    const claim = this.claim[node];
    if (claim >= 0 && claim !== lane.id && this.g.time - this.claimAt[node] < 2) return false;
    if (this.lockCount[node] === 0) return true;
    const a = this.lockA[node];
    const b = this.lockB[node];
    if (lane.id === a || lane.id === b) return b < 0 || (!wide && this.lockWide[node] === 0);
    if (b >= 0 || a < 0) return false;
    // two streams may share a junction when they face each other and neither crosses the other's way
    const facing = Math.cos(lane.heading - this.net.roads.lanes[a].heading) < -0.9;
    return facing && !wide && this.lockWide[node] === 0;
  }

  private lockTake(c: Car, node: number, wide: boolean) {
    if (this.lockCount[node] === 0) {
      this.lockA[node] = c.lane.id;
      this.lockB[node] = -1;
    } else if (c.lane.id !== this.lockA[node]) this.lockB[node] = c.lane.id;
    this.lockCount[node]++;
    if (this.claim[node] === c.lane.id) this.claim[node] = -1;
    if (wide) this.lockWide[node]++;
    c.lockNode = node;
    c.lockWide = wide;
  }

  private lockDrop(c: Car) {
    const node = c.lockNode;
    if (node < 0) return;
    c.lockNode = -1;
    if (this.lockCount[node] > 0) this.lockCount[node]--;
    if (c.lockWide && this.lockWide[node] > 0) this.lockWide[node]--;
    if (this.lockCount[node] === 0) {
      this.lockA[node] = this.lockB[node] = -1;
      this.lockWide[node] = 0;
    }
  }

  /** Is there room for this car at the start of the lane it wants? */
  private roomOn(c: Car, lane: Lane) {
    const need = c.halfLen * 2 + 3;
    for (const o of this.cars) {
      if (o.state !== LANE || o === c) continue;
      if (!o.inArc && o.lane === lane) {
        if (o.s - o.halfLen < need && o.speed < 3) return false;
      } else if (o.inArc && o.next === lane && o.speed < 1.5) return false;
    }
    return true;
  }

  /** May the car cross the line at the end of its lane? Sets why not. */
  private gate(c: Car, room: number) {
    const lane = c.lane;
    const node = this.net.roads.nodes[lane.to];
    if (node.signal) {
      const light = this.net.roads.signal(node.id, lane.heading);
      // amber: stop if there is room to (a car that stands at the line does not set off on it)
      if (light === "red" || (light === "amber" && (room > (c.speed * c.speed) / 9 || c.speed < 3))) {
        c.why = RED;
        return false;
      }
    }
    if (!this.roomOn(c, c.next)) {
      c.why = FULL;
      return false;
    }
    if (node.out.length >= 3 && (!this.lockFree(node.id, lane, this.wide(c)) || this.crossed(c, node.x, node.z, this.wide(c)))) {
      c.why = BUSY;
      // a stream that never breaks would keep a side road waiting for ever: after a while the next gap is this car's
      const time = this.g.time;
      if (c.still > 5 && room < 1 && (this.claim[node.id] < 0 || time - this.claimAt[node.id] > 2)) this.claim[node.id] = lane.id;
      if (this.claim[node.id] === lane.id) this.claimAt[node.id] = time;
      return false;
    }
    return true;
  }

  /**
   * Is anyone who is not of the traffic crossing this junction, or about to? Traffic Control, rivals and convoys drive
   * themselves and know nothing of whose turn it is: the traffic gives way to them. (The player is only waited for once
   * inside the junction: a city that froze whenever the player came near would give nothing to dodge.)
   */
  private crossed(c: Car, nx: number, nz: number, wide: boolean) {
    const fx = Math.sin(c.lane.heading);
    const fz = Math.cos(c.lane.heading);
    for (const o of this.g.vehicles.all) {
      if (o === c.v || o.kinematic || o.dead) continue;
      const sp2 = o.vx * o.vx + o.vz * o.vz;
      if (sp2 < 0.25) continue;
      // going the same way, or coming the other way past a car that does not turn across it: the paths do not cross
      const same = (o.vx * fx + o.vz * fz) / Math.sqrt(sp2);
      if (same > 0.8 || (same < -0.8 && !wide)) continue;
      let dx = o.x - nx;
      let dz = o.z - nz;
      if (dx > -9 && dx < 9 && dz > -9 && dz < 9) return true;
      if (o.driver !== "ai" || sp2 < 6) continue;
      // where it will be in a second and a bit
      dx += o.vx * 1.3;
      dz += o.vz * 1.3;
      if (dx > -9 && dx < 9 && dz > -9 && dz < 9) return true;
    }
    return false;
  }

  /** A turn across the oncoming stream (to the right, or right round). */
  private wide(c: Car) {
    return c.arc.turn < -0.3 || Math.abs(c.arc.turn) > 2.8;
  }

  private turnSpeed(c: Car) {
    const t = c.arc.turn;
    const heavy = c.halfLen > 3 ? 0.78 : 1;
    if (Math.abs(t) > 2.8) return 3 * heavy;
    if (t > 0.3) return 5.2 * heavy;
    if (t < -0.3) return 7.2 * heavy;
    return 14;
  }

  /**
   * The way on at the end of a lane. Away from the player most drivers turn for where the player is: the streets round
   * the player are the ones being looked at, and a car that wanders off is only taken away and put down again.
   */
  private wayOn(lane: Lane): Lane {
    const net = this.net;
    const view = this.view;
    const any = net.pickNext(lane, this.rng);
    if (lane.next.length < 2 || Math.hypot(lane.bx - view.x, lane.bz - view.z) < 55 || this.rng() > 0.65) return any;
    const lanes = net.roads.lanes;
    let best = any;
    let least = Infinity;
    for (const id of lane.next) {
      const l = lanes[id];
      if (net.bad[id] || net.closed[id] || Math.abs(turn(lane.heading, l.heading)) > 2.6) continue;
      const far = Math.hypot(l.bx - view.x, l.bz - view.z);
      if (far < least) {
        least = far;
        best = l;
      }
    }
    return best;
  }

  private setLane(c: Car, lane: Lane) {
    c.lane = lane;
    c.next = this.wayOn(lane);
    c.arc.set(lane, c.next);
    c.inArc = false;
    c.committed = false;
  }

  /* ---------------------------------------------------------- going round */

  /** Is the other side of the road empty for as long as a pass from s0 to s1 along the lane takes? */
  private oncomingFree(c: Car, s0: number, s1: number) {
    const lane = c.lane;
    const fx = Math.sin(lane.heading);
    const fz = Math.cos(lane.heading);
    for (const o of this.g.vehicles.all) {
      if (o === c.v || o === this.hitVeh) continue;
      const rx = o.x - lane.ax;
      const rz = o.z - lane.az;
      const lo = rx * fz - rz * fx;
      if (lo > -1.6 || lo < -7.8) continue;
      const so = rx * fx + rz * fz;
      const coming = o.vx * fx + o.vz * fz < -1;
      // whoever is coming will see the car in its way and ease off: it only has to be far enough for that. A driver who
      // has stood a good while takes a smaller gap, or in a busy street would stand for ever.
      if (so > s0 - 4 && so < s1 + (coming ? (c.still > 9 ? 30 : 50) : 7)) return false;
    }
    return true;
  }

  /** Blocked by something that will not move: go round it when there is a way, or leave the junction another way. */
  private tryPass(c: Car) {
    if (!this.sense(c, 14, null)) return;
    if (c.inArc) {
      this.reroute(c);
      return;
    }
    const lane = c.lane;
    const fx = Math.sin(lane.heading);
    const fz = Math.cos(lane.heading);
    const so = (this.hitX - lane.ax) * fx + (this.hitZ - lane.az) * fz;
    const lo = (this.hitX - lane.ax) * fz - (this.hitZ - lane.az) * fx;
    if (so - this.hitLong > lane.length - 0.5) {
      // it stands in the junction itself
      this.reroute(c);
      return;
    }
    const end = so + this.hitLong + c.halfLen + 2.5;
    // too near the junction to be back in lane before it: round it and straight on in, when the junction can be had
    const through = end + 7.5 > lane.length - c.halfLen - 2;
    if (through && !c.committed && !this.gate(c, lane.length - c.halfLen - 1.2 - c.s)) return;
    const need = c.halfWid + this.hitLat + 0.75;
    const left = lo + need;
    const right = lo - need;
    const leftFits = left + c.halfWid <= 2.35;
    const rightFits = right - c.halfWid >= -7.2;
    let off: number;
    if (leftFits && (!rightFits || Math.abs(left) < Math.abs(right))) off = left;
    else if (rightFits) off = right;
    else return;
    const till = Math.min(end + 9, lane.length + 6);
    // over the middle of the road: only when nothing is coming
    if (off - c.halfWid < -2.2 && !this.oncomingFree(c, c.s, till)) return;
    const was = c.offWant;
    const ref = this.hitVeh;
    c.offWant = off;
    c.passing = true;
    c.passThrough = through;
    c.passEnd = end;
    c.passAt = this.g.time;
    this.setProbes(c, Math.min(42, till - c.s));
    if (this.sense(c, Math.min(42, till - c.s), null)) {
      // the way round is not clear either
      c.offWant = was;
      c.passing = false;
      c.passThrough = false;
      return;
    }
    c.passRef = ref;
    if (through && !c.committed) {
      c.committed = true;
      c.commitAt = this.g.time;
      const node = this.net.roads.nodes[lane.to];
      if (node.out.length >= 3) this.lockTake(c, node.id, this.wide(c));
    }
  }

  /**
   * The way through the junction is shut by something that will not move: take another way out of it, if one is open.
   * A car that is already in the junction bends away from where it stands.
   */
  private reroute(c: Car) {
    const lane = c.lane;
    const net = this.net;
    if (lane.next.length < 2) return false;
    const lanes = net.roads.lanes;
    const old = c.next;
    const sWas = c.s;
    this.spare.copy(c.arc);
    let hx = 0;
    let hz = 0;
    let hh = 0;
    if (c.inArc) {
      const spot = this.spot;
      this.ahead(c, 0, spot);
      hx = spot.x;
      hz = spot.z;
      hh = Math.atan2(spot.tx, spot.tz);
    }
    for (const id of lane.next) {
      const to = lanes[id];
      if (to === old || net.bad[id] || net.closed[id]) continue;
      if (c.inArc) {
        // only a way that lies ahead, far enough off and not so far round that no car could make the turn
        const dx = to.ax - hx;
        const dz = to.az - hz;
        const far = Math.hypot(dx, dz);
        if (far < 5.5 || dx * Math.sin(hh) + dz * Math.cos(hh) < 2 || Math.abs(turn(hh, to.heading)) > 1.9) continue;
        c.arc.setFrom(hx, hz, hh, to);
        c.s = 0;
      } else c.arc.set(lane, to);
      c.next = to;
      this.setProbes(c, 24);
      if (!this.sense(c, 24, null) && this.roomOn(c, to)) {
        c.blockT = 0;
        return true;
      }
    }
    c.next = old;
    c.arc.copy(this.spare);
    c.s = sWas;
    return false;
  }

  /* ------------------------------------------------------------- one car */

  private driveLane(c: Car, dt: number) {
    const g = this.g;
    const v = c.v;
    if (!v) return;
    const time = g.time;
    const lane = c.lane;
    const wet = clamp(g.env.wet, 0, 1);

    let want = (c.inArc ? Math.min(lane.limit, c.next.limit) : lane.limit) * c.pace * (1 - 0.16 * wet);
    if (time < c.hurryUntil) want *= 1.25;
    if (time < c.yieldUntil) want = Math.min(want, 4.5);
    if (c.passing) want = Math.min(want, 6.5);
    let target = want;
    c.why = NOTHING;

    /* ---- the bend ahead, and the line before it */
    const arcV = this.turnSpeed(c);
    let lineAt = 1e9;
    if (c.inArc) target = Math.min(target, arcV);
    else {
      const toEnd = lane.length - c.s;
      target = Math.min(target, Math.sqrt(arcV * arcV + 2 * 2.6 * toEnd));
      const room = lane.length - c.halfLen - 1.2 - c.s;
      if (c.committed && c.speed < 0.2 && room > -0.3 && !c.passing && time - c.commitAt > 2.5) {
        // it had the junction but was stopped short of it: the junction is given back, and the light asked again
        c.committed = false;
        this.lockDrop(c);
      }
      if (c.committed && !c.passing && room > (c.speed * c.speed) / 7 + 1) {
        // it took the junction on green and has slowed for its turn since: if the light has changed and it can still stop, it stops
        const node = this.net.roads.nodes[lane.to];
        if (node.signal && this.net.roads.signal(node.id, lane.heading) !== "green") {
          c.committed = false;
          this.lockDrop(c);
        }
      }
      if (!c.committed && room < (c.speed * c.speed) / 6 + 16) {
        if (this.gate(c, room)) {
          // near enough that it could not stop anyway: the junction is taken
          if (room < Math.max(1, (c.speed * c.speed) / 8)) {
            c.committed = true;
            c.commitAt = this.g.time;
            const node = this.net.roads.nodes[lane.to];
            if (node.out.length >= 3) this.lockTake(c, node.id, this.wide(c));
          }
        } else {
          lineAt = Math.max(0, room);
          target = Math.min(target, Math.sqrt(2 * 3 * lineAt));
          // a short lane, or a wait that has gone on too long: through it goes, with care
          if (room < -0.5 || (c.still > 20 && c.why !== RED)) {
            c.committed = true;
            c.commitAt = this.g.time;
            this.forced++;
            const node = this.net.roads.nodes[lane.to];
            if (node.out.length >= 3) this.lockTake(c, node.id, this.wide(c));
            lineAt = 1e9;
          }
        }
      }
    }

    /* ---- sideways: out of the way of a horn or a siren, round what is stopped, back again after it */
    if (c.passing) {
      const ref = c.passRef;
      const at = c.inArc ? lane.length + c.s : c.s;
      const moved = ref !== null && Math.hypot(ref.vx, ref.vz) > 1.5 && at < c.passEnd - c.halfLen * 2 - 4;
      if (at > c.passEnd || moved || (c.inArc && !c.passThrough)) {
        // past it (or it has driven off): back into the lane
        c.passing = false;
        c.passThrough = false;
        c.passRef = null;
      } else if (c.speed > 0.5) c.passAt = time;
      else if (time - c.passAt > 7) {
        // held up half way round: think again from here
        c.passing = false;
        c.passThrough = false;
        c.passRef = null;
        c.blockT = 0;
      }
    }
    if (!c.passing) {
      const aside = time < c.asideUntil && !c.inArc && lane.length - c.s > 12;
      c.offWant = aside ? Math.min(1.4, 2.3 - c.halfWid) : 0;
    }

    /* ---- whatever is in the way */
    const reach = clamp((c.speed * c.speed) / 6.4 + 9 + c.speed * 0.5, 12, 42);
    this.setProbes(c, reach);
    let hard = false;
    let blocked = false;
    if (this.sense(c, reach, null)) {
      const o = this.hitVeh;
      const mate = o ? this.bySlot.get(o) : undefined;
      const queue = mate !== undefined && mate.state === LANE;
      // the car in front has found a way round something: this one will not wait as long when its turn comes
      if (queue && mate.passing) c.eagerUntil = time + 12;
      const lead = Math.max(0, this.hitSpeed);
      // behind a queue, close up; behind anything else leave room to pull out and go round
      const g0 = queue ? 2.1 + 0.12 * c.speed : this.hitRobot ? 3.6 : 5;
      const gap = this.hitGap;
      const allowed = gap > g0 ? Math.sqrt(lead * lead + 2 * 3 * (gap - g0)) : Math.max(0, lead - (g0 - gap) * 1.5);
      if (allowed < target) {
        target = gap < 0.5 ? 0 : allowed;
        c.why = queue ? QUEUE : this.hitRobot ? ROBOT : BLOCK;
        hard = c.speed * c.speed - lead * lead > 2 * 5 * Math.max(0.3, gap - g0 * 0.5);
        blocked = !queue && lead < 0.5;
      }
    }

    /* ---- a street that a ticket has closed: wait at its edge */
    const zones = this.host.zones;
    if (zones.length) {
      for (const zone of zones) {
        for (let k = 1; k <= c.probes; k += 2) {
          const dx = c.px[k] - zone.x;
          const dz = c.pz[k] - zone.z;
          if (dx * dx + dz * dz > zone.r * zone.r) continue;
          const room = Math.max(0, (k - 1) * STEP - 2);
          if (Math.sqrt(2 * 3 * room) < target) {
            target = Math.sqrt(2 * 3 * room);
            c.why = ZONE;
          }
          break;
        }
      }
    }

    /* ---- speed */
    if (target < c.speed) c.speed = Math.max(target, c.speed - (hard ? 11 : 5) * dt);
    else c.speed = Math.min(target, c.speed + c.accel * dt);
    if (c.speed < 0.02) c.speed = 0;
    let ds = c.speed * dt;
    if (!c.inArc && !c.committed && lineAt < 1e8 && ds > lineAt) {
      ds = lineAt;
      c.speed = 0;
    }

    /* ---- patience: the horn, then round it */
    if (c.speed < 0.3) c.still += dt;
    else c.still = 0;
    if (blocked && c.speed < 0.5) {
      c.blockT += dt;
      const near = Math.hypot(v.x - g.player.pos.x, v.z - g.player.pos.z) < 70;
      if (c.blockT > 3 && near && time > c.hornAt && time > this.hornAt + 1.4) {
        c.hornAt = time + 4 + this.rng() * 5;
        this.hornAt = time;
        v.horn();
      }
      c.passT -= dt;
      if (c.blockT > (time < c.eagerUntil ? 1.2 : c.patience) && !c.passing && c.passT <= 0) {
        c.passT = 0.5;
        this.tryPass(c);
      }
    } else {
      c.blockT = Math.max(0, c.blockT - dt * 2);
      // a long wait in a queue that is going nowhere earns a short horn now and then
      if (c.still > 14 && c.why === QUEUE && time > c.hornAt && time > this.hornAt + 3 && Math.hypot(v.x - g.player.pos.x, v.z - g.player.pos.z) < 60) {
        c.hornAt = time + 8 + this.rng() * 8;
        this.hornAt = time;
        v.horn();
      }
    }

    /* ---- move */
    const offWas = c.off;
    if (ds > 0) {
      c.off = this.ease(c.off, c.offWant, ds);
      c.slope = damp(c.slope, (c.off - offWas) / ds, 10, dt);
    } else c.slope = damp(c.slope, 0, 4, dt);
    c.s += ds;
    if (!c.inArc && c.s >= lane.length) {
      c.s -= lane.length;
      c.inArc = true;
    }
    if (c.inArc && c.s >= c.arc.length) {
      const over = c.s - c.arc.length;
      this.lockDrop(c);
      this.setLane(c, c.next);
      c.s = over;
      // whatever was being gone round lies behind on the last street
      c.passing = false;
      c.passThrough = false;
      c.passRef = null;
    }
    const spot = this.spot;
    this.ahead(c, 0, spot);
    c.yawFix *= Math.exp(-3 * dt);
    const heading = Math.atan2(spot.tx, spot.tz) + Math.atan(c.slope) + c.yawFix;
    v.x = spot.x + spot.tz * c.off;
    v.z = spot.z - spot.tx * c.off;
    v.heading = heading;
    // the vehicles part works these out too; they are written here so that they are right whoever reads them first
    v.vx = Math.sin(heading) * c.speed;
    v.vz = Math.cos(heading) * c.speed;
  }

  /** Hit: the driver stops and collects itself. */
  private wake(c: Car) {
    this.lockDrop(c);
    c.state = WOKEN;
    c.wokeAt = this.g.time;
    c.calm = 3 + this.rng() * 2.5;
    c.honked = false;
    c.passing = false;
    c.passThrough = false;
    c.passRef = null;
    c.off = c.offWant = c.slope = 0;
    c.inArc = false;
    c.committed = false;
  }

  private woken(c: Car) {
    const v = c.v;
    if (!v) return;
    const g = this.g;
    const k = v.controls;
    const sp = v.speed;
    // the brake pedal is reverse too: it is held only while the car still rolls forward
    k.throttle = sp < -0.8 ? 0.6 : 0;
    k.brake = sp > 0.6 ? 1 : 0;
    k.handbrake = Math.abs(sp) < 2.5;
    k.steer = 0;
    k.boost = false;
    const since = g.time - Math.max(v.bumpedAt, c.wokeAt);
    if (!c.honked && since > 0.5 && Math.hypot(v.x - g.player.pos.x, v.z - g.player.pos.z) < 30) {
      c.honked = true;
      v.horn();
    }
    if (since < c.calm || Math.abs(sp) > 1 || v.airborne) return;
    if (v.health < v.spec.health * 0.3 || g.world.isWater(v.x, v.z)) {
      // too far gone to drive on: the robot leaves it where it stands
      k.handbrake = true;
      v.driver = "none";
      this.release(c);
      this.host.loose(v);
      return;
    }
    c.pilot = this.host.pilot(v);
    c.state = RECOVER;
    c.recoverAt = g.time;
    c.checkT = 1.2;
  }

  private recover(c: Car, dt: number) {
    const v = c.v;
    const pilot = c.pilot;
    if (!v || !pilot) return;
    const g = this.g;
    if (pilot.gone) {
      c.pilot = null;
      this.release(c);
      this.host.loose(v);
      return;
    }
    if (v.bumpedAt > c.recoverAt + 0.3) {
      // hit again: stop again
      pilot.drop();
      c.pilot = null;
      c.state = WOKEN;
      c.wokeAt = g.time;
      return;
    }
    if (g.time - c.recoverAt > 32) {
      // it cannot find its way back: the driver gives up
      pilot.release();
      c.pilot = null;
      this.release(c);
      this.host.loose(v);
      return;
    }
    c.checkT -= dt;
    if (c.checkT > 0) return;
    c.checkT = 0.25;
    // back on a lane, going its way: the sums take over again
    const near = this.net.roads.nearestLane(v.x, v.z);
    if (!near || near.dist > 0.9) return;
    const lane = near.lane;
    const s = near.t * lane.length;
    if (this.net.bad[lane.id] || s < 3 || s > lane.length - 14 || v.speed < 0 || v.speed > lane.limit + 3) return;
    const lean = Math.atan2(Math.sin(v.heading - lane.heading), Math.cos(v.heading - lane.heading));
    if (Math.abs(lean) > 0.16) return;
    const fx = Math.sin(lane.heading);
    const fz = Math.cos(lane.heading);
    pilot.drop();
    c.pilot = null;
    this.setLane(c, lane);
    c.s = s;
    c.off = (v.x - lane.ax - fx * s) * fz - (v.z - lane.az - fz * s) * fx;
    c.offWant = 0;
    c.slope = 0;
    c.yawFix = lean;
    c.speed = Math.max(0, v.speed);
    c.still = 0;
    c.blockT = 0;
    c.state = LANE;
    v.kinematic = true;
  }

  /** Forgets a car without touching its vehicle. */
  private release(c: Car) {
    if (c.state === FREE) return;
    this.lockDrop(c);
    if (c.pilot) {
      c.pilot.drop();
      c.pilot = null;
    }
    if (c.v) this.bySlot.delete(c.v);
    c.v = null;
    c.state = FREE;
    c.passRef = null;
    this.count--;
  }

  /** Takes a car out of the game. */
  private remove(c: Car) {
    const v = c.v;
    this.release(c);
    v?.remove();
  }

  /* --------------------------------------------------------- in and out */

  private refreshNear() {
    const list = this.nearLanes;
    list.length = 0;
    const { x, z } = this.view;
    for (const lane of this.net.roads.lanes) {
      if (this.net.bad[lane.id] || this.net.closed[lane.id] || lane.length < 26) continue;
      const mx = (lane.ax + lane.bx) / 2 - x;
      const mz = (lane.az + lane.bz) / 2 - z;
      const reach = RING + lane.length / 2 + 60;
      if (mx * mx + mz * mz < reach * reach) list.push(lane);
    }
  }

  /** One try at putting a car on a lane where nobody is looking. */
  private trySpawn() {
    const g = this.g;
    const view = this.view;
    const list = this.nearLanes;
    if (!list.length) return false;
    const rng = this.rng;
    const lane = list[Math.floor(rng() * list.length)];
    const s = 8 + rng() * (lane.length - 22);
    const spot = this.spot;
    lanePoint(lane, s, spot);
    const x = spot.x;
    const z = spot.z;
    // round where the player is heading
    const cx = view.x + view.vx * 2.2;
    const cz = view.z + view.vz * 2.2;
    const d = Math.hypot(x - cx, z - cz);
    if (d > RING) return false;
    const far = view.far(x, z);
    const here = Math.hypot(x - view.x, z - view.z);
    if (far < SHOW_HIDDEN || here < SHOW_HIDDEN) return false;
    // most should be coming this way: a car that drives off is soon taken away again
    const coming = ((view.x - x) * spot.tx + (view.z - z) * spot.tz) / Math.max(1, here);
    if (coming < -0.2 && rng() < 0.75) return false;
    const inFrame = view.inFrame(x, z);
    let behindWall = false;
    if (far < SHOW_FAR) {
      if (inFrame) {
        behindWall = view.behindWall(x, z);
        if (!behindWall) return false;
      }
    }
    for (const zone of this.host.zones) if ((x - zone.x) * (x - zone.x) + (z - zone.z) * (z - zone.z) < (zone.r + 10) * (zone.r + 10)) return false;
    for (const o of g.vehicles.all) {
      const dx = o.x - x;
      const dz = o.z - z;
      if (dx * dx + dz * dz < 14 * 14) return false;
    }
    let c: Car | null = null;
    for (const one of this.cars) {
      if (one.state === FREE) {
        c = one;
        break;
      }
    }
    if (!c) return false;
    const kind = movingKind(g.world.districtAt(x, z).id, rng);
    const v = g.vehicles.spawn(kind, x, z, lane.heading, {
      color: paintFor(kind, rng),
      tags: ["traffic"],
      driver: "ai",
      kinematic: true,
    });
    c.v = v;
    c.state = LANE;
    this.count++;
    this.bySlot.set(v, c);
    this.setLane(c, lane);
    c.s = s;
    c.halfLen = v.spec.length / 2;
    c.halfWid = v.spec.width / 2;
    // every driver takes the limit a little differently; heavy things pull away slowly
    c.pace = 0.8 + rng() * 0.28;
    c.accel = (kind === "truck" ? 1.5 : kind === "van" ? 2 : kind === "sports" || kind === "muscle" || kind === "bike" ? 3.1 : 2.5) * (0.9 + rng() * 0.2);
    c.patience = 3.5 + rng() * 3;
    c.speed = Math.min(lane.limit * c.pace, Math.sqrt(2 * 2.6 * (lane.length - s)));
    c.off = c.offWant = c.slope = c.yawFix = 0;
    c.still = c.blockT = 0;
    c.passing = false;
    c.passThrough = false;
    c.passRef = null;
    c.lockNode = -1;
    c.asideUntil = c.hurryUntil = c.yieldUntil = c.eagerUntil = 0;
    c.hornAt = g.time + 2 + rng() * 4;
    c.bornAt = g.time;
    c.why = NOTHING;
    v.vx = spot.tx * c.speed;
    v.vz = spot.tz * c.speed;
    if (g.debug) {
      if (this.notes.length >= 400) this.notes.shift();
      this.notes.push({
        t: +g.time.toFixed(1),
        dist: Math.round(far),
        inFrame,
        behindWall: far < SHOW_FAR ? behindWall : inFrame && view.behindWall(x, z),
        kind,
      });
    }
    return true;
  }

  /** Looks at one car a frame: too far away, or driving off where nobody sees it, and it goes. */
  private cull(budget: number) {
    const view = this.view;
    const c = this.cars[this.cullAt++ % MAX];
    const v = c.v;
    if (c.state === FREE || !v) return;
    const d = Math.hypot(v.x - view.x, v.z - view.z);
    const far = view.far(v.x, v.z);
    let go = d > GONE && far > GONE;
    if (!go && c.state === LANE && this.g.time > this.cullT) {
      const over = this.count > budget;
      const leaving = (v.x - view.x) * v.vx + (v.z - view.z) * v.vz > 0.3 * d * c.speed;
      // held up for good where nobody looks: start again somewhere else
      const jammed = c.still > 16 && c.why !== RED;
      if ((over || jammed || (d > RECYCLE && far > RECYCLE && (leaving || c.speed < 1))) && far > SHOW_HIDDEN && !view.sees(v.x, v.z)) {
        go = true;
        this.cullT = this.g.time + 0.35;
      }
    }
    if (!go) return;
    if (this.g.debug && far < SHOW_FAR && view.sees(v.x, v.z)) this.removedInSight++;
    this.remove(c);
  }

  /* ----------------------------------------------------------- the frame */

  update(dt: number, budget: number) {
    const g = this.g;
    const view = this.view;
    const time = g.time;

    // who is coming through with a siren: anything of Traffic Control's that is in a hurry
    this.sirenT -= dt;
    if (this.sirenT <= 0) {
      this.sirenT = 0.3;
      this.sirens.length = 0;
      for (const o of g.vehicles.all) if (o.tags.has("police") && !o.dead && o.vx * o.vx + o.vz * o.vz > 81) this.sirens.push(o);
      if (this.sirens.length) {
        for (const c of this.cars) {
          const v = c.v;
          if (c.state !== LANE || !v) continue;
          for (const o of this.sirens) {
            const sp = Math.hypot(o.vx, o.vz);
            const fx = o.vx / sp;
            const fz = o.vz / sp;
            const a = (v.x - o.x) * fx + (v.z - o.z) * fz;
            const l = (v.x - o.x) * fz - (v.z - o.z) * fx;
            // ahead of it, on its street, going its way: slow down and keep left
            if (a > 0 && a < 75 && Math.abs(l) < 9 && Math.sin(v.heading) * fx + Math.cos(v.heading) * fz > 0.3) c.asideUntil = c.yieldUntil = time + 1.2;
          }
        }
      }
    }

    for (const c of this.cars) {
      const v = c.v;
      if (c.state === FREE || !v) continue;
      if (v.dead) {
        // a wreck: the vehicles part clears it away when the player has gone
        this.release(c);
        continue;
      }
      if (v.driver !== "ai") {
        // someone has taken it: the fleet is shared
        this.release(c);
        this.host.loose(v);
        continue;
      }
      if (c.state === LANE) {
        if (v.kinematic) this.driveLane(c, dt);
        else this.wake(c);
      }
      if (c.state === WOKEN) this.woken(c);
      else if (c.state === RECOVER) this.recover(c, dt);
    }

    /* ---- in and out */
    this.nearT -= dt;
    if (this.nearT <= 0 || view.jumped) {
      this.nearT = 0.5;
      this.refreshNear();
    }
    if (view.jumped) this.burst = 1.5;
    this.cull(budget);
    if (this.burst > 0) {
      // a new place: look at every car at once, and fill the streets quickly
      this.burst -= dt;
      for (let i = 0; i < 6; i++) this.cull(budget);
    }
    this.spawnT -= dt;
    if (this.count < budget && (this.spawnT <= 0 || this.burst > 0)) {
      const tries = this.burst > 0 ? 10 : 4;
      for (let i = 0; i < tries; i++) {
        if (this.trySpawn()) {
          this.spawnT = 0.12;
          break;
        }
      }
    }
  }

  /** The player's horn: the cars ahead of it move off, or over. */
  horn(by: Vehicle) {
    const time = this.g.time;
    const fx = Math.sin(by.heading);
    const fz = Math.cos(by.heading);
    for (const c of this.cars) {
      const v = c.v;
      if (c.state !== LANE || !v) continue;
      const a = (v.x - by.x) * fx + (v.z - by.z) * fz;
      const l = (v.x - by.x) * fz - (v.z - by.z) * fx;
      if (a < 2 || a > 40 || Math.abs(l) > 3.8 || Math.sin(v.heading) * fx + Math.cos(v.heading) * fz < 0.5) continue;
      c.asideUntil = c.hurryUntil = time + 6;
      // and whoever was waiting behind something stops waiting
      c.blockT = Math.max(c.blockT, c.patience + 1);
      c.passT = 0;
    }
  }

  /** A vehicle has left the game. */
  forget(v: Vehicle) {
    const c = this.bySlot.get(v);
    if (c) this.release(c);
    for (const one of this.cars) if (one.passRef === v) one.passRef = null;
    if (this.hitVeh === v) this.hitVeh = null;
  }

  /** Someone else drives this one now. Returns true when it was one of the traffic's. */
  letGo(v: Vehicle) {
    const c = this.bySlot.get(v);
    if (!c) return false;
    this.release(c);
    return true;
  }

  /** Empties a circle. */
  clear(x: number, z: number, r: number) {
    for (const c of this.cars) {
      const v = c.v;
      if (c.state === FREE || !v) continue;
      if ((v.x - x) * (v.x - x) + (v.z - z) * (v.z - z) < r * r) this.remove(c);
    }
  }

  /** What every car is doing, for the tests. */
  snapshot() {
    const out: {
      id: number;
      kind: string;
      x: number;
      z: number;
      speed: number;
      state: string;
      why: string;
      still: number;
      lane: number;
      inArc: boolean;
      tile: string;
      off: number;
      nose: number;
    }[] = [];
    for (const c of this.cars) {
      const v = c.v;
      if (c.state === FREE || !v) continue;
      out.push({
        id: v.id,
        kind: v.kind,
        x: +v.x.toFixed(2),
        z: +v.z.toFixed(2),
        speed: +c.speed.toFixed(2),
        state: c.state === LANE ? "lane" : c.state === WOKEN ? "woken" : "recover",
        why: WHY[c.why],
        still: +c.still.toFixed(1),
        lane: c.lane.id,
        inArc: c.inArc,
        tile: this.g.world.tile(v.x, v.z),
        off: +c.off.toFixed(2),
        // how far the front bumper is from the end of its lane (negative once it is in the junction)
        nose: c.inArc ? -c.s - c.halfLen : +(c.lane.length - c.s - c.halfLen).toFixed(2),
      });
    }
    return out;
  }

  dispose() {
    for (const c of this.cars) if (c.state !== FREE) this.remove(c);
    this.bySlot.clear();
  }
}
