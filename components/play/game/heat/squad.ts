/**
 * The cars of Traffic Control: who is out, where each one is going, and how they come and go. The traffic part drives
 * them; this part tells every driver what to chase, and steps in on the pedals only for what a chase needs (holding
 * back from a player who has stopped, backing out of a corner, not following anybody into the water).
 */
import { PALETTE, WORDS } from "../config";
import type { Blip, Driver, DrivePlan, Game, Pose, Vec2, Vehicle } from "../types";
import { clamp, headingTo, turn } from "../util";
import { createDrone } from "./drone";
import { createFlares } from "./flares";
import { createPaths } from "./paths";

/** How far a unit sees, and how near it must be to write a ticket. */
const SIGHT = 90;
const PATROL_SIGHT = 60;
const REACH = 7;
/** Where a unit stops beside somebody who has stopped. */
const PARK = 5.6;
/** Cars in the chase at each level, and how many of them are the quick ones. */
const COUNT = [0, 1, 2, 3, 4, 5];
const QUICK = [0, 0, 0, 1, 2, 3];
const ROLES: Role[][] = [[], ["tail"], ["front", "tail"], ["front", "tail", "side"], ["front", "side", "tail", "side"], ["ram", "ram", "front", "ram", "side"]];

type Role = "tail" | "front" | "side" | "ram";
type State = "chase" | "block" | "patrol" | "leave" | "spare";
type Chase = Extract<DrivePlan, { mode: "chase" }>;

interface Unit {
  readonly v: Vehicle;
  state: State;
  role: Role;
  driver: Driver | null;
  plan: Chase;
  blip: Blip | null;
  /** what the driver is given to chase: the goal itself, or the next point of the way there */
  readonly aim: Vec2;
  readonly goal: Vec2;
  path: Vec2[];
  at: number;
  direct: boolean;
  /** how much of the way from the player to the goal is free */
  clip: number;
  thinkT: number;
  routeT: number;
  lookT: number;
  sees: boolean;
  /** where it looks while the player is out of sight */
  readonly hunt: Vec2;
  huntT: number;
  /** far away it makes for a point on the road ahead of the player, this one */
  cutting: boolean;
  /** on the trail still: the first place it looks is the road the player went down, and it goes there fast */
  keen: boolean;
  readonly cut: Vec2;
  stuckT: number;
  backT: number;
  farT: number;
  age: number;
  /** which side of the player it likes */
  side: number;
  /** how sharp the next corner is, in radians */
  bend: number;
  whooped: boolean;
  /** its speed just before the vehicles part moves it: tells who ran into whom */
  vx: number;
  vz: number;
  /** seconds its circuits stay knocked out (one of Kit's tools): it stands, sees nothing, and sparks */
  stun: number;
}

/** Everything the cars may know about the player. */
export interface Quarry {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  /** the way it faces */
  sin: number;
  cos: number;
  heading: number;
  foot: boolean;
}
export interface Squad {
  /** every car in the chase and in a roadblock */
  readonly units: readonly Vehicle[];
  /** somebody has the player in sight */
  readonly seen: boolean;
  /** a patrol car that can see the player while there is no chase */
  readonly witness: Vehicle | null;
  /** one of them is close enough to write a ticket */
  readonly within: boolean;
  /** Is this car one of ours, and how fast was it coming a moment ago? */
  speedOf(v: Vehicle): Vec2 | null;
  /**
   * hold: nobody arrives and everybody stands still. last: where the player was last seen. radius: how wide the search is.
   * off: a ticket has switched Escalation off, so nobody may be out at all: no patrols come, and those out go home.
   */
  update(dt: number, level: number, hold: boolean, quarry: Quarry, hunting: boolean, last: Vec2, radius: number, off?: boolean): void;
  /** The player went out of sight just now. */
  lostSight(last: Vec2): void;
  /** The player is suddenly somewhere else: everybody looks again at once. */
  blink(): void;
  /** The chase is over: sirens off, and away. */
  standDown(): void;
  /** Does any unit that is awake have a clear view of this spot? */
  eyes(x: number, z: number): boolean;
  /** Knocks a unit out for a while. True when it was one of ours and awake until now. */
  stun(v: Vehicle, seconds: number): boolean;
  /** counts for tests, and a look at one car */
  census(): Record<string, number>;
  peek(v: Vehicle): unknown;
  dispose(): void;
}

/** how far a unit notices what Kit does to others, and the order a stunned one is given */
const EYES = 70;
const HALT: DrivePlan = { mode: "stop" };

