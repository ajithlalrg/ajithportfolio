/**
 * One run of one mission: what a script works with (MissionCtx), and the list of everything it made, so that all of
 * it can be taken away again when the mission ends, however it ends.
 */
import { PALETTE } from "../config";
import type { Blip, Driver, Enemy, Game, Marker, MissionCtx, MissionDef, Ped, Pose, Timer, Vehicle, VehicleKind } from "../types";
import { seeded } from "../util";
import type { Beacon, Beacons } from "./marker";

/**
 * Thrown into every wait that is still pending when a mission ends. The runner swallows it, so a script simply stops
 * at the line where it was waiting. Scripts must not catch it.
 */
export const STOP = Symbol("mission over");

/** Where a failed mission picks up again. */
export interface Checkpoint {
  name: string;
  pose: Pose;
  /** how high the player stood, on foot: a ledge or a roof to be put back on */
  y?: number;
  /** which of the script's own vehicles the player was driving, by the order they were made in: -1 for none */
  slot: number;
  /** what the player was driving, when it was not one of the script's own */
  kind: VehicleKind | null;
  color?: string;
}

/** Scenery that outlives a passed mission until the player has left it: how to take it away, and what keeps it alive. */
export interface Stay {
  undo: () => void;
  each?: (dt: number) => void;
}

export interface Run {
  readonly def: MissionDef;
  readonly ctx: MissionCtx;
  /** the script has been stopped: nothing it waits for will ever come */
  readonly over: boolean;
  readonly checkpoint: Checkpoint | null;
  /** what ends the mission by itself: the script can switch either off with m.allow() */
  readonly rules: { down: boolean; wreck: boolean };
  /** the mission vehicle the player last drove */
  ride: Vehicle | null;
  owns(v: Vehicle): boolean;
  update(dt: number): void;
  /** Stops the script. What it made stays where it is until clear(). */
  stop(): void;
  /** Takes the mission's last line off the screen, when it is cut short: a line left hanging reads as if it still counted. */
  hush(): void;
  /** Takes away everything the mission made. keep: one vehicle to leave in the world. */
  clear(keep?: Vehicle | null): void;
  /** On a pass, before clear(): hands over the scenery that is to stay for now. The caller takes it away later. */
  leave(): Stay[];
}

type Wait = { left: number; done: () => void };
type Test = { test: () => boolean; done: () => void; fail: (err: unknown) => void };
type Clock = { left: number; up: boolean; label?: string; danger: boolean; beep: number; reason: string; onEnd?: () => void; api: Timer };

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/**
 * from: the checkpoint to pick up at, after a failure.
 * fail: ends the mission as failed (the runner shows the panel).
 */
