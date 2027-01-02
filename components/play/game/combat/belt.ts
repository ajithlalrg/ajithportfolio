/**
 * The tool belt: the four gadgets Kit carries, which of them is in hand, and what the three that are not the blaster do.
 *
 * The Force Push is a short wide shove, the Cascade a spark that jumps from one thing to the next while the trigger is
 * held, the Bouncer a ball that is lobbed, bounces once and bursts. All of them are toys made of light: what they hit
 * tumbles, sparks and gets up again. The blaster keeps its own file; it also aims for the other three.
 */
import { WORDS } from "../config";
import type { Ability, Game, Ped, Vehicle } from "../types";
import { clamp01, damp, dampAngle, headingTo, turn } from "../util";
import type { Blaster } from "./blaster";
import type { Bug, Bugs } from "./bugs";
import { GADGET, TOOL_COLOR } from "./gadgets";
import type { Light } from "./light";
import type { Crowd } from "./material";
import type { Mark, Shots } from "./shots";

export type ToolId = "blaster" | "push" | "cascade" | "bouncer";
export const TOOLS: readonly ToolId[] = ["blaster", "push", "cascade", "bouncer"];
const POD: Record<ToolId, number> = { blaster: -1, push: GADGET.push, cascade: GADGET.cascade, bouncer: GADGET.bouncer };

/** A target of the Bug Bash: anything that is not a bug but may be shot all the same. */
export interface Dummy extends Mark {
  /** how near a bolt must pass */
  readonly size: number;
  strike(): void;
}
export interface BeltDeps {
  /** a burst that spares Kit */
  blast(x: number, y: number, z: number, r: number, damage: number): void;
  /** The Monolith's eye takes this much from a tool fired at (x, y, z). */
  boss(x: number, y: number, z: number, amount: number): void;
  readonly dummies: Dummy[];
}
export interface Belt {
  /** the tool in hand, or null while they are put away */
  readonly tool: ToolId | null;
  owns(t: ToolId): boolean;
  /** Puts a tool in Kit's hand (a crate has just handed it over). */
  take(t: ToolId): void;
  /** Before the blaster's turn: reads the keys and tells it what Kit holds. */
  choose(): void;
  /** After the blaster's turn: it has aimed. */
  update(dt: number, boss: Mark | null): void;
  /** A hit that should be felt: sparks in the colour of what was hit, the mark on the sight, a tick. */
  confirm(x: number, y: number, z: number, color: string): void;
  /** What a stray shot did to the city: a car, a robot, something loose. */
  answer(what: "vehicle" | "ped" | "prop", x: number, y: number, z: number, v: Vehicle | null, ped: Ped | null): void;
  clear(): void;
  dispose(): void;
}

/* the Force Push */
const PUSH = { reach: 10, half: 0.72, cost: 0.34, fill: 0.5, damage: 12, every: 0.42 };
/* the Cascade */
const CHAIN = { first: 19, link: 9.5, most: 5, tick: 0.15, damage: 6.5, drain: 0.3, fill: 0.42, wait: 0.55, half: 0.62 };
/* the Bouncer */
const LOB = { balls: 3, fill: 1 / 3.2, near: 8, far: 26, grow: 0.75, gravity: 20, r: 6.5, damage: 60, fuse: 1.6 };

interface Node {
  kind: "bug" | "boss" | "dummy" | "ped" | "vehicle";
  bug: Bug | null;
  mark: Mark | null;
  dummy: Dummy | null;
  ped: Ped | null;
  v: Vehicle | null;
  x: number;
  y: number;
  z: number;
  used: boolean;
}
interface Ball {
  live: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  bounced: boolean;
  age: number;
  fuse: number;
}

