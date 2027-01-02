/**
 * One robot of the city: how it walks, goes round things, falls over, gets up, rides along. What it wants is decided
 * elsewhere: a member of the crowd has a brain (see crowd.ts), a robot of a mission is told where to go.
 */
import * as THREE from "three";
import { GRAVITY, SEA, STEP_FOOT } from "../config";
import type { Clip, Game, Ped, Rig, Rng, Vec2, Vehicle } from "../types";
import { clamp, clamp01, damp, dampAngle, headingTo, smooth, turn } from "../util";
import { ICONS, type Bubble, type Icon } from "./icons";
import type { Walks } from "./walks";

export const WALK = 1.45;
export const RUN = 5.4;
const RADIUS = 0.34;
/** the height a tumbling body turns about */
const WAIST = 0.8;
/** how long each clip runs, in seconds: a stand-in body cannot tell */
const LENGTH: Record<Clip, number> = { Idle: 3.33, Walking: 0.96, Running: 0.96, Dance: 3.33, Death: 0.96, Sitting: 0.42, Standing: 0.42, Jump: 0.71, Yes: 1.67, No: 1.67, Wave: 1.83, Punch: 0.83, ThumbsUp: 1.58, WalkJump: 0.83 };
/** clips a robot may be left in for good: after an interruption it goes back to them */
const LASTING: ReadonlySet<Clip> = new Set<Clip>(["Dance", "Sitting"]);

export type Act = "none" | "emote" | "flee" | "fly" | "lie" | "rise" | "ride" | "sunk";
type Goal = { kind: "to"; x: number; z: number; run: boolean; done: () => void } | { kind: "follow"; target: Vec2 } | { kind: "board"; vehicle: Vehicle };

export interface Host {
  readonly g: Game;
  readonly walks: Walks;
  readonly rng: Rng;
  readonly all: readonly Robot[];
  /** Takes the robot out of the city (its body goes back where it came from). */
  drop(r: Robot): void;
  /** True when the camera cannot see a robot standing there. */
  hidden(x: number, z: number): boolean;
}
/** What a member of the crowd does when nothing is happening to it. */
export interface Brain {
  /** Sets where the robot goes (aim, pace), or what it does on the spot. */
  tick(r: Robot, dt: number): void;
  /** Something threw it off its way: start again from where it is now. */
  lost(r: Robot): void;
  /** it stays where it is when Kit leans on it */
  firm?: boolean;
}

const spot = { x: 0, z: 0 };
const spin = new THREE.Vector3();
const euler = new THREE.Euler();
/** ways to try when the straight one is blocked, smallest turn first */
const BENDS = [0.5, 1, 1.6, 2.2, 2.8];

let next = 1;

export class Robot implements Ped {
  readonly id = next++;
  state: Ped["state"] = "idle";
  data: Record<string, unknown> = {};
  y = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** where it is going and how fast: written by the brain or the goal */
  aimX: number;
  aimZ: number;
  pace = 0;
  /** slow down to stand exactly on the aim */
  stops = false;
  act: Act = "none";
  actT = 0;
  actLen = 0;
  brain: Brain | null = null;
  /** sideways wish on top of the way it goes, in m/s: stepping aside */
  sideX = 0;
  sideZ = 0;
  /** seconds since a vehicle first looked as if it would hit this one, and how long it takes to understand */
  fear = 0;
  nerve: number;
  /** one in five only stares at what is coming */
  readonly stares: boolean;
  /** game time before which it cannot be knocked again, and until which it is cross */
  soft = 0;
  cross = 0;
  /** game time of its next wave at Kit */
  greet = 0;
  bubble: Bubble | null = null;
  size = 1;
  /** how often it is worth a full step: set by the crowd from where the camera is */
  every = 1;
  owed = 0;
  /** it grows into place when it had to appear in sight */
  grow = 1;
  gone = false;
  seat: Vehicle | null = null;
  /** game time until which the crowd leaves it in the city, seen or not: somebody has business with it */
  held = 0;
  /** whoever it has stopped for (a chat, a dance beside Kit), and the pose it keeps meanwhile */
  private heed: Vec2 | null = null;
  private pose: Clip | null = null;
  private goal: Goal | null = null;
  private way: Vec2[] = [];
  private best = Infinity;
  private stuck = 0;
  private ghost = 0;
  private tries = 0;
  private bend = 0;
  private hand = 1;
  private handT = 0;
  private think = 0;
  private moving = false;
  private face = 0;
  private flips = 0;
  private pitch = 0;
  private air = 0;
  private airT = 0;
  private rest = 0;
  private bounced = false;
  private fleeX = 0;
  private fleeZ = 0;
  private resume: Clip | null = null;
  /** where a robot of a mission was left standing: it goes back there after a fright */
  private home: { x: number; z: number; heading: number } | null = null;
  private hopT = -1;
  private dry: Vec2;
  private shadows: THREE.Mesh | null = null;
  private casts = true;

