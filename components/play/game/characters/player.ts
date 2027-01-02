/**
 * Kit, the courier robot the player is: on foot (run, jump, punch, fly on the boots) and at the wheel of anything.
 *
 * On foot Kit is a circle with a height. Speed is chased, not set, so starts and stops have weight; the body leans
 * into what it does and squashes when it lands. Everything that takes the controls away for a moment (a punch, a
 * tumble, getting into a car, the reboot after going down) is an "act" with a clock.
 */
import * as THREE from "three";
import { GRAVITY, PALETTE, SEA, STEP_FOOT, WORDS } from "../config";
import type { Ability, Clip, Game, PlayerApi, Sfx, Vehicle } from "../types";
import { clamp, clamp01, damp, dampAngle, headingTo, seeded, smooth, turn } from "../util";
import { createGear, type GearState } from "./kit";
import type { Rigs } from "./rigs";

const RADIUS = 0.4;
/** m/s: the pace without and with the sprint key */
const JOG = 4.8;
const RUN = 8.2;
const ACCEL = 38;
const BRAKE = 46;
const SLIDE = 9;
const AIR = 13;
const AIR_DRAG = 1.5;
/** how fast the body turns to the way it is going (a rate for dampAngle) */
const TURN = 15;
/** m/s up: a jump of 1.6 m, enough for a crate or a car's bonnet */
const JUMP = 8.8;
/** seconds after walking off an edge in which a jump still counts, and for which an early press is remembered */
const COYOTE = 0.13;
const BUFFER = 0.14;
/** landing faster than this is a fall of more than 6 m: a stumble */
const HARD = Math.sqrt(2 * GRAVITY * 6);
/** seconds of flight in a full tank, and to fill it again on the ground */
const BURN = 2.6;
const REFILL = 1.6;
const RISE = 5.5;
const PUNCH_RATE = 1.35;
/** seconds into the punch at which the fist arrives, and after which the next may start */
const HIT_AT = 0.2 / PUNCH_RATE;
const PUNCH_AGAIN = 0.36;
const PUNCH_LEN = 0.58;
/** how far from a vehicle's side, and from its nose or tail, the way in is offered; REACH_FIND takes in the longest of them */
const REACH_SIDE = 2.25;
const REACH_END = 1.6;
const REACH_FIND = 7;
const ENTER = 0.42;
/** above this a door is no way out: Kit jumps for it */
const BAIL = 8;
const DEEP = -60;
const BAYS = ["service", "service-north", "service-east"];

type Act = "none" | "punch" | "emote" | "stumble" | "tumble" | "getup" | "down" | "sink" | "enter";
type Leave = "door" | "bail" | "thrown" | "instant" | "adrift";

