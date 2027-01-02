/** Cells of light on the ground that do Kit good: charge, shield, overclock and Story Points. */
import * as THREE from "three";
import { money, WORDS } from "../config";
import type { Game, Vehicle } from "../types";
import { clamp01, damp } from "../util";
import type { Light } from "./light";
import { Crowd } from "./material";
import { PICKUP_COLOR, PICKUPS, pickupShape, type PickupKind } from "./shapes";

const PULL = 3;
const TOUCH = 0.95;
const STAYS = 120;
const USUAL: Record<PickupKind, number> = { health: 30, armor: 30, boost: 50, cash: 40 };

interface Cell {
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  /** it hops out of what dropped it */
  vx: number;
  vy: number;
  vz: number;
  amount: number;
  age: number;
  /** seconds until it fades; Infinity for one that was laid on purpose */
  life: number;
  speed: number;
  /** full already: it waits until there is use for it */
  gone: boolean;
}
export interface Pickups {
  add(kind: PickupKind, x: number, z: number, amount?: number, dropped?: { y: number }): { remove(): void };
  /** Those laid by a ticket that has ended fade soon. */
  release(): void;
  update(dt: number): void;
  readonly count: number;
  dispose(): void;
}

export function createPickups(g: Game, light: Light, material: THREE.Material): Pickups {
  const cells: Cell[] = [];
  const crowd = new Crowd(g.scene, pickupShape(), material, 48, "pickups");
  /** overclock picked up on foot, kept for the next vehicle */
  let banked = 0;
  const fill = (v: Vehicle, share: number) => (v.boostTank = clamp01(v.boostTank + share));
  const off = g.events.on("vehicle:enter", (e) => {
    if (banked <= 0) return;
    fill(e.vehicle, banked);
    banked = 0;
    g.ui.toast(`${WORDS.boost} topped up`, "boost", 1.8);
  });

  const take = (c: Cell) => {
    const p = g.player;
    const plus = `+${Math.round(c.amount)}`;
    if (c.kind === "health") {
      p.heal(c.amount);
      g.ui.toast(`${plus} ${WORDS.health}`, "health", 1.6);
    } else if (c.kind === "armor") {
      p.armor = Math.min(100, p.armor + c.amount);
      g.ui.toast(`${plus} shield`, "shield", 1.6);
    } else if (c.kind === "boost") {
      const share = c.amount > 1 ? c.amount / 100 : c.amount;
      if (p.vehicle) fill(p.vehicle, share);
      else banked = Math.min(1, banked + share);
      g.ui.toast(p.vehicle ? `+${Math.round(share * 100)}% ${WORDS.boost}` : `${WORDS.boost} saved for your next ride`, "boost", 1.8);
    } else {
      g.wallet.add(c.amount, "pickup");
      g.ui.toast(`+${money(c.amount)}`, "coin", 1.4);
    }
    g.audio.sfx("pickup", { x: c.x, z: c.z, rate: c.kind === "cash" ? 1.15 : 1 });
    const color = PICKUP_COLOR[c.kind];
    light.bits(c.x, c.y, c.z, color, 14, 4, 0.1);
    light.wave(c.x, p.pos.y + 0.25, c.z, 0.3, 2.6, 0.4, color, 1.5);
    light.flare(c.x, c.y, c.z, 2, 0.22, color, 1.6);
    g.fx.burst(c.x, c.y, c.z, color, 8);
    g.post.flash(color, 0.1, 0.18);
  };
  /** A full tank leaves the cell where it is for when it is needed. */
  const useful = (c: Cell) => {
    const p = g.player;
    if (p.health <= 0) return false;
    if (c.kind === "health") return p.health < 100;
    if (c.kind === "armor") return p.armor < 100;
    if (c.kind === "boost") return p.vehicle ? p.vehicle.boostTank < 0.98 : banked < 1;
    return true;
  };

  return {
    get count() {
      return cells.length;
    },
    add(kind, x, z, amount, dropped) {
      const a = g.rng() * Math.PI * 2;
      const c: Cell = {
        kind,
        x,
        y: dropped ? dropped.y : g.world.ground(x, z) + 0.9,
        z,
        vx: dropped ? Math.sin(a) * 2.2 : 0,
        vy: dropped ? 4 : 0,
        vz: dropped ? Math.cos(a) * 2.2 : 0,
        amount: amount ?? USUAL[kind],
        age: 0,
        life: dropped ? STAYS : Infinity,
        speed: 0,
        gone: false,
      };
      // a full shelf: the oldest that was only dropped makes way
      if (cells.length >= 44) {
        const old = cells.findIndex((o) => o.life < Infinity);
        cells.splice(Math.max(0, old), 1)[0].gone = true;
      }
      cells.push(c);
      return {
        remove() {
          c.gone = true;
          const i = cells.indexOf(c);
          if (i >= 0) cells.splice(i, 1);
        },
      };
    },
    release() {
      for (const c of cells) if (c.life === Infinity) c.life = c.age + 15;
    },
    update(dt) {
      const p = g.player.pos;
      const v = g.player.vehicle;
      const wide = v ? v.spec.length * 0.35 : 0;
      crowd.begin();
      for (let i = cells.length - 1; i >= 0; i--) {
        const c = cells[i];
        c.age += dt;
        const left = c.life - c.age;
        if (left <= 0) {
          cells.splice(i, 1);
          continue;
        }
        const floor = g.world.ground(c.x, c.z);
        const rest = floor + 0.9;
        if (c.vx !== 0 || c.vz !== 0 || c.y > rest + 0.01) {
          c.vy -= 16 * dt;
          c.y += c.vy * dt;
          const nx = c.x + c.vx * dt;
          const nz = c.z + c.vz * dt;
          // it never rolls into the water or through a wall
          if (!g.world.isWater(nx, nz) && g.physics.clear(c.x, c.z, nx, nz, 0.5)) {
            c.x = nx;
            c.z = nz;
          }
          if (c.y <= rest) {
            c.y = rest;
            c.vx = c.vz = c.vy = 0;
          }
        } else c.y = damp(c.y, rest, 8, dt);
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const d = Math.hypot(dx, dz);
        const level = Math.abs(p.y + 0.9 - c.y) < 2.6;
        if (d < PULL + wide && level && c.age > 0.35 && useful(c)) {
          if (d < TOUCH + wide) {
            cells.splice(i, 1);
            take(c);
            continue;
          }
          c.speed = Math.min(22, c.speed + 45 * dt);
          const step = Math.min(d, c.speed * dt) / d;
          c.x += dx * step;
          c.z += dz * step;
        } else c.speed = 0;
        // in its last seconds it blinks
        if (left < 6 && Math.sin(c.age * (left < 2 ? 26 : 14)) < -0.2) continue;
        const color = PICKUP_COLOR[c.kind];
        const size = (0.55 + 0.45 * Math.min(1, c.age * 4)) * 1.15;
        const y = c.y + Math.sin(c.age * 2.6 + i) * 0.1;
        crowd.put(c.x, y, c.z, c.age * 2.4, 0, 0, size, size, size, 0, 0.15, 0, 1, 0, 0, 0, PICKUPS.indexOf(c.kind));
        light.halo(c.x, y, c.z, 1.25, color, 0.55);
        light.pool(c.x, floor + 0.21, c.z, 1.5, color, 0.7);
        light.ring(c.x, floor + 0.23, c.z, 0.85 + Math.sin(c.age * 3) * 0.06, 0.16, color, 0.9);
      }
      crowd.end();
    },
    dispose() {
      off();
      crowd.dispose();
    },
  };
}
