/** Small things the mission scripts share: what to press, gates to pass through, finding a clear place to park. */
import { PALETTE, WORDS } from "../config";
import type { Blip, Enemy, Game, InputApi, MissionCtx, Pose, Vec2, Vehicle } from "../types";
import { turn } from "../util";

/** the game's own word for the boost, as something one does */
const OVERCLOCK = WORDS.boost.toLowerCase();
export type Hint = "move" | "run" | "jump" | "enter" | "drive" | "handbrake" | "boost" | "punch" | "hold" | "fire";
const HINTS: Record<InputApi["device"], Record<Hint, string>> = {
  keyboard: {
    move: "W A S D to walk · the mouse looks around",
    run: "Hold Shift to run",
    jump: "Space to jump",
    enter: "F to get on",
    drive: "W to go · S to brake · A and D to steer",
    handbrake: "Space is the handbrake: tap it going into a tight turn",
    boost: `Hold Shift to ${OVERCLOCK}`,
    punch: "Q to punch · Space to jump",
    hold: "Hold F",
    fire: "Click or K to fire",
  },
  gamepad: {
    move: "Left stick to walk · right stick to look around",
    run: "Hold the right bumper to run",
    jump: "A to jump",
    enter: "Y to get on",
    drive: "Right trigger to go · left trigger to brake · left stick to steer",
    handbrake: "A is the handbrake: tap it going into a tight turn",
    boost: `Hold the right bumper to ${OVERCLOCK}`,
    punch: "X to punch · A to jump",
    hold: "Hold Y",
    fire: "Right trigger to fire",
  },
  touch: {
    move: "Left thumb to walk · drag on the right to look around",
    run: "Hold Run to run",
    jump: "Tap Jump",
    enter: "Tap the prompt to get on",
    drive: "Hold Gas to go · left thumb to steer",
    handbrake: "Drift is the handbrake: tap it going into a tight turn",
    boost: `Hold Boost to ${OVERCLOCK}`,
    punch: "Tap Punch · tap Jump",
    hold: "Tap the prompt",
    fire: "Hold Fire to shoot",
  },
};
/** One line that teaches a control, in the words of whatever the player is holding. */
export const hint = (g: Game, what: Hint) => HINTS[g.input.device][what];

/**
 * The first of the places tried around (x, z) where a circle of radius r stands clear of walls and water.
 * offsets are [east, south] in metres, in order of preference: the first one is the answer when none is clear.
 */
export function clearSpot(g: Game, x: number, z: number, r: number, offsets: [number, number][]): Vec2 {
  const probe = { x: 0, z: 0 };
  for (const [dx, dz] of offsets) {
    probe.x = x + dx;
    probe.z = z + dz;
    if (g.world.isWater(probe.x, probe.z)) continue;
    if (!g.physics.resolve(probe, r, 0, 0.2)) return { x: x + dx, z: z + dz };
  }
  return { x: x + offsets[0][0], z: z + offsets[0][1] };
}

export interface GateOptions {
  radius?: number;
  color?: string;
  label?: string;
  /** only this vehicle counts */
  vehicle?: Vehicle;
  onFoot?: boolean;
  /** the player must come to a stop in it */
  stop?: boolean;
}
/** A ring to pass through: it shows, waits for the player, and goes with a chime and a puff of its own colour. */
export async function gate(m: MissionCtx, x: number, z: number, opts: GateOptions = {}): Promise<void> {
  const g = m.g;
  const color = opts.color ?? PALETTE.cyan;
  const ring = m.marker(x, z, { radius: opts.radius ?? 6, color, label: opts.label });
  await m.reach(ring, { inVehicle: opts.vehicle, onFoot: opts.onFoot, stop: opts.stop });
  ring.remove();
  g.audio.sfx("checkpoint");
  g.fx.burst(x, g.world.ground(x, z) + 1.2, z, color, 20);
}

/**
 * Keeps the objective honest while a mission is about one vehicle: when the player is out of it, the objective says
 * to get back in and the map shows where it is.
 */
export function rideObjective(m: MissionCtx, v: Vehicle, back: string) {
  let text = "";
  let sub: string | undefined;
  let out = false;
  let blip: Blip | null = null;
  const show = () => {
    if (out) m.objective(back);
    else if (text) m.objective(text, sub);
  };
  m.each(() => {
    const now = m.g.player.vehicle !== v;
    if (blip) {
      blip.x = v.x;
      blip.z = v.z;
    }
    if (now === out) return;
    out = now;
    if (out) blip = m.blip(v.x, v.z, "vehicle", v.spec.name);
    else {
      blip?.remove();
      blip = null;
    }
    show();
  });
  return {
    set(next: string, nextSub?: string) {
      text = next;
      sub = nextSub;
      show();
    },
  };
}

