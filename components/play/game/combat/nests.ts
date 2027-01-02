/**
 * The six places in the city where bugs breed. A nest sleeps until Kit comes near, wakes in two waves, and once
 * cleared stays clear for good. It never stirs while a ticket or a job is running.
 */
import * as THREE from "three";
import { COLLECT, money, PALETTE } from "../config";
import type { Blip, EnemyKind, Game } from "../types";
import { clamp01, damp } from "../util";
import type { Bugs } from "./bugs";
import type { Light } from "./light";
import { Crowd } from "./material";
import type { Pickups } from "./pickups";
import { nestShape } from "./shapes";

/** On open ground beside the place it is named after, at least 8 m from any spot where a ticket starts. */
export const NEST_SITES: readonly { id: string; x: number; z: number }[] = [
  { id: "nest-docks", x: 308, z: 36 }, // the yard south of the big crane
  { id: "nest-canal", x: -474, z: 64 }, // the grass by the canal's mouth, beside the ring road
  { id: "nest-paddock", x: 424, z: -540 }, // the east end of the paddock
  { id: "nest-pier", x: 64, z: 396 }, // out on the pier, before the big wheel
  { id: "nest-server", x: -168, z: -368 }, // behind the server farm, outside the ring road
  { id: "nest-light", x: -434, z: 524 }, // the lighthouse rock, clear of the causeway
];
const PAY = 120;
const SEEN = 150;
const WAKE = 40;
const LEFT = 78;
const LEASH = 30;
/** Seconds a nest stays asleep after the game loads and after a ticket or a job ends: time to see it and walk away. */
const GRACE = 10;
const WAVES: readonly (readonly [EnemyKind, number][])[] = [
  [
    ["swarmer", 6],
    ["shooter", 1],
  ],
  [
    ["bomber", 1],
    ["shooter", 2],
    ["swarmer", 3],
  ],
];
const sizeOf = (wave: number) => WAVES[wave].reduce((n, [, k]) => n + k, 0);
const LABEL = "Bug nest";

interface Nest {
  id: string;
  group: number;
  x: number;
  z: number;
  solid: number;
  blip: Blip | null;
  awake: boolean;
  /** the wave it is at: kept while Kit is away, so that coming back does not start from nothing */
  wave: number;
  /** seconds until the wave that is due */
  due: number;
  stir: number;
  flash: number;
  cleared: boolean;
}
export interface Nests {
  /** A bug has died: is it one of ours? */
  update(dt: number): void;
  /** Everything goes back to sleep. */
  sleep(): void;
  readonly awake: boolean;
  dispose(): void;
}

