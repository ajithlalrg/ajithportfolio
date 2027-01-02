/** Everything that flies or shines from one side at the other: the blaster's bolts, the Stingers' bolts, and lances of light. */
import { PALETTE } from "../config";
import type { Game, Ped, Vehicle } from "../types";
import type { Light } from "./light";
import type { Quarry } from "./quarry";

/** Something a bolt can home in on and hit: a bug, or the open eye of the Monolith. */
export interface Mark {
  x: number;
  y: number;
  z: number;
  readonly dead: boolean;
}
interface Bolt {
  live: boolean;
  friend: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  left: number;
  /** metres flown: the tail is never longer, or it would stick out behind whoever fired */
  flown: number;
  damage: number;
  color: string;
  mark: Mark | null;
  /** who fired it, so that it can be sent back */
  from: Mark | null;
  /** aimed at nobody: it may then knock over whatever stands in the way */
  loose: boolean;
}
export interface Shots {
  /** A bolt of the blaster, from a point towards another. */
  fire(x: number, y: number, z: number, tx: number, ty: number, tz: number, mark: Mark | null): void;
  /** A slow bolt of a Stinger. */
  spit(x: number, y: number, z: number, tx: number, ty: number, tz: number, from: Mark): void;
  /** A punch sends bolts in front of it back where they came from. Returns how many. */
  bat(x: number, y: number, z: number, heading: number): number;
  /**
   * How far a straight line of light gets before a wall or the ground stops it. Writes where it ends into end.
   * (dx, dy, dz) is a unit vector.
   */
  reach(x: number, y: number, z: number, dx: number, dy: number, dz: number, range: number): number;
  readonly end: { x: number; y: number; z: number };
  /** Told when a bolt that was aimed at nobody lands on a car, a robot or something loose in the street. */
  struck: ((what: "vehicle" | "ped" | "prop", x: number, y: number, z: number, v: Vehicle | null, ped: Ped | null) => void) | null;
  /** Is the quarry within r of the line from (x, y, z) to end? */
  crosses(x: number, y: number, z: number, r: number): boolean;
  /** hit: a bolt of the blaster passes from a to b: returns true when something took it. */
  update(dt: number, hit: (ax: number, ay: number, az: number, bolt: { x: number; y: number; z: number; vx: number; vz: number; damage: number }) => boolean): void;
  clear(): void;
}

/** m/s: fast, but the eye can follow it */
const QUICK = 78;
const SLOW = 15;
export const BOLT_DAMAGE = 10;
export const SPIT_DAMAGE = 10;

