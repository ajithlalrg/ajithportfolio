/** Five special vehicles left in out-of-the-way places. Whoever finds one and gets in may keep it. */
import * as THREE from "three";
import { COLLECT, PALETTE } from "../config";
import type { Blip, Game, Vehicle } from "../types";
import { dist } from "../util";
import type { Desk } from "./desk";
import type { Fleet } from "./fleet";
import type { Marks } from "./marks";
import type { HiddenSpot } from "./places";

const IN = 190;
const OUT = 250;
/** From here on it shows on the small map. */
const HINT = 75;

export interface Hidden {
  update(dt: number): void;
  draw(marks: Marks): void;
  dispose(): void;
}

export function createHidden(g: Game, desk: Desk, fleet: Fleet, spots: readonly HiddenSpot[]): Hidden {
  const cars = spots.map((s) => ({ s, v: null as Vehicle | null, blip: null as Blip | null, done: desk.has("vehicles", s.id), again: 0 }));
  const amber = new THREE.Color(PALETTE.sun);
  let tick = 0;

  const offs = [
    g.events.on("vehicle:enter", ({ vehicle }) => {
      const c = cars.find((k) => k.v === vehicle);
      if (!c) return;
      c.v = null;
      c.done = true;
      c.blip?.remove();
      c.blip = null;
      vehicle.tags.delete("hidden");
      vehicle.tags.add("owned");
      fleet.keep(vehicle);
      const n = desk.take("vehicles", c.s.id, 0);
      if (!n) return;
      const had = fleet.owns(c.s.kind);
      fleet.gain(c.s.kind, c.s.color);
      g.fx.burst(vehicle.x, 1.2, vehicle.z, c.s.color, 30);
      g.fx.fireworks(vehicle.x, vehicle.z, 1);
      desk.say("unlock", `Found: ${vehicle.spec.name}`, had ? `${n} of ${COLLECT.vehicles.total}. Yours now wears this paint` : `${n} of ${COLLECT.vehicles.total}. It is in your garage now`, "car", 3.6);
    }),
    g.events.on("vehicle:removed", ({ vehicle }) => {
      for (const c of cars) if (c.v === vehicle) c.v = null;
    }),
  ];

  return {
    update(dt) {
      tick -= dt;
      if (tick > 0) return;
      tick = 0.3;
      const p = g.player.pos;
      for (const c of cars) {
        if (c.done) {
          // a game started afresh hides them again
          if (!desk.has("vehicles", c.s.id)) c.done = false;
          else continue;
        }
        const d = dist(c.s.x, c.s.z, p.x, p.z);
        if (c.v) {
          // knocked about or burnt out: it is put back once nobody looks
          const lost = c.v.dead || dist(c.v.x, c.v.z, c.s.x, c.s.z) > 6;
          if (d > OUT || (lost && fleet.unseen(c.v.x, c.v.z) && fleet.unseen(c.s.x, c.s.z))) c.v.remove();
        } else if (d < IN && g.time >= c.again) {
          if (g.vehicles.nearest(c.s.x, c.s.z, 3.5)) c.again = g.time + 5;
          else c.v = g.vehicles.spawn(c.s.kind, c.s.x, c.s.z, c.s.heading, { color: c.s.color, tags: ["hidden"], driver: "none" });
        }
        const near = Boolean(c.v) && d < HINT + (c.blip ? 10 : 0);
        if (near && !c.blip) c.blip = g.blips.add({ x: c.s.x, z: c.s.z, icon: "vehicle", color: PALETTE.sun, label: "Something under a light" });
        else if (!near && c.blip) {
          c.blip.remove();
          c.blip = null;
        }
      }
    },
    draw(marks) {
      const p = g.player.pos;
      for (const c of cars) {
        const v = c.v;
        if (!v || v.dead || dist(v.x, v.z, p.x, p.z) > 170) continue;
        const top = v.kind === "truck" ? 5.2 : 3.3;
        marks.arrow(v.x, top + Math.sin(g.time * 2) * 0.16, v.z, g.time * 1.6);
        marks.halo(v.x, top, v.z, 1.9, amber, 0.4);
        marks.ring(v.x, v.z, v.spec.length * 0.72, amber, 0.95);
        marks.beam(v.x, v.z, 1, 14, amber, 0.38);
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const c of cars) {
        c.blip?.remove();
        c.v?.remove();
      }
    },
  };
}
