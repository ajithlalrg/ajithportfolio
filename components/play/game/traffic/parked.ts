/**
 * Parked vehicles: the same ones in the same bays on every visit. The bays are worked out once (car parks, the
 * forecourts of the landmarks, the quays, the paddock, the market square, the top of the beach) and checked against
 * everything solid; the vehicles themselves only exist while the player is near.
 */
import { STEP_WHEEL } from "../config";
import type { Game, Lot, Rng, Vehicle, VehicleKind } from "../types";
import { seeded } from "../util";
import { paintFor, parkedKind } from "./mix";
import type { View } from "./view";

const IN = 230;
const OUT = 275;
const SHOW_FAR = 130;
const SHOW_HIDDEN = 45;

export interface Bay {
  id: number;
  x: number;
  z: number;
  heading: number;
  kind: VehicleKind;
  color: string;
  length: number;
  width: number;
  v: Vehicle | null;
  /** no vehicle comes back here before this time (it was taken, wrecked or cleared away) */
  cool: number;
  where: string;
}

const spot = { x: 0, z: 0 };
const N = Math.PI;
const E = Math.PI / 2;

export class Parked {
  readonly bays: Bay[] = [];
  alive = 0;
  private tick = 0;
  private readonly byVehicle = new Map<Vehicle, Bay>();

  constructor(
    private readonly g: Game,
    private readonly view: View,
  ) {}

  /* ------------------------------------------------------------- the bays */