export function createNests(g: Game, light: Light, bugs: Bugs, pickups: Pickups, material: THREE.Material): Nests {
  const crowd = new Crowd(g.scene, nestShape(), material, NEST_SITES.length, "bug nests");
  crowd.mesh.castShadow = true;
  const done = () => (g.save.data.collected.nests ??= []);
  const nests: Nest[] = NEST_SITES.map((s, i) => ({ id: s.id, group: i + 1, x: s.x, z: s.z, solid: 0, blip: null, awake: false, wave: 0, due: 0, stir: 0, flash: 0, cleared: done().includes(s.id) }));
  for (const n of nests) if (!n.cleared) n.solid = g.physics.addCircle(n.x, n.z, 1.5, 1.8, "nest");
  let bar = "";
  let grace = GRACE;

  const show = (label: string, value: number, max: number) => {
    const key = `${label}${value}/${max}`;
    if (key === bar) return;
    bar = key;
    g.ui.set({ progress: { label, value, max } });
  };
  const hide = () => {
    if (!bar) return;
    bar = "";
    // a ticket may have put a bar of its own there in the meantime
    if (g.ui.get().progress?.label.startsWith(LABEL)) g.ui.set({ progress: null });
  };
  const rest = (n: Nest) => {
    if (!n.awake) return;
    n.awake = false;
    bugs.drop((b) => b.group === n.group);
    hide();
  };
  const release = (n: Nest) => {
    let k = 0;
    for (const [kind, count] of WAVES[n.wave]) {
      for (let i = 0; i < count; i++) {
        const a = k++ * 2.4 + n.group;
        const r = kind === "bomber" ? 3.4 : 2.2 + (k % 3);
        const b = bugs.spawn(kind, n.x + Math.sin(a) * r, n.z + Math.cos(a) * r, { leash: LEASH, group: n.group, homeX: n.x, homeZ: n.z });
        // they burst out, upwards and apart
        b.vy = 6;
        b.vx = Math.sin(a) * 7;
        b.vz = Math.cos(a) * 7;
        b.awake = true;
      }
    }
    n.flash = 1;
    light.bits(n.x, 2, n.z, PALETTE.pink, 30, 9, 0.18);
    light.flare(n.x, 2, n.z, 6, 0.4, PALETTE.pink, 2);
    light.wave(n.x, 0.25, n.z, 1, 12, 0.6, PALETTE.pink, 1.4);
    g.cam.shake(0.25);
    g.audio.sfx("alarm", { x: n.x, z: n.z, rate: 0.9 + n.wave * 0.2 });
  };
  const clear = (n: Nest) => {
    n.cleared = true;
    n.awake = false;
    n.blip?.remove();
    n.blip = null;
    g.physics.remove(n.solid);
    hide();
    const list = done();
    if (!list.includes(n.id)) list.push(n.id);
    g.save.commit();
    light.bits(n.x, 1.2, n.z, PALETTE.pink, 60, 10, 0.24);
    light.bits(n.x, 1.6, n.z, "#8a5bff", 50, 12, 0.22);
    light.flare(n.x, 1.5, n.z, 9, 0.45, "#ffffff", 1.8);
    light.wave(n.x, 0.25, n.z, 1, 18, 0.9, PALETTE.green, 1.6);
    g.fx.explosion(n.x, 1.2, n.z, 1.2);
    g.fx.fireworks(n.x, n.z, 2);
    g.cam.shake(0.4);
    g.audio.sfx("explosion", { x: n.x, z: n.z, rate: 1.1 });
    pickups.add("health", n.x + 1.6, n.z, 40, { y: 1.6 });
    pickups.add("armor", n.x - 1.6, n.z, 40, { y: 1.6 });
    g.wallet.add(PAY, "nest");
    const total = COLLECT.nests.total;
    g.ui.banner("stunt", "Nest cleared", `+${money(PAY)} · ${list.length} of ${total}`, 3);
    g.events.emit("collect", { kind: "nests", id: n.id, found: list.length, total });
  };

  return {
    get awake() {
      return nests.some((n) => n.awake);
    },
    update(dt) {
      const p = g.player.pos;
      const busy = g.missions.active !== null || g.jobs.active !== null;
      const playing = g.ui.get().screen === "play";
      if (busy) grace = GRACE;
      else if (playing && grace > 0) grace -= dt;
      // whoever borrowed the bar in the meantime (a ticket being written) hands it back even after the nest went quiet
      if (!bar && g.ui.get().progress?.label.startsWith(LABEL)) g.ui.set({ progress: null });
      crowd.begin();
      for (const n of nests) {
        if (n.cleared) continue;
        const d = Math.hypot(p.x - n.x, p.z - n.z);
        if (!n.blip && d < SEEN) {
          n.blip = g.blips.add({ x: n.x, z: n.z, icon: "enemy", label: LABEL, color: PALETTE.pink });
        }
        if (n.awake && (busy || d > LEFT || g.player.health <= 0)) rest(n);
        if (!n.awake && !busy && grace <= 0 && d < WAKE && g.player.health > 0 && !g.player.frozen && playing) {
          n.awake = true;
          n.due = 0.9;
          n.stir = 1;
        }
        if (n.awake) {
          if (n.due > 0) {
            // it swells before it bursts
            n.stir = 1;
            n.due -= dt;
            if (n.due <= 0) release(n);
          } else {
            let left = 0;
            for (const b of bugs.all) if (b.group === n.group) left++;
            show(`${LABEL} · wave ${n.wave + 1} of ${WAVES.length}`, Math.max(0, sizeOf(n.wave) - left), sizeOf(n.wave));
            if (left === 0) {
              n.wave++;
              if (n.wave >= WAVES.length) {
                clear(n);
                continue;
              }
              n.due = 1.6;
            }
          }
        }
        n.stir = damp(n.stir, n.awake ? 0.6 : 0.15, 2, dt);
        n.flash = Math.max(0, n.flash - dt * 3);
        const beat = Math.sin(g.time * (n.awake ? 7 : 2) + n.group);
        const swell = 1 + beat * 0.03 * (1 + n.stir * 2) + (n.due > 0 ? (0.9 - Math.min(0.9, n.due)) * 0.2 : 0);
        if (d > 320) continue;
        crowd.put(n.x, 0, n.z, n.group * 1.3, 0, 0, swell, 1 + beat * 0.05 + n.stir * 0.12, swell, n.flash, 0.3 + n.stir * 0.7 + beat * 0.15, 0, 1, 0, 0, n.group * 0.13);
        light.halo(n.x, 2, n.z, 4.2, PALETTE.pink, 0.35 + n.stir * 0.5 + beat * 0.1);
        light.pool(n.x, 0.22, n.z, 6, PALETTE.pink, 0.45 + n.stir * 0.4);
        // where the quiet ends
        if (!busy && grace <= 0 && d < 90) light.ring(n.x, 0.23, n.z, 8 + beat * 0.15, 0.35, PALETTE.pink, 0.55 * clamp01((90 - d) / 30));
      }
      crowd.end();
    },
    sleep() {
      for (const n of nests) rest(n);
      hide();
    },
    dispose() {
      for (const n of nests) {
        n.blip?.remove();
        if (!n.cleared) g.physics.remove(n.solid);
      }
      hide();
      crowd.dispose();
    },
  };
}
