/** The Patch Bays, which mend a vehicle that drives in, and the Hotfix Booths, which repaint it and make Traffic Control lose interest. */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { Blip, Game, Vehicle } from "../types";
import { dist } from "../util";
import { PAINTS, type Fleet } from "./fleet";
import { ART, type Marks } from "./marks";
import { inYard, yardOf, type Yard } from "./places";

const REPAIR = 40;
const CLEAR = 150;
const PAINT = 50;
/** The tunnel of a booth, in its own space: half its width, and from the back to the mouth. */
const TUNNEL = { half: 3.5, back: -12, mouth: 9 };

export interface Services {
  respray(): boolean;
  update(dt: number): void;
  draw(marks: Marks): void;
  dispose(): void;
}

export function createServices(g: Game, fleet: Fleet): Services {
  const bays = ["service", "service-north", "service-east"].map((id) => {
    const yard = yardOf(g, id);
    return { yard, pad: inYard(yard, 0, 4), sign: inYard(yard, 0, 13.4) };
  });
  const booths = ["paint", "paint-docks"].map((id) => {
    const yard = yardOf(g, id);
    return { yard, pad: inYard(yard, 0, 12.6), sign: inYard(yard, 0, 11.2), heart: inYard(yard, 0, -1) };
  });
  const blips: Blip[] = [
    ...bays.map((b) => g.blips.add({ x: b.pad.x, z: b.pad.z, icon: "service" as const, label: g.world.poi(b.yard.id).label })),
    ...booths.map((b) => g.blips.add({ x: b.heart.x, z: b.heart.z, icon: "paint" as const, label: g.world.poi(b.yard.id).label })),
  ];
  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.green);
  const pink = new THREE.Color(PALETTE.pink);

  /** The bay or booth the player is in, so that each visit is served once and refused once. */
  let inBay: Yard | null = null;
  let inBooth: Yard | null = null;
  let served = false;
  let refused = "";
  let wait = 0;
  let work: { v: Vehicle; left: number; next: number; color: string | null } | null = null;

  const level = () => Math.floor(g.heat.level + 1e-6);
  /** A point in a yard's own space: how far to its left, and how far out of its door. */
  const across = (y: Yard, x: number, z: number) => (x - y.x) * Math.cos(y.heading) - (z - y.z) * Math.sin(y.heading);
  const out = (y: Yard, x: number, z: number) => (x - y.x) * Math.sin(y.heading) + (z - y.z) * Math.cos(y.heading);
  const within = (y: Yard, v: Vehicle) => {
    const o = out(y, v.x, v.z);
    return Math.abs(across(y, v.x, v.z)) < TUNNEL.half && o > TUNNEL.back && o < TUNNEL.mouth;
  };
  const boothOf = (v: Vehicle) => booths.find((b) => within(b.yard, v))?.yard ?? null;

  const refuse = (why: string) => {
    if (refused !== why) g.ui.toast(why, "heat");
    refused = why;
    return false;
  };

  /**
   * A new colour. The vehicles part cannot repaint one that exists, so its twin in the new paint takes its place behind
   * the spray: same spot, same speed. One that somebody else counts on (a ticket, a job, a passenger) keeps its paint.
   */
  const repaint = (v: Vehicle) => {
    const choice = PAINTS.filter((c) => c !== v.color);
    const color = choice[Math.floor(g.rng() * choice.length)];
    const bound = v.tags.has("mission") || v.tags.has("vital") || v.tags.has("rival") || v.tags.has("police") || v.passengers.length > 0 || g.missions.active !== null || g.jobs.active !== null;
    if (bound) {
      v.repair();
      return { v, color };
    }
    const next = g.vehicles.spawn(v.kind, v.x, v.z, v.heading, { color, tags: [...v.tags], driver: "none" });
    next.vx = v.vx;
    next.vz = v.vz;
    next.boostTank = v.boostTank;
    Object.assign(next.data, v.data);
    fleet.swap(v, next);
    g.player.enter(next, true);
    v.remove();
    if (fleet.owns(next.kind) && next.tags.has("owned")) fleet.setColor(next.kind, color);
    return { v: next, color };
  };
  const spray = (v: Vehicle, title: string, sub: string) => {
    const done = repaint(v);
    work = { v: done.v, left: 0.9, next: 0, color: done.color };
    g.post.flash(done.color, 0.45, 0.35);
    g.input.rumble(0.3, 0.6, 260);
    g.audio.sfx("zap", { x: v.x, z: v.z, rate: 0.7 });
    g.ui.banner("info", title, sub, 2.6);
  };

  const respray = () => {
    const v = g.player.vehicle;
    if (!v) return refuse("Bring a vehicle to the booth");
    if (!boothOf(v)) return refuse("Drive into a Hotfix Booth first");
    if (level() === 0) {
      if (!g.wallet.spend(PAINT, "paint")) return refuse(`New paint is ${money(PAINT)}`);
      spray(v, "Fresh paint", `${v.spec.name}, good as new. ${money(PAINT)}`);
      return true;
    }
    if (g.heat.seen) return refuse(`${WORDS.police} can see you. Lose them first.`);
    if (g.heat.pin) return refuse(`${WORDS.police} will not let go until this ${WORDS.mission} is over`);
    if (!g.wallet.spend(CLEAR, "hotfix")) return refuse(`A hotfix is ${money(CLEAR)}. You have ${money(g.wallet.cash)}.`);
    spray(v, "Hotfix applied", `${WORDS.heat} cleared. ${money(CLEAR)}`);
    g.heat.clear();
    return true;
  };

  const repair = (v: Vehicle) => {
    const paid = g.wallet.spend(REPAIR, "repair");
    v.repair();
    v.boostTank = 1;
    work = { v, left: 0.8, next: 0, color: null };
    g.post.flash(PALETTE.green, 0.22, 0.3);
    g.input.rumble(0.2, 0.5, 300);
    if (!paid) g.audio.sfx("pickup");
    g.audio.sfx("zap", { x: v.x, z: v.z, rate: 1.3, volume: 0.7 });
    g.ui.toast(paid ? `Patched up. ${money(REPAIR)}` : "Patched up, on the house", "wrench");
  };

  const offs = [
    g.events.on("vehicle:removed", ({ vehicle }) => {
      if (work?.v === vehicle) work = null;
    }),
  ];

  return {
    respray,
    update(dt) {
      const v = g.player.vehicle;
      if (work) {
        // a quick shower on both sides, which follows the vehicle: nobody has to stop for it
        const w = work;
        w.left -= dt;
        w.next -= dt;
        if (w.next <= 0) {
          w.next = 0.07;
          const s = Math.sin(w.v.heading);
          const c = Math.cos(w.v.heading);
          for (const side of [-1, 1]) {
            const along = (g.rng() - 0.5) * w.v.spec.length;
            const off = side * (w.v.spec.width / 2 + 0.15);
            const x = w.v.x + c * off + s * along;
            const z = w.v.z - s * off + c * along;
            if (w.color) {
              g.fx.burst(x, w.v.y + 0.5 + g.rng(), z, w.color, 7);
              g.fx.smoke(x, w.v.y + 0.6, z, { size: 0.9, rise: 0.8 });
            } else g.fx.sparks(x, w.v.y + 0.35 + g.rng() * 0.6, z, c * side, -s * side, 8);
          }
        }
        if (w.left <= 0) work = null;
      }
      if (!v || v.dead) {
        inBay = inBooth = null;
        return;
      }
      if (inBay && dist(v.x, v.z, inBay.x, inBay.z) < 30) {
        const o = out(inBay, v.x, v.z);
        if (Math.abs(across(inBay, v.x, v.z)) > 4 || o < -2.5 || o > 11) inBay = null;
      } else {
        inBay = null;
        for (const b of bays) {
          if (Math.abs(across(b.yard, v.x, v.z)) > 3.2 || Math.abs(out(b.yard, v.x, v.z) - 4) > 4.2 || v.airborne) continue;
          inBay = b.yard;
          if (v.health < v.spec.health * 0.985) repair(v);
        }
      }
      const booth = boothOf(v);
      if (booth !== inBooth) {
        inBooth = booth;
        served = false;
        refused = "";
        wait = 0;
      }
      if (!booth || served) return;
      if (level() > 0) {
        // it asks again while the vehicle waits inside: they may give up looking
        wait -= dt;
        if (wait > 0) return;
        wait = 0.4;
        if (respray()) served = true;
      } else if (Math.abs(v.speed) < 6) {
        g.interact.offer(`New paint: ${money(PAINT)}`, () => void respray(), 2);
      }
    },
    draw(marks) {
      const p = g.player.pos;
      const v = g.player.vehicle;
      const hurt = v !== null && v.health < v.spec.health * 0.985;
      const beat = 0.8 + 0.2 * Math.sin(g.time * 3);
      const bob = Math.sin(g.time * 1.8) * 0.1;
      for (const b of bays) {
        const d = dist(b.pad.x, b.pad.z, p.x, p.z);
        if (d > 220) continue;
        const color = hurt ? amber : teal;
        marks.decal(b.pad.x, b.pad.z, 5, 7.6, b.yard.heading + Math.PI, ART.bay, color, hurt ? 1.5 * beat : 1);
        marks.ring(b.pad.x, b.pad.z, 5.4, color, 0.22);
        if (d > 12) marks.sign(b.sign.x, 7.9 + bob, b.sign.z, 1.9, ART.wrench, color, 1);
        if (hurt) marks.beam(b.pad.x, b.pad.z, 1.4, 15, color, 0.55);
      }
      const hot = level() > 0;
      for (const b of booths) {
        const d = dist(b.pad.x, b.pad.z, p.x, p.z);
        if (d > 220) continue;
        const color = !hot ? teal : g.heat.seen ? pink : amber;
        marks.decal(b.pad.x, b.pad.z, 5.2, 6, b.yard.heading + Math.PI, ART.booth, color, hot ? 1.6 * beat : 1);
        // the far end of the tunnel glows, so that the way in reads from the street
        marks.halo(b.heart.x, 2.3, b.heart.z, 3.4, color, hot ? 0.5 * beat : 0.28);
        if (d > 8) marks.sign(b.sign.x, 8.9 + bob, b.sign.z, 2, ART.spray, color, 1);
        if (hot) marks.beam(b.pad.x, b.pad.z, 1.4, 16, color, 0.6);
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const b of blips) b.remove();
    },
  };
}