  constructor(
    private readonly host: Host,
    readonly rig: Rig,
    public x: number,
    public z: number,
    public heading: number,
    public scripted: boolean,
  ) {
    this.aimX = x;
    this.aimZ = z;
    this.dry = { x, z };
    this.nerve = 0.1 + host.rng() * 0.4;
    this.stares = !scripted && host.rng() < 0.2;
    this.y = host.g.physics.support(x, z, 0.1, STEP_FOOT);
    this.rig.move?.(0);
    this.place();
  }

  /* --------------------------------------------------------- what others ask */

  walkTo(x: number, z: number, run = false): Promise<void> {
    this.settle();
    return new Promise((done) => {
      if (this.gone) return done();
      if (this.seat) this.alight();
      this.goal = { kind: "to", x, z, run, done };
      this.plan(x, z);
      if (this.act === "emote") this.wake();
    });
  }
  follow(target: Vec2 | null) {
    this.settle();
    if (target) {
      if (this.seat) this.alight();
      this.goal = { kind: "follow", target };
      this.replan();
    } else this.pace = 0;
  }
  /** Within reach it gets in at once; from further off it runs there first. */
  board(v: Vehicle) {
    this.settle();
    if (this.seat === v) return;
    if (this.seat) this.alight();
    if (Math.hypot(v.x - this.x, v.z - this.z) < 4 || this.gap(v) < 1.6) this.getIn(v);
    else {
      this.goal = { kind: "board", vehicle: v };
      this.replan();
    }
  }
  alight() {
    const v = this.seat;
    if (!v) return;
    const g = this.host.g;
    this.leaveSeat(v);
    this.wayOut(v);
    this.x = spot.x;
    this.z = spot.z;
    this.dry.x = spot.x;
    this.dry.z = spot.z;
    this.y = g.physics.support(spot.x, spot.z, v.y + STEP_FOOT, STEP_FOOT);
    this.heading = headingTo(v.x, v.z, spot.x, spot.z);
    this.vx = Math.sin(this.heading) * 1.5;
    this.vz = Math.cos(this.heading) * 1.5;
    this.vy = 2.2;
    this.soft = g.time + 1;
    this.set("none");
    this.replan();
    this.place();
  }
  knock(fromX: number, fromZ: number, force: number) {
    const g = this.host.g;
    if (this.gone || this.seat || this.act === "fly") return;
    const d = Math.hypot(this.x - fromX, this.z - fromZ) || 1;
    const push = clamp(force, 2, 16);
    this.launch(((this.x - fromX) / d) * push, ((this.z - fromZ) / d) * push, clamp(2.6 + force * 0.25, 3, 9), force);
    g.events.emit("ped:hit", { ped: this, by: "other" });
  }
  emote(clip: Clip) {
    if (this.gone || this.seat || this.down) return;
    this.keep();
    this.set("emote", LENGTH[clip] ?? 1.5);
    this.rig.play(clip, { once: true, fade: 0.14 });
  }
  /**
   * Stops where it is and keeps turned to a point until it is let go with null: a chat, a dance beside Kit.
   * With a clip it holds that pose meanwhile (dancing, sitting). Frights and knocks still happen to it.
   */
  attend(to: Vec2 | null, clip?: Clip) {
    if (this.gone) return;
    const was = this.heed;
    this.heed = to;
    this.pose = to ? (clip ?? null) : null;
    if (to) {
      this.pace = 0;
      return;
    }
    if (!was || this.act !== "none" || this.seat) return;
    this.moving = false;
    if (this.rig.move) this.rig.move(0);
    else this.rig.play("Idle");
    if (!this.goal) this.brain?.lost(this);
  }
  /** Standing for somebody: turned their way, and back in its pose after whatever interrupted it. */
  private mind(dt: number) {
    const to = this.heed;
    if (!to) return;
    this.pace = 0;
    const pose = this.pose;
    if (pose !== "Sitting" && Math.hypot(to.x - this.x, to.z - this.z) > 0.3) this.turnTo(to.x, to.z, dt, 6);
    if (pose && this.rig.clip !== pose && Math.hypot(this.vx, this.vz) < 0.3) {
      this.moving = false;
      this.rig.play(pose, { once: pose === "Sitting", fade: 0.2 });
    }
  }
  remove() {
    if (this.gone) return;
    if (this.seat) this.leaveSeat(this.seat);
    this.gone = true;
    this.settle();
    this.host.drop(this);
  }

