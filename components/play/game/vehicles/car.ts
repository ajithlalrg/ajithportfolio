/**
 * One vehicle and how it drives. The model is an arcade one, but with weight: speed along the body and speed
 * across it are kept apart, the tyres can only take so much of the sideways part away each second, the turning
 * follows the wheel a little late, and each axle rides the ground on its own so that ramps throw the vehicle.
 */
import * as THREE from "three";
import { GRAVITY, SEA, STEP_WHEEL } from "../config";
import type { Controls, CrashOther, Game, Ped, Vehicle, VehicleKind, VehicleSpec } from "../types";
import { clamp, clamp01, damp } from "../util";
import type { Design } from "./designs";
import { BOOST_PULL, BOOST_REFILL, BOOST_TOP, BOOST_WAIT, CURVE, GRIP_PULL, JUMP_KICK, SHIFT_CUT } from "./specs";

/** What a vehicle asks of the module that owns it. */
export interface Host {
  g: Game;
  remove(v: Car): void;
  /** health has run out: blow up */
  destroyed(v: Car): void;
  revived(v: Car): void;
  /** it hit something: force is the speed lost, (nx, nz) points away from what was hit */
  crashed(v: Car, force: number, other: CrashOther, x: number, z: number, nx: number, nz: number, withV?: Car): void;
  /** it is rubbing along a wall */
  scraped(v: Car, x: number, z: number, nx: number, nz: number): void;
  /** an axle came down: impact is the falling speed */
  landed(v: Car, impact: number): void;
}

/** Ground that stands this much above the wheels is a wall, on the road and in the air (where a near miss is forgiven). */
const LEDGE = 0.5;
const LEDGE_AIR = 1.1;
/** Under the sea: far enough down that a vehicle over water keeps falling until it is under. */
const SEABED = SEA - 2.6;
/** How strongly the nose turns towards where the vehicle is really going, 1/s. */
const ALIGN = 2.4;
const REVERSE_TOP = 13;

const spot = { x: 0, z: 0 };

/** The height the wheels find at a point: the sea bed over open water. */
export function groundAt(g: Game, x: number, z: number, y: number) {
  const h = g.physics.support(x, z, y, STEP_WHEEL);
  return h < 0.05 && g.world.isWater(x, z) ? SEABED : h;
}

export class Car implements Vehicle {
  readonly root = new THREE.Group();
  /** the part that leans and nods on the springs */
  readonly body = new THREE.Group();
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  health: number;
  dead = false;
  boostTank = 1;
  controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
  driver: Vehicle["driver"] = "none";
  kinematic = false;
  bumpedAt = -99;
  tags = new Set<string>();
  data: Record<string, unknown> = {};
  passengers: Ped[] = [];

  /* what follows is the module's own: the contract above is all that others should lean on */

