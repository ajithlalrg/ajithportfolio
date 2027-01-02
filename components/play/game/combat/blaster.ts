/** The blaster: a small pod that hovers at Kit's shoulder, finds the nearest bug ahead, and fires bolts that really fly. */
import * as THREE from "three";
import { PALETTE } from "../config";
import type { Game } from "../types";
import { clamp01, damp, dampAngle, headingTo, turn } from "../util";
import type { Bugs } from "./bugs";
import type { Light } from "./light";
import { Crowd, Shape } from "./material";
import type { Mark, Shots } from "./shots";

const EVERY = 1 / 6;
const RANGE = 45;
/** half of the cone */
const CONE = Math.PI / 6;
/** share of the gauge for one bolt, how soon after a shot it cools and how fast, and the lock when it is full */
const WARM = 0.075;
const COOL_AFTER = 0.2;
const COOL = 0.95;
const LOCK = 1.5;
/** how far off the line of sight a robot or a car may be and still draw the shot, in radians */
const NUDGE = 0.13;

export interface Blaster {
  armed: boolean;
  /** What Kit holds: the blaster itself, another tool (the blaster then only aims for it), or nothing. The belt says. */
  hand: "blaster" | "other" | "none";
  /** Kit's hands are free for a tool this frame: armed, awake, not in a scene, not in a closed vehicle. */
  readonly free: boolean;
  /** what the tool in hand is aimed at, and where its pod floats */
  readonly mark: Mark | null;
  readonly pos: { x: number; y: number; z: number };
  /** 0 cool .. 1 overheated, and whether it is locked until it has cooled */
  readonly heat: number;
  readonly locked: boolean;
  /** More things worth aiming at than bugs: whoever owns them fills the list (the targets of a Bug Bash). */
  readonly extra: Mark[];
  /** Ticket over: the blaster follows what Kit has learnt again. */
  forget(): void;
  update(dt: number, boss: Mark | null): void;
  dispose(): void;
}

/** A stubby pod with two prongs and a lit throat, pointing ahead. */
function pod() {
  const s = new Shape();
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  s.add(new THREE.OctahedronGeometry(0.17), "#f2f0ff", { scale: [0.8, 0.85, 1.35] });
  s.add(box(0.11, 0.11, 0.3), "#23264a", { at: [0, 0, 0.2] });
  for (const x of [-1, 1]) {
    s.add(box(0.035, 0.1, 0.34), PALETTE.sun, { at: [x * 0.105, 0, 0.24], turn: [0, -x * 0.12, 0], glow: 0.2 });
    s.add(box(0.02, 0.03, 0.26), PALETTE.cyan, { at: [x * 0.13, 0.02, 0.2], turn: [0, -x * 0.12, 0], glow: 2 });
  }
  s.add(box(0.07, 0.07, 0.05), PALETTE.cyan, { at: [0, 0, 0.37], glow: 2.8 });
  s.add(box(0.04, 0.14, 0.14), PALETTE.sun, { at: [0, 0.16, -0.08], turn: [-0.4, 0, 0], glow: 0.2 });
  return s.build();
}

