/**
 * One running side job: what it put into the world and onto the HUD, and how all of it goes again. Every job is given
 * a Run, builds on it, and ends it; nothing a job makes outlives its Run, except rivals and passengers that are let
 * go politely (see Leavers).
 */
import { WORDS } from "../config";
import type { Blip, BlipIcon, Driver, Game, Ped, Vec2, Vehicle } from "../types";
import type { Gate, GateOptions } from "./gates";
import type { Kit } from "./kit";
import type { Ring, RingOptions } from "./rings";

export interface Run {
  readonly g: Game;
  readonly kit: Kit;
  readonly leavers: Leavers;
  readonly id: string;
  readonly title: string;
  readonly over: boolean;
  /** The vehicle the job is done in: being out of it for longer than patience seconds ends the job. */
  vehicle: Vehicle | null;
  patience: number;
  /** what the plate says when the job is called off, for a job that has paid along the way */
  summary: (() => string) | null;
  /** Runs every frame until the job ends, or until the returned function is called. */
  each(fn: (dt: number) => void): () => void;
  undo(fn: () => void): void;
  objective(text: string, sub?: string): void;
  progress(label: string, value: number, max: number): void;
  noProgress(): void;
  /** Shows the clock on the HUD; time() moves its digits. */
  clock(label: string, opts?: { countUp?: boolean; danger?: boolean }): void;
  time(seconds: number): void;
  /** Where to go next: the GPS line and the arrow over Kit. */
  guide(to: Vec2 | null, label?: string): void;
  ring(x: number, z: number, opts: RingOptions): Ring;
  gate(x: number, z: number, heading: number, opts: GateOptions): Gate;
  blip(x: number, z: number, icon: BlipIcon, label?: string, pin?: boolean): Blip;
  /** The job is done: everything goes. The job itself says how it went. */
  end(): void;
  /** The job is off, without pay. */
  quit(why: string): void;
  /** Called by the owner each frame. */
  step(dt: number): void;
}

/** seconds the key must be held to call a job off */
const HOLD = 1;
const ROAD = 16;