  /** speed along the body and across it (towards the left) */
  fwd = 0;
  lat = 0;
  yawRate = 0;
  /** the two axles, front then rear: height, falling speed, and whether the wheels are down */
  readonly ay = new Float64Array(2);
  readonly avy = new Float64Array(2);
  readonly aon = new Uint8Array([1, 1]);
  /** the ground under the axles, for the shadow */
  readonly ag = new Float64Array(2);
  pitch = 0;
  roll = 0;
  air = false;
  airTime = 0;
  airX = 0;
  airZ = 0;
  sunk = false;
  sunkAt = 0;
  removed = false;
  deadAt = 0;
  gearNow = 1;
  rpmNow = 0.12;
  shiftCut = 0;
  boosting = false;
  boostIdle = 9;
  boostSpent = false;
  /** the surface under it: how much grip and speed it leaves, and how it drags */
  surfGrip = 1;
  surfTop = 1;
  surfDrag = 0;
  offroad = false;
  /** 1 gripping .. 0.5 drifting */
  driftGrip = 1;
  sliding = false;
  driftTime = 0;
  driftGrace = 0;
  driftSpoiled = false;
  wheelspin = false;
  /** how the body sits on its springs */
  bodyPitch = 0;
  bodyPitchV = 0;
  bodyRoll = 0;
  bodyRollV = 0;
  heave = 0;
  heaveV = 0;
  /** what the body feels, for the springs and the brake lights */
  feelLong = 0;
  feelLat = 0;
  lastFwd = 0;
  lastHeading = 0;
  /** where it was a frame ago: the speed of a vehicle that is moved by its owner is read from this */
  px = 0;
  pz = 0;
  spin = 0;
  spinRear = 0;
  steerShown = 0;
  lightMode = -1;
  siren = false;
  lampKey = -1;
  droop = 0;
  /** distance to the camera, squared: far vehicles skip what cannot be seen */
  camD2 = 0;
  /** seconds into shrinking away, once a wreck is being cleared */
  fade = 0;
  sinkTilt = 0;
  lit = false;
  landAt = -9;
  crashAt = -9;
  crashForce = 0;
  scrapeAt = -9;
  hornAt = -9;
  smokeT = 0;
  tyreT = 0;
  skidOn = false;
  readonly skid = new Float64Array(4);
  /** near misses: armed while another vehicle passes close without touching */
  nearArmed = false;
  nearAt = 0;
  nearBlock = 0;
  /** the turning radius of its mass, squared: how easily a knock spins it */
  readonly gyr2: number;
  readonly reach: number;
  bodyMesh: THREE.Mesh | null = null;
  lampMesh: THREE.Mesh | null = null;
  geoKey = "";

  constructor(
    readonly id: number,
    readonly kind: VehicleKind,
    readonly spec: VehicleSpec,
    readonly design: Design,
    public color: string,
    private readonly host: Host,
  ) {
    this.health = spec.health;
    this.gyr2 = (design.length * design.length) / 10;
    this.reach = design.length / 2 + 0.3;
    this.root.add(this.body);
    this.root.rotation.order = "YXZ";
    this.root.matrixAutoUpdate = false;
  }

  get speed() {
    return this.fwd;
  }
  get slip() {
    return this.lat;
  }
  get airborne() {
    return this.air;
  }
  get rpm() {
    return this.rpmNow;
  }
  /** 0 is reverse */
  get gear() {
    return this.gearNow;
  }

  setLights(on: boolean) {
    this.lightMode = on ? 1 : 0;
  }
  setSiren(on: boolean) {
    this.siren = on;
  }
  horn() {
    const g = this.host.g;
    if (this.dead || g.time - this.hornAt < 0.2) return;
    this.hornAt = g.time;
    g.audio.sfx("horn", { x: this.x, z: this.z });
    g.events.emit("vehicle:horn", { vehicle: this });
  }
  damage(amount: number) {
    if (this.dead || this.removed || !(amount > 0)) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) this.host.destroyed(this);
  }
  repair() {
    this.health = this.spec.health;
    if (this.dead && !this.removed) {
      this.dead = false;
      this.sunk = false;
      this.host.revived(this);
    }
  }
  teleport(x: number, z: number, heading: number) {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.heading = this.lastHeading = heading;
    this.vx = this.vy = this.vz = this.fwd = this.lat = this.yawRate = this.lastFwd = 0;
    this.settle();
    this.skidOn = false;
    this.driftGrip = 1;
    this.driftTime = 0;
    this.bodyPitch = this.bodyRoll = this.heave = this.bodyPitchV = this.bodyRollV = this.heaveV = 0;
  }
  remove() {
    this.host.remove(this);
  }

  /** Puts both axles on the ground where it stands. */
  settle() {
    const g = this.host.g;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const d = this.design;
    const base = g.world.ground(this.x, this.z);
    const f = groundAt(g, this.x + sin * d.frontZ, this.z + cos * d.frontZ, base + 0.3);
    const r = groundAt(g, this.x + sin * d.rearZ, this.z + cos * d.rearZ, base + 0.3);
    this.ay[0] = this.ag[0] = Math.max(f, base - 1.2);
    this.ay[1] = this.ag[1] = Math.max(r, base - 1.2);
    this.avy[0] = this.avy[1] = 0;
    this.aon[0] = this.aon[1] = 1;
    this.air = false;
    this.airTime = 0;
    this.place();
  }

  /** The height and the tilt of the body, from its two axles. */
  place() {
    const d = this.design;
    const wb = d.frontZ - d.rearZ;
    this.y = this.ay[1] + ((this.ay[0] - this.ay[1]) * -d.rearZ) / wb;
    this.pitch = Math.atan2(this.ay[0] - this.ay[1], wb);
    this.vy = (this.avy[0] + this.avy[1]) / 2;
  }
}