  /** Is there room for a vehicle here: nothing solid, no road, no water, no ramp, no named place? */
  private fits(x: number, z: number, heading: number, length: number, width: number) {
    const g = this.g;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const hl = length / 2;
    const hw = width / 2;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const px = x + sin * hl * i + cos * (hw + 0.3) * j;
        const pz = z + cos * hl * i - sin * (hw + 0.3) * j;
        const tile = g.world.tile(px, pz);
        if (tile === "road" || tile === "bridge" || tile === "water" || tile === "rail") return false;
        if (g.world.ground(px, pz) > 0.04) return false;
      }
    }
    // the drawn shore is rounder than the tiles: stay well inside
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (g.world.isWater(x + Math.sin(a) * (hl + 2.5), z + Math.cos(a) * (hl + 2.5))) return false;
    }
    const span = Math.max(0, hl - hw);
    for (let i = -1; i <= 1; i++) {
      spot.x = x + sin * span * i;
      spot.z = z + cos * span * i;
      if (g.physics.resolve(spot, hw + 0.45, 0, STEP_WHEEL)) return false;
    }
    for (const p of g.world.pois) if (Math.hypot(p.x - x, p.z - z) < 9 + hl) return false;
    for (const r of g.world.ramps) if (Math.hypot(r.x + (Math.sin(r.heading) * r.length) / 2 - x, r.z + (Math.cos(r.heading) * r.length) / 2 - z) < 16 + hl) return false;
    // nor into a bay that is already there: both as rows of circles along their bodies
    for (const b of this.bays) {
      if (Math.abs(b.x - x) > 14 || Math.abs(b.z - z) > 14) continue;
      const bs = Math.sin(b.heading);
      const bc = Math.cos(b.heading);
      const bSpan = Math.max(0, b.length / 2 - b.width / 2);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          if (Math.hypot(x + sin * span * i - b.x - bs * bSpan * j, z + cos * span * i - b.z - bc * bSpan * j) < hw + b.width / 2 + 0.55) return false;
        }
      }
    }
    return true;
  }

  private add(x: number, z: number, heading: number, kind: VehicleKind, rng: Rng, where: string) {
    const spec = this.g.vehicles.specs[kind];
    if (!this.fits(x, z, heading, spec.length, spec.width)) return false;
    this.bays.push({ id: this.bays.length, x, z, heading, kind, color: paintFor(kind, rng), length: spec.length, width: spec.width, v: null, cool: 0, where });
    return true;
  }

  /** Rows of bays side by side, nose out, along the inside of an edge. */
  private row(lot: Lot, side: "n" | "s" | "e" | "w", inset: number, pitch: number, most: number, rng: Rng, where: string, chance = 0.7) {
    const alongX = side === "n" || side === "s";
    const lo = (alongX ? lot.x0 : lot.z0) + 5;
    const hi = (alongX ? lot.x1 : lot.z1) - 5;
    // nose towards the middle of the lot
    const heading = side === "n" ? 0 : side === "s" ? N : side === "w" ? E : -E;
    let made = 0;
    for (let t = lo + rng() * pitch; t <= hi && made < most; t += pitch) {
      if (rng() > chance) continue;
      const x = alongX ? t : side === "w" ? lot.x0 + inset : lot.x1 - inset;
      const z = alongX ? (side === "n" ? lot.z0 + inset : lot.z1 - inset) : t;
      if (this.add(x, z, heading, parkedKind(lot.district, rng), rng, where)) made++;
    }
    return made;
  }

  /** Along the kerb of a forecourt, the way the nearest lane runs. */
  private kerb(lot: Lot, side: "n" | "s" | "e" | "w", most: number, rng: Rng, where: string) {
    const alongX = side === "n" || side === "s";
    const lo = (alongX ? lot.x0 : lot.z0) + 4;
    const hi = (alongX ? lot.x1 : lot.z1) - 4;
    // traffic keeps left: the lane beside a kerb runs with the kerb on its left
    const heading = side === "n" ? -E : side === "s" ? E : side === "e" ? N : 0;
    let made = 0;
    for (let t = lo + rng() * 5; t <= hi && made < most; t += 6.4 + rng() * 3) {
      if (rng() > 0.6) continue;
      const x = alongX ? t : side === "w" ? lot.x0 + 1.6 : lot.x1 - 1.6;
      const z = alongX ? (side === "n" ? lot.z0 + 1.6 : lot.z1 - 1.6) : t;
      if (this.add(x, z, heading, parkedKind(lot.district, rng), rng, where)) made++;
    }
    return made;
  }

  /** Works out every bay. Everything solid must already stand. */
  build() {
    const g = this.g;
    this.bays.length = 0;
    for (const lot of g.world.lots) {
      const rng = seeded(40111 + lot.id * 2657);
      const w = lot.x1 - lot.x0;
      const d = lot.z1 - lot.z0;
      if (lot.kind === "parking") {
        for (const side of ["n", "s", "e", "w"] as const) this.row(lot, side, 4, 3.1, 12, rng, "car park", 0.75);
      } else if (lot.kind === "special") {
        let made = 0;
        for (const side of lot.faces) if (made < 3) made += this.kerb(lot, side, 2, rng, "forecourt");
        if (made < 2) for (const side of lot.faces) if (made < 3) made += this.row(lot, side, 4.2, 3.4, 2, rng, "forecourt", 0.5);
      } else if (lot.kind === "dock") {
        // here and there on the quay, in line with it
        const heading = w > d ? E : 0;
        const most = Math.max(2, Math.min(6, Math.round((w * d) / 1400)));
        let made = 0;
        for (let k = 0; k < 40 && made < most; k++) {
          const x = lot.x0 + 6 + rng() * (w - 12);
          const z = lot.z0 + 6 + rng() * (d - 12);
          if (this.add(x, z, rng() < 0.5 ? heading : heading + N, parkedKind("docks", rng), rng, "quay")) made++;
        }
      } else if (lot.kind === "plaza") {
        if (lot.district === "circuit") {
          // the paddock: the cars that came to race, lined up along both sides
          this.row(lot, "n", 5, 3.6, 7, rng, "paddock", 0.6);
          this.row(lot, "s", 5, 3.6, 7, rng, "paddock", 0.6);
        } else if (Math.min(w, d) >= 40 && lot.z0 < 450) {
          // a square: a few vans and runabouts along its edges
          for (const side of lot.faces) this.row(lot, side, 5.5, 4.2, 2, rng, "square", 0.35);
        }
      } else if (lot.kind === "beach") {
        // at the top of the sand, where the road ends
        for (const side of lot.faces) {
          const alongX = side === "n" || side === "s";
          for (let k = 0, made = 0; k < 6 && made < 2; k++) {
            const t = rng();
            const x = alongX ? lot.x0 + 5 + t * (w - 10) : side === "w" ? lot.x0 + 5 : lot.x1 - 5;
            const z = alongX ? (side === "n" ? lot.z0 + 5 : lot.z1 - 5) : lot.z0 + 5 + t * (d - 10);
            if (this.add(x, z, rng() * Math.PI * 2, rng() < 0.75 ? "buggy" : "bike", rng, "beach")) made++;
          }
        }
      }
    }
    for (const b of this.bays) this.giveUp(b);
  }

  /* ------------------------------------------------------------ the frame */

  update(dt: number, most: number) {
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.2;
    const g = this.g;
    const view = this.view;
    const time = g.time;
    let best: Bay | null = null;
    let bestD = IN;
    let worst: Bay | null = null;
    let worstD = 0;
    for (const b of this.bays) {
      const d = Math.hypot(b.x - view.x, b.z - view.z);
      const v = b.v;
      if (v) {
        if (d > OUT && view.far(v.x, v.z) > OUT) {
          this.drop(b);
          v.remove();
        } else if (d > worstD) {
          worstD = d;
          worst = b;
        }
      } else if (d < bestD && time >= b.cool) {
        // not while the player could watch it appear
        const far = view.far(b.x, b.z);
        if (far < SHOW_HIDDEN || Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z) < SHOW_HIDDEN) continue;
        if (far < SHOW_FAR && !view.jumped && view.sees(b.x, b.z)) continue;
        bestD = d;
        best = b;
      }
    }
    if (!best) return;
    if (this.alive >= most) {
      // full: the farthest one makes way for a nearer one, if it can go unseen
      if (!worst || !worst.v || worstD < bestD + 40 || view.sees(worst.v.x, worst.v.z)) return;
      const v = worst.v;
      this.drop(worst);
      v.remove();
    }
    // nothing may stand in the bay already: another vehicle, a robot, street furniture
    const spec = g.vehicles.specs[best.kind];
    const reach = spec.length / 2 + 1;
    for (const o of g.vehicles.all) {
      if (Math.hypot(o.x - best.x, o.z - best.z) < reach + o.spec.length / 2) {
        best.cool = time + 20;
        return;
      }
    }
    for (const p of g.peds.all) {
      if (Math.hypot(p.x - best.x, p.z - best.z) < reach) {
        best.cool = time + 5;
        return;
      }
    }
    if (g.props.near(best.x, best.z, reach).length) {
      // furniture stands here for good: the bay is given up
      best.cool = Infinity;
      return;
    }
    const v = g.vehicles.spawn(best.kind, best.x, best.z, best.heading, { color: best.color, tags: ["parked"], driver: "none" });
    best.v = v;
    this.byVehicle.set(v, best);
    this.alive++;
  }

  private drop(b: Bay) {
    if (!b.v) return;
    this.byVehicle.delete(b.v);
    b.v = null;
    this.alive--;
  }

  /** A vehicle has left the game. */
  forget(v: Vehicle) {
    const b = this.byVehicle.get(v);
    if (!b) return;
    this.drop(b);
    b.cool = this.g.time + 120;
  }

  /** Someone drives this one now: it is theirs, and its bay stays empty. Returns true when it was a parked one. */
  letGo(v: Vehicle) {
    const b = this.byVehicle.get(v);
    if (!b) return false;
    this.drop(b);
    b.cool = Infinity;
    return true;
  }

  private readonly kept: { x: number; z: number; r: number }[] = [];
  /** Keeps a place free for good: the bays that reach into it are given up. r is counted to the car's body. */
  reserve(x: number, z: number, r: number) {
    this.kept.push({ x, z, r });
    for (const b of this.bays) this.giveUp(b);
  }
  private giveUp(b: Bay) {
    const s = Math.sin(b.heading);
    const c = Math.cos(b.heading);
    for (const k of this.kept) {
      const along = Math.max(0, Math.abs((k.x - b.x) * s + (k.z - b.z) * c) - b.length / 2);
      const across = Math.max(0, Math.abs((k.x - b.x) * c - (k.z - b.z) * s) - b.width / 2);
      if (Math.hypot(along, across) > k.r) continue;
      b.cool = Infinity;
      const v = b.v;
      if (v) {
        this.drop(b);
        v.remove();
      }
      return;
    }
  }

  clear(x: number, z: number, r: number) {
    const time = this.g.time;
    for (const b of this.bays) {
      const v = b.v;
      if ((b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < r * r) b.cool = Math.max(b.cool, time + 60);
      if (v && (v.x - x) * (v.x - x) + (v.z - z) * (v.z - z) < r * r) {
        this.drop(b);
        v.remove();
      }
    }
  }

  dispose() {
    for (const b of this.bays) {
      const v = b.v;
      if (!v) continue;
      this.drop(b);
      v.remove();
    }
    this.bays.length = 0;
  }
}