export function createRun(g: Game, kit: Kit, leavers: Leavers, id: string, title: string, ended: (run: Run, why: string | null) => void): Run {
  const steps = new Set<(dt: number) => void>();
  const undos: (() => void)[] = [];
  let over = false;
  let backT = 0;
  let outT = 0;
  let warned = 0;
  let goal: Vec2 | null = null;
  let goalLabel: string | undefined;
  /** what the GPS was given by this job: anything else there is somebody else's */
  let mine: Vec2 | null = null;
  let told = "";
  let bar = "";
  let clocked = "";
  /** the objective that is hidden while Kit is out of the vehicle */
  let text = "";
  let sub: string | undefined;
  let lost: Blip | null = null;

  const show = (t: string, s?: string) => {
    const key = `${t}|${s ?? ""}`;
    if (key === told) return;
    told = key;
    g.ui.set({ objective: { text: t, sub: s } });
  };
  const steer = () => {
    const to = lost ?? goal;
    kit.point(to);
    if (!to) {
      if (mine && g.nav.dest === mine) g.nav.set(null);
      mine = null;
      return;
    }
    const p = g.player.pos;
    // the GPS lets go of a place once it is reached: only a place still ahead is worth a line
    if (Math.hypot(to.x - p.x, to.z - p.z) < ROAD) return;
    if (mine && g.nav.dest === mine && Math.abs(mine.x - to.x) + Math.abs(mine.z - to.z) < 2) return;
    g.nav.set(to, lost ? undefined : goalLabel);
    mine = g.nav.dest;
  };

  const run: Run = {
    g,
    kit,
    leavers,
    id,
    title,
    vehicle: null,
    patience: 5,
    summary: null,
    get over() {
      return over;
    },
    each(fn) {
      steps.add(fn);
      return () => void steps.delete(fn);
    },
    undo: (fn) => void undos.push(fn),
    objective(t, s) {
      text = t;
      sub = s;
      if (!lost) show(t, s);
    },
    progress(label, value, max) {
      const key = `${label}|${Math.round(value)}|${max}`;
      if (key === bar) return;
      bar = key;
      g.ui.set({ progress: { label, value: Math.round(value), max } });
    },
    noProgress() {
      if (!bar) return;
      bar = "";
      g.ui.set({ progress: null });
    },
    clock(label, opts = {}) {
      const key = `${label}|${opts.countUp ?? false}|${opts.danger ?? false}`;
      if (key === clocked) return;
      clocked = key;
      g.ui.set({ timer: { label, countUp: opts.countUp, danger: opts.danger } });
    },
    time(seconds) {
      g.ui.fast.timer = Math.max(0, seconds);
    },
    guide(to, label) {
      goal = to ? { x: to.x, z: to.z } : null;
      goalLabel = label;
      steer();
    },
    ring(x, z, opts) {
      const ring = kit.rings.add(x, z, opts);
      undos.push(() => ring.remove());
      return ring;
    },
    gate(x, z, heading, opts) {
      const gate = kit.gates.add(x, z, heading, opts);
      undos.push(() => gate.remove());
      return gate;
    },
    blip(x, z, icon, label, pin) {
      const blip = g.blips.add({ x, z, icon, label, pin });
      undos.push(() => blip.remove());
      return blip;
    },
    end() {
      close(null);
    },
    quit(why) {
      close(why);
    },
    step(dt) {
      // held, not tapped: a key pressed by mistake in a menu must not throw a good run away
      backT = g.input.held("back") ? backT + g.realDt : 0;
      if (backT > HOLD) return run.quit("Called off");
      const v = run.vehicle;
      if (v) {
        const out = g.player.vehicle !== v;
        if (out) {
          outT += dt;
          const left = Math.ceil(run.patience - outT);
          if (!lost) {
            lost = g.blips.add({ x: v.x, z: v.z, icon: "vehicle", label: v.spec.name, pin: true });
            warned = 0;
          }
          lost.x = v.x;
          lost.z = v.z;
          if (left !== warned) {
            warned = left;
            show(`Back to the ${v.spec.name}`, `${Math.max(0, left)} s`);
          }
          if (outT > run.patience) return run.quit("Left the wheel");
        } else if (lost) {
          outT = 0;
          lost.remove();
          lost = null;
          show(text, sub);
        }
      }
      steer();
      for (const fn of steps) {
        fn(dt);
        if (over) return;
      }
    },
  };
  function close(why: string | null) {
    if (over) return;
    over = true;
    steps.clear();
    for (const fn of undos.splice(0).reverse()) {
      try {
        fn();
      } catch (err) {
        g.warn(`job ${id}`, err);
      }
    }
    lost?.remove();
    lost = null;
    goal = null;
    steer();
    kit.clear();
    g.ui.set({ objective: null, progress: null, timer: null });
    g.ui.fast.timer = 0;
    ended(run, why);
  }
  return run;
}

/** Three, two, one, go. Kit waits for it, and "skip" goes at once when nobody else is on the line. */
export function countdown(run: Run, go: () => void, opts: { skip?: boolean; sub?: string } = {}) {
  const g = run.g;
  const STEP = 0.62;
  let left = 3;
  let t = 0;
  g.player.frozen = true;
  const free = () => {
    g.player.frozen = false;
  };
  run.undo(free);
  const say = () => {
    g.ui.banner("info", String(left), opts.sub, 0.7);
    g.audio.sfx("countdown");
  };
  say();
  const stop = run.each((dt) => {
    t += dt;
    const skip = opts.skip !== false && t + (3 - left) * STEP > 0.25 && g.input.pressed("skip");
    if (t < STEP && !skip) return;
    t = 0;
    left = skip ? 0 : left - 1;
    if (left > 0) return say();
    stop();
    free();
    g.ui.banner("info", "Go", undefined, 0.9);
    g.audio.sfx("go");
    go();
  });
}