/** One axle over one short step: it follows the ground, leaves it where it falls away, and comes down again. Returns the landing speed. */
function axle(v: Car, i: 0 | 1, ground: number, h: number, speed: number) {
  let y = v.ay[i];
  let vy = v.avy[i];
  let on = v.aon[i] === 1;
  let impact = 0;
  if (on) {
    const dh = ground - y;
    if (dh >= 0) {
      // rising ground lifts it at the rate of the slope; a kerb is only a bump
      const rate = dh / h;
      vy = rate <= speed * 0.65 + 0.4 ? rate : Math.min(rate, 1.8);
      y = ground;
    } else if (-dh <= 0.05 + speed * h * 0.5) {
      y = ground;
      vy = dh / h;
    } else {
      on = false;
      if (vy > 1.2) vy *= JUMP_KICK;
    }
  }
  if (!on) {
    vy -= GRAVITY * h;
    y += vy * h;
    if (y <= ground) {
      impact = -vy;
      y = ground;
      vy = 0;
      on = true;
    }
  }
  v.ay[i] = y;
  v.avy[i] = vy;
  v.aon[i] = on ? 1 : 0;
  v.ag[i] = ground;
  return impact;
}

/** Moves a vehicle through one short step of h seconds. */
function step(v: Car, h: number, host: Host) {
  const g = host.g;
  const sp = v.spec;
  const d = v.design;
  const c = v.controls;
  const sinH = Math.sin(v.heading);
  const cosH = Math.cos(v.heading);
  let fwd = v.vx * sinH + v.vz * cosH;
  let lat = v.vx * cosH - v.vz * sinH;
  const onGround = v.aon[0] === 1 || v.aon[1] === 1;
  const manned = v.driver !== "none" && !v.dead;
  const throttle = manned ? (v.boosting ? 1 : clamp01(c.throttle)) : 0;
  const brake = v.dead ? 0 : clamp01(c.brake);
  const steer = manned ? clamp(c.steer, -1, 1) : 0;
  const hand = manned && c.handbrake;

  if (onGround) {
    /* ---- along the body: engine, brakes, drag */
    const top = sp.topSpeed * v.surfTop;
    let pull = 0;
    if (throttle > 0) {
      if (fwd > -0.5) {
        const limit = top * (v.boosting ? BOOST_TOP : 1);
        let p = sp.accel * (v.boosting ? BOOST_PULL : 1) * (1 - Math.pow(clamp01(fwd / limit), CURVE));
        if (fwd > limit) p = -(fwd - limit) * 1.5;
        else if (v.shiftCut > 0) p *= 0.2;
        if (hand) p *= 0.5;
        pull += p * throttle;
      } else pull += sp.brake * throttle;
    }
    let drag = (1 - throttle) * (0.5 + Math.abs(fwd) * 0.1) + v.surfDrag;
    if (hand) drag += 7;
    if (manned) {
      if (brake > 0) {
        // brakes bite less on a wet or loose surface
        if (fwd > 0.6) pull -= sp.brake * brake * (0.5 + 0.5 * v.surfGrip);
        else pull -= sp.accel * 0.75 * brake * (1 - clamp01(-fwd / Math.min(REVERSE_TOP, top * 0.34)));
      }
    } else drag += v.dead ? 7 : 3 + sp.brake * brake;
    fwd += pull * h;
    // drag can stop it but never sends it the other way
    const lose = drag * h;
    if (Math.abs(fwd) > lose) fwd -= Math.sign(fwd) * lose;
    else if (throttle === 0 && !(manned && brake > 0)) fwd = 0;

    /* ---- across the body: the tyres take the sideways speed away, as fast as their grip allows */
    const speed = Math.abs(fwd);
    const total = Math.hypot(fwd, lat);
    // how far the nose points away from where the vehicle is going
    const beta = total > 3 && fwd > -1 ? Math.atan2(lat, Math.max(fwd, 0.01)) : 0;
    const angle = Math.abs(beta);
    v.sliding = total > 4 && angle > (v.sliding ? 0.07 : 0.2);
    // a slide under power, or the handbrake, lets the back go: the grip comes back more slowly than it went
    const loose = (total > 8 && angle > 0.22 && throttle > 0.3) || (hand && total > 4);
    v.driftGrip = damp(v.driftGrip, loose ? 0.5 : 1, loose ? 9 : 3.5, h);
    const both = v.aon[0] === 1 && v.aon[1] === 1 ? 1 : 0.6;
    const hold = v.surfGrip * (hand ? 0.3 : 1) * v.driftGrip * both;
    const most = sp.grip * GRIP_PULL * hold * h;
    let take = clamp(lat * sp.grip * hold * h, -most, most);
    if (Math.abs(take) > Math.abs(lat)) take = lat;
    lat -= take;

    /* ---- turning: calmer with speed, never more than the tyres could hold (more when the back is loose) */
    const free = hand || v.driftGrip < 0.8;
    // a sliding vehicle turns with its whole speed, so that a handbrake turn carries on round
    const pace = free ? total : speed;
    let most2 = Math.min(pace * 0.5, sp.steer);
    // braking into a corner takes weight off the back: the tail steps out a little
    const edge = sp.grip * GRIP_PULL * v.surfGrip * (free ? 1.9 : d.tail + (manned && brake > 0.5 && fwd > 12 ? 0.22 : 0));
    if (pace * most2 > edge) most2 = edge / pace;
    let want = steer * most2 * (fwd < -1 && !free ? -1 : 1);
    if (beta !== 0) {
      // steering against a slide catches it: the help fades as the body straightens, so that it does not swing the other way
      if (v.sliding && steer * beta > 0) want *= clamp(angle / 0.3, 0.25, 1);
      // the nose swings towards where the vehicle is going: gently while the driver is on the power and means to slide
      const held = hand || throttle > 0.3;
      want += clamp(beta * (hand ? 0.5 : held ? 1.4 : ALIGN), held ? -1 : -2.2, held ? 1 : 2.2);
    }
    v.yawRate += (want - v.yawRate) * (1 - Math.exp(-d.yawResp * h));
  } else {
    // in the air: it keeps its spin, and the wheel can nudge it
    v.yawRate += (steer * 0.7 - v.yawRate) * (1 - Math.exp(-1.1 * h));
    v.driftGrip = 1;
    v.sliding = false;
  }

  /* ---- move */
  v.vx = fwd * sinH + lat * cosH;
  v.vz = fwd * cosH - lat * sinH;
  const x0 = v.x;
  const z0 = v.z;
  const h0 = v.heading;
  v.heading += v.yawRate * h;
  // kept within half a turn either way, like the headings of the plan: a spin must not count up for ever
  if (v.heading > Math.PI) v.heading -= Math.PI * 2;
  else if (v.heading < -Math.PI) v.heading += Math.PI * 2;
  v.x += v.vx * h;
  v.z += v.vz * h;

  /* ---- walls: circles along the body are pushed out of whatever they are in, and the body turns with the push */
  const sinN = Math.sin(v.heading);
  const cosN = Math.cos(v.heading);
  let force = 0;
  let hitX = 0;
  let hitZ = 0;
  let hitNx = 0;
  let hitNz = 0;
  let touching = false;
  for (const ci of d.circles) {
    const px = v.x + sinN * ci.z;
    const pz = v.z + cosN * ci.z;
    spot.x = px;
    spot.z = pz;
    const ct = g.physics.resolve(spot, ci.r, v.y, STEP_WHEEL);
    if (!ct) continue;
    const nx = ct.nx;
    const nz = ct.nz;
    const dx = spot.x - px;
    const dz = spot.z - pz;
    v.x += dx;
    v.z += dz;
    const lever = ci.z / (ci.z * ci.z + v.gyr2);
    v.heading += clamp((dx * cosN - dz * sinN) * lever, -0.06, 0.06);
    const into = v.vx * nx + v.vz * nz;
    if (!touching || -into > force) {
      hitX = px - nx * ci.r;
      hitZ = pz - nz * ci.r;
      hitNx = nx;
      hitNz = nz;
    }
    touching = true;
    if (into < 0) {
      // the speed that went into the wall is lost, and a little of the rest with it
      v.vx -= 1.12 * into * nx;
      v.vz -= 1.12 * into * nz;
      const rub = clamp01(1 - (-into * 0.22) / (Math.hypot(v.vx, v.vz) + 1));
      v.vx *= rub;
      v.vz *= rub;
      v.yawRate += clamp((nx * cosN - nz * sinN) * lever * -into * 0.9, -1.6, 1.6);
      if (-into > force) force = -into;
    }
  }
  if (force > 1.2) host.crashed(v, force, "wall", hitX, hitZ, hitNx, hitNz);
  else if (touching) host.scraped(v, hitX, hitZ, hitNx, hitNz);

  /* ---- the ground under each axle */
  const fx = v.x + sinN * d.frontZ;
  const fz = v.z + cosN * d.frontZ;
  const rx = v.x + sinN * d.rearZ;
  const rz = v.z + cosN * d.rearZ;
  const gf = groundAt(g, fx, fz, v.ay[0]);
  const gr = groundAt(g, rx, rz, v.ay[1]);
  const ledge = onGround ? LEDGE : LEDGE_AIR;
  // once one axle stands on the higher ground the other is pulled up after it: a jump that the nose made is made
  const level = Math.abs(gf - gr) < 0.9;
  const blockF = gf - v.ay[0] > (level && v.aon[1] === 1 && v.ay[1] > gr - 0.1 ? 2.4 : ledge);
  const blockR = gr - v.ay[1] > (level && v.aon[0] === 1 && v.ay[0] > gf - 0.1 ? 2.4 : ledge);
  if (blockF || blockR) {
    // ground that stands too high to climb (the side of a ramp, the far bank just missed): back where it was, speed gone
    const moving = Math.hypot(v.vx, v.vz);
    v.x = x0;
    v.z = z0;
    v.heading = h0;
    const inv = moving > 0.01 ? 1 / moving : 0;
    host.crashed(v, moving, "wall", blockF ? fx : rx, blockF ? fz : rz, -v.vx * inv, -v.vz * inv);
    v.vx *= -0.18;
    v.vz *= -0.18;
    v.yawRate *= 0.4;
  } else {
    const along = Math.hypot(v.vx, v.vz);
    const hitF = axle(v, 0, gf, h, along);
    const hitR = axle(v, 1, gr, h, along);
    if (v.aon[0] === 0 && v.aon[1] === 0) {
      // in the air the body is one piece: the nose that left first may drop, but not tumble
      const k = (1 - Math.exp(-2.4 * h)) / 2;
      const diff = v.avy[0] - v.avy[1];
      v.avy[0] -= diff * k;
      v.avy[1] += diff * k;
    } else if (v.aon[0] !== v.aon[1]) {
      // one axle over an edge: the belly rests on it until the middle has gone over too
      const up = v.aon[0] === 1 ? 0 : 1;
      const off = 1 - up;
      const floor = v.ay[up] - 0.6;
      if (v.ay[off] < floor && groundAt(g, v.x, v.z, v.ay[up]) >= floor) {
        v.ay[off] = floor;
        if (v.avy[off] < 0) v.avy[off] = 0;
      }
    }
    const impact = Math.max(hitF, hitR);
    if (impact > 1.5) host.landed(v, impact);
  }
  v.place();
  const sinE = Math.sin(v.heading);
  const cosE = Math.cos(v.heading);
  v.fwd = v.vx * sinE + v.vz * cosE;
  v.lat = v.vx * cosE - v.vz * sinE;
}

