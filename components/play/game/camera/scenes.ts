/** The two cameras that are not the player's: scripted shots for cutscenes, and the slow circle behind the title. */
import * as THREE from "three";
import type { Game, Shot } from "../types";
import { damp, lerp, smooth } from "../util";
import { sight, type View } from "./rig";

/** A shot is not skipped in its first moments: the key that was down when it began belongs to the game before it. */
const SKIP_AFTER = 0.45;
const SHOT_FOV = 50;

export function createCutscene(g: Game) {
  let shots: Shot[] = [];
  let index = 0;
  let t = 0;
  let age = 0;
  let active = false;
  let done: (() => void) | null = null;
  let wasFrozen = false;
  let wasSafe = false;

  const finish = () => {
    if (!active) return;
    active = false;
    // only what the scene itself set is put back: if someone let the player go in the meantime, they stay free
    if (g.player.frozen) g.player.frozen = wasFrozen;
    if (g.player.safe) g.player.safe = wasSafe;
    g.ui.set({ cinematic: false });
    const tell = done;
    done = null;
    tell?.();
  };

  return {
    get active() {
      return active;
    },
    play(list: Shot[]): Promise<void> {
      // a scene that starts over another ends the first: whoever waits for it is told
      finish();
      shots = list.filter((s) => s.seconds > 0);
      if (!shots.length) return Promise.resolve();
      index = 0;
      t = 0;
      age = 0;
      active = true;
      wasFrozen = g.player.frozen;
      wasSafe = g.player.safe;
      g.player.frozen = true;
      g.player.safe = true;
      g.ui.set({ cinematic: true });
      return new Promise<void>((resolve) => {
        done = resolve;
      });
    },
    finish,
    /** Moves the scene on. Ends it when the shots run out or the player skips. */
    tick(dt: number) {
      if (!active) return;
      age += dt;
      t += dt;
      if (age > SKIP_AFTER && g.input.pressed("skip")) {
        finish();
        return;
      }
      while (t >= shots[index].seconds) {
        t -= shots[index].seconds;
        index++;
        if (index >= shots.length) {
          finish();
          return;
        }
      }
    },
    view(out: View) {
      const s = shots[index];
      // glides start and stop softly, but keep most of their pace: a move that crawls at both ends looks timid
      const raw = t / s.seconds;
      const k = lerp(raw, smooth(raw), 0.55);
      const to = s.to ?? s.from;
      out.pos.set(lerp(s.from[0], to[0], k), lerp(s.from[1], to[1], k), lerp(s.from[2], to[2], k));
      if (typeof s.look === "function") out.look.copy(s.look());
      else {
        const lookTo = s.lookTo ?? s.look;
        out.look.set(lerp(s.look[0], lookTo[0], k), lerp(s.look[1], lookTo[1], k), lerp(s.look[2], lookTo[2], k));
      }
      // a hand on the camera: the smallest sway keeps a still shot alive
      const reach = out.pos.distanceTo(out.look) * 0.004;
      out.look.x += Math.sin(age * 0.9) * reach;
      out.look.y += Math.sin(age * 1.3 + 1) * reach * 0.7;
      out.fov = s.fov ?? SHOT_FOV;
      out.roll = 0;
    },
  };
}

/** How far the title's circle looks to the left of its middle, in radians: that puts the middle in the right half of the picture. */
const TITLE_ASIDE = 0.27;

interface Orbit {
  target: () => THREE.Vector3;
  radius: number;
  height: number;
  speed: number;
  angle: number;
  /** the radius it has now: less than asked where a tower stands in the way; 0 until the first frame */
  r: number;
}

export function createOrbits(g: Game) {
  const list: Orbit[] = [];
  const at = new THREE.Vector3();

  /**
   * The heading of the best view from a point: the way the eye travels furthest before a wall stops it, with a
   * liking for the side the sun is on. Along a canal this is along the canal, into the sunset.
   */
  const vista = (x: number, z: number, y: number): number => {
    const sun = g.env ? Math.atan2(g.env.sunDir.x, g.env.sunDir.z) : 0;
    let best = 0;
    let most = -1;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const hit = g.physics.ray(x, z, x + Math.sin(a) * 420, z + Math.cos(a) * 420, y);
      const open = (hit ? hit.t : 1) * (1 + 0.45 * Math.cos(a - sun));
      if (open > most) {
        most = open;
        best = a;
      }
    }
    return best;
  };

  return {
    get active() {
      return list.length > 0;
    },
    add(target: () => THREE.Vector3, radius: number, height: number, speed = 0.15): () => void {
      let angle = 0.9;
      try {
        const t = target();
        const dx = g.camera.position.x - t.x;
        const dz = g.camera.position.z - t.z;
        const away = Math.hypot(dx, dz);
        // a wide circle opens on the longest view there is from here, a close one from the side the camera is already on
        if (radius > 25) angle = vista(t.x, t.z, t.y + height) + Math.PI - 0.3 * Math.sign(speed);
        else if (away < radius * 4 && away > 0.5) angle = Math.atan2(dx, dz);
      } catch (err) {
        g.warn("camera.orbit", err);
      }
      const mine: Orbit = { target, radius, height, speed, angle, r: 0 };
      list.push(mine);
      return () => {
        const i = list.indexOf(mine);
        if (i >= 0) list.splice(i, 1);
      };
    },
    clear() {
      list.length = 0;
    },
    /** The newest circle wins. */
    view(dt: number, out: View) {
      const o = list[list.length - 1];
      o.angle += o.speed * dt;
      at.copy(o.target());
      const wide = o.radius > 25;
      // a wide circle breathes: it rises and sinks a little as it goes round
      const lift = wide ? 1 + Math.sin(o.angle * 0.7) * 0.12 : 1;
      const sin = Math.sin(o.angle);
      const cos = Math.cos(o.angle);
      let r = o.radius;
      const y = at.y + o.height * lift;
      if (wide) {
        // a tower on the circle: the camera comes in and passes in front of it. It looks a little way round the
        // circle too, so that it has begun to come in before the tower is there.
        let now = r;
        for (let k = 0; k < 3; k++) {
          const a = o.angle + k * 0.18 * Math.sign(o.speed);
          const hit = g.physics.ray(at.x, at.z, at.x + Math.sin(a) * o.radius, at.z + Math.cos(a) * o.radius, y - 1);
          if (!hit) continue;
          const free = Math.max(10, o.radius * hit.t - 5);
          r = Math.min(r, free);
          if (k === 0) now = free;
        }
        o.r = Math.min(now, o.r > 0 ? damp(o.r, r, 1.5, dt) : r);
        r = o.r;
      } else {
        // a close circle (round the player, round a car) comes in rather than pass through a wall
        const room = sight(g.physics, at.x, at.y, at.z, at.x + sin * r, y, at.z + cos * r);
        if (room < 1) r = Math.max(1.5, r * room - 0.3);
      }
      out.pos.set(at.x + sin * r, y, at.z + cos * r);
      out.look.copy(at);
      if (wide) {
        // a wide circle is a picture of the town: the eye is lifted to the skyline
        out.look.y += o.height * 0.8;
        // the title's panel covers the left of a wide screen, so the town is framed in what is left
        if (g.ui.get().screen === "title" && g.camera.aspect > 1.25) {
          const a = o.angle + Math.PI + TITLE_ASIDE;
          out.look.x = out.pos.x + Math.sin(a) * r;
          out.look.z = out.pos.z + Math.cos(a) * r;
        }
      }
      out.fov = wide ? 50 : 52;
      out.roll = 0;
    },
  };
}
