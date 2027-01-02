/**
 * The fights: bugs, what Kit has against them, what they leave behind, their nests, and the Monolith.
 * This file ties the pieces together and holds the two things they all share: the punch and the blast.
 */
import { createBash } from "./combat/bash";
import { createBelt, type Dummy } from "./combat/belt";
import { createBlaster } from "./combat/blaster";
import { createTowers, type Tower } from "./combat/boss";
import { createBugs, type Bug } from "./combat/bugs";
import { createCrates } from "./combat/crates";
import { gadgetShape } from "./combat/gadgets";
import { createLight } from "./combat/light";
import { createMaterial, Crowd } from "./combat/material";
import { createNests } from "./combat/nests";
import { createPickups } from "./combat/pickups";
import { createQuarry } from "./combat/quarry";
import { COLOR } from "./combat/shapes";
import { createShots } from "./combat/shots";
import { clamp01, headingTo, turn } from "./util";
import type { CombatApi, MissionDef, ModuleFactory } from "./types";

const FIST = 12;
const FIST_REACH = 2.2;
/** What a Carrier does to everything round it when it goes. */
const BURST = { r: 6.5, damage: 26 };

const factory: ModuleFactory = (g) => {
  const time = { value: 0 };
  const look = createMaterial(time);
  const stone = createMaterial(time, 0.22);
  const light = createLight(g);
  const quarry = createQuarry(g);
  const shots = createShots(g, light, quarry);
  const pickups = createPickups(g, light, look);
  /** blasts that go off a moment from now, so that one burst sets off the next like a row of crackers */
  const fuses: { x: number; y: number; z: number; r: number; damage: number; at: number }[] = [];

  const bugs = createBugs(g, light, shots, quarry, look, (b) => {
    if (b.kind === "bomber") {
      fuses.push({ x: b.x, y: b.y, z: b.z, r: BURST.r, damage: BURST.damage, at: g.time + 0.07 });
      if (g.timeScale === 1) g.fx.slowmo(0.3, 0.16);
    }
    leave(b);
    crates.fallen(b);
  });
  const nests = createNests(g, light, bugs, pickups, look);
  const blaster = createBlaster(g, light, shots, bugs, look);
  /** the pods of the other tools, the crates, the boards of the Bug Bash and the Bouncer's ball: one draw call */
  const gear = new Crowd(g.scene, gadgetShape(), look, 30, "gadgets");
  const dummies: Dummy[] = blaster.extra as Dummy[];
  const lance = { x: 0, y: 0, z: 0, vx: 0, vz: 0, damage: 0 };
  const belt = createBelt(g, light, shots, bugs, blaster, gear, {
    blast: (x, y, z, r, damage) => blast(x, y, z, r, damage, true),
    boss(x, y, z, amount) {
      const tower = boss;
      if (!tower || tower.gone) return;
      lance.x = tower.eye.x;
      lance.y = tower.eye.y;
      lance.z = tower.eye.z;
      lance.vx = lance.x - x;
      lance.vz = lance.z - z;
      lance.damage = amount;
      tower.take(x, y, z, lance);
    },
    dummies,
  });
  const crates = createCrates(g, light, bugs, belt, gear);
  const bash = createBash(g, light, gear, belt.confirm);
  dummies.push(...bash.targets);
  shots.struck = belt.answer;
  const towers = createTowers(g, light, shots, quarry, stone, (kind, x, z, y, home) => {
    const b = bugs.spawn(kind, x, z, { y, leash: 42, homeX: home.x, homeZ: home.z, group: -1 });
    b.awake = true;
    return b;
  });
  let boss: Tower | null = null;
  let ticket: MissionDef | null = null;
  const offs: (() => void)[] = [];

  /** Now and then something useful stays behind: the more so when Kit is in need of it. */
  function leave(b: Bug) {
    const chance = b.kind === "swarmer" ? 0.1 : b.kind === "shooter" ? 0.45 : b.kind === "turret" ? 0.6 : 1;
    if (g.rng() > chance) return;
    const low = g.player.health < 55;
    const roll = g.rng();
    const kind = roll < (low ? 0.75 : 0.25) ? "health" : g.player.vehicle && roll < 0.85 ? "boost" : roll < 0.55 ? "armor" : "cash";
    pickups.add(kind, b.x, b.z, kind === "cash" ? (b.kind === "swarmer" ? 10 : 25) : kind === "health" && b.kind === "swarmer" ? 15 : undefined, { y: b.y });
  }

  function punch(x: number, z: number, heading: number) {
    const y = g.player.pos.y + 1;
    for (let i = bugs.all.length - 1; i >= 0; i--) {
      const b = bugs.all[i];
      if (!b) continue;
      const size = b.kind === "bomber" ? 1.5 : b.kind === "swarmer" ? 0.5 : 0.8;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d - size > FIST_REACH || Math.abs(b.y - y) > 1.5 + size) continue;
      if (d > 0.6 && Math.abs(turn(heading, headingTo(x, z, b.x, b.z))) > 1.15) continue;
      bugs.hurt(b, FIST, x, z, 13);
    }
    boss?.knock(x, z, FIST_REACH + 0.6, FIST);
    if (shots.bat(x, y, z, heading)) {
      g.cam.shake(0.25);
      g.audio.sfx("zap", { x, z, rate: 1.7 });
    }
  }

  /** own: it is Kit's own charge, which shoves Kit's car but never hurts Kit. */
  function blast(x: number, y: number, z: number, r: number, damage: number, own = false) {
    const share = (d: number) => (d < r ? 1 - 0.75 * (d / r) : 0);
    g.fx.explosion(x, y, z, Math.max(0.7, r / 5));
    g.audio.sfx("explosion", { x, z, rate: 1.25 - Math.min(0.5, r * 0.04) });
    const floor = g.world.ground(x, z) + 0.25;
    light.flare(x, y, z, r * 1.25, 0.32, "#ffb45e", 1.9);
    light.flare(x, y, z, r * 0.6, 0.16, "#ffffff", 2.4);
    light.wave(x, floor, z, 0.5, r * 1.15, 0.5, "#ffb800", 1.9);
    light.wave(x, floor + 0.02, z, 0.3, r * 0.8, 0.35, "#ff4a2e", 1.4);
    light.bits(x, y, z, "#ffb800", 26, 6 + r, 0.18);
    light.bits(x, y, z, "#ff4a2e", 18, 5 + r, 0.22);
    const p = g.player.pos;
    const far = Math.hypot(p.x - x, p.z - z);
    g.cam.shake(0.9 * clamp01(1 - far / (r * 5)));

    for (let i = bugs.all.length - 1; i >= 0; i--) {
      const b = bugs.all[i];
      if (b) bugs.hurt(b, damage * share(Math.hypot(b.x - x, b.y - y, b.z - z)), x, z, 12);
    }
    boss?.knock(x, z, r, damage);
    const mine = g.player.vehicle;
    if (!mine && !own) {
      const hurt = Math.round(damage * share(Math.hypot(far, p.y + 0.9 - y)));
      if (hurt > 0) g.player.hurt(hurt, "blast", x, z);
    }
    const all = g.vehicles.all;
    for (let i = all.length - 1; i >= 0; i--) {
      const v = all[i];
      // the near side counts, not the middle: a bus is long
      const d = Math.max(0, Math.hypot(v.x - x, v.z - z) - v.spec.width * 0.6);
      const k = share(Math.hypot(d, v.y + 0.6 - y));
      if (k <= 0 || v.dead) continue;
      const push = ((4 + damage * 0.08) * k) / Math.sqrt(Math.max(0.3, v.spec.mass));
      const a = headingTo(x, z, v.x, v.z);
      if (v.kinematic) v.kinematic = false;
      v.bumpedAt = g.time;
      v.vx += Math.sin(a) * push;
      v.vz += Math.cos(a) * push;
      if (v === mine) {
        if (!own) quarry.strike(damage * k, "blast", x, z);
        continue;
      }
      // Kit's own charge is a toy: it throws a car about and dents it, and leaves the wrecking to real trouble
      v.damage(damage * k * (own ? 0.35 : 1), "blast");
    }
    for (const q of [...g.peds.all]) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < r && q.state !== "down" && q.state !== "ride") q.knock(x, z, 4 + 6 * share(d));
    }
    // bins and cones fly outwards too
    for (const o of g.props.near(x, z, r).slice(0, 8)) {
      const a = headingTo(x, z, o.x, o.z);
      g.props.sweep(o.x - Math.sin(a) * 0.3, o.z - Math.cos(a) * 0.3, 0.5, Math.sin(a) * 11, Math.cos(a) * 11, 1);
    }
  }

  /** Kit's vehicle is a weapon as well: a bug that meets its nose at speed comes off worse. */
  function ram() {
    const v = g.player.vehicle;
    if (!v) return;
    const pace = Math.hypot(v.vx, v.vz);
    if (pace < 7) return;
    for (let i = bugs.all.length - 1; i >= 0; i--) {
      const b = bugs.all[i];
      if (!b || b.flash > 0.3) continue;
      const size = b.kind === "bomber" ? 1.5 : 0.7;
      if (!quarry.touches(b.x, b.y, b.z, size) || (b.x - v.x) * v.vx + (b.z - v.z) * v.vz < 0) continue;
      bugs.hurt(b, pace * 1.7, v.x, v.z, pace * 0.8);
      g.cam.shake(0.2);
      if (b.kind !== "swarmer") v.damage(4, "bug");
    }
  }

  /** What a bolt of the blaster meets on its way from a to b. */
  const hit: Parameters<typeof shots.update>[1] = (ax, ay, az, b) => {
    const dx = b.x - ax;
    const dy = b.y - ay;
    const dz = b.z - az;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    let best: Bug | null = null;
    let first = 2;
    for (const o of bugs.all) {
      const r = o.kind === "bomber" ? 1.6 : o.kind === "swarmer" ? 0.6 : 0.95;
      const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy + (o.z - az) * dz) / len2));
      const ex = ax + dx * t - o.x;
      const ey = ay + dy * t - o.y;
      const ez = az + dz * t - o.z;
      // a turret is tall and a Stinger long: both may be hit a little above or below the middle
      if (ex * ex + ez * ez + ey * ey * (o.kind === "swarmer" ? 1 : 0.5) > r * r || t >= first) continue;
      first = t;
      best = o;
    }
    if (best) {
      b.x = ax + dx * first;
      b.y = ay + dy * first;
      b.z = az + dz * first;
      belt.confirm(b.x, b.y, b.z, COLOR[best.kind]);
      bugs.hurt(best, b.damage, ax, az, 5);
      return true;
    }
    if (bash.take(ax, ay, az, b)) return true;
    return boss !== null && !boss.gone && boss.take(ax, ay, az, b);
  };

  function clear() {
    bugs.clear();
    shots.clear();
    belt.clear();
    fuses.length = 0;
    boss?.remove();
    boss = null;
    nests.sleep();
  }

  const combat: CombatApi = {
    enemies: bugs.all,
    get armed() {
      return blaster.armed;
    },
    set armed(on: boolean) {
      blaster.armed = on;
    },
    spawn: (kind, x, z, opts) => bugs.spawn(kind, x, z, opts),
    spawnBoss(x, z) {
      quarry.update(0);
      boss = towers.raise(x, z);
      return boss;
    },
    pickup: (kind, x, z, amount) => pickups.add(kind, x, z, amount),
    blast: (x, y, z, r, damage) => blast(x, y, z, r, damage),
    clear,
    start() {
      if (g.debug) (window as unknown as { __arsenal?: unknown }).__arsenal = { belt, crates, bash, blaster };
      offs.push(g.events.on("player:punch", (e) => punch(e.x, e.z, e.heading)));
      // whoever ships the last ticket has every tool, however the night went
      offs.push(
        g.events.on("mission:pass", (e) => {
          if (e.id === "release-night") for (const tool of ["push", "cascade", "bouncer"] as const) g.player.grant(tool);
        }),
      );
      // a ticket that is rolled back calls its bugs off at once: nobody is hit while reading why
      offs.push(
        g.events.on("mission:fail", () => {
          clear();
          // it lays them afresh when it is tried again
          pickups.release();
        }),
      );
    },
    update(dt) {
      time.value = g.time % 600;
      // a ticket that has ended takes its bugs, its orders about the blaster and its leftovers with it
      const active = g.missions.active;
      if (active !== ticket) {
        if (ticket) {
          clear();
          blaster.forget();
          pickups.release();
        }
        ticket = active;
      }
      light.begin();
      gear.begin();
      quarry.update(dt);
      ram();
      bugs.update(dt);
      if (boss) {
        boss.update(dt);
        // its blow may have ended the ticket, which clears the field, this one with it
        if (boss?.gone) boss = null;
      }
      const eye = boss && !boss.dead ? boss.eye : null;
      belt.choose();
      blaster.update(dt, eye);
      belt.update(dt, eye);
      shots.update(dt, hit);
      for (let i = fuses.length - 1; i >= 0; i--) {
        const f = fuses[i];
        // a blast can end the fight, and the fuses with it
        if (!f || g.time < f.at) continue;
        fuses.splice(i, 1);
        blast(f.x, f.y, f.z, f.r, f.damage);
      }
      nests.update(dt);
      pickups.update(dt);
      // crates and ranges belong to the open city: a ticket or a job has the streets to itself
      const busy = Boolean(active) || Boolean(g.jobs.active);
      bash.update(dt, busy);
      crates.update(dt, !busy && bash.active === null);
      bugs.draw();
      gear.end();
      light.end(dt);
    },
    dispose() {
      for (const off of offs) off();
      clear();
      if (g.debug) delete (window as unknown as { __arsenal?: unknown }).__arsenal;
      belt.dispose();
      crates.dispose();
      bash.dispose();
      gear.dispose();
      blaster.dispose();
      nests.dispose();
      pickups.dispose();
      towers.dispose();
      bugs.dispose();
      light.dispose();
      look.dispose();
      stone.dispose();
    },
  };
  return { combat };
};

export default factory;