/** The share of the top speed at which gear i ends. */
const edgeOf = (i: number, n: number) => Math.pow(i / n, 0.8);

/** Gear and engine speed from the road speed, in bands: the sound of the engine climbs and drops with them. */
export function gearbox(v: Car, dt: number, revving: number) {
  const n = v.design.gears;
  const top = v.spec.topSpeed;
  const s = Math.abs(v.fwd);
  let target: number;
  if (v.fwd < -0.5) {
    v.gearNow = 0;
    target = 0.25 + 0.6 * clamp01(s / REVERSE_TOP);
  } else {
    let gear = Math.max(1, v.gearNow);
    let up = false;
    while (gear < n && s > edgeOf(gear, n) * top) {
      gear++;
      up = true;
    }
    while (gear > 1 && s < edgeOf(gear - 1, n) * top * 0.84) gear--;
    if (up && revving > 0.3 && !v.air) v.shiftCut = SHIFT_CUT;
    v.gearNow = gear;
    const lo = gear === 1 ? 0 : edgeOf(gear - 1, n) * top * 0.84;
    const hi = edgeOf(gear, n) * top;
    target = (gear === 1 ? 0.14 : 0.45) + (gear === 1 ? 0.86 : 0.55) * clamp01((s - lo) / (hi - lo));
    // spinning wheels and wheels in the air rev freely
    if (v.wheelspin || (v.air && revving > 0.3)) target = Math.max(target, 0.55 + 0.45 * revving);
    else if (s < 1) target = Math.max(target, 0.14 + 0.3 * revving);
  }
  v.rpmNow = damp(v.rpmNow, target, 16, dt);
  if (v.shiftCut > 0) v.shiftCut -= dt;
}

