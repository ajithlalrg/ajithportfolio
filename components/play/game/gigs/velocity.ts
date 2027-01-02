/** Velocity checks: eight cameras that want to see a number. */
import * as THREE from "three";
import { COLLECT, money, PALETTE } from "../config";
import type { Blip, Game } from "../types";
import { clamp01, dist } from "../util";
import type { Desk } from "./desk";
import { ART, LENS, PLATE, type Marks } from "./marks";
import type { SpeedCamera } from "./places";

const PAY = 80;
/** Below this share of its target a camera takes no notice. */
const NOTICE = 0.55;

export interface Velocity {
  update(dt: number): void;
  draw(marks: Marks): void;
  dispose(): void;
}

/** passed: told of every picture taken, and whether it beat the target. */
export function createVelocity(g: Game, desk: Desk, cameras: readonly SpeedCamera[], passed: (beaten: boolean) => void): Velocity {
  const posts = cameras.map((c) => ({
    c,
    sin: Math.sin(c.heading),
    cos: Math.cos(c.heading),
    solid: g.physics.addCircle(c.x, c.z, 0.28, 5.8, "post"),
    blip: null as Blip | null,
    done: false,
    /** how far along the road the vehicle was a frame ago: NaN when it was not beside the camera */
    was: NaN,
    flash: 0,
    cool: 0,
  }));
  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.green);
  const white = new THREE.Color("#ffffff");
  const red = new THREE.Color(PALETTE.tomato);
  let tick = 0;

  const sync = () => {
    for (const p of posts) {
      const done = desk.has("velocity", p.c.id);
      if (p.blip && done === p.done) continue;
      p.done = done;
      p.blip?.remove();
      p.blip = g.blips.add({ x: p.c.x, z: p.c.z, icon: "trap", label: `${p.c.label}: ${p.c.target} km/h`, color: done ? PALETTE.green : undefined, bigOnly: done });
    }
  };
  sync();

  const shoot = (p: (typeof posts)[number], kmh: number) => {
    p.flash = 1;
    p.cool = 2.5;
    const calm = desk.busy();
    g.post.flash("#ffffff", calm ? 0.25 : 0.65, 0.22);
    g.audio.sfx("countdown", { x: p.c.x, z: p.c.z, rate: 2 });
    const beaten = kmh >= p.c.target;
    const first = beaten ? desk.take("velocity", p.c.id, PAY) : 0;
    const record = desk.best(`velocity.${p.c.id}`, kmh);
    const title = `${kmh} km/h`;
    if (first) {
      sync();
      desk.say("stunt", title, `Target ${p.c.target} beaten. ${first} of ${COLLECT.velocity.total}. +${money(PAY)}`, "bolt", 3);
      g.fx.burst(p.c.x, LENS.y, p.c.z, PALETTE.sun, 24);
    } else if (p.done) desk.say("stunt", title, record ? `New best. ${p.c.label}` : p.c.label, "bolt");
    else desk.say("stunt", title, `The target is ${p.c.target}`, "bolt");
    passed(beaten);
  };

  return {
    update(dt) {
      tick -= dt;
      if (tick <= 0) {
        tick = 1;
        sync();
      }
      const v = g.player.vehicle;
      for (const p of posts) {
        if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 3.2);
        p.cool -= dt;
        if (!v || v.dead) {
          p.was = NaN;
          continue;
        }
        const dx = v.x - p.c.roadX;
        const dz = v.z - p.c.roadZ;
        if (dx * dx + dz * dz > 400) {
          p.was = NaN;
          continue;
        }
        const along = dx * p.sin + dz * p.cos;
        const before = p.was;
        p.was = along;
        // over the line, either way, on the road, and not put there by something else
        if (Number.isNaN(before) || before < 0 === along < 0 || Math.abs(along - before) > 8) continue;
        if (Math.abs(dx * p.cos - dz * p.sin) > 8 || p.cool > 0) continue;
        const kmh = Math.round(Math.hypot(v.vx, v.vz) * 3.6);
        if (kmh >= p.c.target * NOTICE) shoot(p, kmh);
      }
    },
    draw(marks) {
      const at = g.player.pos;
      for (const p of posts) {
        const c = p.c;
        const d = dist(c.x, c.z, at.x, at.z);
        if (d > 260) continue;
        const color = p.done ? teal : amber;
        const spot = (x: number, z: number) => ({ x: c.x + p.cos * x + p.sin * z, z: c.z - p.sin * x + p.cos * z });
        const plate = spot(PLATE.x, PLATE.z);
        marks.panel(plate.x, PLATE.y, plate.z, PLATE.size, c.heading + Math.PI, ART.speed + cameras.indexOf(c), color);
        const lens = spot(LENS.x, LENS.z);
        marks.halo(lens.x, LENS.y, lens.z, 0.95, p.flash > 0 ? white : p.done ? teal : red, 1.5 + 0.4 * Math.sin(g.time * 4));
        if (p.flash > 0) {
          const k = clamp01(p.flash);
          const lamp = spot(LENS.x + 0.66, LENS.z);
          marks.halo(lamp.x, LENS.y, lamp.z, 6.5 * k, white, 2.4 * k);
          marks.ring(c.roadX + p.cos * 2.5, c.roadZ - p.sin * 2.5, 7 * (1.2 - k), white, k);
        }
        // the marks on the road that say it is coming
        if (d < 140) marks.decal(c.roadX - p.sin * 7 + p.cos * 2.5, c.roadZ - p.cos * 7 - p.sin * 2.5, 4.4, 12, c.heading, ART.ticks, color, 0.5);
      }
    },
    dispose() {
      for (const p of posts) {
        g.physics.remove(p.solid);
        p.blip?.remove();
      }
    },
  };
}