  /* ------------------------------------------------------------ feelings */

  get down() {
    return this.act === "fly" || this.act === "lie" || this.act === "rise" || this.act === "sunk";
  }
  /** nothing is happening to it: it may be given something to do */
  get free() {
    return this.act === "none";
  }
  get busy() {
    return this.goal !== null;
  }
  /** It has a place of its own: others go round it, and Kit leans on it in vain. */
  get still() {
    return this.heed !== null || (this.goal === null && (this.scripted || (this.brain?.firm === true && this.pace === 0)));
  }
  /** it has nowhere to run to: it was told to stand here */
  get firm() {
    return this.scripted && this.goal !== null && this.goal.kind === "board";
  }
  feel(icon: Icon, seconds = 1.6) {
    this.bubble = { icon: ICONS.indexOf(icon), t: 0, life: seconds };
  }
  look(expression: Parameters<Rig["face"]>[0], seconds: number) {
    this.rig.face(expression);
    this.face = seconds;
  }
  turnTo(x: number, z: number, dt: number, rate = 7) {
    this.heading = dampAngle(this.heading, headingTo(this.x, this.z, x, z), rate, dt);
  }
  /** A start: it jumps on the spot and looks at what did it. */
  startle(x: number, z: number) {
    if (!this.free && this.act !== "emote") return;
    this.keep();
    this.set("emote", 0.62);
    this.heading = headingTo(this.x, this.z, x, z);
    this.rig.play("Jump", { once: true, fade: 0.05, speed: 1.15 });
    this.look("surprised", 1.5);
    this.feel("bang", 1.2);
  }
  /** Runs from a point (or along a way) for a while. */
  flee(dirX: number, dirZ: number, seconds: number) {
    if (this.down || this.seat) return;
    const d = Math.hypot(dirX, dirZ) || 1;
    const fresh = this.act !== "flee";
    if (fresh) this.keep();
    this.fleeX = dirX / d;
    this.fleeZ = dirZ / d;
    if (!fresh) {
      this.actLen = Math.max(this.actLen, this.actT + seconds);
      return;
    }
    this.set("flee", seconds);
    this.think = 0;
    this.look("surprised", seconds + 0.5);
    this.feel("bang", 1.1);
  }

  /* ------------------------------------------------------------- falling */