/** A frame of a vehicle that drives itself: surface, boost, the short steps, street furniture, stunts. */
export function drive(v: Car, dt: number, host: Host, wet: number) {
  const g = host.g;
  const sp = v.spec;
  const c = v.controls;
  const manned = v.driver !== "none" && !v.dead;
  const player = v.driver === "player";

  const tile = g.world.tile(v.x, v.z);
  v.offroad = tile === "sand" || tile === "park";
  const soft = v.offroad && v.kind !== "buggy";
  v.surfGrip = (soft ? 0.62 : 1) * (1 - wet * (v.kind === "bike" ? 0.36 : 0.28));
  v.surfTop = soft ? 0.72 : 1;
  v.surfDrag = soft ? 1.6 : 0;

  // boost: the tank drains while it burns, rests a moment, then fills slowly. Run dry, it must fill a little before it lights again.
  const wants = manned && c.boost;
  if (!wants) v.boostSpent = v.boostSpent && v.boostTank < 0.2;
  const burn = wants && !v.boostSpent && v.boostTank > 0;
  if (burn && !v.boosting) g.audio.sfx("boost", { x: v.x, z: v.z });
  v.boosting = burn;
  if (burn) {
    v.boostTank = Math.max(0, v.boostTank - dt / sp.boost);
    v.boostIdle = 0;
    if (v.boostTank <= 0) v.boostSpent = true;
  } else {
    v.boostIdle += dt;
    if (v.boostIdle > BOOST_WAIT) v.boostTank = Math.min(1, v.boostTank + dt / BOOST_REFILL);
  }

  // short steps when it is fast, so that nothing is stepped through
  const fast = Math.hypot(v.vx, v.vz) + Math.abs(v.vy);
  const n = clamp(Math.ceil((fast * dt) / 0.55), 1, 8);
  const h = dt / n;
  const wasAir = v.air;
  for (let i = 0; i < n; i++) step(v, h, host);
  v.air = v.aon[0] === 0 && v.aon[1] === 0;

  const onGround = !v.air;
  const throttle = manned ? (v.boosting ? 1 : clamp01(c.throttle)) : 0;
  v.wheelspin = onGround && throttle > 0.85 && v.fwd >= -0.5 && v.fwd < 5.5 && sp.accel > 6.5 && !soft;
  gearbox(v, dt, throttle);

  // street furniture: whatever the leading end runs into takes some of the speed
  const along = Math.hypot(v.vx, v.vz);
  if (onGround && along > 1.5) {
    const lead = v.design.circles[v.fwd >= 0 ? v.design.circles.length - 1 : 0];
    const lost = g.props.sweep(v.x + Math.sin(v.heading) * lead.z, v.z + Math.cos(v.heading) * lead.z, lead.r + 0.05, v.vx, v.vz, sp.mass, v);
    if (lost > 0) {
      const keep = Math.max(0, 1 - lost / along);
      v.vx *= keep;
      v.vz *= keep;
      v.fwd *= keep;
      v.lat *= keep;
      v.bodyPitchV += Math.min(1.2, lost * 0.12);
      v.damage(lost * 0.3);
    }
  }

  /* ---- the air: a jump is measured from where the wheels left to where they came down */
  if (v.air) {
    if (!wasAir) {
      v.airTime = 0;
      v.airX = v.x;
      v.airZ = v.z;
    }
    v.airTime += dt;
  } else if (wasAir) {
    const seconds = v.airTime;
    const metres = Math.hypot(v.x - v.airX, v.z - v.airZ);
    v.airTime = 0;
    if (player && seconds >= 0.55 && metres >= 6 && v.y > SEA) {
      g.events.emit("stunt", { kind: "air", value: seconds, x: v.x, z: v.z });
      g.events.emit("stunt", { kind: "jump", value: metres, x: v.x, z: v.z });
    }
  }

  /* ---- drifts, counted while the player holds one, paid when it ends cleanly */
  if (player) {
    const angle = v.fwd > -1 ? Math.abs(Math.atan2(v.lat, Math.max(v.fwd, 0.01))) : 0;
    if (onGround && Math.hypot(v.fwd, v.lat) > 9 && angle > 0.3) {
      v.driftTime += dt;
      v.driftGrace = 0.35;
    } else if (v.driftTime > 0) {
      v.driftGrace -= dt;
      if (v.driftGrace <= 0) {
        if (v.driftTime >= 1 && !v.driftSpoiled) g.events.emit("stunt", { kind: "drift", value: v.driftTime, x: v.x, z: v.z });
        v.driftTime = 0;
        v.driftSpoiled = false;
      }
    }
  } else v.driftTime = 0;
}