export function createSquad(g: Game): Squad {
  const paths = createPaths(g);
  /**
   * The full traffic part finds its own way by road, brakes for its own corners and backs out of its own trouble: it is
   * given the goal itself and left to it. Its stand-in (which has nothing to start) only steers straight at a point, so
   * for that one the way is worked out here.
   */
  const streetwise = g.traffic.start !== undefined;
  const drone = createDrone(g);
  const flares = createFlares(g);
  const all: Unit[] = [];
  const units: Vehicle[] = [];
  const blocks: { pose: Pose; cars: Unit[] }[] = [];

  let level = 0;
  let spawnT = 0;
  let patrolT = 0;
  /** Escalation is switched off: see update */
  let offDuty = false;
  let blockT = 7;
  let seen = false;
  let witness: Vehicle | null = null;
  let within = false;
  let q: Quarry = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, sin: 0, cos: 1, heading: 0, foot: true };
  const speed = { x: 0, z: 0 };

  /* ------------------------------------------------------------ what can be seen */

  /** On screen: nothing may appear or vanish there. */
  const visible = (x: number, z: number) => {
    const cam = g.camera.position;
    const dx = x - cam.x;
    const dz = z - cam.z;
    const d = Math.hypot(dx, dz);
    if (d > 260) return false;
    if (d > 22) {
      const e = g.camera.matrixWorld.elements;
      // the camera looks along its own -Z
      const ahead = -(dx * e[8] + dz * e[10]) / (d * Math.max(0.05, Math.hypot(e[8], e[10])));
      if (ahead < 0.35) return false;
    }
    return g.physics.clear(cam.x, cam.z, x, z, 3);
  };
  const sight = (v: Vehicle, far: number) => {
    const dx = v.x - q.x;
    const dz = v.z - q.z;
    return dx * dx + dz * dz < far * far && g.physics.clear(v.x, v.z, q.x, q.z, Math.max(1.5, q.y + 1.2));
  };

  /* ---------------------------------------------------------------- coming and going */

  const relist = () => {
    units.length = 0;
    for (const u of all) if (u.state === "chase" || u.state === "block") units.push(u.v);
  };
  const letGo = (u: Unit) => {
    const d = u.driver;
    if (!d) return;
    u.driver = null;
    const mine = g.player.vehicle === u.v;
    d.release();
    // a driver that is let go may put the car in neutral: not while the player is at the wheel
    if (mine) u.v.driver = "player";
  };
  const unmark = (u: Unit) => {
    u.blip?.remove();
    u.blip = null;
  };
  const drop = (u: Unit) => {
    const i = all.indexOf(u);
    if (i >= 0) all.splice(i, 1);
    unmark(u);
    for (const b of blocks) {
      const k = b.cars.indexOf(u);
      if (k >= 0) b.cars.splice(k, 1);
    }
  };
  const remove = (u: Unit) => {
    letGo(u);
    drop(u);
    u.v.remove();
  };

  const enlist = (v: Vehicle, state: State): Unit => {
    const aim = { x: v.x, z: v.z };
    const u: Unit = {
      v,
      state,
      role: "tail",
      driver: null,
      plan: { mode: "chase", target: () => aim, speed: 30, ram: streetwise },
      blip: null,
      aim,
      goal: { x: v.x, z: v.z },
      path: [],
      at: 1,
      direct: false,
      clip: 1,
      thinkT: 0,
      routeT: 0,
      lookT: g.rng() * 0.2,
      sees: false,
      hunt: { x: v.x, z: v.z },
      huntT: 0,
      cutting: false,
      keen: false,
      cut: { x: v.x, z: v.z },
      stuckT: 0,
      backT: 0,
      farT: 0,
      age: 0,
      side: all.length % 2 ? 1 : -1,
      bend: 0,
      whooped: false,
      vx: 0,
      vz: 0,
      stun: 0,
    };
    all.push(u);
    return u;
  };
  const mark = (u: Unit) => {
    u.blip ??= g.blips.add({ x: u.v.x, z: u.v.z, icon: "police", color: PALETTE.pink, label: WORDS.police });
  };
  const sendAfter = (u: Unit) => {
    u.state = "chase";
    u.age = u.farT = u.stuckT = u.backT = 0;
    u.thinkT = u.routeT = 0;
    u.v.kinematic = false;
    u.v.setSiren(true);
    if (u.driver) u.driver.plan = u.plan;
    else u.driver = g.traffic.drive(u.v, u.plan, 0.9);
    u.driver.aggression = 0.9;
    mark(u);
  };
  /** Off duty a unit does not wander about where the player is: it takes the roads that lead away. */
  const away: DrivePlan = { mode: "flee", from: () => q, speed: 13 };
  /** Back to an ordinary evening: some carry on as patrols, the rest leave. */
  const dismiss = (u: Unit) => {
    unmark(u);
    const wasParked = u.state === "block";
    u.sees = false;
    u.age = 0;
    u.v.setSiren(false);
    if (u.v.dead) return;
    u.v.kinematic = false;
    const patrols = all.reduce((n, o) => n + (o.state === "patrol" ? 1 : 0), 0);
    u.state = u.v.kind === "police" && patrols < 3 && !wasParked && !offDuty ? "patrol" : "leave";
    const plan: DrivePlan = offDuty ? away : { mode: "wander" };
    if (u.driver) u.driver.plan = plan;
    else u.driver = g.traffic.drive(u.v, plan, 0.2);
    u.driver.aggression = 0.2;
    for (const b of blocks) {
      const k = b.cars.indexOf(u);
      if (k >= 0) b.cars.splice(k, 1);
    }
  };

  /** A place on a road out of sight, on the way the player is going when there is one. */
  const findSpot = (x: number, z: number, min: number, max: number, from: "ahead" | "behind" | "any"): Pose | null => {
    let best: Pose | null = null;
    let score = -Infinity;
    for (let k = 0; k < 14; k++) {
      const p = g.world.randomLane(g.rng, x, z, min, max);
      if (!p) break;
      if (visible(p.x, p.z) || g.vehicles.nearest(p.x, p.z, 9) || g.world.ground(p.x, p.z) > 0.2) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      // near is better, and so is a lane that already leads towards the player
      let s = -Math.abs(d - min - 15) * 0.5 + ((Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) / d) * 30;
      if (q.speed > 6 && from !== "any") {
        const side = (q.sin * dx + q.cos * dz) / d;
        if (from === "ahead") s -= side * 45;
        // from behind it must already be going the same way, or it would lose the player on its first corner
        else s += side * 25 + Math.cos(p.heading - q.heading) * 45;
      }
      if (s <= score) continue;
      // across the water the way round may be long
      const way = paths.way(p.x, p.z, p.heading, x, z);
      if (way.length) s -= Math.max(0, paths.length(way) - d * 1.5) * 0.4;
      else s -= 200;
      if (s <= score) continue;
      score = s;
      best = p;
    }
    return best;
  };
  const arrive = (kind: "police" | "interceptor", x: number, z: number, min: number, max: number, from: "ahead" | "behind" | "any") => {
    const p = findSpot(x, z, min, max, from);
    if (!p) return null;
    const v = g.vehicles.spawn(kind, p.x, p.z, p.heading, { tags: ["police"], driver: "ai" });
    // it has been driving all along: it does not start from rest, and one that comes up from behind has the pace for it
    const pace = from === "behind" && Math.cos(p.heading - q.heading) > 0.9 ? clamp(q.speed + 8, 14, v.spec.topSpeed * 0.85) : 14;
    v.vx = Math.sin(p.heading) * pace;
    v.vz = Math.cos(p.heading) * pace;
    return v;
  };

  /* ------------------------------------------------------------------- roadblocks */

  const blockAt = (p: Pose): boolean => {
    const s = Math.sin(p.heading);
    const c = Math.cos(p.heading);
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < 85 || (d < 175 && visible(p.x, p.z))) return false;
    for (const b of blocks) if (Math.hypot(b.pose.x - p.x, b.pose.z - p.z) < 60) return false;
    for (const off of [-9, 0, 9]) {
      const kind = g.world.tile(p.x + s * off, p.z + c * off);
      if ((kind !== "road" && kind !== "bridge") || g.world.ground(p.x + s * off, p.z + c * off) > 0.1) return false;
    }
    g.traffic.clear(p.x, p.z, 13);
    if (g.vehicles.nearest(p.x, p.z, 9)) return false;
    const cars: Unit[] = [];
    for (const side of [1, -1]) {
      // nose to nose across the carriageway, a little skewed, as if they had just swung in
      const x = p.x + c * side * 2.5;
      const z = p.z - s * side * 2.5;
      const h = p.heading - (side * Math.PI) / 2 + side * 0.13;
      const v = g.vehicles.spawn("police", x, z, h, { tags: ["police"], kinematic: true });
      v.setSiren(true);
      v.setLights(true);
      const u = enlist(v, "block");
      mark(u);
      cars.push(u);
    }
    blocks.push({ pose: p, cars });
    flares.set(blocks.map((b) => b.pose));
    relist();
    return true;
  };
  const planBlock = () => {
    if (level >= 4 && !blocks.some((b) => g.world.tile(b.pose.x, b.pose.z) === "bridge")) {
      // the bridge the player is most likely to make for
      let best: Pose | null = null;
      let least = 380;
      for (const b of paths.bridges) {
        const dx = b.x - q.x;
        const dz = b.z - q.z;
        const d = Math.hypot(dx, dz);
        const cost = d * (1.3 - (0.5 * (dx * q.sin + dz * q.cos)) / Math.max(1, d));
        if (d > 85 && cost < least && !visible(b.x, b.z)) {
          least = cost;
          best = b;
        }
      }
      if (best && blockAt(best)) return true;
    }
    if (q.foot || q.speed < 9) return false;
    for (let k = 0; k < 4; k++) {
      const p = paths.onward(q.x, q.z, q.heading, 130 + k * 28 + g.rng() * 18);
      if (p && blockAt(p)) return true;
    }
    return false;
  };
  const liftBlock = (i: number) => {
    const b = blocks[i];
    for (const u of [...b.cars]) dismiss(u);
    blocks.splice(i, 1);
    flares.set(blocks.map((o) => o.pose));
    relist();
  };

  /* ------------------------------------------------------------------- the chase */

  const assign = () => {
    const chasers = all.filter((u) => u.state === "chase");
    // the quick ones take the jobs at the front of the list
    chasers.sort((a, b) => (a.v.kind === "interceptor" ? 0 : 1) - (b.v.kind === "interceptor" ? 0 : 1));
    const roles = ROLES[level] ?? ROLES[5];
    let side = 1;
    chasers.forEach((u, i) => {
      const role = roles[Math.min(i, roles.length - 1)] ?? "tail";
      if (role === "side") u.side = side = -side;
      if (role === u.role && Boolean(u.plan.ram) === (streetwise || role === "ram")) return;
      u.role = role;
      // without "ram" a driver keeps a few lengths back from its target. Here the target is a place beside the player that
      // is meant to be reached, and how hard a unit comes in is ruled by this part: so they all go the whole way.
      u.plan = { mode: "chase", target: () => u.aim, speed: 30, ram: streetwise || role === "ram" };
      if (u.driver) u.driver.plan = u.plan;
    });
  };

  /** Where a unit wants to be around a player in sight. */
  const station = (u: Unit) => {
    if (u.cutting) {
      u.goal.x = u.cut.x;
      u.goal.z = u.cut.z;
      return;
    }
    const dx = u.v.x - q.x;
    const dz = u.v.z - q.z;
    const along = dx * q.sin + dz * q.cos;
    const across = dx * q.cos - dz * q.sin;
    const d = Math.hypot(dx, dz);
    let f = 0;
    let l = 0;
    if (q.speed < 4 && u.role !== "ram") {
      // somebody who has stopped is walked up to from whichever side the unit is on
      const near = Math.max(d, 0.1);
      u.goal.x = q.x + (dx / near) * PARK * 0.8 * u.clip;
      u.goal.z = q.z + (dz / near) * PARK * 0.8 * u.clip;
      return;
    }
    if (u.role === "tail") f = -PARK - q.speed * 0.06;
    else if (u.role === "side") {
      f = 1.5 + q.speed * 0.12;
      l = u.side * 2.7;
    } else if (u.role === "front") {
      if (along > 5 && Math.abs(across) < 7) {
        // it has got by: now it sits in the way
        f = along + 22;
        l = across * 0.25;
      } else {
        f = 13 + q.speed * 0.5;
        l = (Math.abs(across) > 1.5 ? Math.sign(across) : u.side) * 3.3;
      }
    } else {
      // to ram is to aim at where the player will be
      const lead = clamp(d / 45, 0, 0.9);
      u.goal.x = q.x + q.vx * lead * u.clip;
      u.goal.z = q.z + q.vz * lead * u.clip;
      return;
    }
    u.goal.x = q.x + (q.sin * f + q.cos * l) * u.clip;
    u.goal.z = q.z + (q.cos * f - q.sin * l) * u.clip;
  };
  /** The goal must be somewhere a car can be: not in a wall, not in the water. */
  const fit = (u: Unit) => {
    u.clip = 1;
    /* ---- still far off and the player is on the move: it makes for where the player will be, not for where it was */
    const away = Math.hypot(u.v.x - q.x, u.v.z - q.z);
    const lead = streetwise && q.speed > 12 && away > 55 ? paths.onward(q.x, q.z, q.heading, clamp(away / 35, 1.5, 4) * q.speed) : null;
    u.cutting = lead !== null;
    if (lead) {
      u.cut.x = u.goal.x = lead.x;
      u.cut.z = u.goal.z = lead.z;
      return;
    }
    station(u);
    const long = Math.hypot(u.goal.x - q.x, u.goal.z - q.z);
    if (long < 1) return;
    const hit = g.physics.ray(q.x, q.z, u.goal.x, u.goal.z, 0.35);
    if (hit) u.clip = clamp(hit.t - 2.4 / long, 0, 1);
    else if (g.world.isWater(u.goal.x, u.goal.z)) u.clip = 0.25;
  };
  const newHunt = (u: Unit, last: Vec2, radius: number) => {
    const p = g.world.randomLane(g.rng, last.x, last.z, 12, Math.max(30, radius));
    if (p) {
      u.hunt.x = p.x;
      u.hunt.z = p.z;
    }
    u.huntT = 6 + g.rng() * 3;
    u.keen = false;
    u.routeT = 0;
  };

  /** Where to aim next, a few times a second. */
  const think = (u: Unit, hunting: boolean) => {
    const v = u.v;
    if (!hunting) fit(u);
    const gx = u.goal.x;
    const gz = u.goal.z;
    const d = Math.hypot(gx - v.x, gz - v.z);
    u.bend = 0;
    u.direct = d < 110 && paths.open(v.x, v.z, gx, gz);
    if (u.direct || streetwise) {
      u.routeT = 0;
      return;
    }
    u.routeT -= 0.2;
    if (u.routeT <= 0 || u.path.length < 2) {
      u.routeT = 1.1;
      u.path = paths.way(v.x, v.z, v.heading, gx, gz);
      u.at = 1;
    }
    if (u.path.length < 2) {
      u.aim.x = gx;
      u.aim.z = gz;
      return;
    }
    const last = u.path.length - 1;
    if (u.at < last && Math.hypot(u.path[u.at].x - v.x, u.path[u.at].z - v.z) < 9) u.at++;
    u.at = paths.next(u.path, u.at, v.x, v.z);
    const p = u.path[u.at];
    u.aim.x = p.x;
    u.aim.z = p.z;
    if (u.at < last) {
      const on = u.path[u.at + 1];
      u.bend = Math.abs(turn(headingTo(v.x, v.z, p.x, p.z), headingTo(p.x, p.z, on.x, on.z)));
    }
  };

  /** The hands of this part on the pedals: after the driver has had its say, and before the vehicles move. */
  const pedals = (u: Unit, dt: number, hold: boolean, hunting: boolean) => {
    const v = u.v;
    const c = v.controls;
    const s = Math.sin(v.heading);
    const k = Math.cos(v.heading);
    const dx = q.x - v.x;
    const dz = q.z - v.z;
    const d = Math.hypot(dx, dz);
    const stop = (pedal: number) => {
      c.throttle = 0;
      c.boost = false;
      c.brake = v.speed > 0.7 ? pedal : 0;
    };
    if (hold) {
      stop(1);
      c.handbrake = Math.abs(v.speed) < 3;
      return;
    }
    if (u.backT > 0) {
      // backing out, with the nose swinging towards where it wants to go
      u.backT -= dt;
      c.throttle = 0;
      c.brake = 1;
      c.handbrake = false;
      c.boost = false;
      c.steer = turn(v.heading, headingTo(v.x, v.z, u.aim.x, u.aim.z)) > 0 ? -1 : 1;
      return;
    }
    const ahead = (dx * s + dz * k) / Math.max(0.1, d);

    /* ---- beside somebody who has stopped: stand still and write the ticket */
    const calm = !hunting && q.speed < 3;
    if (calm && d < PARK + 0.5 + (v.speed * v.speed) / 30 && (ahead > 0 || d < PARK + 0.5)) {
      stop(1);
      c.handbrake = true;
      u.stuckT = 0;
      return;
    }
    /* ---- a bump is fine, a wreck is not: how hard it may come in grows with the level */
    if (!hunting && u.role !== "ram" && ahead > 0.55 && d < 40) {
      const closing = ((v.vx - q.vx) * dx + (v.vz - q.vz) * dz) / Math.max(0.1, d);
      const may = q.foot ? 0 : level <= 1 ? 0.5 : level === 2 ? 3 : 5;
      if (closing > may && d < (q.foot ? 6.5 : 5.2) + (closing * closing - may * may) / 32) {
        stop(clamp((closing - may) / 4, 0.3, 1));
      }
    }
    const gap = hunting ? 0 : d;
    if (streetwise) {
      // falling behind on a straight: a push, for the kinds that can
      if (gap > 34 && Math.abs(c.steer) < 0.2 && c.throttle > 0.5 && !v.airborne) {
        if (gap > 60) v.boostTank = Math.max(v.boostTank, 0.25);
        if (v.boostTank > 0.1) c.boost = true;
      }
      return;
    }
    /* ---- corners */
    const aimD = Math.hypot(u.aim.x - v.x, u.aim.z - v.z);
    const off = Math.abs(turn(v.heading, headingTo(v.x, v.z, u.aim.x, u.aim.z)));
    if (off > 0.5 && aimD > 6 && v.speed > 13) stop(0.8);
    else if (!u.direct && u.bend > 0.6 && v.speed > Math.sqrt(13 * 13 + 2 * 13 * Math.max(0, aimD - 6))) stop(1);
    /* ---- water ahead: nobody follows over a jump */
    if (v.speed > 9 && !v.airborne) {
      const far = (v.speed * v.speed) / 34 + 5;
      for (const part of [0.45, 0.75, 1]) {
        if (!g.world.isWater(v.x + s * far * part, v.z + k * far * part)) continue;
        stop(1);
        c.handbrake = v.speed > 15;
        break;
      }
    }
    /* ---- falling behind: a push, for the kinds that can */
    if (gap > 34 && off < 0.16 && u.bend < 0.6 && c.throttle > 0.5 && !v.airborne) {
      if (gap > 60) v.boostTank = Math.max(v.boostTank, 0.25);
      if (v.boostTank > 0.1) c.boost = true;
    }
    /* ---- pushing at something that does not give */
    const wants = c.throttle > 0.3 && !(calm && d < 9);
    u.stuckT = wants && Math.abs(v.speed) < 1.6 && u.age > 1.5 ? u.stuckT + dt : 0;
    if (u.stuckT > 0.9) {
      u.stuckT = 0;
      u.backT = 0.8 + g.rng() * 0.5;
      u.routeT = 0;
    }
  };

  const chase = (u: Unit, dt: number, hold: boolean, hunting: boolean, last: Vec2, radius: number) => {
    const v = u.v;
    if (hunting) {
      u.goal.x = u.hunt.x;
      u.goal.z = u.hunt.z;
      u.huntT -= dt;
      if (u.huntT <= 0 || Math.hypot(u.hunt.x - v.x, u.hunt.z - v.z) < 13) newHunt(u, last, radius);
    } else station(u);
    u.thinkT -= dt;
    if (u.thinkT <= 0) {
      u.thinkT = 0.2;
      think(u, hunting);
    }
    if (u.direct || streetwise) {
      u.aim.x = u.goal.x;
      u.aim.z = u.goal.z;
    }
    /* ---- how fast: with the player once it is there, flat out until then */
    const top = v.spec.topSpeed * 1.2;
    let want = hunting ? (u.keen ? 42 : 25) : top;
    const dx = u.goal.x - v.x;
    const dz = u.goal.z - v.z;
    const d = Math.hypot(v.x - q.x, v.z - q.z);
    if (!hunting && u.direct && u.role !== "ram" && d < 45 && Math.cos(v.heading - q.heading) > 0.5 && q.speed > 4) {
      const along = (v.x - q.x) * q.sin + (v.z - q.z) * q.cos;
      if (u.role === "front" && along > 5) want = along > 26 ? q.speed * 0.45 : Math.max(0, q.speed * 0.82 - 2);
      else want = q.speed + (dx * q.sin + dz * q.cos) * 0.9;
    } else if (!hunting && q.speed <= 4 && u.direct) want = 5 + d * 0.7;
    u.plan.speed = clamp(want, 0.5, top);
    pedals(u, dt, hold, hunting);
    if (!u.whooped && d < 70 && !hunting) {
      // the first thing heard of a unit is one turn of its siren
      u.whooped = true;
      g.audio.sfx("siren", { x: v.x, z: v.z, volume: 0.8 });
    }
  };

  /* ------------------------------------------------------------------- the part */

  const offRemoved = g.events.on("vehicle:removed", ({ vehicle }) => {
    for (const u of all) {
      if (u.v !== vehicle) continue;
      letGo(u);
      drop(u);
      relist();
      return;
    }
  });

  return {
    units,
    get seen() {
      return seen;
    },
    get witness() {
      return witness;
    },
    get within() {
      return within;
    },
    speedOf(v) {
      for (const u of all) {
        if (u.v !== v) continue;
        speed.x = u.vx;
        speed.z = u.vz;
        return speed;
      }
      return null;
    },
    lostSight(last) {
      // the first two carry on down the road the player was on, a turn off it is what shakes them. The rest look about where it was last seen.
      let n = 0;
      for (const u of all) {
        if (u.state !== "chase") continue;
        const on = n < 2 && q.speed > 8 ? paths.onward(last.x, last.z, q.heading, 60 + q.speed * (2.5 + n * 2)) : null;
        u.hunt.x = on?.x ?? last.x;
        u.hunt.z = on?.z ?? last.z;
        u.keen = true;
        u.huntT = 9;
        u.routeT = u.thinkT = 0;
        n++;
      }
    },
    blink() {
      for (const u of all) {
        u.sees = false;
        u.lookT = 0;
      }
      drone.blink();
    },
    standDown() {
      for (let i = blocks.length - 1; i >= 0; i--) liftBlock(i);
      for (const u of [...all]) if (u.state === "chase" || u.state === "block") dismiss(u);
      drone.dismiss();
      seen = within = false;
      relist();
    },
    eyes(x, z) {
      for (const u of all) {
        const v = u.v;
        if (u.state === "spare" || u.stun > 0 || v.dead) continue;
        const dx = v.x - x;
        const dz = v.z - z;
        if (dx * dx + dz * dz < EYES * EYES && g.physics.clear(v.x, v.z, x, z, 1.6)) return true;
      }
      return false;
    },
    stun(v, seconds) {
      for (const u of all) {
        if (u.v !== v || u.state === "spare" || v.dead) continue;
        const fresh = u.stun <= 0;
        if (fresh) {
          g.audio.sfx("zap", { x: v.x, z: v.z, volume: 0.8, rate: 0.7 });
          g.fx.sparks(v.x, v.y + 1.2, v.z, 0, 0, 8);
        }
        u.stun = Math.max(u.stun, seconds);
        u.sees = false;
        v.setSiren(false);
        return fresh;
      }
      return false;
    },
    peek: (v) => all.find((u) => u.v === v),
    census() {
      const out: Record<string, number> = { chase: 0, block: 0, patrol: 0, leave: 0, spare: 0, pairs: blocks.length, drone: drone.here ? 1 : 0, bridges: paths.bridges.length };
      for (const u of all) out[u.state]++;
      return out;
    },

    update(dt, now, hold, quarry, hunting, last, radius, off = false) {
      q = quarry;
      offDuty = off;
      if (now !== level) {
        if (now > level) spawnT = Math.min(spawnT, level === 0 ? 0.15 : 0.5);
        if (now >= 3 && level < 3) blockT = 7;
        level = now;
        assign();
      }
      const fx = hunting ? last.x : q.x;
      const fz = hunting ? last.z : q.z;

      /* ---- each car */
      let chasers = 0;
      let quick = 0;
      let patrols = 0;
      let changed = false;
      let any = false;
      within = false;
      witness = null;
      for (let i = all.length - 1; i >= 0; i--) {
        const u = all[i];
        const v = u.v;
        u.age += dt;
        u.vx = v.vx;
        u.vz = v.vz;
        if (v.dead) {
          // wrecked or sunk: the vehicles part clears it away, and another comes after a while
          const was = u.state;
          letGo(u);
          drop(u);
          changed = true;
          if (was === "chase") spawnT = Math.max(spawnT, 4.5);
          continue;
        }
        if (v.driver === "player" || (u.driver && v.driver !== "ai")) {
          // the player has taken it: it is a car like any other now
          if (u.state !== "spare") {
            letGo(u);
            unmark(u);
            v.setSiren(false);
            u.state = "spare";
            u.sees = false;
            changed = true;
          }
          u.age = 0;
          continue;
        }
        const d = Math.hypot(v.x - q.x, v.z - q.z);
        if (u.stun > 0) {
          // knocked out: it rolls to a stop and crackles, and whoever it was after has these seconds to be gone
          u.stun -= dt;
          u.sees = false;
          if (u.driver) u.driver.plan = HALT;
          if (g.frame % 7 === 0) g.fx.sparks(v.x + (g.rng() - 0.5) * 1.2, v.y + 1.25, v.z + (g.rng() - 0.5) * 1.2, 0, 0, 3);
          if (u.stun > 0) {
            if (u.state === "patrol") patrols++;
            else if (u.state === "chase") {
              chasers++;
              if (v.kind === "interceptor") quick++;
            }
            if (u.blip) {
              u.blip.x = v.x;
              u.blip.z = v.z;
            }
            continue;
          }
          u.lookT = 0.4;
          u.stuckT = u.backT = 0;
          if (u.state === "chase") {
            v.setSiren(true);
            if (u.driver) u.driver.plan = u.plan;
          } else if (u.state !== "block" && u.driver) u.driver.plan = { mode: "wander" };
        }
        u.lookT -= dt;
        if (u.lookT <= 0) {
          u.lookT = 0.2;
          u.sees = u.state === "patrol" ? sight(v, PATROL_SIGHT) : (u.state === "chase" || u.state === "block") && sight(v, SIGHT);
        }
        if (u.state === "patrol" && offDuty) {
          // a course or a set piece has the streets: gone at once where nobody sees it, and on its way where somebody does
          if (!visible(v.x, v.z)) {
            remove(u);
            continue;
          }
          dismiss(u);
        }
        if (u.state === "patrol") {
          patrols++;
          if (u.sees) witness = v;
          if (d > 330 && !visible(v.x, v.z)) remove(u);
          continue;
        }
        if (u.state === "leave" || u.state === "spare") {
          if (offDuty && u.state === "leave" && u.driver && u.driver.plan.mode === "wander") u.driver.plan = away;
          const far = u.state === "spare" ? 120 : offDuty ? 0 : u.age > 20 ? 30 : 70;
          if (d > far && !visible(v.x, v.z)) remove(u);
          continue;
        }
        if (u.sees) any = true;
        if (d < REACH && Math.abs(v.y - q.y) < 2 && Math.abs(v.speed) < 6 && u.sees) within = true;
        if (u.blip) {
          u.blip.x = v.x;
          u.blip.z = v.z;
        }
        if (u.state === "block") continue;
        chasers++;
        if (v.kind === "interceptor") quick++;
        chase(u, dt, hold, hunting, last, radius);
        /* ---- left behind: taken away, and another comes from nearer by */
        const off = Math.hypot(v.x - fx, v.z - fz);
        u.farT = off > (level >= 3 ? 120 : 140) ? u.farT + dt : 0;
        if ((u.farT > (level >= 3 ? 2 : 2.5) || off > 300) && !visible(v.x, v.z)) {
          remove(u);
          changed = true;
          chasers--;
          if (v.kind === "interceptor") quick--;
          spawnT = Math.max(spawnT, 0.5);
        }
      }

      /* ---- the drone */
      if (level >= 4 && !hold && !drone.here) {
        const a = q.heading + Math.PI + (g.rng() - 0.5);
        drone.call(fx + Math.sin(a) * 50, fz + Math.cos(a) * 50);
      } else if (level < 4 && drone.here) drone.dismiss();
      speed.x = fx;
      speed.z = fz;
      drone.update(dt, speed, hunting ? 0 : q.y, q, !hunting);
      if (drone.sees) any = true;
      seen = level > 0 && any;

      /* ---- who should be out */
      spawnT -= dt;
      if (!hold && level > 0 && spawnT <= 0 && chasers < COUNT[level]) {
        const kind = quick < QUICK[level] ? "interceptor" : "police";
        let u: Unit | null = null;
        if (kind === "police") {
          // a patrol that happens to be close is the first to answer
          let least = 170;
          for (const o of all) {
            const d = Math.hypot(o.v.x - fx, o.v.z - fz);
            if ((o.state !== "patrol" && o.state !== "leave") || o.v.kind !== "police" || d > least) continue;
            least = d;
            u = o;
          }
        }
        if (!u) {
          // those that will follow come up from behind, those that will stand in the way come from in front
          const role = ROLES[level]?.[chasers];
          const before = role === "front" || role === "side";
          const v = arrive(kind, fx, fz, before ? 78 : 55, before ? 160 : 130, before ? "ahead" : "behind") ?? arrive(kind, fx, fz, 78, 240, "any");
          if (v) u = enlist(v, "chase");
        }
        if (u) {
          sendAfter(u);
          if (hunting) {
            u.hunt.x = last.x;
            u.hunt.z = last.z;
            u.huntT = 12;
          }
          changed = true;
        }
        spawnT = u ? 1.2 : 0.4;
      }
      for (let n = chasers; n > COUNT[level] && level > 0; n--) {
        const u = all.find((o) => o.state === "chase");
        if (u) dismiss(u);
        changed = true;
      }
      if (level === 0 && !hold && !offDuty) {
        patrolT -= dt;
        if (patrolT <= 0) {
          patrolT = 1.3;
          const most = g.quality.level === "low" ? 2 : 3;
          if (patrols < most) {
            const v = arrive("police", q.x, q.z, patrols === 0 ? 60 : 100, patrols === 0 ? 150 : 280, "any");
            if (v) {
              const u = enlist(v, "patrol");
              u.driver = g.traffic.drive(v, { mode: "wander" }, 0.2);
            }
          }
        }
      }

      /* ---- roadblocks */
      if (level >= 3 && !hold) {
        blockT -= dt;
        if (blockT <= 0) {
          if (blocks.length < (level >= 4 ? 2 : 1) && planBlock()) blockT = level >= 4 ? 13 + g.rng() * 6 : 20 + g.rng() * 9;
          else blockT = 0.8;
        }
      }
      for (let i = blocks.length - 1; i >= 0; i--) {
        const b = blocks[i];
        const dx = b.pose.x - q.x;
        const dz = b.pose.z - q.z;
        const d = Math.hypot(dx, dz);
        for (const u of [...b.cars]) {
          // knocked out of its place: it joins the chase if there is room, or is done for the night
          if (u.v.kinematic || g.time - u.v.bumpedAt < 1.2) continue;
          if (chasers < COUNT[level]) {
            b.cars.splice(b.cars.indexOf(u), 1);
            sendAfter(u);
            chasers++;
          } else dismiss(u);
          changed = true;
        }
        const passed = d > 95 && dx * q.sin + dz * q.cos < 0;
        if (!b.cars.length || level < 3 || ((passed || d > 420) && !visible(b.pose.x, b.pose.z))) liftBlock(i);
      }
      if (changed) {
        relist();
        assign();
      }
      flares.update(units);
    },

    dispose() {
      offRemoved();
      for (const u of [...all]) {
        letGo(u);
        drop(u);
        if (g.player?.vehicle !== u.v && g.vehicles.all.includes(u.v)) u.v.remove();
      }
      blocks.length = 0;
      units.length = 0;
      drone.dispose();
      flares.dispose();
    },
  };
}