export const poseOf = (x: number, z: number, heading: number): Pose => ({ x, z, heading });

/**
 * Stands the player on something above the street: a ledge, a deck, a roof. The plain teleport puts them on the
 * ground; this lifts them onto whatever solid thing is there at that height (it must exist already).
 */
export function standOn(g: Game, x: number, y: number, z: number, heading: number) {
  if (g.player.vehicle) g.player.exit(true);
  g.player.teleport(x, z, heading);
  if (y > g.player.pos.y + 0.3) g.player.pos.y = y + 0.02;
}

export interface SwitchOptions {
  /** how near the player must stand, and how far above or below their feet the switch may be */
  radius?: number;
  y?: number;
  /** seconds the key must be held */
  seconds?: number;
  /** called every frame with 0..1, for a light that fills up */
  onCharge?: (k: number) => void;
}
/**
 * A switch to be held: standing at it, the prompt shows, and holding the interact key fills it (on a touch screen,
 * where a prompt can only be tapped, each tap fills a third). Letting go lets it run back down. Resolves when full.
 */
export function holdSwitch(m: MissionCtx, label: string, x: number, z: number, opts: SwitchOptions = {}): Promise<void> {
  const g = m.g;
  const radius = opts.radius ?? 1.8;
  const seconds = opts.seconds ?? 1.1;
  let charge = 0;
  let tick = 0;
  /** seconds for which a tap holds what it gave: taps a moment apart add up, as a held key does */
  let grace = 0;
  const tap = () => {
    charge += seconds / 3;
    grace = 0.7;
  };
  const stop = m.each((dt) => {
    const p = g.player.pos;
    const near = g.player.mode === "foot" && Math.hypot(p.x - x, p.z - z) < radius && (opts.y === undefined || Math.abs(p.y - opts.y) < 1.2);
    grace -= dt;
    if (near) {
      g.interact.offer(label, tap, 12);
      if (g.input.held("interact")) {
        charge += dt;
        tick -= dt;
        if (tick <= 0) {
          tick = 0.16;
          g.audio.sfx("click", { rate: 0.8 + (charge / seconds) * 0.9, volume: 0.5 });
        }
      } else if (grace <= 0) charge = Math.max(0, charge - dt * 0.8);
    } else charge = Math.max(0, charge - dt * 2);
    opts.onCharge?.(Math.min(1, charge / seconds));
  });
  const full = m.until(() => charge >= seconds).then(stop);
  // a switch nobody waits at must not count as an error when the mission ends
  full.catch(() => {});
  return full;
}

/**
 * Scenery the player may still be standing on when the ticket ships: it is taken away at once when the ticket fails
 * or is dropped, but after a pass only when the player has left. each keeps it alive (lights, moving parts) until then.
 */
export function scenery(m: MissionCtx, undo: () => void, each?: (dt: number) => void) {
  if (m.onLeave) m.onLeave(undo, each);
  else {
    m.onEnd(undo);
    if (each) m.each(each);
  }
}

/** How hard a punch lands on a bug, when nobody else has dealt with it. */
const PUNCH = 34;
/**
 * Fists against bugs. The combat part answers the player's punch itself; where it does not (its stand-in knows only
 * the blaster), the punch still has to land, so this deals the blow for any of these bugs that stood in the fist's
 * way and came out of the frame untouched.
 */
export function fists(m: MissionCtx, bugs: () => readonly Enemy[]) {
  const g = m.g;
  const struck: { bug: Enemy; health: number }[] = [];
  const off = g.events.on("player:punch", (e) => {
    const y = g.player.pos.y;
    for (const bug of bugs()) {
      if (bug.dead) continue;
      const d = Math.hypot(bug.x - e.x, bug.z - e.z);
      // a narrower reach than any real fist has: what is in it was surely in the way
      if (d > 2.2 || Math.abs(bug.y - y - 1) > 1.5) continue;
      if (d > 0.6 && Math.abs(turn(e.heading, Math.atan2(bug.x - e.x, bug.z - e.z))) > 1) continue;
      struck.push({ bug, health: bug.health });
    }
  });
  m.onEnd(off);
  m.each(() => {
    for (const s of struck.splice(0)) if (!s.bug.dead && s.bug.health === s.health) s.bug.hit(PUNCH);
  });
}

/** A blast that is sure to reach these bugs: the combat part's own blast first, and the same damage by hand for any of them it left untouched. */
export function blast(g: Game, x: number, y: number, z: number, r: number, damage: number, bugs: readonly Enemy[]) {
  const near = bugs.filter((b) => !b.dead && Math.hypot(b.x - x, b.z - z) < r);
  const before = near.map((b) => b.health);
  g.combat.blast(x, y, z, r, damage);
  near.forEach((b, i) => {
    if (!b.dead && b.health === before[i]) b.hit(damage);
  });
}