export function createBlaster(g: Game, light: Light, shots: Shots, bugs: Bugs, material: THREE.Material): Blaster {
  const crowd = new Crowd(g.scene, pod(), material, 1, "blaster");
  let told: boolean | null = null;
  let free = false;
  let shotAt = -9;
  const extra: Mark[] = [];
  let heat = 0;
  let locked = 0;
  let since = 9;
  let next = 0;
  let kick = 0;
  let yaw = 0;
  let pitch = 0;
  let out = 0;
  let mark: Mark | null = null;
  let seekT = 0;
  let sight = 0;
  const pos = { x: 0, y: 0, z: 0 };
  const soft = { x: 0, y: 0, z: 0 };
  const skipped = new Set<Mark>();

  /** The nearest thing worth shooting inside the cone that is not behind a wall. */
  function seek(boss: Mark | null): Mark | null {
    const p = g.player.pos;
    const view = g.cam.yaw;
    skipped.clear();
    for (let tries = 0; tries < 5; tries++) {
      let best: Mark | null = null;
      let least = RANGE;
      const test = (m: Mark, bias: number) => {
        if (m.dead || skipped.has(m)) return;
        const d = Math.hypot(m.x - p.x, m.z - p.z) + bias;
        if (d >= least || (d > 1.2 && Math.abs(turn(view, headingTo(p.x, p.z, m.x, m.z))) > CONE)) return;
        least = d;
        best = m;
      };
      for (const b of bugs.all) if (b.there > 0.3) test(b, b === mark ? -1.5 : 0);
      if (boss) test(boss, 0);
      for (const m of extra) test(m, m === mark ? -1.5 : 0);
      const found = best as Mark | null;
      if (!found) return null;
      const wall = g.physics.ray(p.x, p.z, found.x, found.z, Math.max(p.y + 1, (p.y + 1.3 + found.y) / 2));
      if (!wall || wall.tag === "monolith") return found;
      skipped.add(found);
    }
    return null;
  }

  /**
   * A little help with the street: the robot or the car nearest the line of sight, when it is within a few degrees.
   * Far less than the help against bugs, so that nobody is shot who was not looked at.
   */
  function nudge() {
    const p = g.player.pos;
    const view = g.cam.yaw;
    let least = NUDGE;
    let found = false;
    const test = (x: number, y: number, z: number, wide: number) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 1.5 || d > 32 || Math.abs(y - p.y - 1) > 3) return;
      const off = Math.abs(turn(view, headingTo(p.x, p.z, x, z))) - Math.atan2(wide, d);
      if (off >= least) return;
      least = off;
      soft.x = x;
      soft.y = y;
      soft.z = z;
      found = true;
    };
    for (const q of g.peds.all) if (q.state !== "down" && q.state !== "ride") test(q.x, (q.y ?? 0) + 1, q.z, 0.3);
    const mine = g.player.vehicle;
    for (const v of g.vehicles.all) if (v !== mine && !v.dead) test(v.x, v.y + 0.7, v.z, v.spec.width * 0.5);
    return found && g.physics.clear(p.x, p.z, soft.x, soft.z, 1.2);
  }

  function fire() {
    const p = g.player;
    const ride = p.vehicle;
    since = 0;
    next = EVERY;
    heat = Math.min(1, heat + WARM);
    let tx: number;
    let ty: number;
    let tz: number;
    if (mark) {
      tx = mark.x;
      ty = mark.y;
      tz = mark.z;
    } else if (nudge()) {
      // no bug about, but a robot or a car almost on the line: the shot goes where the player plainly meant it
      tx = soft.x;
      ty = soft.y;
      tz = soft.z;
    } else {
      // nobody there: straight ahead, a little spread so that a row of bolts does not look ruled
      tx = p.pos.x + Math.sin(g.cam.yaw) * 30;
      ty = p.pos.y + 1.2 + (g.rng() - 0.5) * 0.6;
      tz = p.pos.z + Math.cos(g.cam.yaw) * 30;
    }
    if (!ride) p.aim(tx, tz);
    yaw = headingTo(pos.x, pos.z, tx, tz);
    pitch = Math.atan2(ty - pos.y, Math.hypot(tx - pos.x, tz - pos.z));
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const x = pos.x + s * 0.45;
    const z = pos.z + c * 0.45;
    shots.fire(x, pos.y, z, tx, ty, tz, mark);
    light.flare(x, pos.y, z, 1.1, 0.09, PALETTE.cyan, 2.2);
    light.flare(x, pos.y, z, 0.45, 0.07, "#ffffff", 2.2);
    g.fx.sparks(x, pos.y, z, s, c, 2);
    kick = 1;
    g.cam.shake(0.035);
    g.input.rumble(0.12, 0.3, 45);
    g.audio.sfx("blaster", { x, z, volume: 0.7, rate: 0.94 + g.rng() * 0.12 + heat * 0.15 });
    // the city hears it, but not six times a second
    if (g.time - shotAt > 0.4) {
      shotAt = g.time;
      g.events.emit("shot", { x: p.pos.x, z: p.pos.z, tool: "blaster" });
    }
    if (heat >= 1) {
      locked = LOCK;
      g.audio.sfx("zap", { x, z, volume: 0.6, rate: 0.5 });
      g.fx.smoke(x, pos.y, z, { size: 0.5, rise: 1.5 });
      light.bits(x, pos.y, z, PALETTE.tomato, 10, 3, 0.07);
    }
  }

  const api: Blaster = {
    get armed() {
      return told ?? g.player.can("blaster");
    },
    set armed(on: boolean) {
      told = on;
    },
    hand: "blaster",
    get free() {
      return free;
    },
    get mark() {
      return mark;
    },
    pos,
    get heat() {
      return heat;
    },
    get locked() {
      return locked > 0;
    },
    extra,
    forget() {
      told = null;
    },
    update(dt, boss) {
      const p = g.player;
      const armed = api.armed;
      const ride = p.vehicle;
      free = armed && !p.frozen && p.health > 0 && !g.ui.get().cinematic && (!ride || ride.spec.open === true);
      const ready = free && api.hand !== "none";
      const mine = ready && api.hand === "blaster";

      since += dt;
      next -= dt;
      if (locked > 0) {
        locked -= dt;
        heat = clamp01(locked / LOCK);
        if (locked <= 0) heat = 0;
      } else if (since > COOL_AFTER) heat = Math.max(0, heat - COOL * dt);

      // the pod floats at the right shoulder and swings to where it aims
      out = damp(out, mine ? 1 : 0, 12, dt);
      const hx = Math.sin(p.heading);
      const hz = Math.cos(p.heading);
      const seat = ride?.spec.seat;
      const high = ride ? (seat?.[1] ?? 0.8) + 1.0 : 1.42;
      pos.x = p.pos.x - hz * 0.52 + hx * 0.1;
      pos.y = p.pos.y + high + Math.sin(g.time * 2.4) * 0.035;
      pos.z = p.pos.z + hx * 0.52 + hz * 0.1;

      if (ready) {
        seekT -= dt;
        if (seekT <= 0 || (mark && mark.dead)) {
          seekT = 0.08;
          const before = mark;
          mark = seek(boss);
          if (mark !== before) sight = 0;
        }
        // one press is always a shot, even one shorter than a frame
        if (mine && locked <= 0 && next <= 0 && (g.input.held("fire") || g.input.pressed("fire"))) fire();
      } else mark = null;

      if (since > 0.4) {
        yaw = dampAngle(yaw, mark ? headingTo(pos.x, pos.z, mark.x, mark.z) : p.heading, 10, dt);
        pitch = damp(pitch, 0, 8, dt);
      }
      kick = Math.max(0, kick - dt * 9);
      crowd.begin();
      if (out > 0.02) {
        const back = kick * 0.14;
        crowd.put(pos.x - Math.sin(yaw) * back, pos.y, pos.z - Math.cos(yaw) * back, yaw, -pitch - kick * 0.25, 0, out * 1.15, out * 1.15, out * 1.15, 0, locked > 0 ? 0 : heat, 0, 1);
        if (locked > 0) light.halo(pos.x, pos.y, pos.z, 0.5, PALETTE.tomato, 0.9 * (0.6 + 0.4 * Math.sin(g.time * 30)));
        else light.halo(pos.x + Math.sin(yaw) * 0.4, pos.y, pos.z + Math.cos(yaw) * 0.4, 0.3, PALETTE.cyan, 0.35 + heat);
      }
      crowd.end();

      if (mark && !mark.dead) {
        sight = Math.min(1, sight + dt * 7);
        const d = Math.hypot(mark.x - g.camera.position.x, mark.z - g.camera.position.z);
        const size = Math.min(0.75 + d * 0.016, 0.1 + d * 0.1) * (2 - sight);
        light.sight(mark.x, mark.y, mark.z, size, (1 - sight) * 1.2, locked > 0 ? PALETTE.tomato : "#a8f6ff", 1.3 * sight);
      }
    },
    dispose() {
      crowd.dispose();
    },
  };
  return api;
}