/**
 * Keeps a circle of streets empty for as long as the job runs: the traffic stays out, and the patrol cars, which are
 * not the traffic's, are sent home as they turn up (out of sight, or far enough not to be missed).
 */
export function keepClear(run: Run, x: number, z: number, r: number) {
  const g = run.g;
  const sweep = (all: boolean) => {
    if (g.heat.level >= 1) return;
    const p = g.player.pos;
    for (let i = g.vehicles.all.length - 1; i >= 0; i--) {
      const v = g.vehicles.all[i];
      if (!v?.tags.has("police") || v === g.player.vehicle || Math.hypot(v.x - x, v.z - z) > r + 12) continue;
      if (all || Math.hypot(v.x - p.x, v.z - p.z) > 40) v.remove();
    }
  };
  g.traffic.clear(x, z, r);
  sweep(true);
  let wait = 18;
  let look = 0;
  run.each((dt) => {
    wait -= dt;
    look -= dt;
    if (look <= 0) {
      look = 0.25;
      sweep(false);
    }
    if (wait > 0) return;
    wait = 18;
    g.traffic.clear(x, z, r);
  });
}

/** Rivals and passengers whose job is over: they drive or walk on, and are taken away once nobody is looking. */
export interface Leavers {
  vehicle(v: Vehicle, driver: Driver | null): void;
  ped(p: Ped): void;
  update(dt: number): void;
  /** All of them go now: a ticket needs the stage. */
  clear(): void;
  dispose(): void;
  readonly count: number;
}
export function createLeavers(g: Game): Leavers {
  interface One {
    v: Vehicle | null;
    d: Driver | null;
    p: Ped | null;
    t: number;
  }
  const list: One[] = [];
  let wait = 0;
  const drop = (o: One) => {
    o.d?.release();
    o.v?.remove();
    o.p?.remove();
  };
  /** Behind the camera, or far off. */
  const unseen = (x: number, z: number) => {
    const c = g.camera.position;
    const e = g.camera.matrixWorld.elements;
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    return d > 130 || (d > 12 && dx * e[8] + dz * e[10] > d * 0.1);
  };
  const off = g.events.on("vehicle:removed", ({ vehicle }) => {
    const i = list.findIndex((o) => o.v === vehicle);
    if (i >= 0) list.splice(i, 1);
  });
  const api: Leavers = {
    get count() {
      return list.length;
    },
    vehicle: (v, d) => void list.push({ v, d, p: null, t: 0 }),
    ped: (p) => void list.push({ v: null, d: null, p, t: 0 }),
    update(dt) {
      if (!list.length) return;
      for (const o of list) o.t += dt;
      wait -= dt;
      if (wait > 0) return;
      wait = 0.3;
      for (let i = list.length - 1; i >= 0; i--) {
        const o = list[i];
        const at = o.v ?? o.p;
        if (!at) continue;
        // the player may have taken a rival's car: it is theirs then
        if (o.v && o.v === g.player.vehicle) {
          list.splice(i, 1);
          continue;
        }
        if (o.t < 30 && !(o.t > 2.5 && unseen(at.x, at.z))) continue;
        list.splice(i, 1);
        drop(o);
      }
    },
    clear() {
      const all = list.splice(0);
      for (const o of all) if (!o.v || o.v !== g.player.vehicle) drop(o);
    },
    dispose() {
      api.clear();
      off();
    },
  };
  return api;
}

/** Why a job ended, in the game's own words. */
export const WHY = { water: WORDS.water, wreck: WORDS.wrecked, down: WORDS.down, caught: WORDS.caught };

/** How far it is by road. */
export function roadLength(g: Game, ax: number, az: number, bx: number, bz: number) {
  const way = g.world.roads.route(ax, az, bx, bz);
  let sum = 0;
  for (let i = 1; i < way.length; i++) sum += Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z);
  return sum || Math.hypot(bx - ax, bz - az) * 1.3;
}
