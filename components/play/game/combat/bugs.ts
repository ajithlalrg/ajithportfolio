/**
 * The bugs: glitches in the city's machinery that have come loose. Four kinds, one brain each, all of them fair:
 * nothing strikes without showing it first, and only a few may strike at once.
 */
import * as THREE from "three";
import type { Enemy, EnemyKind, Game } from "../types";
import { clamp, clamp01, damp, dampAngle, headingTo, turn } from "../util";
import { Crowd } from "./material";
import type { Light } from "./light";
import type { Quarry } from "./quarry";
import { bugShape, COLOR, EYE } from "./shapes";
import type { Shots } from "./shots";

export const MOST = 40;
const KINDS: readonly EnemyKind[] = ["swarmer", "shooter", "bomber", "turret"];
interface Traits {
  health: number;
  /** how near a bolt must pass, and how much of a knock it takes */
  radius: number;
  weight: number;
  speed: number;
  height: number;
  bits: number;
}
const TRAITS: Record<EnemyKind, Traits> = {
  swarmer: { health: 10, radius: 0.55, weight: 1, speed: 9.5, height: 2, bits: 16 },
  shooter: { health: 40, radius: 0.85, weight: 1.6, speed: 6.5, height: 3.9, bits: 30 },
  bomber: { health: 120, radius: 1.5, weight: 7, speed: 2.4, height: 3.1, bits: 70 },
  turret: { health: 50, radius: 0.95, weight: 1e9, speed: 0, height: EYE, bits: 40 },
};
/** Beyond this a bug has not noticed Kit; having noticed, it gives up at the second number. */
const NOTICE = 48;
const LOSE = 85;
const NIP = 4;
const LANCE_DAMAGE = 14;
const LANCE_RANGE = 36;

export type Mood = "idle" | "roam" | "rear" | "dive" | "peel" | "charge" | "spent" | "brood" | "sweep" | "lock" | "fire" | "cool";
export interface Bug extends Enemy {
  dead: boolean;
  /** who it belongs to: a nest's number, or 0 for whoever asked for it */
  group: number;
  /** the Carrier that let it out */
  mother: Bug | null;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  mood: Mood;
  /** seconds in this mood, and seconds until it may strike again */
  t: number;
  wait: number;
  born: number;
  flash: number;
  charge: number;
  beat: number;
  there: number;
  seed: number;
  /** where round Kit it likes to be, and which way it circles */
  orbit: number;
  way: number;
  homeX: number;
  homeZ: number;
  leash: number;
  base: number;
  /** aim of a turret's head, of a dive, and of a shot */
  aimYaw: number;
  aimPitch: number;
  ax: number;
  ay: number;
  az: number;
  shots: number;
  awake: boolean;
  /** the way round a wall, for as long as it holds */
  lookT: number;
  dodgeX: number;
  dodgeZ: number;
  dodge: number;
  hurtT: number;
  struck: boolean;
  readonly max: number;
}
export interface Bugs {
  readonly all: Bug[];
  spawn(kind: EnemyKind, x: number, z: number, opts?: { y?: number; leash?: number; group?: number; homeX?: number; homeZ?: number; mother?: Bug }): Bug;
  /** Damage from a place: the knock goes away from it. */
  hurt(b: Bug, amount: number, fromX: number, fromZ: number, force: number): void;
  remove(b: Bug): void;
  /** Lets go of those that pass the test, without noise. */
  drop(test: (b: Bug) => boolean): void;
  update(dt: number): void;
  draw(): void;
  clear(): void;
  dispose(): void;
}