export function createPlayer(g: Game, rigs: Rigs): PlayerApi {
  const root = new THREE.Group();
  root.name = "Kit";
  const rig = rigs.createKit(PALETTE.sun);
  const pivot = rig.pivot;
  root.add(rig.root);
  g.scene.add(root);
  const gear = createGear(g, rig);
  const eyesCalm = rig.eyes.clone();
  const eyesHurt = new THREE.Color(PALETTE.tomato).multiplyScalar(3);

  const pos = new THREE.Vector3(0, 0, 4);
  const rnd = seeded(4107);
  const off: (() => void)[] = [];

  // on foot
  let vx = 0;
  let vz = 0;
  let vy = 0;
  let grounded = true;
  let floor = 0;
  let coyote = 0;
  let buffer = 0;
  let airT = 0;
  let groundT = 1;
  let jumping = false;
  let heldSeen = false;
  let fuel = 1;
  let thrusting = false;
  let thrustT = 0;
  let thrustShown = 0;
  let aimHold = 0;
  let turnRate = 0;
  let skidT = 0;
  let idleT = 0;
  let lastPhase = 0;
  let steppedAt = 0;
  let moved = 0;
  // the body's own motion: squash (negative) and stretch, lean, and the roll of a tumble
  let squash = 0;
  let squashV = 0;
  let leanX = 0;
  let leanZ = 0;
  let spin = 0;
  let shownY = 0;
  let pushX = 0;
  let pushZ = 0;
  // what Kit is busy with
  let act: Act = "none";
  let actT = 0;
  let struck = false;
  let holdPose = false;
  let waking = false;
  let downT = 0;
  // health
  let flash = 0;
  let sinceHurt = 99;
  let shield = 0;
  let guard = false;
  let bumpedAt = -9;
  let faceT = 0;
  // the picture going dark and coming back
  let fade = 0;
  let fadeTo = 0;
  let fading = false;
  // vehicles
  let vehicle: Vehicle | null = null;
  let mode: "foot" | "vehicle" = "foot";
  let speed = 0;
  let stepping: Vehicle | null = null;
  let stepSide = 1;
  let stepWasAi = false;
  const stepFrom = new THREE.Vector3();
  let stepHeading = 0;
  let offered: Vehicle | null = null;
  let offerText = "";
  let left: Vehicle | null = null;
  let leftT = 9;
  let leftPedal = 1;
  let adrift = -1;
  let riding = false;
  let armsOut = 0;
  // the last dry place, to come back to from the water
  const safe = new THREE.Vector3();
  let safeHeading = 0;
  let safeT = 0;
  const spot = { x: 0, z: 0 };
  const gearState: GearState = { x: 0, y: 0, z: 0, floor: 0, shown: true, shadow: true, thrust: 0, pushX: 0, pushZ: 0, alarm: 0 };

  const sound = { x: 0, z: 0, volume: 1, rate: 1 };
  /** A sound from where Kit stands. */
  const sfx = (name: Sfx, volume = 1, rate = 1) => {
    sound.x = pos.x;
    sound.z = pos.z;
    sound.volume = volume;
    sound.rate = rate;
    g.audio.sfx(name, sound);
  };
  const fadeOut = (to: number) => {
    fadeTo = to;
    fading = true;
  };
  const dry = (x: number, z: number) => !g.world.isWater(x, z) && !g.world.isWater(x + 1.6, z) && !g.world.isWater(x - 1.6, z) && !g.world.isWater(x, z + 1.6) && !g.world.isWater(x, z - 1.6);
  const gone = (v: Vehicle) => g.vehicles.all.indexOf(v) < 0;

  function setAct(next: Act) {
    act = next;
    actT = 0;
  }
  function face(expression: "neutral" | "angry" | "surprised" | "sad", seconds: number) {
    rig.face(expression);
    faceT = seconds;
  }

  /* ----------------------------------------------------------------- health */

  /** Takes health away, armour first, and tells everyone. Returns false when that was the end. */
  function damage(amount: number, cause: string) {
    let rest = amount;
    if (api.armor > 0) {
      const taken = Math.min(api.armor, rest);
      api.armor -= taken;
      rest -= taken;
    }
    api.health = Math.max(0, api.health - rest);
    sinceHurt = 0;
    flash = 1;
    face("angry", 0.7);
    // only a small kick from here: the camera adds its own jolt when it hears "player:hurt"
    g.cam.shake(clamp(amount / 120, 0.04, 0.25));
    g.input.rumble(clamp(0.3 + amount / 40, 0, 1), 0.3, 160);
    g.events.emit("player:hurt", { amount, health: api.health, cause });
    if (api.health > 0) return true;
    goDown(cause);
    return false;
  }

  /** Thrown off the feet: Kit flies, lands on its back, slides, and gets up again. */
  function knock(kx: number, kz: number, up: number) {
    vx = kx;
    vz = kz;
    vy = up;
    grounded = false;
    coyote = 0;
    jumping = false;
    thrusting = false;
    if (act !== "down") {
      setAct("tumble");
      rig.play("Death", { once: true, fade: 0.1, speed: 1.1 });
    }
  }

  function goDown(cause: string) {
    if (act === "down") return;
    if (vehicle) leave("thrown");
    setAct("down");
    downT = 0;
    waking = false;
    thrusting = false;
    rig.play("Death", { once: true, fade: 0.12 });
    face("sad", 9);
    g.events.emit("player:down", { cause });
    g.ui.banner("failed", WORDS.down, "Back on your feet at the nearest Patch Bay", 3);
    if (g.timeScale === 1) g.fx.slowmo(0.4, 0.9);
    g.input.rumble(1, 0.6, 400);
  }

  /** Where the reboot happens: the nearest Service Bay, or wherever a mission has put Kit in the meantime. */
  function wake(x: number, z: number, heading: number) {
    pos.set(x, g.physics.support(x, z, g.world.ground(x, z), STEP_FOOT), z);
    api.heading = heading;
    vx = vz = vy = 0;
    grounded = true;
    floor = pos.y;
    shownY = pos.y;
    api.health = 100;
    fuel = 1;
    sinceHurt = 99;
    shield = 3;
    safe.copy(pos);
    safeHeading = heading;
    spin = 0;
    setAct("getup");
    waking = true;
    // the fall played backwards is the getting up
    rig.play("Death", { once: true, fade: 0, speed: -0.9 });
    face("neutral", 0);
    fadeOut(0);
    g.events.emit("player:respawn", { x, z });
  }
  function respawn() {
    let best = g.world.poi(BAYS[0]);
    let least = Infinity;
    for (const id of BAYS) {
      const p = g.world.pois.find((q) => q.id === id);
      if (!p) continue;
      const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
      if (d < least) {
        least = d;
        best = p;
      }
    }
    wake(best.x, best.z, best.heading);
  }

  /* --------------------------------------------------------------- on foot */

  function jump() {
    vy = JUMP;
    grounded = false;
    coyote = 0;
    buffer = 0;
    jumping = true;
    heldSeen = false;
    squashV += 3.4;
    sfx("jump", 0.7, 0.95 + rnd() * 0.1);
    g.fx.dust(pos.x, pos.z, 2);
    if (act === "punch" || act === "emote") setAct("none");
  }

  function land(impact: number) {
    grounded = true;
    pos.y = floor;
    vy = 0;
    airT = 0;
    jumping = false;
    thrusting = false;
    if (impact < 2.5) return;
    const hard = clamp01(impact / HARD);
    squashV -= 2 + hard * 5;
    g.fx.dust(pos.x, pos.z, Math.round(3 + hard * 7));
    sfx("land", 0.45 + hard * 0.55, 1.1 - hard * 0.3);
    if (hard > 0.5) g.cam.shake(hard * 0.35);
    if (impact > HARD && act === "none") {
      // too far to land on the feet: down on one knee for a moment
      setAct("stumble");
      vx *= 0.25;
      vz *= 0.25;
      rig.play("Jump", { once: true, fade: 0.05 });
      rig.seek(0.5);
      face("surprised", 0.8);
      g.cam.shake(0.5);
      g.input.rumble(0.7, 0.4, 220);
    }
  }

  /** What a punch would reach: the nearest robot or drone in front, within an arc. */
  function target(reach: number, arc: number) {
    let least = reach;
    let found = false;
    const test = (x: number, z: number) => {
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d >= least || d < 0.01) return;
      if (Math.abs(turn(api.heading, headingTo(pos.x, pos.z, x, z))) > arc) return;
      least = d;
      spot.x = x;
      spot.z = z;
      found = true;
    };
    const peds = g.peds.all;
    for (let i = 0; i < peds.length; i++) if (peds[i].state !== "down" && peds[i].state !== "ride") test(peds[i].x, peds[i].z);
    const enemies = g.combat.enemies;
    for (let i = 0; i < enemies.length; i++) if (!enemies[i].dead && Math.abs(enemies[i].y - pos.y - 1) < 1.8) test(enemies[i].x, enemies[i].z);
    return found;
  }

  function punch(wx: number, wz: number, wish: number) {
    setAct("punch");
    struck = false;
    // the fist finds whoever is nearly in front; otherwise it goes where the stick points
    if (target(2.8, 1.25)) api.heading = headingTo(pos.x, pos.z, spot.x, spot.z);
    else if (wish > 0.1) api.heading = Math.atan2(wx, wz);
    rig.play("Punch", { once: true, fade: 0.06, speed: PUNCH_RATE });
    face("angry", 0.6);
    if (grounded) {
      vx = Math.sin(api.heading) * 5.5;
      vz = Math.cos(api.heading) * 5.5;
    }
  }
  function strike() {
    struck = true;
    const h = api.heading;
    g.events.emit("player:punch", { x: pos.x, z: pos.z, heading: h });
    sfx("punch", 1, 0.94 + rnd() * 0.12);
    if (!target(2.1, 1)) return;
    // it landed on something: a beat of stillness, a jolt and sparks sell the weight
    const fx = pos.x + Math.sin(h) * 0.9;
    const fz = pos.z + Math.cos(h) * 0.9;
    g.fx.sparks(fx, pos.y + 0.95, fz, Math.sin(h), Math.cos(h), 8);
    g.fx.burst(fx, pos.y + 0.95, fz, PALETTE.sun, 6);
    g.cam.shake(0.3);
    g.input.rumble(0.55, 0.25, 110);
    if (g.timeScale === 1) g.fx.slowmo(0.15, 0.07);
  }

  /** Vehicles are walls that move: Kit is pushed out of them, and knocked down by one that arrives fast. */
  function shove() {
    const all = g.vehicles.all;
    for (let i = 0; i < all.length; i++) {
      const v = all[i];
      if (v === stepping || (v === left && leftT < 0.6)) continue;
      const dx = pos.x - v.x;
      const dz = pos.z - v.z;
      const reach = v.spec.length * 0.5 + 1;
      if (dx * dx + dz * dz > reach * reach || pos.y > v.y + 1.25 || pos.y + 1.7 < v.y) continue;
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      // in the vehicle's own frame: lx to its left, lz ahead
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const hw = v.spec.width / 2;
      const hl = v.spec.length / 2;
      let nx = lx - clamp(lx, -hw, hw);
      let nz = lz - clamp(lz, -hl, hl);
      const d = Math.hypot(nx, nz);
      if (d >= RADIUS) continue;
      let depth = RADIUS - d;
      if (d > 1e-5) {
        nx /= d;
        nz /= d;
      } else {
        // the middle is inside: out by the nearer side
        const toSide = hw - Math.abs(lx);
        const toEnd = hl - Math.abs(lz);
        nx = toSide < toEnd ? (lx < 0 ? -1 : 1) : 0;
        nz = toSide < toEnd ? 0 : lz < 0 ? -1 : 1;
        depth = Math.min(toSide, toEnd) + RADIUS;
      }
      const wx = nx * c + nz * s;
      const wz = -nx * s + nz * c;
      pos.x += wx * depth;
      pos.z += wz * depth;
      const closing = (v.vx - vx) * wx + (v.vz - vz) * wz;
      const own = vx * wx + vz * wz;
      if (own < 0) {
        vx -= own * wx;
        vz -= own * wz;
      }
      // only a vehicle that comes at Kit hurts; running into a parked one does not
      if (closing > 5 && v.vx * wx + v.vz * wz > 4 && g.time - bumpedAt > 0.8) {
        bumpedAt = g.time;
        api.hurt(Math.round(clamp(closing * 1.8, 8, 45)), "vehicle", v.x, v.z);
      }
    }
  }

  function sink() {
    setAct("sink");
    thrusting = false;
    g.fx.splash(pos.x, pos.z, 1.2);
    sfx("splash");
    g.cam.shake(0.3);
    g.input.rumble(0.5, 0.5, 250);
    face("surprised", 2);
    fadeOut(1);
  }
  function sinking(dt: number) {
    vy = damp(vy, -1.4, 6, dt);
    vx = damp(vx, 0, 4, dt);
    vz = damp(vz, 0, 4, dt);
    pos.x += vx * dt;
    pos.z += vz * dt;
    pos.y += vy * dt;
    rig.pose("Air", 0.4, 0.2);
    if (actT < 0.75) return;
    // fished out: back on the last dry ground with its back to the water, a little worse for it
    const away = Math.hypot(safe.x - pos.x, safe.z - pos.z) > 0.5 ? headingTo(pos.x, pos.z, safe.x, safe.z) : safeHeading;
    pos.copy(safe);
    api.heading = away;
    vx = vz = vy = 0;
    grounded = true;
    floor = pos.y;
    shownY = pos.y;
    fadeOut(0);
    shield = Math.max(shield, 1.5);
    // a moment to take it in, so a stick still held does not walk Kit straight back in
    setAct("stumble");
    rig.move(0);
    squashV -= 3;
    damage(10, "water");
  }

  function onFoot(dt: number) {
    const input = g.input;
    actT += dt;
    leftT += dt;
    if (act === "enter") {
      stepIn();
      return;
    }
    if (act === "sink") {
      sinking(dt);
      return;
    }
    const free = !api.frozen && (act === "none" || act === "punch" || act === "emote");

    // where the stick points, turned to the camera: "up" is away from it
    let wx = 0;
    let wz = 0;
    let wish = 0;
    if (free) {
      const mx = input.moveX;
      const my = input.moveY;
      const len = Math.hypot(mx, my);
      if (len > 0.08) {
        const yaw = g.cam.yaw;
        wx = (Math.sin(yaw) * my - Math.cos(yaw) * mx) / len;
        wz = (Math.cos(yaw) * my + Math.sin(yaw) * mx) / len;
        wish = Math.min(1, len);
      }
      if (input.pressed("jump")) buffer = BUFFER;
      if (input.pressed("melee") && (act !== "punch" || actT > PUNCH_AGAIN)) punch(wx, wz, wish);
    }
    if (act === "emote" && ((actT > 0.3 && wish > 0.3) || (rig.done && !holdPose))) setAct("none");

    // chase the speed that is wanted
    let want = wish * (input.sprint ? RUN : JOG);
    if (act === "punch") want *= 0.25;
    const tx = wx * want;
    const tz = wz * want;
    const sliding = act === "tumble" || act === "down";
    const rate = grounded ? (sliding ? SLIDE : want > 0.1 ? ACCEL : BRAKE) : want > 0.1 ? AIR : AIR_DRAG;
    const gx = tx - vx;
    const gz = tz - vz;
    const gap = Math.hypot(gx, gz);
    const step = rate * dt;
    // the push is what the aerial feels
    const ax = gap <= step ? gx / Math.max(dt, 0.001) : (gx / gap) * rate;
    const az = gap <= step ? gz / Math.max(dt, 0.001) : (gz / gap) * rate;
    if (gap <= step) {
      vx = tx;
      vz = tz;
    } else {
      vx += (gx / gap) * step;
      vz += (gz / gap) * step;
    }
    const sh = Math.sin(api.heading);
    const ch = Math.cos(api.heading);
    pushX = damp(pushX, ax * ch - az * sh, 12, dt);
    pushZ = damp(pushZ, ax * sh + az * ch, 12, dt);

    // turning on the spot of a sprint: the feet skid
    skidT -= dt;
    if (grounded && want > 4 && vx * wx + vz * wz < -2 && skidT <= 0) {
      skidT = 0.25;
      g.fx.dust(pos.x, pos.z, 3);
    }

    aimHold -= dt;
    if (want > 0.1 && aimHold <= 0 && act !== "punch") {
      const before = api.heading;
      api.heading = dampAngle(before, Math.atan2(wx, wz), grounded ? TURN : TURN * 0.55, dt);
      turnRate = damp(turnRate, turn(before, api.heading) / Math.max(dt, 0.001), 10, dt);
    } else turnRate = damp(turnRate, 0, 10, dt);

    coyote = grounded ? COYOTE : coyote - dt;
    buffer -= dt;
    if (buffer > 0 && coyote > 0 && free) jump();

    const px = pos.x;
    const pz = pos.z;
    pos.x += vx * dt;
    pos.z += vz * dt;
    shove();
    const hit = g.physics.resolve(pos, RADIUS, pos.y, STEP_FOOT);
    if (hit) {
      const into = vx * hit.nx + vz * hit.nz;
      if (into < 0) {
        vx -= into * hit.nx;
        vz -= into * hit.nz;
      }
    }
    const b = g.world.bounds;
    pos.x = clamp(pos.x, b.minX + 2, b.maxX - 2);
    pos.z = clamp(pos.z, b.minZ + 2, b.maxZ - 2);
    moved = damp(moved, Math.hypot(pos.x - px, pos.z - pz) / Math.max(dt, 0.001), 18, dt);

    // what is underfoot: the ground, a crate, a roof, or nothing but water
    const wet = g.world.isWater(pos.x, pos.z);
    floor = g.physics.support(pos.x, pos.z, pos.y, STEP_FOOT);
    if (wet && floor <= g.world.ground(pos.x, pos.z) + 0.01) floor = DEEP;
    if (grounded) {
      if (floor < pos.y - STEP_FOOT - 0.01) grounded = false;
      else {
        pos.y = floor;
        vy = 0;
      }
    }

    // the boots: holding jump in the air burns fuel to climb
    const holding = free && act === "none" && input.held("jump");
    if (holding) heldSeen = true;
    const burn = !grounded && holding && fuel > 0 && api.can("thrusters") && (thrusting || vy < 2.5);
    if (burn && !thrusting) {
      thrustT = 0;
      sfx("boost", 0.8);
      g.cam.shake(0.12);
    }
    thrusting = burn;
    if (grounded) {
      groundT += dt;
      if (groundT > 0.35) fuel = Math.min(1, fuel + dt / REFILL);
    } else {
      groundT = 0;
      airT += dt;
      if (thrusting) {
        fuel = Math.max(0, fuel - dt / BURN);
        vy = Math.min(RISE, vy + (GRAVITY + 30) * dt);
        thrustT += dt;
        if (thrustT > 0.4) {
          thrustT = 0;
          sfx("boost", 0.45, 1.15);
          g.input.rumble(0.1, 0.35, 380);
        }
        // sparks of flame fall away behind the way Kit is going
        if ((g.frame & 1) === 0) {
          const side = g.frame & 2 ? 0.23 : -0.23;
          const trail = Math.hypot(vx, vz);
          g.fx.flame(pos.x + ch * side, pos.y - 0.1, pos.z - sh * side, trail > 0.5 ? -vx / trail : -sh, trail > 0.5 ? -vz / trail : -ch);
        }
      }
      // letting go of the button early makes a short hop
      const cut = jumping && heldSeen && !holding && vy > 0 && !thrusting;
      if (!thrusting) vy -= GRAVITY * (cut ? 2.6 : 1) * dt;
      pos.y += vy * dt;
      if (pos.y <= floor) land(Math.max(0, -vy));
      else if (floor === DEEP && pos.y < SEA + 0.3) {
        if (act === "down") {
          pos.y = Math.max(pos.y, SEA - 1.5);
          vy = 0;
        } else {
          sink();
          return;
        }
      }
    }

    // acts that run on a clock
    if (act === "punch") {
      if (!struck && actT >= HIT_AT) strike();
      if (actT > PUNCH_LEN) setAct("none");
    } else if (act === "stumble") {
      if (actT > 0.5) setAct("none");
    } else if (act === "tumble") {
      if (!grounded) spin += dt * 9;
      else {
        if (actT > 0.25 && Math.hypot(vx, vz) > 1.5 && skidT <= 0) {
          skidT = 0.14;
          g.fx.dust(pos.x, pos.z, 2);
        }
        if (actT > 0.8 && Math.hypot(vx, vz) < 1.2) {
          setAct("getup");
          rig.play("Death", { once: true, fade: 0.05, speed: -1.7 });
          shield = Math.max(shield, 1);
        }
      }
    } else if (act === "getup") {
      if (rig.done || actT > 1.4) {
        setAct("none");
        if (waking) {
          waking = false;
          face("neutral", 0);
        }
      }
    } else if (act === "down") {
      downT += g.realDt;
      if (downT > 1.1 && fadeTo !== 1) fadeOut(1);
      if (downT > 2.1) respawn();
    }

    // the last dry ground, for the day Kit meets the canal
    safeT -= dt;
    if (safeT <= 0 && grounded && act === "none" && !wet) {
      safeT = 0.2;
      if (dry(pos.x, pos.z)) {
        safe.copy(pos);
        safeHeading = api.heading;
      }
    }

    // the body
    const run = Math.hypot(vx, vz);
    if (act === "none") {
      if (!grounded && airT > 0.07) {
        // the pose follows the flight: legs out on the way up, tucked at the top, reaching down to land
        rig.pose("Air", 0.32 - clamp(vy / JUMP, -1.3, 1) * 0.09, 0.1);
        if (vy < -13 && faceT <= 0) face("surprised", 0.3);
      } else {
        // the pace of the clip comes from the ground actually covered: against a wall the legs slow down
        rig.move(grounded ? Math.min(moved, run + 0.5) : run);
        footsteps(run);
      }
      idleT = run > 0.3 || !grounded || api.frozen ? 0 : idleT + dt;
      if (idleT > 24) {
        // left alone for a while, Kit finds something to do
        api.emote("Dance");
        idleT = 6;
      }
    } else idleT = 0;
    speed = sliding ? run : moved;

    // a vehicle within reach
    if (act === "none" && grounded && !api.frozen) {
      const near = g.vehicles.nearest(pos.x, pos.z, REACH_FIND, inReach);
      if (near) {
        if (near !== offered) {
          offered = near;
          offerText = `Get in ${near.spec.name}`;
        }
        g.interact.offer(offerText, useOffer, 1);
      }
    }
  }

  function footsteps(run: number) {
    const phase = rig.phase;
    if (grounded && run > 0.8 && (rig.clip === "Walking" || rig.clip === "Running")) {
      const first = rig.clip === "Running" ? 0.27 : 0.02;
      // a foot comes down twice a turn of the clip
      const a = (lastPhase - first + 1) % 0.5;
      const b = (phase - first + 1) % 0.5;
      if (b < a && Math.abs(phase - lastPhase) < 0.4 && g.time - steppedAt > 0.15) {
        steppedAt = g.time;
        sfx("step", 0.3 + (run / RUN) * 0.5, 0.9 + rnd() * 0.2);
        if (run > 6.5) g.fx.dust(pos.x - Math.sin(api.heading) * 0.3, pos.z - Math.cos(api.heading) * 0.3, 1);
      }
    }
    lastPhase = phase;
  }

  /* --------------------------------------------------------------- vehicles */

  const usable = (v: Vehicle) => !v.dead && v.driver !== "player" && (v.driver !== "ai" || Math.abs(v.speed) < 9);
  /** Measured to the hull, not to the middle: a truck is as easy to get into from its nose as a compact is. */
  const inReach = (v: Vehicle) => {
    if (!usable(v)) return false;
    const sin = Math.sin(v.heading);
    const cos = Math.cos(v.heading);
    const dx = pos.x - v.x;
    const dz = pos.z - v.z;
    return Math.abs(dx * sin + dz * cos) < v.spec.length / 2 + REACH_END && Math.abs(dx * cos - dz * sin) < v.spec.width / 2 + REACH_SIDE;
  };
  const useOffer = () => {
    if (offered) api.enter(offered);
  };
  const getOut = () => api.exit();

  /**
   * Hands off the controls. The brake pedal is also reverse, so a car left with it pressed could back away down the
   * street: the pedal is held only while the car still rolls forward, and the handbrake does the rest.
   */
  function park(v: Vehicle, pedal: number) {
    const c = v.controls;
    c.throttle = 0;
    c.brake = v.speed > 0.6 ? pedal : 0;
    c.steer = 0;
    c.boost = false;
    c.handbrake = pedal >= 1;
  }

  /** The beat of getting in: a step to the door, then into the seat. */
  function stepIn() {
    const v = stepping;
    if (!v || v.dead || gone(v)) {
      stepping = null;
      pivot.scale.setScalar(1);
      setAct("none");
      return;
    }
    if (v.driver !== "ai") park(v, 1);
    const k = clamp01(actT / ENTER);
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const out = v.spec.width / 2 + 0.4;
    const seat = v.spec.open ? v.spec.seat : undefined;
    // to the door first, then in: the door follows the vehicle if it still rolls
    const walk = smooth(clamp01(k / 0.55));
    const into = smooth(clamp01((k - 0.55) / 0.45));
    const side = out * stepSide * (1 - into) + (seat ? seat[0] * into : 0);
    const along = seat ? seat[2] * into : 0;
    const tx = v.x + c * side + s * along;
    const tz = v.z - s * side + c * along;
    pos.x = stepFrom.x + (tx - stepFrom.x) * walk;
    pos.z = stepFrom.z + (tz - stepFrom.z) * walk;
    pos.y = stepFrom.y + (v.y - stepFrom.y) * walk + Math.sin(into * Math.PI) * 0.35 + (seat ? into * Math.max(0, seat[1] - 0.3) : 0);
    api.heading = stepHeading + turn(stepHeading, seat ? v.heading : headingTo(pos.x, pos.z, v.x, v.z)) * smooth(clamp01(k / 0.7));
    vx = vz = vy = 0;
    floor = v.y;
    shownY = pos.y;
    // into a closed car Kit ducks and is gone; onto an open one it swings a leg over
    if (!seat) pivot.scale.setScalar(1 - into * 0.45);
    if (into > 0 && seat) rig.play("Sitting", { once: true, fade: 0.15 });
    else rig.move(k < 0.5 ? 3.2 : 0);
    speed = 0;
    if (k >= 1) sit(v);
  }

  function sit(v: Vehicle) {
    const wasAi = stepWasAi || v.driver === "ai";
    stepping = null;
    stepWasAi = false;
    pivot.scale.setScalar(1);
    pivot.rotation.set(0, 0, 0);
    pivot.position.set(0, 0, 0);
    vehicle = v;
    mode = "vehicle";
    v.driver = "player";
    v.kinematic = false;
    setAct("none");
    thrusting = false;
    vx = vz = vy = 0;
    squash = squashV = leanX = leanZ = spin = 0;
    adrift = -1;
    pos.set(v.x, v.y, v.z);
    api.heading = v.heading;
    const seat = v.spec.open ? (v.spec.seat ?? [0, 0.8, -0.2]) : null;
    riding = Boolean(seat);
    if (seat) {
      // the clip sits as if on a low stool a little behind the feet: the hips, not the feet, go on the seat
      v.root.add(rig.root);
      rig.root.position.set(seat[0], seat[1] - 0.3, seat[2] + 0.2);
      rig.root.rotation.set(0, 0, 0);
      rig.play("Sitting", { once: true, fade: 0.15 });
    } else rig.root.visible = false;
    if (wasAi) {
      // every vehicle is shared fleet: whoever was driving steps out on the far side, gives a thumbs-up and walks on
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      const far = -stepSide * (v.spec.width / 2 + 0.9);
      const ousted = g.peds.spawn(v.x + c * far, v.z - s * far, { heading: v.heading + (Math.PI / 2) * -stepSide });
      ousted.state = "walk";
      if (ousted.emote) ousted.emote("ThumbsUp");
      else ousted.rig.play("ThumbsUp", { once: true, fade: 0.1 });
    }
    g.ui.set({ mode: "vehicle", vehicleName: v.spec.name });
    g.events.emit("vehicle:enter", { vehicle: v });
  }

  /** Where to stand after getting out: the driver's side if it is free, then the other, then behind, then ahead. */
  function wayOut(v: Vehicle) {
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const side = v.spec.width / 2 + 0.8;
    const end = v.spec.length / 2 + 0.9;
    for (let k = 0; k < 4; k++) {
      // traffic keeps left, so the wheel is on the right
      const ox = k === 0 ? -c * side : k === 1 ? c * side : k === 2 ? -s * end : s * end;
      const oz = k === 0 ? s * side : k === 1 ? -s * side : k === 2 ? -c * end : c * end;
      const x = v.x + ox;
      const z = v.z + oz;
      if (g.world.isWater(x, z)) continue;
      if (!g.physics.clear(v.x, v.z, x + ox * 0.4, z + oz * 0.4, v.y + STEP_FOOT)) continue;
      if (Math.abs(g.physics.support(x, z, v.y + STEP_FOOT, STEP_FOOT) - v.y) > 1.5) continue;
      if (g.vehicles.nearest(x, z, 1.4, (o) => o !== v)) continue;
      spot.x = x;
      spot.z = z;
      return k;
    }
    spot.x = v.x - c * side;
    spot.z = v.z + s * side;
    return 0;
  }

  function leave(how: Leave) {
    const v = vehicle;
    if (!v) return;
    vehicle = null;
    mode = "foot";
    left = v;
    leftT = 0;
    adrift = -1;
    if (v.driver === "player") v.driver = "none";
    // left at speed, it rolls on by itself for a while
    leftPedal = how === "bail" ? 0.35 : 1;
    if (!v.dead) park(v, leftPedal);
    if (riding) {
      root.add(rig.root);
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      riding = false;
    }
    rig.root.visible = true;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    api.heading = v.heading;
    setAct("none");
    if (how === "adrift") {
      // in the water with the vehicle: Kit is where it is, and the canal does the rest
      pos.set(v.x, v.y, v.z);
      vx = vz = 0;
      vy = -1;
      grounded = false;
    } else {
      const k = wayOut(v);
      const y = g.physics.support(spot.x, spot.z, v.y + STEP_FOOT, STEP_FOOT);
      pos.set(spot.x, Math.max(y, v.y - 1.5), spot.z);
      // away from the vehicle: the side or the end that was free
      const ax = k === 0 ? -c : k === 1 ? c : k === 2 ? -s : s;
      const az = k === 0 ? s : k === 1 ? -s : k === 2 ? -c : c;
      if (how === "bail") {
        knock(v.vx * 0.75 + ax * 3, v.vz * 0.75 + az * 3, 3.5);
        g.fx.dust(pos.x, pos.z, 4);
      } else if (how === "thrown") {
        pos.y = v.y + 0.8;
        knock(v.vx * 0.4 + ax * 6, v.vz * 0.4 + az * 6, 7.5);
      } else {
        vx = vz = vy = 0;
        grounded = true;
        floor = pos.y;
        if (how === "door") {
          // out with a little spring in the step, looking away from the door
          squashV += 3;
          api.heading = Math.atan2(ax, az);
          aimHold = 0.15;
        }
      }
    }
    shownY = pos.y;
    rig.move(0);
    g.ui.set({ mode: "foot", vehicleName: null });
    g.events.emit("vehicle:exit", { vehicle: v });
    if (how === "bail") damage(5, "bail out");
    else if (how === "thrown" && act !== "down" && api.health > 0) damage(10, "wreck");
  }

  function driving(dt: number) {
    const v = vehicle;
    if (!v) return;
    if (gone(v)) {
      leave("instant");
      return;
    }
    if (v.dead) {
      // a wreck throws Kit clear; a car lost to the water takes Kit in with it
      leave(g.world.isWater(v.x, v.z) ? "adrift" : "thrown");
      return;
    }
    pos.set(v.x, v.y, v.z);
    api.heading = v.heading;
    speed = v.speed;
    grounded = !v.airborne;
    floor = v.y;
    const input = g.input;
    const c = v.controls;
    const drive = !api.frozen;
    c.throttle = drive ? input.throttle : 0;
    // a cutscene stops the car: the pedal while it still rolls forward, then the handbrake alone
    c.brake = drive ? input.brake : v.speed > 1 ? 1 : 0;
    c.steer = drive ? input.steer : 0;
    c.handbrake = drive ? input.handbrake : true;
    c.boost = drive && input.boost;
    if (drive) {
      if (input.pressed("horn")) v.horn();
      g.interact.offer(Math.abs(v.speed) < BAIL ? "Get out" : "Bail out", getOut, 1);
    }
    if (riding) {
      // the rider leans with the bars and tucks in at speed
      const k = clamp01(Math.abs(v.speed) / 24);
      leanZ = damp(leanZ, -c.steer * 0.22 * k, 6, dt);
      leanX = damp(leanX, 0.1 + k * 0.28, 4, dt);
      pivot.rotation.set(leanX, 0, leanZ);
    }
    fuel = Math.min(1, fuel + dt / REFILL);

    safeT -= dt;
    const wet = g.world.isWater(v.x, v.z);
    if (safeT <= 0 && !wet && !v.airborne) {
      safeT = 0.3;
      if (dry(v.x, v.z)) {
        safe.set(v.x, v.y, v.z);
        safeHeading = v.heading;
      }
    }
    // a vehicle that went into the water and stays there takes Kit down with it: out, and back to dry land
    if (adrift >= 0) {
      adrift += dt;
      if (!wet || v.y > SEA + 0.6) adrift = -1;
      else if (adrift > 0.8) leave("adrift");
    } else if (wet && v.y < SEA + 0.2) adrift = 0;
  }

  /* --------------------------------------------------------------- the part */

  const api = {
    root,
    pos,
    heading: 0,
    health: 100,
    armor: 0,
    frozen: false,
    get mode() {
      return mode;
    },
    get vehicle() {
      return vehicle;
    },
    get speed() {
      return speed;
    },
    get grounded() {
      return grounded;
    },
    get emoting(): Clip | null {
      return act === "emote" && !vehicle ? rig.clip : null;
    },
    get safe() {
      return guard || shield > 0;
    },
    set safe(on: boolean) {
      guard = on;
    },

    enter(v: Vehicle, instant = false) {
      if (v === vehicle || v.dead || act === "down") return;
      if (vehicle) leave("instant");
      // from whichever side Kit stands on
      const dx = pos.x - v.x;
      const dz = pos.z - v.z;
      stepSide = dx * Math.cos(v.heading) - dz * Math.sin(v.heading) >= 0 ? 1 : -1;
      stepWasAi = v.driver === "ai";
      if (instant) {
        sit(v);
        return;
      }
      if (stepWasAi) {
        // the driver lets go at once, so the car stops for Kit
        v.driver = "none";
        v.kinematic = false;
        park(v, 1);
      }
      stepping = v;
      stepFrom.copy(pos);
      stepHeading = api.heading;
      setAct("enter");
    },
    exit(instant = false) {
      if (stepping) {
        stepping = null;
        pivot.scale.setScalar(1);
        setAct("none");
      }
      const v = vehicle;
      if (!v) return;
      leave(instant ? "instant" : Math.abs(v.speed) < BAIL ? "door" : "bail");
    },
    teleport(x: number, z: number, heading?: number) {
      if (vehicle) {
        vehicle.teleport(x, z, heading ?? vehicle.heading);
        pos.set(vehicle.x, vehicle.y, vehicle.z);
        api.heading = vehicle.heading;
        safe.copy(pos);
        safeHeading = api.heading;
        return;
      }
      if (act === "down") {
        // someone has moved Kit while it was out: the reboot happens there
        wake(x, z, heading ?? api.heading);
        return;
      }
      stepping = null;
      pivot.scale.setScalar(1);
      if (act !== "none") {
        setAct("none");
        rig.move(0);
      }
      if (fadeTo !== 0) fadeOut(0);
      pos.set(x, g.physics.support(x, z, g.world.ground(x, z), STEP_FOOT), z);
      if (heading !== undefined) api.heading = heading;
      vx = vz = vy = 0;
      spin = 0;
      grounded = true;
      floor = pos.y;
      shownY = pos.y;
      if (!g.world.isWater(x, z)) {
        safe.copy(pos);
        safeHeading = api.heading;
      }
      root.position.copy(pos);
      root.rotation.y = api.heading;
    },
    hurt(amount: number, cause: string, fromX?: number, fromZ?: number) {
      if (!(amount > 0) || api.safe || act === "down" || act === "sink") return;
      // on the ground already: nobody kicks a robot that is getting up
      if (act === "tumble" || act === "getup") return;
      if (!damage(amount, cause) || vehicle) return;
      if (stepping) {
        stepping = null;
        pivot.scale.setScalar(1);
        setAct("none");
      }
      // away from whatever did it; with no source, back the way Kit faces
      let ax = -Math.sin(api.heading);
      let az = -Math.cos(api.heading);
      if (fromX !== undefined && fromZ !== undefined) {
        const d = Math.hypot(pos.x - fromX, pos.z - fromZ);
        if (d > 0.05) {
          ax = (pos.x - fromX) / d;
          az = (pos.z - fromZ) / d;
        }
      }
      if (amount >= 20) knock(ax * (5 + amount * 0.08), az * (5 + amount * 0.08), 5);
      else {
        vx += ax * 5;
        vz += az * 5;
        if (grounded) {
          vy = 2.6;
          grounded = false;
          coyote = 0;
        }
      }
    },
    heal(amount: number) {
      if (act === "down") return;
      api.health = clamp(api.health + amount, 0, 100);
    },
    emote(clip: Clip) {
      if (vehicle || act === "down" || act === "sink" || act === "enter" || act === "tumble") return;
      setAct("emote");
      // these two end in a pose to be held; the others hand back to standing when they are through
      holdPose = clip === "Sitting" || clip === "Death";
      rig.play(clip, { once: true, fade: 0.15 });
    },
    aim(x: number, z: number) {
      if (vehicle || Math.hypot(x - pos.x, z - pos.z) < 0.05) return;
      api.heading = headingTo(pos.x, pos.z, x, z);
      aimHold = 0.45;
    },
    grant(ability: Ability) {
      if (g.save.data.upgrades[ability]) return;
      g.save.data.upgrades[ability] = 1;
      g.save.commit();
    },
    lift(up: number) {
      // the kick of a tool fired in the air: it only ever helps a jump that is already under way
      if (vehicle || grounded || api.frozen || api.health <= 0) return;
      vy = Math.max(vy, up);
    },
    // the blaster is Kit's from the first second, on every save; the other abilities are earned
    can: (ability: Ability) => ability === "blaster" || Boolean(g.save.data.upgrades[ability]),

    start() {
      const at = g.world.poi("spawn");
      safe.set(at.x, 0, at.z);
      safeHeading = at.heading;
      off.push(
        g.events.on("vehicle:destroyed", (e) => {
          if (e.vehicle === vehicle) leave(g.world.isWater(e.vehicle.x, e.vehicle.z) ? "adrift" : "thrown");
        }),
        g.events.on("vehicle:water", (e) => {
          if (e.vehicle === vehicle) leave("adrift");
        }),
      );
    },

    update(dt: number) {
      if (api.health <= 0 && act !== "down") goDown("damage");
      if (vehicle) driving(dt);
      // not "else": a vehicle that is lost this frame puts Kit on foot at once
      if (!vehicle) onFoot(dt);
      // the car Kit has just left is brought to a stop
      if (left && leftT < 6 && left !== vehicle && left.driver === "none" && !left.dead) park(left, leftPedal);

      // health: the flash fades, the shield runs out, and after a quiet while some health comes back
      flash = Math.max(0, flash - dt * 2.4);
      shield = Math.max(0, shield - dt);
      sinceHurt += dt;
      if (sinceHurt > 6 && api.health > 0 && api.health < 50) api.health = Math.min(50, api.health + dt * 5);
      if (faceT > 0 && (faceT -= dt) <= 0) rig.face("neutral");
      rig.eyes.copy(eyesCalm).lerp(eyesHurt, clamp01(flash * 1.4));

      if (fading) {
        const step = g.realDt / (fadeTo > fade ? 0.5 : 0.7);
        fade = fadeTo > fade ? Math.min(fadeTo, fade + step) : Math.max(fadeTo, fade - step);
        g.post.fade = fade;
        if (fade === fadeTo && fadeTo === 0) fading = false;
      }

      // the body: squash and stretch on a spring, a lean into speed and turns, the roll of a tumble
      const onFootNow = mode === "foot";
      if (onFootNow) {
        squashV += (-squash * 260 - squashV * 20) * dt;
        squash = clamp(squash + squashV * dt, -0.32, 0.3);
        const tumbling = act === "tumble" || act === "getup" || act === "down";
        if (tumbling) {
          // come to rest the right way up: the clip itself lays the body down
          if (grounded || act !== "tumble") spin = damp(spin, Math.round(spin / (Math.PI * 2)) * Math.PI * 2, 10, dt);
          leanX = damp(leanX, 0, 10, dt);
          leanZ = damp(leanZ, 0, 10, dt);
        } else {
          spin = 0;
          const pace = clamp01(Math.hypot(vx, vz) / RUN);
          leanX = damp(leanX, grounded && act !== "enter" ? pace * 0.16 + clamp(pushZ * 0.006, -0.12, 0.16) : thrusting ? 0.22 * pace : 0, 9, dt);
          leanZ = damp(leanZ, grounded ? clamp(-turnRate * 0.035 * pace, -0.3, 0.3) : 0, 8, dt);
        }
        if (act !== "enter") pivot.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
        pivot.rotation.set(leanX + spin, 0, leanZ);
        // a roll turns about the middle of the body, not the soles
        const a = spin;
        pivot.position.set(0, 0.85 * (1 - Math.cos(a)), -0.85 * Math.sin(a));
        // steps and kerbs are climbed at once: the eye gets a short ramp instead of a jolt
        shownY = grounded && act !== "enter" ? damp(shownY, pos.y, 26, dt) : pos.y;
        if (Math.abs(shownY - pos.y) > 0.6) shownY = pos.y;
        root.position.set(pos.x, shownY, pos.z);
        root.rotation.y = api.heading;
        // just back from a reboot: the body flickers while nothing can hurt it
        pivot.visible = shield <= 0 || act !== "none" || Math.sin(g.time * 38) > -0.35;
      } else {
        root.position.copy(pos);
        root.rotation.y = api.heading;
        pivot.visible = true;
        if (!riding) {
          pivot.scale.setScalar(1);
          pivot.rotation.set(0, 0, 0);
        }
        pivot.position.set(0, 0, 0);
      }

      // on a saddle or in an open seat the hands go out to the bars
      armsOut = damp(armsOut, riding ? 1 : act === "enter" && stepping?.spec.open && actT > ENTER * 0.5 ? 0.6 : 0, 10, dt);
      rig.reach(armsOut < 0.003 ? 0 : armsOut > 0.997 ? 1 : armsOut);

      thrustShown = damp(thrustShown, thrusting ? 1 : 0, 18, dt);
      gearState.x = pos.x;
      gearState.y = shownY;
      gearState.z = pos.z;
      gearState.floor = floor;
      gearState.shown = onFootNow && pivot.visible;
      gearState.shadow = onFootNow && act !== "sink";
      gearState.thrust = thrustShown;
      gearState.pushX = onFootNow ? pushX - turnRate * 6 : -(vehicle?.controls.steer ?? 0) * Math.abs(speed) * 2;
      gearState.pushZ = onFootNow ? pushZ : ((vehicle?.controls.throttle ?? 0) - (vehicle?.controls.brake ?? 0)) * 14;
      gearState.alarm = api.health < 25 && api.health > 0 ? 1 : clamp01(flash);
      gear.update(dt, gearState);

      // the numbers the HUD reads every frame
      const fast = g.ui.fast;
      fast.x = pos.x;
      fast.z = pos.z;
      fast.heading = api.heading;
      fast.speed = Math.abs(speed) * 3.6;
      fast.health = api.health;
      fast.armor = api.armor;
      fast.hurt = flash;
      fast.fuel = fuel;
      const v = vehicle;
      fast.rpm = v ? v.rpm : 0;
      fast.gear = v ? v.gear : 0;
      fast.boost = v ? v.boostTank : 0;
      fast.damage = v ? clamp01(1 - v.health / Math.max(1, v.spec.health)) : 0;
      const ui = g.ui.get();
      if (ui.mode !== mode || ui.vehicleName !== (v ? v.spec.name : null)) g.ui.set({ mode, vehicleName: v ? v.spec.name : null });
    },

    dispose() {
      for (const fn of off) fn();
      if (vehicle?.driver === "player") vehicle.driver = "none";
      if (fade > 0) g.post.fade = 0;
      gear.dispose();
      rig.dispose();
      root.removeFromParent();
    },
  };
  return api;
}