  /** Sends it flying. */
  launch(vx: number, vz: number, up: number, force: number) {
    if (!this.down) this.keep();
    const h = Math.hypot(vx, vz);
    this.set("fly");
    this.vx = vx;
    this.vz = vz;
    this.vy = up;
    // it looks at what hit it and goes over backwards
    if (h > 0.5) this.heading = Math.atan2(-vx, -vz);
    this.air = (2 * up) / GRAVITY;
    this.airT = 0;
    this.flips = force > 20 ? 2 : force > 9.5 ? 1 : 0;
    this.pitch = 0;
    this.bounced = false;
    this.soft = this.host.g.time + 0.8;
    this.rest = this.scripted ? 0.9 : force < 7.5 ? 1.5 + this.host.rng() * 0.6 : 2.4 + this.host.rng() * 1.6;
    this.rig.play("Death", { once: true, fade: 0.06, speed: clamp(0.96 / Math.max(0.3, this.air), 0.9, 2.4) });
    this.look("surprised", 1.4);
  }
  private fall(dt: number) {
    const g = this.host.g;
    this.airT += dt;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    spot.x = this.x;
    spot.z = this.z;
    const hit = g.physics.resolve(spot, RADIUS, this.y, STEP_FOOT);
    if (hit) {
      this.x = spot.x;
      this.z = spot.z;
      const into = this.vx * hit.nx + this.vz * hit.nz;
      if (into < 0) {
        // off the wall, with most of the speed gone
        this.vx -= hit.nx * into * 1.4;
        this.vz -= hit.nz * into * 1.4;
        if (into < -5) g.fx.sparks(this.x, this.y + 0.8, this.z, hit.nx, hit.nz, 8);
      }
    }
    this.pitch = -Math.PI * 2 * this.flips * smooth(clamp01(this.airT / Math.max(0.25, this.air)));
    if (g.world.isWater(this.x, this.z)) {
      if (this.y > SEA) return;
      g.fx.splash(this.x, this.z, 1.1);
      this.set("sunk", 1.6);
      this.rig.root.visible = false;
      return;
    }
    const floor = g.physics.support(this.x, this.z, this.y + STEP_FOOT, STEP_FOOT);
    if (this.y > floor || this.vy > 0) return;
    this.y = floor;
    if (!this.bounced && this.vy < -4.5) {
      // one bounce, flat on its back, with a clank of its own
      this.bounced = true;
      this.pitch = 0;
      this.flips = 0;
      this.vy *= -0.32;
      this.air = (2 * this.vy) / GRAVITY;
      this.airT = 0;
      this.vx *= 0.7;
      this.vz *= 0.7;
      g.fx.dust(this.x, this.z, 6);
      if (Math.hypot(this.vx, this.vz) > 4) g.fx.sparks(this.x, this.y + 0.15, this.z, this.vx, this.vz, 6);
      return;
    }
    this.pitch = 0;
    this.vy = 0;
    this.set("lie", this.rest);
  }
  private lie(dt: number) {
    this.vx *= Math.exp(-4.5 * dt);
    this.vz *= Math.exp(-4.5 * dt);
    this.shift(dt);
    if (this.actT < this.actLen) return;
    this.vx = this.vz = 0;
    this.set("rise", 0.85);
    this.rig.play("Death", { once: true, fade: 0, speed: -1.15 });
  }
  private risen() {
    const g = this.host.g;
    this.soft = g.time + 0.8;
    if (this.scripted) {
      this.look("neutral", 0);
      this.wake();
      return;
    }
    // it shakes its head at whoever did that, and stays cross for a while
    this.cross = g.time + 9;
    this.look("angry", 4);
    this.feel("angry", 2.2);
    this.set("emote", 1.55);
    this.rig.play("No", { once: true, fade: 0.15 });
  }
  /** Out of the water: on the last dry ground it stood on. */
  private fished() {
    this.x = this.dry.x;
    this.z = this.dry.z;
    this.vx = this.vz = 0;
    this.y = this.host.g.physics.support(this.x, this.z, 0.5, STEP_FOOT);
    this.rig.root.visible = true;
    this.pitch = 0;
    if (!this.scripted && !this.host.hidden(this.x, this.z)) this.grow = 0;
    this.set("rise", 0.85);
    this.rig.play("Death", { once: true, fade: 0, speed: -1.15 });
  }

  /* -------------------------------------------------------------- riding */

