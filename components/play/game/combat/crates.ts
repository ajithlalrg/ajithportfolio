/**
 * The three Gadget crates: big lit chests in three districts, each with a tool in it and a handful of bugs sitting on
 * it. Clear the bugs and the crate opens. What has been opened stays open, and the tool is Kit's on every visit.
 */
import { COLLECT, money, PALETTE, WORDS } from "../config";
import type { Blip, EnemyKind, Game } from "../types";
import { clamp01, damp } from "../util";
import type { Belt, ToolId } from "./belt";
import type { Bug, Bugs } from "./bugs";
import { GADGET, TOOL_COLOR } from "./gadgets";
import type { Light } from "./light";
import type { Crowd } from "./material";

const KIND = "gadgets";
/** bugs of a crate carry GROUP + its number, so that a fallen one is known for a guard */
const GROUP = 200;
const SPARE = 150;
const SEEN = 150;
/** how much bigger than the drawn shape a crate stands: it should be seen from across a square */
const BIG = 1.35;

interface Place {
  id: string;
  tool: Exclude<ToolId, "blaster">;
  x: number;
  z: number;
  heading: number;
  guards: EnemyKind[];
}
/** Open ground, each at least 25 m from any named place, pad, nest or thing to find. */
const PLACES: Place[] = [
  { id: "oldtown", tool: "push", x: -392, z: 344, heading: 0.5, guards: ["swarmer", "swarmer", "swarmer", "swarmer", "swarmer"] },
  { id: "docks", tool: "cascade", x: 368, z: 32, heading: -1.2, guards: ["shooter", "swarmer", "swarmer", "shooter"] },
  { id: "techpark", tool: "bouncer", x: 368, z: -296, heading: 2.4, guards: ["turret", "swarmer", "swarmer", "swarmer"] },
];
const HOW: Record<string, (slot: number) => string> = {
  keyboard: (slot) => `Key ${slot} takes it in hand; the mouse wheel goes through them all`,
  gamepad: () => "D-pad right goes through your tools",
  touch: () => "Tap the tool plate to go through your tools",
};
const USE: Record<Place["tool"], string> = {
  push: "A wide shove: swarms, cars and anything loose. In the air it kicks you higher",
  cascade: "Hold the trigger: the spark jumps between up to five things in reach",
  bouncer: "Hold to see the arc, let go to throw: it bounces once and bursts",
};

interface Crate extends Place {
  n: number;
  opened: boolean;
  seen: boolean;
  /** the guards are down: it can be opened */
  freed: boolean;
  bugs: Bug[];
  fallen: number;
  retryAt: number;
  lid: number;
  blip: Blip | null;
  solid: number;
  told: boolean;
  use: () => void;
}
export interface Crates {
  readonly all: readonly { id: string; tool: string; x: number; z: number; opened: boolean; freed: boolean }[];
  /** A bug has been shot down: was it one of ours? */
  fallen(b: Bug): void;
  /** idle: no ticket, no job and no Bug Bash is running, so the guards may come out. */
  update(dt: number, idle: boolean): void;
  dispose(): void;
}

