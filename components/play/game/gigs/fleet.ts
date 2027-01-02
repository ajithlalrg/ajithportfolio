/**
 * The player's own fleet: what is for sale and what is owned, the row on the forecourt, the vehicle that is brought
 * when it is called, and clearing away what was left behind, always out of sight.
 */
import * as THREE from "three";
import { money, PALETTE } from "../config";
import type { Blip, Game, GarageItem, Pose, Vehicle, VehicleKind } from "../types";
import { clamp01, dist } from "../util";
import { ART, type Marks } from "./marks";
import { forecourt, freeKerb, inYard, type Yard } from "./places";

const KINDS: VehicleKind[] = ["bike", "compact", "sedan", "taxi", "van", "buggy", "truck", "muscle", "sports", "super"];
const STARTERS: VehicleKind[] = ["bike", "compact"];
/** Paints a vehicle may leave a Hotfix Booth in. The save keeps the number of the last one for each kind that is owned. */
export const PAINTS = [PALETTE.tomato, PALETTE.cobalt, PALETTE.sun, PALETTE.green, PALETTE.pink, PALETTE.cyan, PALETTE.violet, PALETTE.paper, "#ff5a1f", "#a8ff2e", "#a13bff", "#ffd21a", "#12f0c8"];
const IN = 170;
const OUT = 230;

export interface Fleet {
  readonly items: GarageItem[];
  owns(kind: VehicleKind): boolean;
  /** Adds one without a price. */
  gain(kind: VehicleKind, color: string): void;
  buy(kind: VehicleKind): boolean;
  call(kind: VehicleKind): Vehicle | null;
  colorOf(kind: VehicleKind): string;
  setColor(kind: VehicleKind, color: string): void;
  /** One of ours from now on: cleared away once the player has left it far behind. */
  keep(v: Vehicle): void;
  /** The player's vehicle was swapped for another just like it. */
  swap(old: Vehicle, next: Vehicle): void;
  /** Nobody can see this place. */
  unseen(x: number, z: number): boolean;
  update(dt: number): void;
  draw(marks: Marks): void;
  dispose(): void;
}