export function createBugs(g: Game, light: Light, shots: Shots, quarry: Quarry, material: THREE.Material, died: (b: Bug) => void): Bugs {
  const crowds = {} as Record<EnemyKind, Crowd>;
  for (const kind of KINDS) crowds[kind] = new Crowd(g.scene, bugShape[kind](), material, MOST + 2, `bugs ${kind}`);
  const all: Bug[] = [];
  let next = 1;
  let diving = 0;
  let charging = 0;
  const spot = { x: 0, z: 0 };

  const mood = (b: Bug, to: Mood) => {
    b.mood = to;
    b.t = 0;
  };
  const sound = { x: 0, z: 0, volume: 1, rate: 1 };
  const sfx = (name: "zap" | "alarm" | "robot", b: Bug, volume: number, rate: number) => {
    sound.x = b.x;
    sound.z = b.z;
    sound.volume = volume;
    sound.rate = rate;
    g.audio.sfx(name, sound);
  };

  function remove(b: Bug) {
    b.dead = true;
    const i = all.indexOf(b);
    if (i >= 0) all.splice(i, 1);
  }
  function die(b: Bug) {
    if (b.dead) return;
    remove(b);
    const c = COLOR[b.kind];
    const t = TRAITS[b.kind];
    light.bits(b.x, b.y, b.z, c, t.bits, 5 + t.radius * 2, 0.12 + t.radius * 0.07, b.vx * 0.35, b.vz * 0.35);
    light.flare(b.x, b.y, b.z, 1.6 + t.radius * 2.2, 0.28, c, 2.2);
    light.flare(b.x, b.y, b.z, 0.8 + t.radius, 0.14, "#ffffff", 2);
    light.wave(b.x, b.y - 0.2, b.z, 0.3, 1.8 + t.radius * 1.6, 0.34, c, 1.1);
    g.fx.burst(b.x, b.y, b.z, c, Math.round(t.bits * 0.5));
    died(b);
    g.events.emit("enemy:down", { kind: b.kind, x: b.x, z: b.z });
  }
  function hurt(b: Bug, amount: number, fromX: number, fromZ: number, force: number) {
    if (b.dead || !(amount > 0)) return;
    b.health -= amount;
    b.flash = 1;
    b.hurtT = 2.6;
    b.awake = true;
    const t = TRAITS[b.kind];
    const d = Math.hypot(b.x - fromX, b.z - fromZ) || 1;
    const k = force / t.weight;
    b.vx += ((b.x - fromX) / d) * k;
    b.vz += ((b.z - fromZ) / d) * k;
    b.vy += k * 0.25;
    if (b.health <= 0) {
      die(b);
      return;
    }
    light.bits(b.x, b.y, b.z, COLOR[b.kind], 6, 5, 0.1, ((b.x - fromX) / d) * 2, ((b.z - fromZ) / d) * 2);
    g.fx.burst(b.x, b.y, b.z, COLOR[b.kind], 4);
    // once a fist has found a spent Stinger it stays dazed, within reach of the next one
    if (b.kind === "shooter" && b.mood === "spent" && !g.combat.armed) b.t = Math.min(b.t, 1.2);
    // a good knock takes a Stinger's mind off its shot
    if (b.kind === "shooter" && b.mood === "charge" && b.charge < 0.75) {
      mood(b, "roam");
      b.wait = Math.max(b.wait, 0.9);
    }
  }

  function spawn(kind: EnemyKind, x: number, z: number, opts: Parameters<Bugs["spawn"]>[3] = {}) {
    if (all.length >= MOST) {
      // no room: the oldest Gnat makes way, or failing that whoever has been here longest
      remove(all.find((o) => o.kind === "swarmer") ?? all[0]);
    }
    const t = TRAITS[kind];
    const ground = g.world.ground(x, z);
    const rnd = g.rng;
    const b: Bug = {
      id: next++,
      kind,
      x,
      y: kind === "turret" ? (opts.y ?? ground) + EYE : (opts.y ?? ground + t.height),
      z,
      health: t.health,
      max: t.health,
      dead: false,
      group: opts.group ?? 0,
      mother: opts.mother ?? null,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: headingTo(x, z, quarry.x, quarry.z),
      pitch: 0,
      roll: 0,
      mood: kind === "turret" ? "sweep" : "roam",
      t: 0,
      wait: kind === "swarmer" ? 0.2 + rnd() * 1.1 : 0.7 + rnd() * 1.3,
      born: g.time,
      flash: 0,
      charge: 0,
      beat: rnd() * 6,
      there: 0,
      seed: rnd(),
      orbit: rnd() * Math.PI * 2,
      way: rnd() < 0.5 ? -1 : 1,
      homeX: opts.homeX ?? x,
      homeZ: opts.homeZ ?? z,
      leash: opts.leash ?? 0,
      base: kind === "turret" ? (opts.y ?? ground) : 0,
      aimYaw: 0,
      aimPitch: 0,
      ax: 0,
      ay: 0,
      az: 0,
      shots: 0,
      awake: false,
      lookT: rnd() * 0.25,
      dodgeX: 0,
      dodgeZ: 0,
      dodge: 0,
      hurtT: 0,
      struck: false,
      hit: (amount) => hurt(b, amount, quarry.x, quarry.z, 5),
      remove: () => remove(b),
    };
    if (kind === "turret") b.aimYaw = b.yaw;
    all.push(b);
    light.flare(x, b.y, z, 1.5 + t.radius, 0.35, COLOR[kind], 1.2);
    return b;
  }

  /** Flies towards a point, round whatever is in the way. */
  function fly(b: Bug, tx: number, ty: number, tz: number, top: number, push: number, dt: number) {
    let dx = tx - b.x;
    let dz = tz - b.z;
    const d = Math.hypot(dx, dz);
    b.lookT -= dt;
    b.dodge -= dt;
    if (b.lookT <= 0) {
      b.lookT = 0.2 + b.seed * 0.1;
      if (d > 1.5) {
        const far = Math.min(d, 9);
        const wall = g.physics.ray(b.x, b.z, b.x + (dx / d) * far, b.z + (dz / d) * far, b.y - 0.6);
        if (wall && wall.t * far < 7) {
          // along the wall, on the side that leads on; when neither does, the side it likes best
          let sx = -wall.nz;
          let sz = wall.nx;
          const on = sx * dx + sz * dz;
          if (b.dodge > 0 ? sx * b.dodgeX + sz * b.dodgeZ < 0 : Math.abs(on) > d * 0.25 ? on < 0 : b.way < 0) {
            sx = -sx;
            sz = -sz;
          }
          b.dodgeX = sx + wall.nx * 0.35;
          b.dodgeZ = sz + wall.nz * 0.35;
          b.dodge = 0.7;
        }
      }
    }
    if (b.dodge > 0) {
      dx = b.dodgeX * 9;
      dz = b.dodgeZ * 9;
    }
    const len = Math.hypot(dx, dz);
    // it eases off as it arrives
    const want = len > 0.01 ? Math.min(top, len * 2.2) / len : 0;
    const k = 1 - Math.exp(-push * dt);
    b.vx += (dx * want - b.vx) * k;
    b.vz += (dz * want - b.vz) * k;
    b.vy += (clamp((ty - b.y) * 3, -top, top) - b.vy) * k;
  }

  function gnat(b: Bug, dt: number, gap: number) {
    b.beat += dt * (b.mood === "rear" ? 62 : 44);
    if (b.mood === "dive") {
      // committed: it goes where Kit was, so a sidestep beats it
      b.charge = 1;
      if (quarry.fair && quarry.touches(b.x, b.y, b.z, 0.35)) {
        quarry.strike(NIP, "bug", b.x - b.vx, b.z - b.vz);
        light.flare(b.x, b.y, b.z, 1.4, 0.15, COLOR.swarmer, 2);
        sfx("zap", b, 0.5, 1.5);
        mood(b, "peel");
      } else if (b.t > 0.62 || b.y < g.world.ground(b.x, b.z) + 0.35) mood(b, "peel");
      return;
    }
    if (b.mood === "rear") {
      b.charge = clamp01(b.t / 0.35);
      const away = headingTo(quarry.x, quarry.z, b.x, b.z);
      fly(b, b.x + Math.sin(away) * 1.6, quarry.y + 1.9, b.z + Math.cos(away) * 1.6, 5, 6, dt);
      if (b.t > 0.48) {
        // it allows for most of the way Kit is going: a steady walk does not shake it off, a turn or a jump does
        const lead = Math.min(0.34, gap / 16) * (0.5 + 0.6 * b.seed);
        const tx = quarry.x + quarry.vx * lead - b.x;
        const ty = quarry.y - b.y;
        const tz = quarry.z + quarry.vz * lead - b.z;
        const d = Math.hypot(tx, ty, tz) || 1;
        b.vx = (tx / d) * 16;
        b.vy = (ty / d) * 16;
        b.vz = (tz / d) * 16;
        mood(b, "dive");
      }
      return;
    }
    b.charge = damp(b.charge, 0, 8, dt);
    if (b.mood === "peel") {
      fly(b, b.x + b.vx, quarry.foot + 3.4, b.z + b.vz, 9, 2.5, dt);
      if (b.t > 0.55) {
        mood(b, "roam");
        b.wait = 0.7 + g.rng() * 1.3;
      }
      return;
    }
    b.orbit += b.way * dt * 1.25;
    const r = 4.6 + Math.sin(g.time * 0.9 + b.seed * 20) * 1.5;
    fly(b, quarry.x + Math.sin(b.orbit) * r, quarry.foot + 1.9 + Math.sin(g.time * 2.3 + b.seed * 30) * 0.7, quarry.z + Math.cos(b.orbit) * r, gap > 9 ? 13 : 9.5, 4.5, dt);
    b.wait -= dt;
    if (b.wait <= 0 && gap < 8 && diving < (all.length > 7 ? 4 : 3) && g.physics.clear(b.x, b.z, quarry.x, quarry.z, quarry.y)) {
      diving++;
      mood(b, "rear");
    }
  }

  function stinger(b: Bug, dt: number, gap: number) {
    b.beat += dt * 38;
    const armed = g.combat.armed;
    if (b.mood === "charge") {
      b.charge = clamp01(b.t / 0.7);
      fly(b, b.x, b.y, b.z, 1, 7, dt);
      if (b.t >= 0.7) {
        const s = Math.sin(b.yaw);
        const c = Math.cos(b.yaw);
        const x = b.x + s * 0.95;
        const z = b.z + c * 0.95;
        // every other one is aimed a little ahead, so that walking on is not always the answer
        const lead = b.shots % 2 ? 0.3 : 0;
        shots.spit(x, b.y - 1.1, z, quarry.x + quarry.vx * lead, quarry.driving ? quarry.y : quarry.foot + 0.75, quarry.z + quarry.vz * lead, b);
        light.flare(x, b.y - 1.1, z, 1.8, 0.2, COLOR.shooter, 2);
        sfx("zap", b, 0.8, 0.85);
        b.vx -= s * 4;
        b.vz -= c * 4;
        b.shots++;
        // after a few shots it is spent, and sinks to where a fist can reach it
        if (b.shots >= (armed ? 3 : 1)) {
          b.shots = 0;
          mood(b, "spent");
        } else mood(b, "roam");
        b.wait = 1.5 + g.rng() * 1.3;
      }
      return;
    }
    b.charge = damp(b.charge, 0, 9, dt);
    if (b.mood === "spent") {
      const near = armed ? 7 : 2;
      const h = headingTo(quarry.x, quarry.z, b.x, b.z);
      fly(b, quarry.x + Math.sin(h) * near, quarry.foot + 1.75, quarry.z + Math.cos(h) * near, 5, 3, dt);
      if (b.t > (armed ? 1.8 : 3.4)) mood(b, "roam");
      return;
    }
    b.orbit += b.way * dt * 0.32;
    const sees = g.physics.clear(b.x, b.z, quarry.x, quarry.z, Math.min(b.y, 2));
    const r = sees ? 10.5 + Math.sin(g.time * 0.5 + b.seed * 9) * 2 : 6;
    fly(b, quarry.x + Math.sin(b.orbit) * r, quarry.foot + 3.9 + Math.sin(g.time * 1.3 + b.seed * 30) * 0.8, quarry.z + Math.cos(b.orbit) * r, 6.5, 3, dt);
    if (sees) b.wait -= dt;
    if (b.wait <= 0 && gap < 24 && charging < 2) {
      charging++;
      mood(b, "charge");
      sfx("robot", b, 0.35, 1.8);
    }
  }

  function carrier(b: Bug, dt: number, gap: number) {
    b.beat += dt * (b.mood === "brood" ? 16 : 8);
    const low = g.combat.armed ? 3.1 : 2.5;
    if (b.mood === "brood") {
      b.charge = clamp01(b.t / 0.9);
      fly(b, b.x, b.y, b.z, 1, 3, dt);
      if (b.t > 1) {
        for (const side of [-1, 1]) {
          if (all.length >= MOST - 6) break;
          const s = Math.sin(b.yaw);
          const c = Math.cos(b.yaw);
          const x = b.x + c * side * 0.9;
          const z = b.z - s * side * 0.9;
          const young = spawn("swarmer", x, z, { y: b.y - 1, leash: b.leash, group: b.group, homeX: b.homeX, homeZ: b.homeZ, mother: b });
          young.awake = true;
          young.vx = c * side * 8;
          young.vz = -s * side * 8;
          young.wait = 1.2 + g.rng();
        }
        light.wave(b.x, b.y - 0.9, b.z, 0.5, 3.4, 0.4, COLOR.swarmer, 1.2);
        sfx("robot", b, 0.7, 0.6);
        mood(b, "roam");
        b.wait = 5;
      }
      return;
    }
    b.charge = damp(b.charge, 0, 4, dt);
    b.orbit += b.way * dt * 0.12;
    const r = g.combat.armed ? 12 : 6;
    fly(b, quarry.x + Math.sin(b.orbit) * r, quarry.foot + low + Math.sin(g.time * 0.9 + b.seed * 9) * 0.3, quarry.z + Math.cos(b.orbit) * r, 2.6, 1.6, dt);
    b.wait -= dt;
    if (b.wait <= 0 && gap < 45) {
      let young = 0;
      for (const o of all) if (o.mother === b) young++;
      if (young < 6) mood(b, "brood");
      else b.wait = 1;
    }
  }

  function turret(b: Bug, dt: number, gap: number) {
    b.beat += dt;
    const ex = b.x + Math.sin(b.aimYaw) * 0.7;
    const ez = b.z + Math.cos(b.aimYaw) * 0.7;
    const to = headingTo(b.x, b.z, quarry.x, quarry.z);
    const near = gap < LANCE_RANGE && quarry.fair;
    const drop = Math.atan2(quarry.y - b.y, Math.max(1, gap));
    if (b.mood === "sweep") {
      b.charge = damp(b.charge, 0.1, 6, dt);
      // the sweep swings about the last place it knew, and that place drifts to where Kit is
      b.orbit = near ? dampAngle(b.orbit, to, 1.3, dt) : b.orbit;
      if (b.shots === 0) {
        b.orbit = to;
        b.shots = 1;
      }
      b.aimYaw = b.orbit + Math.sin(b.t * 1.5 + b.seed * 6) * 0.75;
      b.aimPitch = damp(b.aimPitch, near ? drop : -0.05, 4, dt);
      if (b.t > 0.7 && near && Math.abs(turn(b.aimYaw, to)) < 0.07 && g.physics.clear(ex, ez, quarry.x, quarry.z, Math.min(b.y, quarry.y))) {
        mood(b, "lock");
        sfx("alarm", b, 0.5, 1.6);
      }
    } else if (b.mood === "lock") {
      b.charge = clamp01(b.t);
      // it follows for a moment, then holds: that is the time to step aside
      if (b.t < 0.6) {
        b.aimYaw = dampAngle(b.aimYaw, to, 9, dt);
        b.aimPitch = damp(b.aimPitch, drop, 9, dt);
      }
      if (b.t >= 1) {
        mood(b, "fire");
        b.struck = false;
        sfx("zap", b, 1, 0.6);
      }
    } else if (b.mood === "fire") {
      b.charge = 1;
      if (b.t > 0.28) mood(b, "cool");
    } else {
      b.charge = damp(b.charge, 0, 4, dt);
      if (b.t > 1.5) {
        mood(b, "sweep");
        b.orbit = b.aimYaw;
      }
    }
    b.yaw = 0;
    if (b.mood === "cool") return;
    const flat = Math.cos(b.aimPitch);
    const dx = Math.sin(b.aimYaw) * flat;
    const dy = Math.sin(b.aimPitch);
    const dz = Math.cos(b.aimYaw) * flat;
    shots.reach(ex, b.y, ez, dx, dy, dz, LANCE_RANGE);
    const e = shots.end;
    const c = COLOR.turret;
    if (b.mood === "fire") {
      const k = 1 - b.t / 0.34;
      light.bar(ex, b.y, ez, e.x, e.y, e.z, 0.16 * k + 0.05, "#ffe3da", 3.4);
      light.streak(ex, b.y, ez, e.x, e.y, e.z, 0.95 * k, c, 2);
      light.halo(e.x, e.y, e.z, 2.2 * k, c, 1.8);
      if (!b.struck && quarry.fair && shots.crosses(ex, b.y, ez, 0.2)) {
        b.struck = true;
        quarry.strike(LANCE_DAMAGE, "bug", b.x, b.z);
      }
      if (b.t <= dt * 1.5) {
        g.fx.beam(ex, b.y, ez, e.x, e.y, e.z, c);
        light.bits(e.x, e.y, e.z, c, 12, 5, 0.1);
      }
    } else if (gap < LOSE) {
      // the warning: a hair while it looks, thick and blinking once it has Kit
      const held = b.mood === "lock";
      const on = !held || b.t < 0.6 || Math.sin(b.t * 70) > 0 ? 1 : 0.25;
      light.streak(ex, b.y, ez, e.x, e.y, e.z, held ? 0.09 + b.t * 0.12 : 0.07, c, (held ? 1.5 : 0.75) * on);
      light.halo(e.x, e.y, e.z, held ? 0.8 : 0.45, c, 0.9 * on);
    }
  }

  function update(dt: number) {
    diving = charging = 0;
    for (const b of all) {
      if (b.mood === "dive" || b.mood === "rear") diving++;
      if (b.mood === "charge") charging++;
    }
    for (let i = all.length - 1; i >= 0; i--) {
      const b = all[i];
      if (!b) continue;
      const t = TRAITS[b.kind];
      // a ticket may set the health by hand
      if (b.health <= 0) {
        die(b);
        continue;
      }
      b.t += dt;
      b.there = Math.min(1, b.there + dt * 2.6);
      b.flash = Math.max(0, b.flash - dt * 6);
      b.hurtT -= dt;
      const gap = Math.hypot(quarry.x - b.x, quarry.z - b.z);
      const strayed = b.leash > 0 && Math.hypot(quarry.x - b.homeX, quarry.z - b.homeZ) > b.leash + 14;
      if (b.awake ? gap > LOSE || strayed : false) b.awake = false;
      else if (!b.awake && gap < NOTICE && !strayed && quarry.fair) b.awake = true;

      if (b.kind === "turret") {
        turret(b, dt, gap);
        continue;
      }
      if (!b.awake || !quarry.fair) {
        // nobody to hunt: it idles round its home, or round where it is when the quarry is only out for a moment
        if (b.mood !== "roam") mood(b, "roam");
        b.beat += dt * (b.kind === "bomber" ? 7 : 30);
        b.charge = damp(b.charge, 0, 5, dt);
        b.orbit += b.way * dt * 0.6;
        const r = b.kind === "swarmer" ? 3.2 : 2;
        fly(b, b.homeX + Math.sin(b.orbit) * r, g.world.ground(b.homeX, b.homeZ) + t.height + Math.sin(g.time * 1.5 + b.seed * 9) * 0.4, b.homeZ + Math.cos(b.orbit) * r, t.speed * 0.5, 2, dt);
      } else if (b.kind === "swarmer") gnat(b, dt, gap);
      else if (b.kind === "shooter") stinger(b, dt, gap);
      else carrier(b, dt, gap);
      // the blow may have ended the fight, and then whoever listens has called every bug off already
      if (b.dead) continue;

      // room between one and the next
      for (let j = 0; j < i; j++) {
        const o = all[j];
        if (o.kind === "turret") continue;
        const dx = b.x - o.x;
        const dz = b.z - o.z;
        const room = t.radius + TRAITS[o.kind].radius + 0.5;
        const d2 = dx * dx + dz * dz;
        if (d2 > room * room || d2 < 1e-4 || Math.abs(b.y - o.y) > room) continue;
        const d = Math.sqrt(d2);
        const k = ((room - d) / d) * 9 * dt;
        b.vx += dx * k;
        b.vz += dz * k;
        o.vx -= dx * k;
        o.vz -= dz * k;
      }
      // and room round the lens, so that none of them hangs in front of the picture (a dive is over too soon to matter)
      if (b.mood !== "dive") {
        const lens = g.camera.position;
        const dx = b.x - lens.x;
        const dz = b.z - lens.z;
        const d = Math.hypot(dx, dz);
        const room = 3.6 + t.radius;
        if (d < room && d > 0.01 && Math.abs(b.y - lens.y) < 3.5) {
          const k = ((room - d) / d) * 22 * dt;
          b.vx += dx * k;
          b.vz += dz * k;
        }
      }
      // a leash is a soft wall
      if (b.leash > 0) {
        const hx = b.x - b.homeX;
        const hz = b.z - b.homeZ;
        const far = Math.hypot(hx, hz);
        if (far > b.leash) {
          b.vx -= (hx / far) * 30 * dt;
          b.vz -= (hz / far) * 30 * dt;
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const floor = g.world.ground(b.x, b.z) + (b.kind === "swarmer" ? 0.4 : 1.5);
      if (b.y < floor) {
        b.y = floor;
        b.vy = Math.max(0, b.vy);
      }
      spot.x = b.x;
      spot.z = b.z;
      const wall = g.physics.resolve(spot, t.radius * 0.8, b.y - 0.5, 0);
      if (wall) {
        b.x = spot.x;
        b.z = spot.z;
        const into = b.vx * wall.nx + b.vz * wall.nz;
        if (into < 0) {
          b.vx -= into * wall.nx;
          b.vz -= into * wall.nz;
        }
      }
      // the body: it looks at Kit, leans into the way it flies, and rears back before it strikes
      const face = b.mood === "dive" ? Math.atan2(b.vx, b.vz) : b.awake ? headingTo(b.x, b.z, quarry.x, quarry.z) : Math.atan2(b.vx, b.vz);
      b.yaw = dampAngle(b.yaw, face, b.kind === "bomber" ? 2 : 11, dt);
      const s = Math.sin(b.yaw);
      const c = Math.cos(b.yaw);
      const ahead = b.vx * s + b.vz * c;
      const side = b.vx * c - b.vz * s;
      const heavy = b.kind === "bomber" ? 0.03 : 0.045;
      const pitch = b.mood === "rear" ? -0.75 : b.mood === "dive" ? Math.atan2(-b.vy, Math.hypot(b.vx, b.vz)) : b.mood === "charge" ? -0.2 : clamp(ahead * heavy, -0.35, 0.4);
      b.pitch = damp(b.pitch, pitch, 12, dt);
      b.roll = damp(b.roll, clamp(-side * heavy, -0.5, 0.5), 8, dt);
    }
  }

  function draw() {
    for (const kind of KINDS) crowds[kind].begin();
    const cam = g.camera.matrixWorld.elements;
    for (const b of all) {
      const t = TRAITS[b.kind];
      const c = COLOR[b.kind];
      const turretish = b.kind === "turret";
      const pop = b.there < 1 ? 0.4 + 0.6 * b.there : 1;
      const swell = pop * (1 + b.flash * 0.14) * (b.kind === "swarmer" ? 1.35 : 1);
      const jolt = b.kind === "shooter" && b.mood === "charge" ? Math.sin(g.time * 90) * 0.03 * b.charge : 0;
      crowds[b.kind].put(b.x + jolt, turretish ? b.base : b.y + Math.sin(g.time * 5 + b.seed * 40) * (b.kind === "bomber" ? 0.08 : 0.05), b.z, b.yaw, b.pitch, b.roll, swell, swell, swell, b.flash, b.charge, b.beat, b.there, b.aimYaw, b.aimPitch, b.seed);
      const ground = g.world.ground(b.x, b.z) + 0.2;
      const high = clamp01(1 - (b.y - ground) / 9);
      light.shade(b.x, ground, b.z, t.radius * 1.5, 0.5 * high);
      light.pool(b.x, ground + 0.02, b.z, t.radius * 2.3, c, (0.3 + b.charge * 0.5) * high);
      const lens = g.camera.position;
      const far = clamp01((Math.hypot(b.x - lens.x, b.y - lens.y, b.z - lens.z) - 1.5) / 6);
      light.halo(b.x, b.y, b.z, t.radius * 2.1, c, ((b.kind === "shooter" ? 0.1 : 0.2) + b.charge * 0.3 + b.flash * 0.5) * far);
      if (b.kind === "shooter" && b.charge > 0.05) {
        const s = Math.sin(b.yaw);
        const co = Math.cos(b.yaw);
        light.halo(b.x + s * 0.9, b.y - 1.05, b.z + co * 0.9, 0.5 + b.charge * 1.5, "#ffb01a", b.charge * 1.9);
      } else if (b.kind === "swarmer" && b.charge > 0.3) light.halo(b.x, b.y, b.z, 1.5, "#ffd3ea", b.charge * 0.9 * far);
      else if (turretish && b.charge > 0.2) light.halo(b.x + Math.sin(b.aimYaw) * 0.75, b.y, b.z + Math.cos(b.aimYaw) * 0.75, 0.6 + b.charge * 0.9, c, b.charge * 1.7);
      // how much is left of the tougher ones, for a while after a hit
      if (b.hurtT > 0 && b.max > 12) {
        const w = 0.55 + t.radius * 0.5;
        const y = b.y + t.radius + (b.kind === "bomber" ? 0.4 : 0.9);
        const k = clamp01(b.health / b.max) * 2 - 1;
        const fade = clamp01(b.hurtT * 2);
        light.bar(b.x - cam[0] * w, y - cam[1] * w, b.z - cam[2] * w, b.x + cam[0] * w, y + cam[1] * w, b.z + cam[2] * w, 0.06 * fade, "#20203a", 1);
        light.bar(b.x - cam[0] * w, y - cam[1] * w, b.z - cam[2] * w, b.x + cam[0] * w * k, y + cam[1] * w * k, b.z + cam[2] * w * k, 0.1 * fade, c, 2.2);
      }
    }
    for (const kind of KINDS) crowds[kind].end();
  }

  return {
    all,
    spawn,
    hurt,
    remove,
    drop(test) {
      for (let i = all.length - 1; i >= 0; i--) if (test(all[i])) remove(all[i]);
    },
    update,
    draw,
    clear() {
      for (const b of all) b.dead = true;
      all.length = 0;
    },
    dispose() {
      for (const kind of KINDS) crowds[kind].dispose();
    },
  };
}