export function createCrates(g: Game, light: Light, bugs: Bugs, belt: Belt, crowd: Crowd): Crates {
  const found = () => (g.save.data.collected[KIND] ??= []);
  const crates: Crate[] = PLACES.map((p, n) => ({
    ...p,
    n,
    opened: found().includes(p.id),
    seen: Boolean(g.save.data.stats[`gadgetSeen:${p.id}`]),
    freed: false,
    bugs: [],
    fallen: 0,
    retryAt: 0,
    lid: 0,
    blip: null,
    solid: g.physics.addCircle(p.x, p.z, 0.95 * BIG, 0.95 * BIG, "crate"),
    told: false,
    use: () => {},
  }));
  const mark = (c: Crate) => {
    if (c.opened || !c.seen || c.blip) return;
    c.blip = g.blips.add({ x: c.x, z: c.z, icon: "shop", color: PALETTE.sun, label: WORDS.crate, bigOnly: true });
  };
  let reserved = false;

  function open(c: Crate) {
    if (c.opened) return;
    c.opened = true;
    c.blip?.remove();
    c.blip = null;
    const list = found();
    if (!list.includes(c.id)) list.push(c.id);
    const color = TOOL_COLOR[c.tool];
    const name = WORDS[c.tool];
    if (belt.owns(c.tool)) {
      // the story got there first: the crate pays out instead
      g.wallet.add(SPARE, "gadget");
      g.ui.banner("unlock", `${WORDS.crate} crate`, `${name} is yours already: +${money(SPARE)}`, 4);
    } else {
      g.player.grant(c.tool);
      belt.take(c.tool);
      const slot = c.tool === "push" ? 2 : c.tool === "cascade" ? 3 : 4;
      g.ui.banner("unlock", `${name} fitted`, USE[c.tool], 5);
      g.ui.toast((HOW[g.input.device] ?? HOW.keyboard)(slot), "blaster", 7);
    }
    g.save.commit();
    g.events.emit("collect", { kind: KIND, id: c.id, found: list.length, total: COLLECT[KIND].total });
    const y = g.world.ground(c.x, c.z);
    light.flare(c.x, y + 1.2, c.z, 7, 0.45, color, 2.2);
    light.flare(c.x, y + 1.2, c.z, 3, 0.25, "#ffffff", 2.6);
    light.wave(c.x, y + 0.25, c.z, 0.6, 9, 0.7, color, 1.8);
    light.bits(c.x, y + 1.1, c.z, color, 30, 9, 0.16);
    light.bits(c.x, y + 1.1, c.z, "#ffffff", 14, 7, 0.1);
    g.fx.burst(c.x, y + 1.4, c.z, color, 26);
    g.fx.fireworks(c.x, c.z, 2);
    g.post.flash(color, 0.16, 0.3);
    g.cam.shake(0.3);
    if (g.timeScale === 1) g.fx.slowmo(0.45, 0.5);
  }

  /** The guards come out round the crate, a few metres off, over open ground. */
  function guard(c: Crate) {
    c.fallen = 0;
    c.bugs.length = 0;
    for (let i = 0; i < c.guards.length; i++) {
      const a = c.heading + (i / c.guards.length) * Math.PI * 2;
      const kind = c.guards[i];
      const r = kind === "turret" ? 5.5 : kind === "shooter" ? 7 : 3.2 + (i % 2) * 1.6;
      c.bugs.push(bugs.spawn(kind, c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, { leash: 34, homeX: c.x, homeZ: c.z, group: GROUP + c.n }));
    }
  }

  for (const c of crates) {
    if (c.opened) c.lid = 1;
    c.use = () => open(c);
    mark(c);
  }

  return {
    all: crates,
    fallen(b) {
      const c = crates[b.group - GROUP];
      if (!c || c.freed || !c.bugs.includes(b)) return;
      c.fallen++;
      if (c.fallen < c.bugs.length) return;
      c.freed = true;
      c.bugs.length = 0;
      g.ui.toast(`${WORDS.crate} crate unlocked: open it`, "lock", 4);
      light.wave(c.x, g.world.ground(c.x, c.z) + 0.25, c.z, 0.5, 6, 0.6, PALETTE.sun, 1.6);
      g.audio.sfx("checkpoint");
    },
    update(dt, idle) {
      if (!reserved) {
        // nobody parks on a crate
        reserved = true;
        for (const c of crates) g.traffic.reserve?.(c.x, c.z, 7);
      }
      const p = g.player.pos;
      // what a crate has to say waits for a quiet moment: not over a ticket's words, and not on top of another toast
      const quiet = idle && g.ui.get().toasts.length === 0;
      for (const c of crates) {
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (!c.seen && d < SEEN && quiet) {
          c.seen = true;
          g.save.data.stats[`gadgetSeen:${c.id}`] = 1;
          g.save.commit();
          mark(c);
          if (!c.opened) g.ui.toast(`A ${WORDS.crate} crate is near: it is on your map`, "map", 4);
        }

        /* ---- the guards */
        if (!c.opened && !c.freed) {
          if (c.bugs.length) {
            let alive = 0;
            for (const b of c.bugs) if (!b.dead) alive++;
            if (d > 95 || !idle) {
              // Kit has gone, or a ticket has the streets now: they go back in without a sound
              bugs.drop((b) => b.group === GROUP + c.n);
              c.bugs.length = 0;
              c.retryAt = g.time + 2;
            } else if (alive === 0 && c.fallen < c.bugs.length) {
              // swept away by something else: they will be back
              c.bugs.length = 0;
              c.retryAt = g.time + 3;
            }
          } else if (idle && d < 44 && g.time > c.retryAt && g.player.health > 0) {
            guard(c);
          }
          if (c.bugs.length && !c.told && quiet) {
            c.told = true;
            g.ui.toast(`Bugs are sitting on the ${WORDS.crate} crate: clear them`, "blaster", 4);
          }
        }
        if (d > 170) continue;

        /* ---- the chest and its lid */
        const y = g.world.ground(c.x, c.z);
        c.lid = damp(c.lid, c.opened ? 1 : 0, 5, dt);
        const up = Math.sin(clamp01(c.lid) * Math.PI) * 1.1;
        const sealed = !c.opened && !c.freed;
        const beat = 0.5 + 0.5 * Math.sin(g.time * 3.2 + c.n);
        crowd.put(c.x, y, c.z, c.heading, 0, 0, BIG, BIG, BIG, 0, c.opened ? 0.1 : 0.35 + beat * 0.45, 0, 1, 0, 0, 0, GADGET.crate);
        // the lid comes off backwards and lies against the chest
        const back = c.lid * 1.05 * BIG;
        crowd.put(c.x - Math.sin(c.heading) * back, y + (0.9 + up - c.lid * 0.55) * BIG, c.z - Math.cos(c.heading) * back, c.heading, -c.lid * 1.25, 0, BIG, BIG, BIG, 0, c.opened ? 0 : 0.3 + beat * 0.5, 0, 1, 0, 0, 0, GADGET.lid);
        if (c.opened) {
          light.pool(c.x, y + 0.24, c.z, 2.4, PALETTE.green, 0.5);
          continue;
        }
        const color = sealed && c.bugs.length ? PALETTE.pink : PALETTE.sun;
        light.ring(c.x, y + 0.24, c.z, 2.8 + beat * 0.12, 0.14, color, 1.3);
        light.pool(c.x, y + 0.23, c.z, 3.4, color, 0.75);
        light.halo(c.x, y + 1.2, c.z, 2.6, color, 0.5 + beat * 0.25);
        // the tall soft beam every marker of the game has
        light.streak(c.x, y + 1, c.z, c.x, y + 17, c.z, 1.5, color, 0.5 + beat * 0.15);
        if (c.freed && d < 3.4 && !g.player.vehicle) g.interact.offer(`Open: ${WORDS[c.tool]}`, c.use, 3);
      }
    },
    dispose() {
      for (const c of crates) {
        c.blip?.remove();
        g.physics.remove(c.solid);
      }
    },
  };
}