export function createBelt(g: Game, light: Light, shots: Shots, bugs: Bugs, blaster: Blaster, crowd: Crowd, deps: BeltDeps): Belt {
  let current: ToolId = "blaster";
  let away = false;
  let shownKey = -1;
  let hintT = 0;
  let lockedAt = -9;
  /* how the pod sits */
  let out = 0;
  let yaw = 0;
  let pitch = 0;
  let kick = 0;
  let swap = 0;
  /* the mark on the sight */
  const hit = { t: 0, x: 0, y: 0, z: 0 };
  let tickAt = -9;
  let reportAt = -9;
  let shotAt = -9;
  /* gauges, each 0 empty .. 1 full */
  let push = 1;
  let pushAt = -9;
  let chain = 1;
  let chainAt = -9;
  let chainDry = false;
  let balls = LOB.balls;
  /* the Cascade's chain */
  const pool: Node[] = [];
  for (let i = 0; i < 72; i++) pool.push({ kind: "bug", bug: null, mark: null, dummy: null, ped: null, v: null, x: 0, y: 0, z: 0, used: false });
  let count = 0;
  const links: Node[] = [];
  let linkT = 0;
  let firing = false;
  let buzzT = 0;
  /* the Bouncer */
  const flight: Ball[] = [];
  for (let i = 0; i < 4; i++) flight.push({ live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, bounced: false, age: 0, fuse: 0 });
  let holding = 0;
  /** light cars a burst has sent spinning, and the seconds each still turns */
  const spun: Vehicle[] = [];
  const spinT: number[] = [];
  const throwV = { x: 0, y: 0, z: 0, t: 0 };
  const sound = { x: 0, z: 0, volume: 1, rate: 1 };
  const flat = { volume: 1, rate: 1 };

  const owns = (t: ToolId) => g.player.can(t as Ability);
  const sfx = (name: "shove" | "chain" | "lob" | "zap", x: number, z: number, volume: number, rate: number) => {
    sound.x = x;
    sound.z = z;
    sound.volume = volume;
    sound.rate = rate;
    g.audio.sfx(name, sound);
  };
  const heard = (tool: ToolId) => {
    if (g.time - shotAt < 0.4) return;
    shotAt = g.time;
    g.events.emit("shot", { x: g.player.pos.x, z: g.player.pos.z, tool });
  };

  function confirm(x: number, y: number, z: number, color: string) {
    hit.t = 1;
    hit.x = x;
    hit.y = y;
    hit.z = z;
    light.bits(x, y, z, color, 5, 5.5, 0.09);
    if (g.time - tickAt > 0.07) {
      tickAt = g.time;
      flat.volume = 0.32;
      flat.rate = 1.5 + g.rng() * 0.5;
      g.audio.sfx("target", flat);
    }
  }

  /** Cars that belong to a ticket, a race or a job are part of the work: shooting at them is nobody's business. */
  const working = (v: Vehicle) => v.tags.has("mission") || v.tags.has("rival") || v.tags.has("job") || v.tags.has("owned");
  function answer(what: "vehicle" | "ped" | "prop", x: number, y: number, z: number, v: Vehicle | null, ped: Ped | null) {
    if (what === "ped") {
      confirm(x, y, z, "#ffffff");
      g.fx.sparks(x, y, z, 0, 0, 5);
      // a robot on a ticket is the ticket's own business
      if (!ped?.scripted) g.heat.report?.(x, z, 0.7);
      return;
    }
    if (what === "vehicle" && v) {
      confirm(x, y, z, v.color);
      g.fx.sparks(x, y, z, 0, 0, 4);
      if (working(v) || g.time - reportAt < 0.5) return;
      reportAt = g.time;
      // a unit that is shot at needs no witness
      if (v.tags.has("police")) g.heat.add(0.5, "shot");
      else g.heat.report?.(x, z, 0.25);
      return;
    }
    confirm(x, y, z, "#ffe9a6");
  }

  /* ------------------------------------------------------------------ the Force Push */

  function shove(dir: number) {
    const p = g.player;
    const ox = blaster.pos.x;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z;
    const s = Math.sin(dir);
    const c = Math.cos(dir);
    const color = TOOL_COLOR.push;
    push -= PUSH.cost;
    pushAt = g.time;
    kick = 1.6;
    if (!p.vehicle) p.aim(ox + s * 8, oz + c * 8);
    // the look of it: a fan of light that runs out along the ground, and a ring that opens in front of the horn
    const floor = g.world.ground(ox, oz) + 0.24;
    for (let i = -2; i <= 2; i++) {
      const a = dir + i * (PUSH.half / 2.4);
      const ex = ox + Math.sin(a) * PUSH.reach;
      const ez = oz + Math.cos(a) * PUSH.reach;
      light.bits(ox + Math.sin(a) * 0.8, oy, oz + Math.cos(a) * 0.8, i === 0 ? "#ffffff" : color, 5, 15, 0.13, Math.sin(a) * 15, Math.cos(a) * 15);
      light.wave((ox + ex) / 2, floor, (oz + ez) / 2, 0.6, 2.6 + Math.abs(i) * 0.3, 0.32, color, 0.8);
    }
    light.wave(ox + s * 1.5, floor, oz + c * 1.5, 0.4, PUSH.reach * 0.75, 0.3, "#fff3c4", 1.5);
    light.flare(ox + s * 0.5, oy, oz + c * 0.5, 2.6, 0.14, color, 2.4);
    light.flare(ox + s * 0.5, oy, oz + c * 0.5, 1.1, 0.1, "#ffffff", 2.6);
    g.fx.dust(ox + s * 3, oz + c * 3, 6);
    g.post.flash(color, 0.07, 0.14);
    g.cam.shake(0.22);
    g.input.rumble(0.55, 0.4, 140);
    sfx("shove", ox, oz, 0.9, 0.92 + g.rng() * 0.16);
    heard("push");
    // fired off the ground it is a second jump of sorts
    if (!p.vehicle && !p.grounded) p.lift?.(9.5);

    const inCone = (x: number, z: number, size: number) => {
      const d = Math.hypot(x - ox, z - oz);
      return d - size < PUSH.reach && (d < 1.4 + size || Math.abs(turn(dir, headingTo(ox, oz, x, z))) < PUSH.half + Math.atan2(size, d));
    };
    let felt = 0;
    for (let i = bugs.all.length - 1; i >= 0; i--) {
      const b = bugs.all[i];
      if (!b || Math.abs(b.y - oy) > 4.5) continue;
      const size = b.kind === "bomber" ? 1.5 : 0.7;
      if (!inCone(b.x, b.z, size)) continue;
      bugs.hurt(b, PUSH.damage, ox, oz, 26);
      felt++;
    }
    for (const d of deps.dummies) {
      if (d.dead || !inCone(d.x, d.z, d.size) || Math.abs(d.y - oy) > 3.5) continue;
      d.strike();
      felt++;
    }
    const peds = g.peds.all;
    for (let i = peds.length - 1; i >= 0; i--) {
      const q = peds[i];
      if (q.state === "down" || q.state === "ride" || Math.abs((q.y ?? 0) - p.pos.y) > 3 || !inCone(q.x, q.z, 0.4)) continue;
      q.knock(ox, oz, 7.5);
      felt++;
      if (!q.scripted) g.heat.report?.(q.x, q.z, 0.5);
    }
    const mine = p.vehicle;
    const all = g.vehicles.all;
    for (let i = all.length - 1; i >= 0; i--) {
      const v = all[i];
      if (v === mine || v.dead || Math.abs(v.y - p.pos.y) > 3 || !inCone(v.x, v.z, v.spec.length * 0.45)) continue;
      // sideways and away: the wheels let go, and it slides
      const a = headingTo(ox, oz, v.x, v.z);
      const k = 9 / Math.sqrt(Math.max(0.35, v.spec.mass));
      if (v.kinematic) v.kinematic = false;
      v.bumpedAt = g.time;
      v.vx += Math.sin(a) * k;
      v.vz += Math.cos(a) * k;
      v.damage(3, "push");
      g.fx.sparks(v.x, v.y + 0.7, v.z, Math.sin(a), Math.cos(a), 6);
      felt++;
      if (v.tags.has("police")) g.heat.stun?.(v, 4);
      else if (!working(v)) g.heat.report?.(v.x, v.z, 0.3);
    }
    // everything loose in the fan: three rays of it, three steps each
    for (let i = -1; i <= 1; i++) {
      const a = dir + i * PUSH.half * 0.62;
      const ax = Math.sin(a);
      const az = Math.cos(a);
      for (let k = 1; k <= 3; k++) if (g.props.sweep(ox + ax * k * 3, oz + az * k * 3, 1.5, ax * 15, az * 15, 2.5) > 0) felt++;
    }
    if (felt) confirm(ox + s * 4, oy, oz + c * 4, color);
  }

  /* --------------------------------------------------------------------- the Cascade */

  const node = (kind: Node["kind"], x: number, y: number, z: number) => {
    if (count >= pool.length) return null;
    const n = pool[count++];
    n.kind = kind;
    n.bug = null;
    n.mark = null;
    n.dummy = null;
    n.ped = null;
    n.v = null;
    n.x = x;
    n.y = y;
    n.z = z;
    n.used = false;
    return n;
  };
  /** Everything a spark could jump to, within r of Kit. */
  function gather(r: number, boss: Mark | null) {
    const p = g.player.pos;
    const r2 = r * r;
    count = 0;
    for (const b of bugs.all) {
      if (b.there < 0.3 || (b.x - p.x) ** 2 + (b.z - p.z) ** 2 > r2) continue;
      const n = node("bug", b.x, b.y, b.z);
      if (n) n.bug = b;
    }
    if (boss && !boss.dead && (boss.x - p.x) ** 2 + (boss.z - p.z) ** 2 < r2) {
      const n = node("boss", boss.x, boss.y, boss.z);
      if (n) n.mark = boss;
    }
    for (const d of deps.dummies) {
      if (d.dead || (d.x - p.x) ** 2 + (d.z - p.z) ** 2 > r2) continue;
      const n = node("dummy", d.x, d.y, d.z);
      if (n) n.dummy = d;
    }
    for (const q of g.peds.all) {
      if (q.state === "down" || q.state === "ride" || (q.x - p.x) ** 2 + (q.z - p.z) ** 2 > r2) continue;
      const n = node("ped", q.x, (q.y ?? 0) + 1.1, q.z);
      if (n) n.ped = q;
    }
    const mine = g.player.vehicle;
    for (const v of g.vehicles.all) {
      if (v === mine || v.dead || (v.x - p.x) ** 2 + (v.z - p.z) ** 2 > r2) continue;
      const n = node("vehicle", v.x, v.y + 0.85, v.z);
      if (n) n.v = v;
    }
  }
  /** Where a link of the chain is now: what it holds on to may have moved, or gone. */
  const follow = (n: Node) => {
    if (n.bug) {
      if (n.bug.dead) return false;
      n.x = n.bug.x;
      n.y = n.bug.y;
      n.z = n.bug.z;
    } else if (n.mark) {
      if (n.mark.dead) return false;
      n.x = n.mark.x;
      n.y = n.mark.y;
      n.z = n.mark.z;
    } else if (n.dummy) {
      if (n.dummy.dead) return false;
      n.x = n.dummy.x;
      n.y = n.dummy.y;
      n.z = n.dummy.z;
    } else if (n.ped) {
      n.x = n.ped.x;
      n.z = n.ped.z;
    } else if (n.v) {
      if (n.v.dead) return false;
      n.x = n.v.x;
      n.z = n.v.z;
    }
    return true;
  };
  /** Builds the chain afresh: the first link is what the sight is on, or the nearest thing ahead. */
  function relink(dir: number, boss: Mark | null) {
    const ox = blaster.pos.x;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z;
    links.length = 0;
    gather(CHAIN.first + CHAIN.link * 3, boss);
    const aimed = blaster.mark;
    let first: Node | null = null;
    let least = CHAIN.first;
    for (let i = 0; i < count; i++) {
      const n = pool[i];
      const d = Math.hypot(n.x - ox, n.z - oz);
      if (d > CHAIN.first) continue;
      const mine = aimed !== null && (n.bug === aimed || n.mark === aimed || n.dummy === aimed);
      // bugs and targets first: a robot in the street is only struck when nothing else is there
      const bias = mine ? -30 : n.kind === "ped" || n.kind === "vehicle" ? 8 : 0;
      if (!mine && d > 1.5 && Math.abs(turn(dir, headingTo(ox, oz, n.x, n.z))) > CHAIN.half) continue;
      if (d + bias >= least) continue;
      if (!g.physics.clear(ox, oz, n.x, n.z, Math.min(oy, n.y))) continue;
      least = d + bias;
      first = n;
    }
    let at = first;
    while (at && links.length < CHAIN.most) {
      at.used = true;
      links.push(at);
      let next: Node | null = null;
      let near = CHAIN.link;
      for (let i = 0; i < count; i++) {
        const n = pool[i];
        if (n.used) continue;
        const d = Math.hypot(n.x - at.x, n.y - at.y, n.z - at.z) + (n.kind === "ped" || n.kind === "vehicle" ? 2.5 : 0);
        if (d >= near || !g.physics.clear(at.x, at.z, n.x, n.z, Math.min(at.y, n.y))) continue;
        near = d;
        next = n;
      }
      at = next;
    }
  }
  /** What the spark does to each link, a few times a second. */
  function shock() {
    let fx = blaster.pos.x;
    let fz = blaster.pos.z;
    const color = TOOL_COLOR.cascade;
    for (let i = 0; i < links.length; i++) {
      const n = links[i];
      if (!follow(n)) continue;
      if (n.bug) bugs.hurt(n.bug, CHAIN.damage, fx, fz, 1.5);
      else if (n.mark) deps.boss(blaster.pos.x, blaster.pos.y, blaster.pos.z, CHAIN.damage);
      else if (n.dummy) n.dummy.strike();
      else if (n.ped) {
        const q = n.ped;
        if (q.state !== "down" && q.state !== "ride") {
          q.knock(fx, fz, 3.5);
          if (!q.scripted) g.heat.report?.(q.x, q.z, 0.5);
        }
      } else if (n.v) {
        const v = n.v;
        if (v.tags.has("police")) g.heat.stun?.(v, 4.5);
        else {
          v.damage(2, "cascade");
          if (!working(v) && g.time - reportAt > 0.5) {
            reportAt = g.time;
            g.heat.report?.(v.x, v.z, 0.25);
          }
        }
        g.fx.sparks(n.x, n.y, n.z, 0, 0, 3);
      }
      light.bits(n.x, n.y, n.z, color, 3, 4.5, 0.08);
      fx = n.x;
      fz = n.z;
    }
    if (links.length) confirm(links[0].x, links[0].y, links[0].z, color);
  }
  /** A crooked line of light from a to b: it is drawn afresh every frame, so it crawls. */
  function spark(ax: number, ay: number, az: number, bx: number, by: number, bz: number, strength: number) {
    const color = TOOL_COLOR.cascade;
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    const parts = len > 9 ? 5 : len > 4 ? 4 : 3;
    const wild = Math.min(0.55, 0.12 + len * 0.045);
    let px = ax;
    let py = ay;
    let pz = az;
    for (let i = 1; i <= parts; i++) {
      const t = i / parts;
      const last = i === parts;
      const qx = ax + (bx - ax) * t + (last ? 0 : (g.rng() - 0.5) * wild * 2);
      const qy = ay + (by - ay) * t + (last ? 0 : (g.rng() - 0.5) * wild * 1.4);
      const qz = az + (bz - az) * t + (last ? 0 : (g.rng() - 0.5) * wild * 2);
      light.bar(px, py, pz, qx, qy, qz, 0.075, "#f3ecff", 3 * strength);
      px = qx;
      py = qy;
      pz = qz;
    }
    light.streak(ax, ay, az, bx, by, bz, 0.55, color, 1.1 * strength);
  }

  function cascade(dt: number, dir: number, boss: Mark | null) {
    const ox = blaster.pos.x + Math.sin(yaw) * 0.5;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z + Math.cos(yaw) * 0.5;
    const color = TOOL_COLOR.cascade;
    chain = Math.max(0, chain - CHAIN.drain * dt);
    chainAt = g.time;
    if (chain <= 0) {
      chainDry = true;
      sfx("zap", ox, oz, 0.6, 0.55);
      light.bits(ox, oy, oz, color, 10, 3, 0.08);
    }
    linkT -= dt;
    if (linkT <= 0) {
      linkT = CHAIN.tick;
      relink(dir, boss);
      shock();
      g.input.rumble(0.12, 0.35, 160);
    }
    buzzT -= dt;
    if (buzzT <= 0) {
      buzzT = 0.11;
      sfx("chain", ox, oz, links.length ? 0.75 : 0.45, 0.85 + g.rng() * 0.3 + links.length * 0.06);
      g.cam.shake(links.length ? 0.05 : 0.02);
    }
    heard("cascade");
    kick = Math.max(kick, 0.35 + g.rng() * 0.3);
    let px = ox;
    let py = oy;
    let pz = oz;
    let drawn = 0;
    for (let i = 0; i < links.length; i++) {
      const n = links[i];
      if (!follow(n)) continue;
      spark(px, py, pz, n.x, n.y, n.z, 1 - i * 0.1);
      light.halo(n.x, n.y, n.z, 1.5 - i * 0.12, color, 1.1);
      light.halo(n.x, n.y, n.z, 0.5, "#ffffff", 1.4);
      px = n.x;
      py = n.y;
      pz = n.z;
      drawn++;
    }
    if (!drawn) {
      // nothing in reach: the spark gropes about in front of the fork and dies
      const s = Math.sin(dir);
      const c = Math.cos(dir);
      const len = Math.min(7, shots.reach(ox, oy, oz, s, 0, c, 7));
      const ex = ox + s * len + (g.rng() - 0.5) * 1.6;
      const ey = oy + (g.rng() - 0.5) * 1.2;
      const ez = oz + c * len + (g.rng() - 0.5) * 1.6;
      spark(ox, oy, oz, ex, ey, ez, 0.7);
      light.halo(ex, ey, ez, 0.7, color, 0.8);
      if (g.frame % 5 === 0 && g.props.sweep(ox + s * len * 0.7, oz + c * len * 0.7, 1, s * 8, c * 8, 1) > 0) confirm(ex, ey, ez, color);
    } else if (!g.player.vehicle) g.player.aim(links[0].x, links[0].z);
    light.halo(ox, oy, oz, 0.9, color, 1.2);
  }

  /* --------------------------------------------------------------------- the Bouncer */

  /** The throw that comes down on (tx, tz), or passes through a point that high in the air: written into throwV. */
  function plan(tx: number, tz: number, ty = g.world.ground(tx, tz) + 0.25) {
    const ox = blaster.pos.x;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z;
    const d = Math.hypot(tx - ox, tz - oz);
    const t = 0.5 + d * 0.03;
    throwV.t = t;
    throwV.x = (tx - ox) / t;
    throwV.z = (tz - oz) / t;
    throwV.y = (ty - oy + 0.5 * LOB.gravity * t * t) / t;
  }
  function lob() {
    const ball = flight.find((o) => !o.live) ?? flight[0];
    const ox = blaster.pos.x;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z;
    ball.live = true;
    ball.x = ox;
    ball.y = oy;
    ball.z = oz;
    ball.vx = throwV.x;
    ball.vy = throwV.y;
    ball.vz = throwV.z;
    ball.bounced = false;
    ball.age = 0;
    ball.fuse = LOB.fuse;
    balls -= 1;
    kick = 1.3;
    light.flare(ox, oy, oz, 1.4, 0.12, TOOL_COLOR.bouncer, 2);
    g.cam.shake(0.1);
    g.input.rumble(0.35, 0.2, 90);
    sfx("lob", ox, oz, 0.8, 0.95 + g.rng() * 0.12);
    heard("bouncer");
  }
  function burst(b: Ball) {
    b.live = false;
    deps.blast(b.x, b.y + 0.3, b.z, LOB.r, LOB.damage);
    light.wave(b.x, g.world.ground(b.x, b.z) + 0.26, b.z, 0.4, LOB.r, 0.4, TOOL_COLOR.bouncer, 1.6);
    light.bits(b.x, b.y + 0.3, b.z, TOOL_COLOR.bouncer, 22, 9, 0.16);
    // a light car goes over with it: up, and round
    const mine = g.player.vehicle;
    let seenCar = false;
    for (const v of g.vehicles.all) {
      if (v === mine || v.dead) continue;
      const d = Math.hypot(v.x - b.x, v.z - b.z);
      if (d > LOB.r) continue;
      if (v.spec.mass <= 1.15 && d < LOB.r * 0.75 && spun.length < 3 && !spun.includes(v)) {
        // a light one is thrown round: the blast has shoved it already, this turns it as it slides
        spun.push(v);
        spinT.push(0.7);
      }
      if (v.tags.has("police")) {
        g.heat.stun?.(v, 3);
        seenCar = true;
      } else if (!working(v)) seenCar = true;
    }
    if (seenCar) g.heat.report?.(b.x, b.z, 0.5);
    for (const d of deps.dummies) if (!d.dead && (d.x - b.x) ** 2 + (d.z - b.z) ** 2 < LOB.r * LOB.r) d.strike();
    confirm(b.x, b.y + 0.4, b.z, TOOL_COLOR.bouncer);
  }
  function fly(dt: number) {
    const color = TOOL_COLOR.bouncer;
    for (let i = spun.length - 1; i >= 0; i--) {
      const v = spun[i];
      spinT[i] -= dt;
      if (spinT[i] <= 0 || v.dead || v.driver === "player") {
        spun.splice(i, 1);
        spinT.splice(i, 1);
        continue;
      }
      v.heading += (i % 2 ? -11 : 11) * spinT[i] * dt;
      if (g.frame % 3 === 0) g.fx.sparks(v.x, v.y + 0.2, v.z, 0, 0, 2);
    }
    for (const b of flight) {
      if (!b.live) continue;
      b.age += dt;
      b.vy -= LOB.gravity * dt;
      const ax = b.x;
      const az = b.z;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const wall = g.physics.ray(ax, az, b.x, b.z, b.y);
      if (wall) {
        // off the wall and down: that was its one bounce
        const dot = b.vx * wall.nx + b.vz * wall.nz;
        b.x = ax;
        b.z = az;
        b.vx = (b.vx - 2 * dot * wall.nx) * 0.45;
        b.vz = (b.vz - 2 * dot * wall.nz) * 0.45;
        if (!b.bounced) sfx("lob", b.x, b.z, 0.5, 1.6);
        b.bounced = true;
      }
      const floor = g.world.ground(b.x, b.z) + 0.22;
      if (g.world.isWater(b.x, b.z) && b.y < floor) {
        b.live = false;
        g.fx.splash(b.x, b.z, 1);
        continue;
      }
      if (b.y <= floor) {
        if (b.bounced) {
          b.y = floor;
          burst(b);
          continue;
        }
        b.bounced = true;
        b.y = floor;
        b.vy = Math.abs(b.vy) * 0.42 + 2.2;
        b.vx *= 0.5;
        b.vz *= 0.5;
        light.wave(b.x, floor + 0.03, b.z, 0.2, 1.6, 0.25, color, 1.2);
        light.bits(b.x, floor, b.z, color, 6, 3, 0.09);
        sfx("lob", b.x, b.z, 0.6, 1.5);
      }
      if (b.bounced) {
        b.fuse -= dt;
        if (b.fuse <= 0) {
          burst(b);
          continue;
        }
      }
      // it goes off against the first thing it meets
      if (b.age > 0.12) {
        let met = false;
        for (const o of bugs.all) {
          const r = o.kind === "bomber" ? 1.9 : 1.2;
          if ((o.x - b.x) ** 2 + (o.y - b.y) ** 2 + (o.z - b.z) ** 2 < r * r) {
            met = true;
            break;
          }
        }
        if (!met) for (const d of deps.dummies) if (!d.dead && (d.x - b.x) ** 2 + (d.y - b.y) ** 2 + (d.z - b.z) ** 2 < (d.size + 0.5) ** 2) met = true;
        if (!met && b.y < 2.2) {
          const mine = g.player.vehicle;
          for (const v of g.vehicles.all) {
            if (v === mine || v.dead) continue;
            if ((v.x - b.x) ** 2 + (v.z - b.z) ** 2 < (v.spec.length * 0.4) ** 2) {
              met = true;
              break;
            }
          }
        }
        if (met) {
          burst(b);
          continue;
        }
      }
      const spin = b.age * 9;
      const beat = b.bounced ? 0.5 + 0.5 * Math.sin(b.age * (30 - b.fuse * 10)) : 0.2;
      crowd.put(b.x, b.y, b.z, spin, spin * 0.7, 0, 1.25, 1.25, 1.25, beat * 0.5, beat, 0, 1, 0, 0, 0, GADGET.ball);
      light.halo(b.x, b.y, b.z, 1.1, color, 0.9 + beat * 0.6);
      light.pool(b.x, floor + 0.02, b.z, 1.4, color, 0.6);
      light.streak(b.x - b.vx * 0.06, b.y - b.vy * 0.06, b.z - b.vz * 0.06, b.x, b.y, b.z, 0.32, color, 1);
    }
  }
  /** The dotted arc of the throw that would be made now, and the ring where it comes down. */
  function preview() {
    const color = TOOL_COLOR.bouncer;
    const ox = blaster.pos.x;
    const oy = blaster.pos.y;
    const oz = blaster.pos.z;
    const crawl = (g.time * 1.6) % 1;
    for (let i = 0; i < 14; i++) {
      const t = ((i + crawl) / 14) * throwV.t;
      const x = ox + throwV.x * t;
      const y = oy + throwV.y * t - 0.5 * LOB.gravity * t * t;
      const z = oz + throwV.z * t;
      light.halo(x, y, z, 0.3, "#fff0f7", 2.2);
      light.halo(x, y, z, 0.7, color, 0.7);
    }
    const ex = ox + throwV.x * throwV.t;
    const ez = oz + throwV.z * throwV.t;
    const floor = g.world.ground(ex, ez) + 0.25;
    light.ring(ex, floor, ez, 1 + Math.sin(g.time * 9) * 0.08, 0.26, color, 2);
    light.ring(ex, floor + 0.01, ez, LOB.r, 0.05, color, 0.55);
    light.pool(ex, floor, ez, 2.2, color, 0.6);
  }

  /* ------------------------------------------------------------------ which is in hand */

  const mask = () => {
    let m = 0;
    for (let i = 0; i < TOOLS.length; i++) if (owns(TOOLS[i])) m |= 1 << i;
    return m;
  };
  function take(t: ToolId) {
    if (current !== t || away) swap = 1;
    current = t;
    away = false;
    holding = 0;
    firing = false;
    links.length = 0;
  }
  /** One step through what Kit owns; past the last one the tools are put away. */
  function cycle(way: number) {
    const n = TOOLS.length;
    let i = away ? (way > 0 ? -1 : n) : TOOLS.indexOf(current);
    for (let tries = 0; tries <= n; tries++) {
      i += way;
      if (i < 0 || i >= n) {
        away = true;
        holding = 0;
        swap = 1;
        return;
      }
      if (owns(TOOLS[i])) {
        take(TOOLS[i]);
        return;
      }
    }
  }
  const HOW = {
    keyboard: "hold the mouse button or K to fire",
    gamepad: "hold the right trigger to fire",
    touch: "hold the Fire button",
  } as const;

  const api: Belt = {
    get tool() {
      return away ? null : current;
    },
    owns,
    take,
    confirm,
    answer,
    choose() {
      if (blaster.armed && g.input.pressed("weapon")) {
        const slot = g.input.weaponSlot ?? 0;
        if (slot >= 1 && slot <= TOOLS.length) {
          const t = TOOLS[slot - 1];
          if (!owns(t)) {
            if (g.time - lockedAt > 2.5) {
              lockedAt = g.time;
              g.ui.toast(`${WORDS[t]}: waiting in a ${WORDS.crate} crate somewhere in ${WORDS.city}`, "lock", 3);
              g.audio.sfx("back");
            }
          } else if (t === current && !away) {
            // the same key again puts it away
            away = true;
            holding = 0;
            swap = 1;
          } else take(t);
        } else cycle(slot < 0 ? -1 : 1);
        if (swap === 1) g.audio.sfx("click");
      }
      // a tool Kit no longer has (a fresh save in the same visit) falls back to the blaster
      if (!owns(current)) current = "blaster";
      // the trigger brings them back out: nobody should have to remember having put them away
      if (blaster.free && away && g.input.pressed("fire")) {
        away = false;
        swap = 1;
      }
      blaster.hand = away ? "none" : current === "blaster" ? "blaster" : "other";
    },
    update(dt, boss) {
      const p = g.player;
      const ride = p.vehicle;
      const armed = blaster.armed;
      const ready = blaster.free && !away;
      const tool = current;
      const mark = blaster.mark;
      const dir = mark ? headingTo(blaster.pos.x, blaster.pos.z, mark.x, mark.z) : g.cam.yaw;
      const pressed = g.input.pressed("fire");
      const held = g.input.held("fire") || pressed;

      /* ---- the gauges fill by themselves */
      if (g.time - pushAt > 0.25) push = Math.min(1, push + PUSH.fill * dt);
      if (g.time - chainAt > CHAIN.wait) {
        chain = Math.min(1, chain + CHAIN.fill * dt);
        if (chainDry && chain > 0.3) chainDry = false;
      }
      balls = Math.min(LOB.balls, balls + LOB.fill * dt);

      /* ---- the tool in hand */
      firing = false;
      if (ready && tool === "push") {
        if (push >= PUSH.cost && (pressed || (held && g.time - pushAt > PUSH.every))) shove(dir);
      } else if (ready && tool === "cascade") {
        if (held && !chainDry) {
          firing = true;
          cascade(dt, dir, boss);
        }
      } else if (ready && tool === "bouncer") {
        if (held && balls >= 1) {
          holding += dt;
          const reach = LOB.near + (LOB.far - LOB.near) * clamp01(holding / LOB.grow);
          // at something in the air the arc goes through it: the ball bursts against the first thing it meets
          if (mark && Math.hypot(mark.x - p.pos.x, mark.z - p.pos.z) < LOB.far + 6) plan(mark.x, mark.z, mark.y);
          else plan(blaster.pos.x + Math.sin(dir) * reach, blaster.pos.z + Math.cos(dir) * reach);
          preview();
          if (!ride) p.aim(blaster.pos.x + throwV.x, blaster.pos.z + throwV.z);
        } else if (holding > 0) {
          // let go: off it goes, along the arc that was showing
          holding = 0;
          if (balls >= 1) lob();
        }
      }
      if (!ready || tool !== "bouncer") holding = 0;
      if (!firing) {
        links.length = 0;
        linkT = 0;
      }
      fly(dt);

      /* ---- the pod at Kit's shoulder */
      const shows = ready && tool !== "blaster";
      out = damp(out, shows ? 1 : 0, 12, dt);
      swap = Math.max(0, swap - dt * 5);
      kick = Math.max(0, kick - dt * 8);
      yaw = dampAngle(yaw, shows ? dir : p.heading, 14, dt);
      pitch = damp(pitch, tool === "bouncer" && holding > 0 ? 0.5 : 0, 10, dt);
      if (out > 0.02 && tool !== "blaster") {
        const back = kick * 0.16;
        const size = out * 1.2 * (1 + swap * 0.35);
        const x = blaster.pos.x - Math.sin(yaw) * back;
        const z = blaster.pos.z - Math.cos(yaw) * back;
        const gauge = tool === "push" ? push : tool === "cascade" ? chain : balls / LOB.balls;
        crowd.put(x, blaster.pos.y, z, yaw, -pitch - kick * 0.2, swap * 2, size, size, size, swap * 0.6, 0.2 + gauge * 0.5 + (firing ? 0.6 : 0), 0, 1, 0, 0, 0, POD[tool]);
        light.halo(x + Math.sin(yaw) * 0.35, blaster.pos.y, z + Math.cos(yaw) * 0.35, 0.34, TOOL_COLOR[tool], 0.3 + gauge * 0.5);
      }

      /* ---- the mark on the sight: four corners that jump outwards */
      if (hit.t > 0) {
        hit.t -= dt * 5.5;
        const d = Math.hypot(hit.x - g.camera.position.x, hit.z - g.camera.position.z);
        const size = Math.min(0.55 + d * 0.012, 0.1 + d * 0.07) * (1.1 + (1 - hit.t) * 0.7);
        light.sight(hit.x, hit.y, hit.z, size, Math.PI / 4, "#ffffff", 2.4 * clamp01(hit.t));
      }

      /* ---- the plate on the HUD */
      const shown = armed && (!ride || ride.spec.open === true);
      const used = tool === "blaster" ? blaster.heat : tool === "push" ? 1 - push : tool === "cascade" ? 1 - chain : 1 - balls / LOB.balls;
      g.ui.fast.weaponHeat = away ? 0 : clamp01(used);
      const ok = away || (tool === "blaster" ? !blaster.locked : tool === "push" ? push >= PUSH.cost : tool === "cascade" ? !chainDry : balls >= 1);
      const slot = away ? 0 : TOOLS.indexOf(tool) + 1;
      const owned = mask();
      const key = shown ? 1 + slot * 2 + (ok ? 16 : 0) + owned * 32 : 0;
      if (key !== shownKey) {
        shownKey = key;
        const list: number[] = [];
        for (let i = 0; i < TOOLS.length; i++) if (owned & (1 << i)) list.push(i + 1);
        g.ui.set({ weapon: shown ? { name: away ? "Tools away" : WORDS[tool], ready: ok, slot, owned: list, color: away ? undefined : TOOL_COLOR[tool] } : null });
      }

      /* ---- said once on a new save, the first time Kit stands free with it */
      if (!g.save.data.stats["hint:blaster"]) {
        hintT = blaster.free && !ride && g.ui.get().screen === "play" && !g.ui.get().subtitle ? hintT + dt : 0;
        if (hintT > 1.2) {
          g.save.stat("hint:blaster", 1);
          g.save.commit();
          g.ui.toast(`${WORDS.blaster} ready: ${HOW[g.input.device]}`, "blaster", 7);
        }
      }
    },
    clear() {
      spun.length = spinT.length = 0;
      for (const b of flight) b.live = false;
      links.length = 0;
      holding = 0;
      hit.t = 0;
    },
    dispose() {
      if (shownKey > 0) g.ui.set({ weapon: null });
    },
  };
  return api;
}