  private getIn(v: Vehicle) {
    this.goal = null;
    this.seat = v;
    this.set("ride");
    this.moving = false;
    this.hopT = 0;
    this.bubble = null;
    this.vx = this.vz = this.vy = 0;
    if (!v.passengers.includes(this)) v.passengers.push(this);
    const seat = v.spec.open ? v.spec.seat : undefined;
    if (!seat) return;
    // no roof: it can be seen on the seat beside the driver, or up behind when there is only one
    const root = this.rig.root;
    v.root.add(root);
    const beside = Math.abs(seat[0]) > 0.1;
    root.position.set(beside ? -seat[0] : 0, seat[1] - 0.3 * this.size, seat[2] + (beside ? 0.2 : -0.32));
    root.rotation.set(0, 0, 0);
    root.scale.setScalar(this.size);
    this.rig.play("Sitting", { once: true, fade: 0.12 });
    this.hopT = -1;
  }
  private leaveSeat(v: Vehicle) {
    const i = v.passengers.indexOf(this);
    if (i >= 0) v.passengers.splice(i, 1);
    const root = this.rig.root;
    if (root.parent !== this.host.g.scene) this.host.g.scene.add(root);
    root.visible = true;
    this.seat = null;
    this.hopT = -1;
    this.set("none");
  }
  /** Where to stand after getting out: the side by the pavement if it is free, then the other, then behind, then ahead. */
  private wayOut(v: Vehicle) {
    const g = this.host.g;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const side = v.spec.width / 2 + 0.75;
    const end = v.spec.length / 2 + 0.8;
    for (let k = 0; k < 4; k++) {
      const ox = k === 0 ? c * side : k === 1 ? -c * side : k === 2 ? -s * end : s * end;
      const oz = k === 0 ? -s * side : k === 1 ? s * side : k === 2 ? -c * end : c * end;
      spot.x = v.x + ox;
      spot.z = v.z + oz;
      if (g.world.isWater(spot.x, spot.z) || !g.physics.clear(v.x, v.z, v.x + ox * 1.3, v.z + oz * 1.3, v.y + STEP_FOOT)) continue;
      if (g.vehicles.nearest(spot.x, spot.z, 1.3, (o) => o !== v)) continue;
      return;
    }
    spot.x = v.x + c * side;
    spot.z = v.z - s * side;
    if (!g.world.isWater(spot.x, spot.z)) return;
    const shore = this.host.walks.nearest(v.x, v.z);
    if (shore) {
      spot.x = shore.x;
      spot.z = shore.z;
    }
  }
  private ride(dt: number) {
    const v = this.seat;
    if (!v) return;
    if (this.hopT >= 0) {
      // through the door: it ducks and is gone
      this.hopT += dt / 0.3;
      const k = smooth(clamp01(this.hopT));
      const root = this.rig.root;
      root.position.set(this.x + (v.x - this.x) * k * 0.7, this.y + Math.sin(k * Math.PI) * 0.3, this.z + (v.z - this.z) * k * 0.7);
      root.rotation.set(0, headingTo(this.x, this.z, v.x, v.z), 0);
      root.scale.setScalar(this.size * (1 - k * 0.5));
      if (this.hopT < 1) return;
      this.hopT = -1;
      root.visible = false;
      root.scale.setScalar(this.size);
    }
    this.x = v.x;
    this.z = v.z;
    this.y = v.y;
    this.heading = v.heading;
  }

  /* -------------------------------------------------------------- walking */