export function createRun(g: Game, beacons: Beacons, def: MissionDef, from: Checkpoint | null, fail: (run: Run, reason: string) => void): Run {
  let over = false;
  let checkpoint = from;
  const rules = { down: true, wreck: true };

  const pending = new Set<() => void>();
  const waits: Wait[] = [];
  const tests: Test[] = [];
  const loops: ((dt: number) => void)[] = [];
  const clocks: Clock[] = [];
  const undo: (() => void)[] = [];
  const stays: Stay[] = [];

  const markers: { marker: Marker; beacon: Beacon; blip: Blip; label?: string }[] = [];
  /** the marker the GPS points at, when it is one of ours */
  let guided: Marker | null = null;
  const vehicles: Vehicle[] = [];
  /** rides that wait for the player: until somebody takes one it cannot be shot or rammed to bits, or the ticket would have nothing left to ask for */
  const waiting = new Set<Vehicle>();
  /**
   * The fresh ride a second try begins in, and for how long it is still looked after: it stands where the last one
   * was wrecked a moment ago, and that one's blast would otherwise leave it one bump from burning.
   */
  let mended: Vehicle | null = null;
  let mending = 0;
  /** the script's vehicles in the order it made them: a checkpoint remembers the player's by its place here */
  let made = 0;
  const slots: Vehicle[] = [];
  const peds: Ped[] = [];
  const enemies: Enemy[] = [];
  const drivers: Driver[] = [];
  const blips: Blip[] = [];
  /** how many cutscenes of ours hold the player still */
  let holding = 0;
  let shownProgress = "";
  /** the last line said, so that it can be taken down with the mission */
  let spoken = "";

  const alive = () => {
    if (over) throw STOP;
  };
  /** Makes a wait end with STOP when the mission does, whatever it was waiting for. */
  const guard = <T>(inner: Promise<T>): Promise<T> => {
    const out = new Promise<T>((resolve, reject) => {
      if (over) {
        reject(STOP);
        return;
      }
      const stop = () => reject(STOP);
      pending.add(stop);
      inner.then(
        (value) => {
          pending.delete(stop);
          resolve(value);
        },
        (err) => {
          pending.delete(stop);
          reject(err);
        },
      );
    });
    // a line said without waiting for it must not count as an error nobody handled when the mission ends
    out.catch(() => {});
    return out;
  };
  const safely = (where: string, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      if (err !== STOP) g.warn(`mission ${def.id} ${where}`, err);
    }
  };

  const showClock = () => {
    const top = clocks[clocks.length - 1];
    if (!top) {
      g.ui.set({ timer: null });
      return;
    }
    g.ui.fast.timer = Math.max(0, top.left);
    g.ui.set({ timer: { label: top.label, danger: top.danger, countUp: top.up } });
  };
  const addClock = (seconds: number, up: boolean, label: string | undefined, reason: string, onEnd?: () => void): Timer => {
    alive();
    const clock: Clock = {
      left: seconds,
      up,
      label,
      danger: !up && seconds < 10,
      beep: 6,
      reason,
      onEnd,
      api: {
        get seconds() {
          return Math.max(0, clock.left);
        },
        add(more) {
          clock.left += more;
          clock.beep = 6;
        },
        stop() {
          const i = clocks.indexOf(clock);
          if (i < 0) return;
          clocks.splice(i, 1);
          if (!over) showClock();
        },
      },
    };
    clocks.push(clock);
    showClock();
    return clock.api;
  };

  const ctx: MissionCtx = {
    g,
    rng: seeded(hash(def.id)),
    say(speaker, text, seconds) {
      alive();
      g.audio.sfx("message");
      spoken = text;
      return guard(g.ui.subtitle(speaker, text, seconds));
    },
    objective(text, sub) {
      alive();
      const now = g.ui.get().objective;
      if (now && now.text === text && now.sub === sub) return;
      g.ui.set({ objective: { text, sub } });
    },
    progress(label, value, max) {
      alive();
      // scripts may call this every frame: the HUD only hears of it when something changed
      const key = `${label}|${value}|${max}`;
      if (key === shownProgress) return;
      shownProgress = key;
      g.ui.set({ progress: { label, value, max } });
    },
    marker(x, z, opts = {}) {
      alive();
      const radius = opts.radius ?? 4;
      const color = opts.color ?? PALETTE.cyan;
      const beacon = beacons.add(x, z, { radius, color, tall: opts.tall ?? true, height: 80 });
      const blip = g.blips.add({ x, z, icon: opts.icon ?? "target", color, label: opts.label, pin: true });
      const entry = { marker: null as unknown as Marker, beacon, blip, label: opts.label };
      const marker: Marker = {
        x,
        z,
        radius,
        move(nx, nz) {
          marker.x = blip.x = nx;
          marker.z = blip.z = nz;
          beacon.move(nx, nz);
          if (guided === marker) g.nav.set(marker, opts.label);
        },
        remove() {
          const i = markers.indexOf(entry);
          if (i < 0) return;
          markers.splice(i, 1);
          // it opens out as it goes when the player is standing in it: that is how a gate says "got it"
          const p = g.player.pos;
          beacon.remove(Math.hypot(p.x - marker.x, p.z - marker.z) < radius + 6);
          blip.remove();
          if (guided !== marker) return;
          const last = markers[markers.length - 1];
          guided = last ? last.marker : null;
          g.nav.set(guided, last?.label);
        },
      };
      entry.marker = marker;
      markers.push(entry);
      guided = marker;
      g.nav.set(marker, opts.label);
      return marker;
    },
    reach(target, opts = {}) {
      alive();
      const own = "radius" in target ? target.radius : 4;
      const r = opts.radius ?? own;
      const want = opts.inVehicle;
      return ctx.until(() => {
        const p = g.player;
        const dx = p.pos.x - target.x;
        const dz = p.pos.z - target.z;
        if (dx * dx + dz * dz > r * r) return false;
        if (opts.onFoot && p.mode !== "foot") return false;
        if (want === true && p.mode !== "vehicle") return false;
        if (typeof want === "object" && p.vehicle !== want) return false;
        return !opts.stop || Math.abs(p.speed) < 1.5;
      });
    },
    countdown(seconds, opts = {}) {
      return addClock(seconds, false, opts.label, opts.reason ?? "Out of time.", opts.onEnd);
    },
    stopwatch(label) {
      return addClock(0, true, label, "");
    },
    wait(seconds) {
      alive();
      return guard(new Promise<void>((done) => waits.push({ left: seconds, done })));
    },
    until(test) {
      alive();
      return guard(new Promise<void>((done, broke) => tests.push({ test, done, fail: broke })));
    },
    race(...all) {
      alive();
      return guard(new Promise<number>((resolve, reject) => all.forEach((one, i) => one.then(() => resolve(i), reject))));
    },
    each(fn) {
      alive();
      loops.push(fn);
      return () => {
        const i = loops.indexOf(fn);
        if (i >= 0) loops.splice(i, 1);
      };
    },
    vehicle(kind, at, opts = {}) {
      alive();
      const slot = made++;
      // after a failure the vehicle the player was driving comes back where the checkpoint was, with the player in it
      const resume = from !== null && from.slot === slot;
      const pose = resume ? from.pose : at;
      const v = g.vehicles.spawn(kind, pose.x, pose.z, pose.heading, { color: opts.color, tags: ["mission", ...(opts.tags ?? [])] });
      vehicles.push(v);
      slots[slot] = v;
      if (!resume) waiting.add(v);
      if (resume) {
        g.player.enter(v, true);
        run.ride = v;
        mended = v;
        mending = 1.5;
      }
      return v;
    },
    ped(at, opts = {}) {
      alive();
      const p = g.peds.spawn(at.x, at.z, { color: opts.color, scripted: true, heading: at.heading });
      peds.push(p);
      return p;
    },
    enemy(kind, x, z, opts) {
      alive();
      const e = g.combat.spawn(kind, x, z, opts);
      enemies.push(e);
      return e;
    },
    driver(v, plan, aggression) {
      alive();
      const d = g.traffic.drive(v, plan, aggression);
      drivers.push(d);
      return d;
    },
    blip(x, z, icon, label) {
      alive();
      const b = g.blips.add({ x, z, icon, label, pin: true });
      blips.push(b);
      return b;
    },
    cutscene(shots) {
      alive();
      // the camera is asked first: it remembers how the player was before the scene, and puts that back after it
      const scene = g.cam.cutscene(shots);
      // nobody walks off, and nothing hurts, while the view is elsewhere
      const p = g.player;
      if (holding++ === 0) p.frozen = p.safe = true;
      let held = true;
      const release = () => {
        if (!held) return;
        held = false;
        if (--holding === 0) p.frozen = p.safe = false;
      };
      const shown = guard(scene).finally(release);
      shown.catch(() => {});
      return shown;
    },
    fail(reason) {
      if (!over) fail(run, reason);
      throw STOP;
    },
    onEnd(fn) {
      alive();
      undo.push(fn);
    },
    checkpoint(name) {
      alive();
      const p = g.player;
      const v = p.vehicle;
      const slot = v ? slots.indexOf(v) : -1;
      checkpoint = {
        name,
        pose: v ? { x: v.x, z: v.z, heading: v.heading } : { x: p.pos.x, z: p.pos.z, heading: p.heading },
        y: v ? undefined : p.pos.y,
        slot,
        kind: v && slot < 0 ? v.kind : null,
        color: v?.color,
      };
    },
    get lastCheckpoint() {
      return checkpoint?.name ?? null;
    },
    allow(what) {
      rules[what] = false;
    },
    onLeave(fn, each) {
      alive();
      stays.push({ undo: fn, each });
    },
  };

  const run: Run = {
    def,
    ctx,
    get over() {
      return over;
    },
    get checkpoint() {
      return checkpoint;
    },
    rules,
    ride: null,
    owns: (v) => vehicles.includes(v),
    update(dt) {
      if (over) return;
      for (let i = waits.length - 1; i >= 0; i--) {
        const w = waits[i];
        w.left -= dt;
        if (w.left > 0) continue;
        waits.splice(i, 1);
        w.done();
      }
      for (let i = tests.length - 1; i >= 0 && !over; i--) {
        const t = tests[i];
        let yes = false;
        try {
          yes = t.test();
        } catch (err) {
          tests.splice(i, 1);
          t.fail(err);
          continue;
        }
        if (!yes) continue;
        tests.splice(i, 1);
        t.done();
      }
      for (let i = loops.length - 1; i >= 0 && !over; i--) {
        const fn = loops[i];
        try {
          fn(dt);
        } catch (err) {
          if (err === STOP) continue;
          // a loop that breaks is dropped, so that it does not break again sixty times a second
          loops.splice(i, 1);
          g.warn(`mission ${def.id} each`, err);
        }
      }
      for (let i = clocks.length - 1; i >= 0 && !over; i--) {
        const c = clocks[i];
        const top = i === clocks.length - 1;
        if (c.up) {
          c.left += dt;
          if (top) g.ui.fast.timer = c.left;
          continue;
        }
        c.left -= dt;
        if (top) g.ui.fast.timer = Math.max(0, c.left);
        const danger = c.left < 10;
        if (danger !== c.danger) {
          c.danger = danger;
          if (top) showClock();
        }
        // one beep as each of the last five seconds begins
        const whole = Math.ceil(c.left);
        if (whole < c.beep && whole >= 1 && whole <= 5) {
          c.beep = whole;
          g.audio.sfx("countdown");
        }
        if (c.left > 0) continue;
        clocks.splice(i, 1);
        showClock();
        if (c.onEnd) safely("countdown", c.onEnd);
        else fail(run, c.reason);
      }
      for (const s of stays) {
        if (!s.each) continue;
        try {
          s.each(dt);
        } catch (err) {
          s.each = undefined;
          g.warn(`mission ${def.id} scenery`, err);
        }
      }
      // the player's ride, for the rule that losing it ends the mission
      const v = g.player.vehicle;
      if (mended && mending > 0) {
        mending -= dt;
        if (!mended.dead && mended.health < mended.spec.health) mended.health = mended.spec.health;
      }
      for (const w of waiting) {
        if (w.dead || w.driver !== "none" || w === v) waiting.delete(w);
        else if (w.health < w.spec.health) w.health = w.spec.health;
      }
      if (v && v !== run.ride && vehicles.includes(v)) run.ride = v;
    },
    stop() {
      if (over) return;
      over = true;
      for (const reject of [...pending]) reject();
      pending.clear();
      waits.length = tests.length = loops.length = clocks.length = 0;
    },
    hush() {
      if (spoken && g.ui.get().subtitle?.text === spoken) g.ui.set({ subtitle: null });
      spoken = "";
    },
    leave() {
      return stays.splice(0);
    },
    clear(keep = null) {
      run.stop();
      for (const fn of undo.splice(0).reverse()) safely("onEnd", fn);
      for (const s of stays.splice(0).reverse()) safely("onLeave", s.undo);
      for (const m of markers.splice(0)) {
        m.beacon.remove();
        m.blip.remove();
      }
      if (guided) g.nav.set(null);
      guided = null;
      for (const b of blips.splice(0)) b.remove();
      for (const d of drivers.splice(0)) safely("driver", () => d.release());
      for (const p of peds.splice(0)) safely("ped", () => p.remove());
      for (const e of enemies.splice(0)) safely("enemy", () => !e.dead && e.remove());
      for (const v of vehicles.splice(0)) {
        if (v === keep) {
          v.tags.delete("mission");
          continue;
        }
        safely("vehicle", () => {
          if (g.player.vehicle === v) g.player.exit(true);
          v.remove();
        });
      }
      if (holding > 0) {
        holding = 0;
        // a scene of ours that is still playing ends with the mission: an empty scene is how the camera is told to stop
        void g.cam.cutscene([]).catch(() => {});
        g.player.frozen = g.player.safe = false;
      }
      g.ui.set({ objective: null, progress: null, timer: null });
    },
  };

  // a checkpoint taken in a car from the street: a fresh one of its kind stands in for it
  if (from && from.slot < 0 && from.kind) {
    safely("resume", () => {
      const v = g.vehicles.spawn(from.kind as VehicleKind, from.pose.x, from.pose.z, from.pose.heading, { color: from.color, tags: ["mission"] });
      vehicles.push(v);
      g.player.enter(v, true);
      mended = v;
      mending = 1.5;
    });
  }
  return run;
}
