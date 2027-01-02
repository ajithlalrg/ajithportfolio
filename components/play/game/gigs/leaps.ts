/** Leaps: every ramp in the city is a jump to land once. What counts is the flight, and coming down on wheels. */
import * as THREE from "three";
import { COLLECT, GRAVITY, money, PALETTE, SEA } from "../config";
import type { Blip, Game, Ramp, Vehicle } from "../types";
import { clamp, dist } from "../util";
import type { Desk } from "./desk";
import { ART, type Marks } from "./marks";

const PAY = 60;
/** the slowest take-off that is a jump and not a drop, in m/s, and the shortest flight that counts, in metres */
const FAST = 11;
const FAR = 8;

export interface Leaps {
  update(dt: number): void;
  draw(marks: Marks): void;
  dispose(): void;
}

export function createLeaps(g: Game, desk: Desk): Leaps {
  const ramps = g.world.ramps.map((r: Ramp, i) => ({
    r,
    id: `leap-${i + 1}`,
    sin: Math.sin(r.heading),
    cos: Math.cos(r.heading),
    /** the tall ones carry over water */
    water: r.height > 3,
    blip: null as Blip | null,
    done: false,
  }));
  type Jump = (typeof ramps)[number];
  const amber = new THREE.Color(PALETTE.sun);
  let on: Jump | null = null;
  let onAt = 0;
  let flight: { v: Vehicle; ramp: Jump; x: number; z: number; lastX: number; lastZ: number; down: number; metres: number } | null = null;
  let tick = 0;
  const one = COLLECT.leaps.label.replace(/s$/, "");

  const sync = () => {
    for (const j of ramps) {
      j.done = desk.has("leaps", j.id);
      if (j.done) {
        j.blip?.remove();
        j.blip = null;
      } else j.blip ??= g.blips.add({ x: j.r.x, z: j.r.z, icon: "jump", label: one, bigOnly: true });
    }
  };
  sync();

  const score = (j: Jump, metres: number, v: Vehicle) => {
    const first = desk.take("leaps", j.id, PAY);
    const record = desk.best(`leap.${j.id}`, metres);
    const title = `${metres.toFixed(1)} m`;
    if (first) {
      j.done = true;
      sync();
      desk.say("stunt", title, `${one} ${first} of ${COLLECT.leaps.total} landed. +${money(PAY)}`, "jump", 3);
      g.fx.burst(v.x, v.y + 0.4, v.z, PALETTE.sun, 20);
      if (j.water) {
        // on the bank it came down on, a little ahead to either side
        for (const side of [-9, 9]) g.fx.fireworks(v.x + j.sin * 16 + j.cos * side, v.z + j.cos * 16 - j.sin * side, 2);
      }
    } else if (record) desk.say("stunt", title, "Your best from this ramp", "jump");
  };

  const offs = [
    g.events.on("vehicle:crash", (e) => {
      // a landing that ends in a wall is no landing
      if (flight && e.vehicle === flight.v && e.force > 9) flight = null;
    }),
  ];

  return {
    update(dt) {
      tick -= dt;
      if (tick <= 0) {
        tick = 1;
        sync();
      }
      const v = g.player.vehicle;
      if (flight) {
        const f = flight;
        // wrecked, left, or put somewhere else in mid-air: that was no flight
        if (v !== f.v || v.dead || dist(v.x, v.z, f.lastX, f.lastZ) > 8) {
          flight = null;
          return;
        }
        f.lastX = v.x;
        f.lastZ = v.z;
        if (f.down === 0) {
          if (v.airborne) return;
          f.metres = dist(v.x, v.z, f.x, f.z);
          if (f.metres < FAR || v.y < SEA + 1 || g.world.isWater(v.x, v.z)) {
            flight = null;
            return;
          }
        }
        // a moment on its wheels, so that what looked like a landing really was one
        f.down += dt;
        if (f.down < 0.25) return;
        flight = null;
        if (v.y < SEA + 1 || g.world.isWater(v.x, v.z)) return;
        score(f.ramp, f.metres, v);
        return;
      }
      if (!v || v.dead) {
        on = null;
        return;
      }
      for (const j of ramps) {
        const dx = v.x - j.r.x;
        const dz = v.z - j.r.z;
        if (dx * dx + dz * dz > 400) continue;
        const along = dx * j.sin + dz * j.cos;
        const side = dx * j.cos - dz * j.sin;
        if (along < 0 || along > j.r.length + 4 || Math.abs(side) > j.r.width / 2 + 0.6) continue;
        if (!v.airborne) {
          on = j;
          onAt = g.time;
        }
        // off the top edge: not off the side, and not rolling over the brink
        const pace = v.vx * j.sin + v.vz * j.cos;
        if (!v.airborne || on !== j || g.time - onAt > 0.5 || along < j.r.length - 1.5 || pace < FAST) continue;
        on = null;
        flight = { v, ramp: j, x: v.x, z: v.z, lastX: v.x, lastZ: v.z, down: 0, metres: 0 };
        // how long it will fly, from how fast it climbs and how high it is
        const climb = Math.max(0, v.vy);
        const air = (climb + Math.sqrt(climb * climb + 2 * GRAVITY * Math.max(0, v.y))) / GRAVITY;
        if (!j.done && !desk.busy() && air > 0.55) g.fx.slowmo(0.4, clamp(air, 0.5, 2));
        return;
      }
    },
    draw(marks) {
      const p = g.player.pos;
      const driving = g.player.mode === "vehicle";
      if (!driving) return;
      for (const j of ramps) {
        if (j.done || dist(j.r.x, j.r.z, p.x, p.z) > 150) continue;
        // arrows on the ground of the run-up, lit one after another
        for (let i = 0; i < 3; i++) {
          const beat = 0.35 + 0.65 * Math.max(0, Math.sin(g.time * 5 + i * 0.9));
          const back = -3.4 - i * 5;
          marks.decal(j.r.x + j.sin * back, j.r.z + j.cos * back, 3.6, 4.2, j.r.heading, ART.chevrons, amber, beat);
        }
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const j of ramps) j.blip?.remove();
    },
  };
}