export function createShots(g: Game, light: Light, quarry: Quarry): Shots {
  const bolts: Bolt[] = [];
  for (let i = 0; i < 64; i++) bolts.push({ live: false, friend: true, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, left: 0, flown: 0, damage: 0, color: "", mark: null, from: null, loose: false });
  const end = { x: 0, y: 0, z: 0 };
  let struck: Shots["struck"] = null;
  const loose = (friend: boolean, x: number, y: number, z: number, tx: number, ty: number, tz: number, speed: number) => {
    const b = bolts.find((o) => !o.live) ?? bolts[0];
    const d = Math.hypot(tx - x, ty - y, tz - z) || 1;
    b.live = true;
    b.friend = friend;
    b.x = x;
    b.y = y;
    b.z = z;
    b.speed = speed;
    b.vx = ((tx - x) / d) * speed;
    b.vy = ((ty - y) / d) * speed;
    b.vz = ((tz - z) / d) * speed;
    b.loose = false;
    b.flown = 0;
    return b;
  };
  const splat = (b: Bolt, strong: boolean) => {
    b.live = false;
    light.flare(b.x, b.y, b.z, strong ? 1.5 : 0.8, 0.16, b.color, strong ? 1.6 : 1.1);
    light.bits(b.x, b.y, b.z, b.color, strong ? 8 : 4, 4, 0.09);
  };
  /** Cars and robots in the way of a shot that was aimed at nobody. */
  const stray = (b: Bolt, ax: number, az: number) => {
    const mine = g.player.vehicle;
    const sx = b.x - ax;
    const sz = b.z - az;
    const len2 = sx * sx + sz * sz || 1;
    // the whole step counts, not only where the bolt is now: it flies more than a robot's width in a frame
    const near = (x: number, z: number, r: number) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / len2));
      const dx = ax + sx * t - x;
      const dz = az + sz * t - z;
      if (dx * dx + dz * dz > r * r) return false;
      b.x = ax + sx * t;
      b.z = az + sz * t;
      return true;
    };
    for (const v of g.vehicles.all) {
      if (v === mine || v.dead || b.y > v.y + 1.7 || !near(v.x, v.z, v.spec.length * 0.42)) continue;
      v.damage(4, "blaster");
      struck?.("vehicle", b.x, b.y, b.z, v, null);
      return true;
    }
    for (const p of g.peds.all) {
      if (p.state === "down" || p.state === "ride" || b.y > (p.y ?? 0) + 2 || b.y < (p.y ?? 0) - 0.2 || !near(p.x, p.z, 0.7)) continue;
      p.knock(b.x - b.vx * 0.05, b.z - b.vz * 0.05, 4);
      struck?.("ped", b.x, b.y, b.z, null, p);
      return true;
    }
    // whatever is loose in the street goes flying: a bolt weighs nothing, but it arrives fast
    if (b.y < 2.4 && (g.props.sweep(b.x, b.z, 0.45, b.vx * 0.16, b.vz * 0.16, 0.7) > 0 || g.props.sweep(ax + sx * 0.5, az + sz * 0.5, 0.45, b.vx * 0.16, b.vz * 0.16, 0.7) > 0)) {
      struck?.("prop", b.x, b.y, b.z, null, null);
      return true;
    }
    return false;
  };

  return {
    end,
    get struck() {
      return struck;
    },
    set struck(fn) {
      struck = fn;
    },
    fire(x, y, z, tx, ty, tz, mark) {
      const b = loose(true, x, y, z, tx, ty, tz, QUICK);
      b.left = 0.75;
      b.damage = BOLT_DAMAGE;
      b.color = PALETTE.cyan;
      b.mark = mark;
      b.from = null;
      b.loose = mark === null;
    },
    spit(x, y, z, tx, ty, tz, from) {
      const b = loose(false, x, y, z, tx, ty, tz, SLOW);
      b.left = 3;
      b.damage = SPIT_DAMAGE;
      b.color = "#ffb01a";
      b.mark = null;
      b.from = from;
    },
    bat(x, y, z, heading) {
      let n = 0;
      for (const b of bolts) {
        if (!b.live || b.friend) continue;
        const dx = b.x - x;
        const dz = b.z - z;
        if (dx * dx + dz * dz > 3 * 3 || Math.abs(b.y - y) > 2 || dx * Math.sin(heading) + dz * Math.cos(heading) < -0.3) continue;
        n++;
        b.friend = true;
        b.damage = 30;
        b.left = 1.5;
        b.speed = 34;
        b.mark = b.from && !b.from.dead ? b.from : null;
        const m = b.mark;
        const tx = m ? m.x - b.x : Math.sin(heading);
        const ty = m ? m.y - b.y : 0;
        const tz = m ? m.z - b.z : Math.cos(heading);
        const d = Math.hypot(tx, ty, tz) || 1;
        b.vx = (tx / d) * b.speed;
        b.vy = (ty / d) * b.speed;
        b.vz = (tz / d) * b.speed;
        b.color = PALETTE.cyan;
        light.flare(b.x, b.y, b.z, 2.4, 0.25, "#ffffff", 1.6);
      }
      return n;
    },
    reach(x, y, z, dx, dy, dz, range) {
      let len = range;
      const ground = g.world.ground(x, z) + 0.06;
      if (dy < -0.001) len = Math.min(len, (y - ground) / -dy);
      const flat = Math.hypot(dx, dz);
      if (flat > 0.01) {
        const wall = g.physics.ray(x, z, x + dx * len, z + dz * len, Math.min(y, y + dy * len) + 0.25);
        if (wall) len *= wall.t;
      }
      end.x = x + dx * len;
      end.y = y + dy * len;
      end.z = z + dz * len;
      return len;
    },
    crosses(x, y, z, r) {
      const dx = end.x - x;
      const dy = end.y - y;
      const dz = end.z - z;
      const flat = dx * dx + dz * dz;
      if (flat < 0.01) return false;
      const t = Math.max(0, Math.min(1, ((quarry.x - x) * dx + (quarry.z - z) * dz) / flat));
      return quarry.touches(x + dx * t, y + dy * t, z + dz * t, r);
    },
    update(dt, hit) {
      for (const b of bolts) {
        if (!b.live) continue;
        b.left -= dt;
        if (b.left <= 0) {
          b.live = false;
          continue;
        }
        if (b.friend && b.mark && !b.mark.dead) {
          // it bends after its target, as far as a fast thing can
          const dx = b.mark.x - b.x;
          const dy = b.mark.y - b.y;
          const dz = b.mark.z - b.z;
          const d = Math.hypot(dx, dy, dz) || 1;
          const k = 1 - Math.exp(-9 * dt);
          b.vx += ((dx / d) * b.speed - b.vx) * k;
          b.vy += ((dy / d) * b.speed - b.vy) * k;
          b.vz += ((dz / d) * b.speed - b.vz) * k;
        }
        const ax = b.x;
        const ay = b.y;
        const az = b.z;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.friend ? hit(ax, ay, az, b) : quarry.fair && quarry.touches(b.x, b.y, b.z, 0.22)) {
          if (!b.friend) quarry.strike(b.damage, "bug", ax - b.vx, az - b.vz);
          splat(b, true);
          continue;
        }
        if (b.friend && b.loose && stray(b, ax, az)) {
          splat(b, true);
          continue;
        }
        if (b.y < g.world.ground(b.x, b.z) + 0.06) {
          b.y = g.world.ground(b.x, b.z) + 0.06;
          if (!b.friend) light.wave(b.x, b.y + 0.15, b.z, 0.2, 1.4, 0.3, b.color, 0.8);
          splat(b, false);
          continue;
        }
        const wall = g.physics.ray(ax, az, b.x, b.z, Math.min(ay, b.y));
        if (wall) {
          b.x = ax + (b.x - ax) * wall.t;
          b.z = az + (b.z - az) * wall.t;
          splat(b, false);
          continue;
        }
        b.flown += b.speed * dt;
        const inv = 1 / (Math.hypot(b.vx, b.vy, b.vz) || 1);
        const ux = b.vx * inv;
        const uy = b.vy * inv;
        const uz = b.vz * inv;
        if (b.friend) {
          const core = Math.min(1.5, b.flown);
          const tail = Math.min(2.6, b.flown);
          light.bar(b.x - ux * core, b.y - uy * core, b.z - uz * core, b.x, b.y, b.z, 0.085, "#bdf8ff", 3.2);
          light.streak(b.x - ux * tail, b.y - uy * tail, b.z - uz * tail, b.x + ux * 0.25, b.y + uy * 0.25, b.z + uz * 0.25, 0.34, b.color, 1.5);
        } else {
          const spin = Math.sin(g.time * 40) * 0.05;
          light.bar(b.x - ux * 0.22, b.y - uy * 0.22, b.z - uz * 0.22, b.x + ux * 0.22, b.y + uy * 0.22, b.z + uz * 0.22, 0.3 + spin, "#fff0b8", 2.6);
          light.halo(b.x, b.y, b.z, 1.05, b.color, 1.3);
          const tail = Math.min(2.4, b.flown);
          light.streak(b.x - ux * tail, b.y - uy * tail, b.z - uz * tail, b.x, b.y, b.z, 0.3, b.color, 0.9);
          light.pool(b.x, g.world.ground(b.x, b.z) + 0.22, b.z, 1.5, b.color, 0.5);
        }
      }
    },
    clear() {
      for (const b of bolts) b.live = false;
    },
  };
}