  /** Ends whatever it was told before. A promise still waiting for it is kept: nobody is left hanging. */
  private settle() {
    const goal = this.goal;
    this.goal = null;
    this.home = null;
    this.way.length = 0;
    this.ghost = 0;
    if (goal?.kind === "to") goal.done();
  }
  private replan() {
    this.way.length = 0;
    this.best = Infinity;
    this.stuck = 0;
    this.tries = 0;
    this.think = 0;
  }
  private plan(x: number, z: number) {
    this.replan();
    const { walks } = this.host;
    const d = Math.hypot(x - this.x, z - this.z);
    if (walks.free(this.x, this.z, x, z, this.y)) return;
    const way = walks.route(this.x, this.z, x, z);
    let length = 0;
    let ax = this.x;
    let az = this.z;
    for (const p of way) {
      length += Math.hypot(p.x - ax, p.z - az);
      ax = p.x;
      az = p.z;
    }
    // round a single crate it is shorter to feel the way than to take the pavements
    if (way.length && (d > 22 || length < d * 2.2)) this.way = way;
  }
  /** Is there something in the way a step from here? */
  private blocked(h: number, far: number) {
    const g = this.host.g;
    const tx = this.x + Math.sin(h) * far;
    const tz = this.z + Math.cos(h) * far;
    if (g.world.isWater(tx, tz) || !g.physics.clear(this.x, this.z, tx, tz, this.y + STEP_FOOT)) return true;
    const cars = g.vehicles.all;
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i];
      const dx = tx - v.x;
      const dz = tz - v.z;
      if (dx * dx + dz * dz > 30 || Math.abs(v.speed) > 3 || Math.abs(v.y - this.y) > 1.5) continue;
      if (this.goal?.kind === "board" && this.goal.vehicle === v) continue;
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      if (Math.abs(dx * c - dz * s) < v.spec.width / 2 + 0.4 && Math.abs(dx * s + dz * c) < v.spec.length / 2 + 0.4) return true;
    }
    return false;
  }
  /** How far it is from the sides of a vehicle. */
  gap(v: Vehicle) {
    const dx = this.x - v.x;
    const dz = this.z - v.z;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const ax = Math.max(0, Math.abs(dx * c - dz * s) - v.spec.width / 2);
    const az = Math.max(0, Math.abs(dx * s + dz * c) - v.spec.length / 2);
    return Math.hypot(ax, az);
  }
  /** Turns the way it goes round whatever stands ahead, keeping to one side so that it does not dither. */
  private feelWay(want: number, left: number) {
    const far = Math.min(1.7, Math.max(0.5, left));
    if (this.ghost > 0 || !this.blocked(want, far)) {
      if (this.handT <= 0 || !this.blocked(want, Math.min(3, left))) this.bend = 0;
      return;
    }
    if (this.handT <= 0) {
      // the side whose first opening is the smaller turn
      const open = (side: number) => BENDS.findIndex((b) => !this.blocked(want + b * side, 1.5));
      const l = open(1);
      const r = open(-1);
      this.hand = r < 0 || (l >= 0 && l <= r) ? 1 : -1;
    }
    this.handT = 1.6;
    for (const b of BENDS) {
      if (this.blocked(want + b * this.hand, 1.4)) continue;
      this.bend = b * this.hand;
      return;
    }
    this.hand = -this.hand;
    this.bend = Math.PI;
  }
  private arriveAt(dt: number, x: number, z: number, pace: number, near: number) {
    const way = this.way;
    let tx = x;
    let tz = z;
    let last = true;
    while (way.length > 1) {
      if (Math.hypot(way[0].x - this.x, way[0].z - this.z) > 1.1) break;
      way.shift();
      this.best = Infinity;
    }
    if (way.length > 1) {
      tx = way[0].x;
      tz = way[0].z;
      last = false;
    }
    const d = Math.hypot(tx - this.x, tz - this.z);
    if (last && d < near) return true;
    this.aimX = tx;
    this.aimZ = tz;
    this.pace = pace;
    this.stops = last;
    // no nearer for a while: first another way, then straight through, and in the end simply there
    if (d < this.best - 0.4) {
      this.best = d;
      this.stuck = 0;
    } else this.stuck += dt;
    if (this.stuck > 3.5) {
      this.stuck = 0;
      this.best = Infinity;
      this.tries++;
      if (this.tries === 1) this.plan(x, z);
      else if (this.tries === 2) this.ghost = 2.5;
      else if (this.tries > 2) {
        this.x = tx;
        this.z = tz;
        this.tries = 0;
      }
    }
    return false;
  }
  private pursue(dt: number) {
    const goal = this.goal;
    if (!goal) return;
    if (goal.kind === "to") {
      this.state = "scripted";
      if (!this.arriveAt(dt, goal.x, goal.z, goal.run ? RUN : WALK * 1.15, 0.45)) return;
      this.goal = null;
      this.pace = 0;
      this.state = this.calm();
      goal.done();
      this.brain?.lost(this);
      return;
    }
    if (goal.kind === "board") {
      const v = goal.vehicle;
      this.state = "scripted";
      if (v.dead) {
        this.goal = null;
        this.pace = 0;
      } else if (this.gap(v) < 0.9) this.getIn(v);
      else this.arriveAt(dt, v.x, v.z, RUN, 0.3);
      return;
    }
    this.state = "follow";
    const t = goal.target;
    const d = Math.hypot(t.x - this.x, t.z - this.z);
    if (d > 45 && this.host.hidden(this.x, this.z)) {
      // left far behind and out of sight: it has caught up by the time anyone looks
      const h = headingTo(t.x, t.z, this.x, this.z);
      spot.x = t.x + Math.sin(h) * 14;
      spot.z = t.z + Math.cos(h) * 14;
      if (!this.host.g.world.isWater(spot.x, spot.z) && !this.host.g.physics.resolve(spot, RADIUS, 0, STEP_FOOT) && this.host.hidden(spot.x, spot.z)) {
        this.x = spot.x;
        this.z = spot.z;
        this.replan();
      }
    }
    if (d < (this.pace > 0 ? 2 : 2.7)) {
      this.pace = 0;
      this.way.length = 0;
      this.best = Infinity;
      this.stuck = this.tries = 0;
      if (d > 0.4) this.turnTo(t.x, t.z, dt, 5);
      return;
    }
    // it keeps its two metres: strolling close by, running flat out when it has fallen back
    const pace = d < 3.6 ? 2.2 : clamp(2.2 + (d - 3.6) * 1.9, 2.2, 8.8);
    const end = this.way[this.way.length - 1];
    if (end && Math.hypot(end.x - t.x, end.z - t.z) > 6) {
      if (this.host.walks.free(this.x, this.z, t.x, t.z, this.y)) this.way.length = 0;
      else this.plan(t.x, t.z);
    }
    // it comes up beside whoever it follows, not between them and the camera at their back
    const off = d < 14 && d > 0.1 && !this.way.length ? 1.5 / d : 0;
    this.arriveAt(dt, t.x + (t.z - this.z) * off, t.z - (t.x - this.x) * off, pace, 0.6);
    this.stops = false;
  }
  /** The turn of its flight that leads somewhere: away from the danger, but not into a wall or the water. */
  private escape() {
    const h = Math.atan2(this.fleeX, this.fleeZ);
    let found = h;
    for (let k = 0; k < 9; k++) {
      const side = k % 2 ? 1 : -1;
      const t = h + side * Math.ceil(k / 2) * 0.55;
      if (this.blocked(t, 3)) continue;
      found = t;
      break;
    }
    this.aimX = this.x + Math.sin(found) * 8;
    this.aimZ = this.z + Math.cos(found) * 8;
    this.pace = RUN + this.nerve * 3;
    this.stops = false;
  }

  /** Moves it by its speed, out of walls and never into the water. */
  private shift(dt: number) {
    const g = this.host.g;
    const ox = this.x;
    const oz = this.z;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    if (this.ghost <= 0) {
      spot.x = this.x;
      spot.z = this.z;
      if (g.physics.resolve(spot, RADIUS, this.y, STEP_FOOT)) {
        this.x = spot.x;
        this.z = spot.z;
      }
    }
    if (g.world.isWater(this.x, this.z)) {
      if (!g.world.isWater(ox, oz)) {
        this.x = ox;
        this.z = oz;
        this.vx *= 0.2;
        this.vz *= 0.2;
      }
    } else {
      this.dry.x = this.x;
      this.dry.z = this.z;
    }
    const floor = g.physics.support(this.x, this.z, this.y, STEP_FOOT);
    if (this.y > floor + 0.02 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y = Math.max(floor, this.y + this.vy * dt);
      if (this.y === floor) this.vy = 0;
    } else {
      this.y = floor;
      this.vy = 0;
    }
  }

  /* ------------------------------------------------------------- the frame */

  private set(act: Act, seconds = 0) {
    this.act = act;
    this.actT = 0;
    this.actLen = seconds;
    this.fear = 0;
    if (act === "fly" || act === "lie" || act === "rise" || act === "sunk") this.state = "down";
    else if (act === "flee") this.state = "flee";
    else if (act === "ride") this.state = "ride";
    else if (act === "none") this.state = this.calm();
  }
  /** What it is about when nothing is happening to it. */
  private calm(): Ped["state"] {
    return this.goal ? (this.goal.kind === "follow" ? "follow" : "scripted") : this.scripted ? "idle" : "walk";
  }
  /** Remembers a clip it was left in, to go back to after an interruption. */
  private keep() {
    if (this.act !== "none") return;
    this.resume = !this.moving && LASTING.has(this.rig.clip) ? this.rig.clip : null;
    if (this.scripted && !this.goal && !this.home) this.home = { x: this.x, z: this.z, heading: this.heading };
  }
  /** Back where it was left, the way it was left. */
  private back(heading: number) {
    this.home = null;
    if (this.gone || this.seat || this.goal) return;
    this.heading = heading;
    const clip = this.resume;
    this.resume = null;
    if (!clip) return;
    this.moving = false;
    this.rig.play(clip, { once: clip === "Sitting", fade: 0.25 });
  }
  /** The interruption is over. */
  private wake() {
    const was = this.act;
    this.set("none");
    this.moving = false;
    const home = this.home;
    if (home && !this.goal) {
      if (Math.hypot(home.x - this.x, home.z - this.z) > 0.6) {
        this.goal = { kind: "to", x: home.x, z: home.z, run: false, done: () => this.back(home.heading) };
        this.replan();
      } else this.home = null;
    }
    const clip = this.goal ? null : this.resume;
    if (clip) this.resume = null;
    if (clip && !this.brain) this.rig.play(clip, { once: clip === "Sitting", fade: 0.25 });
    else if (this.rig.move) this.rig.move(0);
    else this.rig.play("Idle");
    this.state = this.calm();
    if (was === "flee" || was === "rise") this.best = Infinity;
    if (!this.goal) this.brain?.lost(this);
  }

  update(dt: number) {
    if (this.face > 0 && (this.face -= dt) <= 0) this.rig.face("neutral");
    if (this.bubble && (this.bubble.t += dt) >= this.bubble.life) this.bubble = null;
    if (this.grow < 1) this.grow = Math.min(1, this.grow + dt * 3.5);
    if (this.act === "ride") {
      this.ride(dt);
      return;
    }
    this.actT += dt;
    if (this.handT > 0) this.handT -= dt;
    if (this.ghost > 0) this.ghost -= dt;
    this.think -= dt;
    switch (this.act) {
      case "fly":
        this.fall(dt);
        this.place();
        return;
      case "lie":
        this.lie(dt);
        this.place();
        return;
      case "rise":
        if (this.actT >= this.actLen) this.risen();
        this.place();
        return;
      case "sunk":
        if (this.actT >= this.actLen) this.fished();
        else this.y -= dt;
        return;
      case "emote":
        this.pace = 0;
        if (this.actT >= this.actLen) this.wake();
        break;
      case "flee":
        if (this.think <= 0) {
          this.think = 0.3;
          this.escape();
        }
        if (this.actT >= this.actLen) {
          this.pace = 0;
          this.wake();
        }
        break;
      default:
        if (this.heed) this.mind(dt);
        else if (this.goal) this.pursue(dt);
        else if (this.brain) this.brain.tick(this, dt);
        else this.pace = 0;
        if (this.seat) return;
    }

    // the way: towards the aim, round what is in front
    let wx = this.sideX;
    let wz = this.sideZ;
    if (this.pace > 0) {
      const dx = this.aimX - this.x;
      const dz = this.aimZ - this.z;
      const left = Math.hypot(dx, dz);
      if (left > 0.04) {
        const want = Math.atan2(dx, dz);
        if (this.act !== "flee" && this.think <= 0) {
          this.think = this.every > 1 ? 0.35 : 0.14;
          this.feelWay(want, left);
        }
        const h = this.act === "flee" ? want : want + this.bend;
        const pace = this.stops ? Math.min(this.pace, 0.35 + left * 3) : this.pace;
        wx += Math.sin(h) * pace;
        wz += Math.cos(h) * pace;
      }
    }
    this.sideX = this.sideZ = 0;
    this.vx = damp(this.vx, wx, 9, dt);
    this.vz = damp(this.vz, wz, 9, dt);
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 0.06 || this.vy !== 0 || this.y > 0) this.shift(dt);
    if (this.act !== "emote") {
      if (speed > 0.35) {
        // stepping aside it keeps looking where it was going; otherwise the body follows the feet
        if (this.pace > 0) this.heading += turn(this.heading, Math.atan2(this.vx, this.vz)) * (1 - Math.exp(-9 * dt));
        if (this.rig.move) this.rig.move(speed);
        else if (!this.moving) this.rig.play(speed > 2.9 ? "Running" : "Walking");
        this.moving = true;
      } else if (this.moving) {
        this.moving = false;
        if (this.rig.move) this.rig.move(0);
        else this.rig.play("Idle");
      }
    }
    this.place();
  }

  /** Puts the body where the robot is. */
  place() {
    const root = this.rig.root;
    root.scale.setScalar(this.size * smooth(Math.max(0.02, this.grow)));
    if (this.pitch) {
      // head over heels about the waist, not about the feet
      euler.set(this.pitch, this.heading, 0, "YXZ");
      spin.set(0, WAIST, 0).applyEuler(euler);
      root.position.set(this.x - spin.x, this.y + WAIST - spin.y, this.z - spin.z);
      root.rotation.copy(euler);
      return;
    }
    root.position.set(this.x, this.y, this.z);
    root.rotation.set(0, this.heading, 0, "YXZ");
  }
  /** Far bodies throw no shadow: a shadow is a second drawing of the whole robot. */
  shadow(on: boolean) {
    if (on === this.casts && this.shadows) return;
    if (!this.shadows) {
      this.rig.root.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) this.shadows = o as THREE.Mesh;
      });
      if (!this.shadows) return;
    }
    this.casts = on;
    this.shadows.castShadow = on;
  }
}