export function createFleet(g: Game, yard: Yard): Fleet {
  const specs = g.vehicles.specs;
  const slots = forecourt(yard).map((at: Pose) => ({ at, v: null as Vehicle | null }));
  const pad = inYard(yard, 0, 9);
  const cyan = new THREE.Color(PALETTE.cyan);
  const amber = new THREE.Color(PALETTE.sun);
  const loose: { v: Vehicle; far: number }[] = [];
  let called: Vehicle | null = null;
  let calledBlip: Blip | null = null;
  let arriving: Vehicle | null = null;
  let items: GarageItem[] = [];
  let shown = "";
  let tick = 0;
  let stocked = false;

  const names = () => {
    const owned = g.save.data.owned;
    for (const k of STARTERS) if (!owned.includes(k)) owned.push(k);
    return owned;
  };
  const sync = () => {
    const owned = names();
    shown = owned.join();
    items = KINDS.map((kind) => {
      const s = specs[kind];
      return {
        kind,
        name: s.name,
        price: s.price,
        owned: owned.includes(kind),
        speed: clamp01(s.topSpeed / specs.super.topSpeed),
        grip: clamp01((s.grip - 4) / (specs.super.grip - 4)),
        strength: clamp01(Math.sqrt(s.health / specs.truck.health)),
      };
    });
    g.ui.set({ garage: items });
  };
  sync();

  const colorOf = (kind: VehicleKind) => {
    const kept = g.save.data.stats[`paint.${kind}`];
    return PAINTS[(kept ? kept - 1 : Math.max(0, KINDS.indexOf(kind))) % PAINTS.length];
  };
  const setColor = (kind: VehicleKind, color: string) => {
    const i = PAINTS.indexOf(color);
    if (i < 0) return;
    g.save.data.stats[`paint.${kind}`] = i + 1;
    g.save.commit();
  };

  const ball = new THREE.Sphere(new THREE.Vector3(), 4);
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const unseen = (x: number, z: number) => {
    const d = dist(x, z, g.player.pos.x, g.player.pos.z);
    if (d < 40) return false;
    if (d > g.quality.drawDistance) return true;
    ball.center.set(x, 1, z);
    frustum.setFromProjectionMatrix(view.multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse));
    return !frustum.intersectsSphere(ball);
  };

  const keep = (v: Vehicle, far = 200) => {
    const had = loose.find((l) => l.v === v);
    if (had) had.far = far;
    else loose.push({ v, far });
  };
  const forget = (v: Vehicle) => {
    for (const s of slots) if (s.v === v) s.v = null;
    for (let i = loose.length - 1; i >= 0; i--) if (loose[i].v === v) loose.splice(i, 1);
    if (arriving === v) arriving = null;
    if (called === v) {
      called = null;
      calledBlip?.remove();
      calledBlip = null;
    }
  };

  /** The dearest four of what is owned stand in the row. swap: nobody is looking, so what stands there may change. */
  const stock = (swap: boolean) => {
    const show = KINDS.filter((k) => names().includes(k))
      .sort((a, b) => specs[b].price - specs[a].price)
      .slice(0, slots.length);
    // the two in the middle are the best ones
    const order = [1, 2, 0, 3];
    if (swap) slots.forEach((s, i) => s.v && s.v.kind !== show[order.indexOf(i)] && s.v.remove());
    show.forEach((kind, i) => {
      const s = slots[order[i]];
      if (s.v || g.vehicles.nearest(s.at.x, s.at.z, 3.6)) return;
      // the one that is out on the street is not in the row as well
      if (g.player.vehicle?.kind === kind || slots.some((o) => o.v?.kind === kind) || loose.some((l) => l.v.kind === kind && l.v.tags.has("owned"))) return;
      s.v = g.vehicles.spawn(kind, s.at.x, s.at.z, s.at.heading, { color: colorOf(kind), tags: ["owned"], driver: "none" });
    });
    stocked = true;
  };

  const offs = [
    g.events.on("vehicle:removed", ({ vehicle }) => forget(vehicle)),
    g.events.on("vehicle:enter", ({ vehicle }) => {
      if (vehicle === called) {
        calledBlip?.remove();
        calledBlip = null;
      }
      for (const s of slots) {
        if (s.v !== vehicle) continue;
        s.v = null;
        keep(vehicle);
      }
    }),
  ];

  return {
    get items() {
      return items;
    },
    owns: (kind) => names().includes(kind),
    gain(kind, color) {
      setColor(kind, color);
      if (!names().includes(kind)) g.save.data.owned.push(kind);
      g.save.commit();
      sync();
    },
    buy(kind) {
      const spec = specs[kind];
      if (!KINDS.includes(kind) || names().includes(kind)) return false;
      if (!g.wallet.spend(spec.price, "garage")) {
        g.ui.toast(`${spec.name} costs ${money(spec.price)}: ${money(spec.price - g.wallet.cash)} to go`, "car");
        return false;
      }
      g.save.data.owned.push(kind);
      g.save.commit();
      sync();
      // it takes its place in the row at once
      if (stocked) stock(true);
      g.ui.banner("unlock", `${spec.name} is yours`, "Call it from the phone, wherever you are", 3.4);
      return true;
    },
    call(kind) {
      if (!names().includes(kind)) return null;
      const spec = specs[kind];
      const p = g.player.pos;
      const at = freeKerb(g, p.x, p.z, spec.length, spec.width);
      if (!at) {
        g.ui.toast("No free kerb near here. Try the next street.", "car");
        return null;
      }
      if (called && called !== g.player.vehicle) {
        const old = called;
        calledBlip?.remove();
        calledBlip = null;
        called = null;
        if (old.dead || unseen(old.x, old.z)) old.remove();
        else keep(old, 0);
      }
      const v = g.vehicles.spawn(kind, at.x, at.z, at.heading, { color: colorOf(kind), tags: ["owned"], driver: "none" });
      called = arriving = v;
      keep(v, 420);
      calledBlip = g.blips.add({ x: v.x, z: v.z, icon: "vehicle", label: `Your ${spec.name}`, pin: true });
      g.ui.toast(`${spec.name} is at the kerb, ${Math.round(dist(p.x, p.z, v.x, v.z))} m away`, "car");
      return v;
    },
    colorOf,
    setColor,
    keep: (v) => keep(v),
    swap(old, next) {
      const had = loose.find((l) => l.v === old);
      keep(next, had?.far);
      if (called === old) called = next;
    },
    unseen,
    update(dt) {
      if (arriving) {
        // the phone holds the game while a vehicle is called: it makes its entrance once the street moves again
        const v = arriving;
        arriving = null;
        g.fx.burst(v.x, 0.5, v.z, PALETTE.cyan, 22);
        v.horn();
      }
      tick -= dt;
      if (tick > 0) return;
      tick = 0.4;
      if (names().join() !== shown) sync();
      const p = g.player.pos;
      for (let i = loose.length - 1; i >= 0; i--) {
        const { v, far } = loose[i];
        if (v === g.player.vehicle || v.driver !== "none") continue;
        // a mission or a job has made it its own
        if (v.tags.has("mission") || dist(v.x, v.z, p.x, p.z) < Math.max(far, 45) || !unseen(v.x, v.z)) continue;
        v.remove();
      }
      if (calledBlip && called) {
        calledBlip.x = called.x;
        calledBlip.z = called.z;
      }
      const d = dist(yard.x, yard.z, p.x, p.z);
      if (d > OUT) {
        if (stocked) for (const s of slots) s.v?.remove();
        stocked = false;
      } else if (d < IN && !stocked) stock(false);
    },
    draw(marks) {
      const p = g.player.pos;
      const d = dist(pad.x, pad.z, p.x, p.z);
      if (d > 190) return;
      const beat = 0.82 + 0.18 * Math.sin(g.time * 2.4);
      const foot = g.player.mode === "foot";
      marks.ring(pad.x, pad.z, 2.3, amber, 1.5 * beat);
      marks.beam(pad.x, pad.z, 1.1, 9, amber, foot ? 0.5 : 0.25);
      if (d > 4) marks.sign(pad.x, 2.9 + Math.sin(g.time * 1.8) * 0.1, pad.z, 1.5, ART.garage, amber, 1);
      for (const s of slots) marks.decal(s.at.x, s.at.z, 3.3, 6.9, s.at.heading, ART.slot, cyan, 0.7);
    },
    dispose() {
      for (const off of offs) off();
      for (const s of slots) s.v?.remove();
      for (const l of [...loose]) if (l.v !== g.player?.vehicle) l.v.remove();
      loose.length = 0;
      calledBlip?.remove();
      g.ui.set({ garage: [] });
    },
  };
}