/** A frame of a vehicle that its owner moves along a lane: only what can be read from where it went. */
export function follow(v: Car, dt: number, host: Host, near: boolean) {
  const g = host.g;
  const dx = v.x - v.px;
  const dz = v.z - v.pz;
  // a long hop is the owner putting it somewhere else, not speed
  if (dx * dx + dz * dz < 36) {
    v.vx = dx / dt;
    v.vz = dz / dt;
  } else v.vx = v.vz = 0;
  const sin = Math.sin(v.heading);
  const cos = Math.cos(v.heading);
  v.fwd = v.vx * sin + v.vz * cos;
  v.lat = v.vx * cos - v.vz * sin;
  v.vy = 0;
  v.yawRate = 0;
  const d = v.design;
  if (near) {
    v.ay[0] = v.ag[0] = g.world.ground(v.x + sin * d.frontZ, v.z + cos * d.frontZ);
    v.ay[1] = v.ag[1] = g.world.ground(v.x + sin * d.rearZ, v.z + cos * d.rearZ);
  } else v.ay[0] = v.ay[1] = v.ag[0] = v.ag[1] = g.world.ground(v.x, v.z);
  v.avy[0] = v.avy[1] = 0;
  v.aon[0] = v.aon[1] = 1;
  v.air = false;
  v.sliding = false;
  v.wheelspin = false;
  v.boosting = false;
  v.driftGrip = 1;
  v.place();
  gearbox(v, dt, 0.5);
}
