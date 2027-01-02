/**
 * The pal: a small hovering bot that asks to tag along once Kit has five friends. It keeps at Kit's shoulder, rides
 * above the roof of whatever Kit drives, looks at the nearest thing not yet found, and cheers a good stunt.
 * A "Nope" tells it to wait where it is; a wave or a nod calls it back.
 */
import type * as THREE from "three";
import { PALETTE, WORDS } from "../config";
import type { BlipIcon } from "../types";
import { damp, dampAngle, dist, headingTo } from "../util";
import { draw, PAL } from "./lines";
import type { Person } from "./people";
import type { Town } from "./town";

/** what it points at: things to find that are still on the map */
const FINDS: ReadonlySet<BlipIcon> = new Set<BlipIcon>(["chip", "jump", "trap", "informant", "friend", "vehicle", "view"]);
const SELF: Person = { key: "pal", name: WORDS.pal, first: WORDS.pal, job: "tags along", temper: "keen", pitch: 1.9, district: "" };

export interface Pal {
  readonly on: boolean;
  /** It turns up beside Kit and asks to come along. */
  join(): void;
  update(dt: number): void;
  dispose(): void;
}

export function createPal(t: Town, mesh: THREE.Mesh): Pal {
  const { g, rng } = t;
  const kitAt = g.player.pos;
  /** where it is: the bubbles hang over this */
  const at = { x: 0, y: 0, z: 0 };
  let on = g.save.stat("social.pal") > 0;
  let placed = false;
  let waiting = false;
  let heading = 0;
  let spin = 0;
  let scan = 0;
  let told = 0;
  let aim: { x: number; z: number } | null = null;
  let blink = 0;
  let life = 0;

  const place = () => {
    const h = g.player.heading;
    at.x = kitAt.x + Math.cos(h) * -0.8;
    at.z = kitAt.z + Math.sin(h) * 0.8;
    at.y = kitAt.y + 1.9;
    placed = true;
  };

  const offs = [
    g.events.on("gesture", ({ clip }) => {
      if (!on || dist(at.x, at.z, kitAt.x, kitAt.z) > 30) return;
      if (clip === "No" && !waiting) {
        waiting = true;
        t.say(at, SELF, PAL.wait, 2, true);
      } else if ((clip === "Wave" || clip === "Yes") && waiting) {
        waiting = false;
        t.say(at, SELF, PAL.come, 2, true);
      } else if (clip === "Dance" || clip === "ThumbsUp") spin = 1.2;
    }),
    g.events.on("stunt", (e) => {
      if (!on || waiting) return;
      if ((e.kind === "jump" && e.value > 9) || (e.kind === "drift" && e.value > 1.4) || e.kind === "flip") {
        spin = 1;
        t.say(at, SELF, draw(rng, PAL.stunt), 1.6, true);
      }
    }),
    g.events.on("player:respawn", () => {
      placed = false;
    }),
  ];

  return {
    get on() {
      return on;
    },
    join() {
      if (on) return;
      on = true;
      waiting = false;
      g.save.stat("social.pal", 1);
      g.save.commit();
      place();
      at.y += 3;
      t.soon(1.2, () => t.say(at, SELF, PAL.join, 6));
      g.ui.toast(`${WORDS.pal} tags along: "Nope" makes it wait, a wave calls it`, "star");
    },
    update(dt) {
      mesh.visible = on;
      if (!on) return;
      life += dt;
      const v = g.player.vehicle;
      if (!placed || (!waiting && dist(at.x, at.z, kitAt.x, kitAt.z) > 60)) place();
      if (!waiting) {
        // at the shoulder on foot, over the roof on wheels
        const h = v ? v.heading : g.player.heading;
        const side = v ? 0 : -0.85;
        const back = v ? -0.6 : -0.35;
        const tx = kitAt.x + Math.cos(h) * side + Math.sin(h) * back;
        const tz = kitAt.z - Math.sin(h) * side + Math.cos(h) * back;
        const ty = (v ? v.y + 2.3 : kitAt.y + 1.85) + Math.sin(life * 2.4) * 0.07;
        const rate = v ? 9 : 4.5;
        at.x = damp(at.x, tx, rate, dt);
        at.z = damp(at.z, tz, rate, dt);
        at.y = damp(at.y, ty, 6, dt);
      } else at.y = damp(at.y, g.world.ground(at.x, at.z) + 1.5 + Math.sin(life * 2.4) * 0.07, 4, dt);

      scan -= dt;
      if (scan <= 0) {
        scan = 1;
        aim = null;
        let least = 40;
        const blips = g.blips.all;
        for (let i = 0; i < blips.length; i++) {
          const b = blips[i];
          if (!FINDS.has(b.icon) || b.color === PALETTE.green || b.pin) continue;
          const d = dist(b.x, b.z, at.x, at.z);
          if (d < least && d > 3) {
            least = d;
            aim = b;
          }
        }
        if (aim && g.time > told && !v && !t.busy()) {
          told = g.time + 45;
          t.say(at, SELF, draw(rng, PAL.near), 2.6, true);
        }
      }
      const to = aim;
      const want = to ? headingTo(at.x, at.z, to.x, to.z) : v ? v.heading : g.player.heading;
      heading = dampAngle(heading, want, 5, dt);
      if (spin > 0) spin = Math.max(0, spin - dt);
      // its lamp blinks a line of light towards what it has found
      blink -= dt;
      if (to && blink <= 0 && !v) {
        blink = 2.2;
        const d = Math.max(1, dist(at.x, at.z, to.x, to.z));
        const reach = Math.min(6, d);
        g.fx.beam(at.x, at.y, at.z, at.x + ((to.x - at.x) / d) * reach, Math.max(0.4, at.y - 0.9), at.z + ((to.z - at.z) / d) * reach, PALETTE.cyan);
      }
      mesh.position.set(at.x, at.y, at.z);
      mesh.rotation.set(to ? 0.25 : 0, heading + spin * spin * 18, 0, "YXZ");
    },
    dispose() {
      for (const off of offs) off();
      mesh.visible = false;
    },
  };
}
