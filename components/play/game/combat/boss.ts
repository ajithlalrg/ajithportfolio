/**
 * The Monolith: a black slab grown out of the ground, with three eyes behind shutters. Only an open eye can be hurt.
 *  1. The low eye stands open. Two lances of light turn about the tower, one after the other, and Gnats pour out.
 *  2. The slab lifts and slams: rings of light run out over the ground, to be jumped. The middle eye opens after each.
 *  3. The slab sinks and the top eye opens. Two long beams turn low over the ground, to be jumped, and it lets Carriers go.
 * The rest of the fight sees only the small interface below, so that what happens inside can change freely.
 */
import * as THREE from "three";
import type { Boss, Enemy, EnemyKind, Game } from "../types";
import { clamp, clamp01, damp, dampAngle, headingTo, lerp, smooth } from "../util";
import { Crowd } from "./material";
import type { Light } from "./light";
import type { Quarry } from "./quarry";
import { rootShape, SLAB, THIRD, towerShape } from "./shapes";
import type { Mark, Shots } from "./shots";

export interface Tower extends Boss {
  /** where to shoot; dead while no eye is open */
  readonly eye: Mark;
  /** A bolt passes from a to b: true when the tower stops it, whether or not it hurt. */
  take(ax: number, ay: number, az: number, b: { x: number; y: number; z: number; vx: number; vz: number; damage: number }): boolean;
  /** A punch or a blast near its foot. */
  knock(x: number, z: number, reach: number, amount: number): boolean;
  update(dt: number): void;
  readonly gone: boolean;
}
export interface TowerMaker {
  raise(x: number, z: number): Tower;
  dispose(): void;
}

const NAME = "The Monolith";
/** One bolt does 10. The three phases, in order. */
const LIFE = [700, 580, 700];
const TOTAL = LIFE[0] + LIFE[1] + LIFE[2];
const TALL = THIRD * 3;
const BODY = 3.3;
const RISE = 2.4;
const REACH = 38;
const PINK = "#ff3aa0";
const HOT = "#ffd9ec";
const SLAM = { every: 7.6, tell: 1.05, rings: [1, 2, 2], damage: 12, speed: 11.5 };
const SPIN_DAMAGE = 12;
const TAG = "monolith";

interface Ripple {
  r: number;
  wait: number;
  live: boolean;
  struck: boolean;
}

export function createTowers(g: Game, light: Light, shots: Shots, quarry: Quarry, material: THREE.Material, hire: (kind: EnemyKind, x: number, z: number, y: number, home: { x: number; z: number }) => Enemy): TowerMaker {
  const shape = towerShape();
  const crowd = new Crowd(g.scene, shape, material, 3, "the Monolith");
  const roots = new Crowd(g.scene, rootShape(), material, 1, "the Monolith's roots");
  crowd.mesh.castShadow = crowd.mesh.receiveShadow = true;
  roots.mesh.receiveShadow = true;
  let now: Tower | null = null;

  function raise(x: number, z: number): Tower {
    now?.remove();
    const ground = g.world.ground(x, z);
    const solid = g.physics.addCircle(x, z, BODY, ground + TALL, TAG);
    const blip = g.blips.add({ x, z, icon: "boss", label: NAME, pin: true });
    let t = 0;
    let phase = 1;
    let left = TOTAL;
    let dead = false;
    let gone = false;
    let dying = 0;
    let burst = 0;
    let shown = -1;
    let lift = 0;
    let shake = 0;
    let wait = 1.2;
    let brood = 2.5;
    let slammed = 0;
    let slamT = -1;
    let eyeT = 0;
    let scrape = 0;
    /** the heading of the two lances, and seconds since they lit */
    let spin = 0;
    let lanceT = 0;
    let hitAt = -9;
    const yaws = [0, 0, 0];
    const open = [0, 0, 0];
    const flash = [0, 0, 0];
    const hired: Enemy[] = [];
    const ripples: Ripple[] = [0, 1, 2, 3].map(() => ({ r: 0, wait: 0, live: false, struck: false }));
    const home = { x, z };
    for (let i = 0; i < 3; i++) yaws[i] = headingTo(x, z, quarry.x, quarry.z);

    const eye = { x, y: 0, z, dead: true };
    const place = (i: number) => {
      const out = SLAB.d / 2 + 0.1;
      eye.x = x + Math.sin(yaws[i]) * out;
      eye.y = ground + lift + (i + 0.5) * THIRD;
      eye.z = z + Math.cos(yaws[i]) * out;
    };
    const count = (kind: EnemyKind) => {
      let n = 0;
      for (let i = hired.length - 1; i >= 0; i--) {
        if (hired[i].dead) hired.splice(i, 1);
        else if (hired[i].kind === kind) n++;
      }
      return n;
    };
    /** Lets a bug out of the face that looks at Kit. */
    const release = (kind: EnemyKind, y: number, side: number) => {
      const h = headingTo(x, z, quarry.x, quarry.z) + side;
      const px = x + Math.sin(h) * 4.2;
      const pz = z + Math.cos(h) * 4.2;
      light.flare(px, ground + y, pz, 2.4, 0.3, PINK, 1.8);
      hired.push(hire(kind, px, pz, ground + y, home));
    };
    const sfx = (name: "boss" | "alarm" | "explosion" | "zap", volume: number, rate: number) => g.audio.sfx(name, { x, z, volume, rate });
    const near = () => clamp01(1 - Math.hypot(quarry.x - x, quarry.z - z) / 55);

    function damage(amount: number) {
      const i = phase - 1;
      if (dead || open[i] < 0.5) return;
      flash[i] = 1;
      shake = Math.min(1, shake + 0.25);
      light.bits(eye.x, eye.y, eye.z, PINK, 7, 6, 0.16, Math.sin(yaws[i]) * 4, Math.cos(yaws[i]) * 4);
      g.fx.burst(eye.x, eye.y, eye.z, PINK, 5);
      // a phase cannot be skipped by one great blow
      const floor = TOTAL - LIFE.slice(0, phase).reduce((a, b) => a + b, 0);
      left = Math.max(floor, left - amount);
      if (left > floor) return;
      light.bits(eye.x, eye.y, eye.z, PINK, 70, 11, 0.3);
      light.flare(eye.x, eye.y, eye.z, 7, 0.5, HOT, 2.4);
      light.wave(x, ground + 0.25, z, 3, 20, 0.7, PINK, 1.4);
      g.fx.explosion(eye.x, eye.y, eye.z, 1.4);
      sfx("explosion", 1, 0.8);
      shake = 1;
      if (phase === 3) {
        die();
        return;
      }
      phase++;
      wait = 2.2;
      lanceT = 0;
      brood = 3;
      sfx("boss", 1, phase === 2 ? 1.1 : 1.25);
      g.events.emit("boss:phase", { phase });
    }

    function die() {
      dead = true;
      dying = 0.001;
      for (const r of ripples) r.live = false;
      for (const e of [...hired]) if (!e.dead) e.hit(999);
      hired.length = 0;
      if (g.timeScale === 1) g.fx.slowmo(0.35, 0.8);
      blip.remove();
      g.physics.remove(solid);
      g.events.emit("boss:down", {});
    }

    function remove() {
      if (gone) return;
      gone = true;
      if (!dead) {
        g.physics.remove(solid);
        blip.remove();
        for (const e of hired) if (!e.dead) e.remove();
      }
      dead = true;
      eye.dead = true;
      if (now === tower) {
        now = null;
        crowd.begin();
        crowd.end();
        roots.begin();
        roots.end();
      }
      if (g.ui.get().boss?.name === NAME) g.ui.set({ boss: null });
    }

    /** A beam from the tower out to where something stops it. low: it runs flat over the ground and can be jumped. */
    function lance(h: number, y: number, low: boolean, hot: number) {
      const sx = x + Math.sin(h) * (BODY + 0.15);
      const sz = z + Math.cos(h) * (BODY + 0.15);
      const sy = ground + y;
      const far = Math.max(8, Math.hypot(quarry.x - x, quarry.z - z));
      // the high ones come down to the ground where Kit's distance is
      const dy = low ? 0 : (quarry.y - sy) / (far - BODY);
      const len = Math.hypot(1, dy);
      shots.reach(sx, sy, sz, Math.sin(h) / len, dy / len, Math.cos(h) / len, REACH);
      const e = shots.end;
      if (hot < 1) {
        light.streak(sx, sy, sz, e.x, e.y, e.z, 0.1 + hot * 0.1, PINK, 0.5 + hot + (Math.sin(t * 50) > 0 ? 0.3 : 0));
        return;
      }
      light.bar(sx, sy, sz, e.x, e.y, e.z, 0.2, HOT, 3);
      light.streak(sx, sy, sz, e.x, e.y, e.z, 1, PINK, 1.7);
      light.halo(sx, sy, sz, 1.8, PINK, 1.5);
      light.halo(e.x, e.y, e.z, 1.6, PINK, 1.3);
      if (low) light.streak(sx, ground + 0.22, sz, e.x, ground + 0.22, e.z, 1.7, PINK, 0.35);
      if (g.frame % 3 === 0) light.bits(e.x, e.y, e.z, PINK, 2, 4, 0.1);
      if (g.time - hitAt > 0.9 && quarry.fair && shots.crosses(sx, sy, sz, 0.18)) {
        hitAt = g.time;
        quarry.strike(SPIN_DAMAGE, "boss", x, z);
        sfx("zap", 0.9, 0.7);
      }
    }

    function first(dt: number) {
      open[0] = damp(open[0], wait > 0 ? 0 : 1, 5, dt);
      wait -= dt;
      // the lances rest, warn, and then sweep across the side Kit is on
      lanceT += dt;
      const cycle = lanceT % 6.5;
      const turnWay = Math.floor(lanceT / 6.5) % 2 ? -1 : 1;
      if (cycle < 2) {
        // it lines up well to one side of Kit
        spin = headingTo(x, z, quarry.x, quarry.z) - turnWay * 0.95;
      } else if (cycle < 3.1) lance(spin, THIRD * 1.5, false, (cycle - 2) / 1.12);
      else if (cycle < 5.5) {
        spin += turnWay * 0.8 * dt;
        lance(spin, THIRD * 1.5, false, 1);
      }
      brood -= dt;
      if (brood <= 0) {
        brood = 6.5;
        const room = 6 - count("swarmer");
        for (let i = 0; i < Math.min(3, room); i++) release("swarmer", 2 + i * 0.8, (i - 1) * 0.6);
      }
    }

    function second(dt: number) {
      wait -= dt;
      if (slamT < 0 && wait <= 0) {
        slamT = 0;
        sfx("alarm", 0.8, 0.8);
      }
      if (slamT >= 0) {
        slamT += dt;
        open[1] = damp(open[1], 0, 9, dt);
        // up it goes, slowly, and hangs; then down
        const k = clamp01(slamT / SLAM.tell);
        lift = 3 * (1 - (1 - k) ** 2);
        light.ring(x, ground + 0.24, z, lerp(9, 4.5, k), 0.9, "#ffb800", 0.5 + k);
        light.pool(x, ground + 0.22, z, 8, PINK, 0.3 + k);
        if (k >= 1) {
          slamT = -1;
          lift = 0;
          wait = SLAM.every;
          eyeT = 4.8;
          const n = SLAM.rings[Math.min(slammed, 2)];
          slammed++;
          for (let i = 0; i < n; i++) Object.assign(ripples[i], { r: BODY + 0.4, wait: i * 1.05, live: true, struck: false });
          shake = 1;
          g.cam.shake(0.25 + near() * 0.55);
          g.fx.dust(x + 4, z, 8);
          g.fx.dust(x - 4, z, 8);
          light.bits(x, ground + 0.4, z, "#8a5bff", 40, 13, 0.24);
          sfx("explosion", 1, 0.55);
        }
      } else {
        lift = damp(lift, 0, 20, dt);
        eyeT -= dt;
        open[1] = damp(open[1], eyeT > 0 && eyeT < 4.4 ? 1 : 0, 7, dt);
      }
      brood -= dt;
      if (brood <= 0) {
        brood = 9;
        if (count("shooter") < 2) release("shooter", 4.5, 0.7);
      }
    }

    function third(dt: number) {
      wait -= dt;
      // it drives itself down into its own hole, which brings the top eye to where Kit can see it
      const sunk = lift;
      lift = damp(lift, -THIRD * 0.9, 2.2, dt);
      if (sunk - lift > 0.01) {
        scrape -= dt;
        if (scrape <= 0) {
          scrape = 0.15;
          const a = g.rng() * Math.PI * 2;
          g.cam.shake(0.08 + near() * 0.15);
          g.fx.dust(x + Math.sin(a) * 4, z + Math.cos(a) * 4, 4);
          light.bits(x + Math.sin(a) * 3.8, ground + 0.3, z + Math.cos(a) * 3.8, "#8a5bff", 8, 8, 0.28);
        }
      }
      open[2] = damp(open[2], wait > 0 ? 0 : 1, 5, dt);
      lanceT += dt;
      // ten seconds of turning beams, three of rest, and the other way round
      const cycle = lanceT % 13;
      const way = Math.floor(lanceT / 13) % 2 ? -1 : 1;
      if (cycle < 1.6) spin = headingTo(x, z, quarry.x, quarry.z) + Math.PI / 2;
      else if (cycle < 12) {
        const warm = clamp01((cycle - 1.6) / 1.3);
        if (warm >= 1) spin += way * (0.5 + 0.22 * clamp01(1 - left / LIFE[2])) * dt;
        lance(spin, 0.5, true, warm);
        lance(spin + Math.PI, 0.5, true, warm);
      }
      brood -= dt;
      if (brood <= 0) {
        brood = 17;
        if (count("bomber") < 1) release("bomber", 5, -0.9);
      }
    }

    function roll(dt: number) {
      for (const r of ripples) {
        if (!r.live) continue;
        if (r.wait > 0) {
          r.wait -= dt;
          if (r.wait <= 0) {
            light.flare(x, ground + 1, z, 8, 0.25, PINK, 1);
            sfx("zap", 0.7, 0.5);
          }
          continue;
        }
        r.r += SLAM.speed * dt;
        // it dims as it runs under the lens, or the whole picture would go white for a moment
        const lens = Math.abs(Math.hypot(g.camera.position.x - x, g.camera.position.z - z) - r.r);
        const fade = (1 - smooth(clamp01((r.r - 26) / 10))) * (0.35 + 0.65 * clamp01(lens / 5));
        light.ring(x, ground + 0.26, z, r.r, 0.9, HOT, 2.1 * fade);
        light.ring(x, ground + 0.24, z, r.r + 0.3, 2.6, PINK, 1.1 * fade);
        if (r.r > 36) {
          r.live = false;
          continue;
        }
        const d = Math.hypot(quarry.x - x, quarry.z - z);
        if (!r.struck && Math.abs(d - r.r + 0.35) < 0.5 && quarry.fair) {
          // on the ground it catches; in the air it passes under
          if (quarry.foot - g.world.ground(quarry.x, quarry.z) > 0.45) continue;
          r.struck = true;
          quarry.strike(SLAM.damage, "boss", x, z);
        }
      }
    }

    function crumble(dt: number) {
      dying += dt;
      burst -= dt;
      if (burst <= 0) {
        burst = 0.14;
        const y = ground + g.rng() * TALL * (1 - dying / 2.4);
        const a = g.rng() * Math.PI * 2;
        const px = x + Math.sin(a) * 2.4;
        const pz = z + Math.cos(a) * 2.4;
        light.bits(px, y, pz, g.rng() < 0.5 ? PINK : "#8a5bff", 24, 9, 0.34);
        light.flare(px, y, pz, 5, 0.3, PINK, 2);
        g.fx.explosion(px, y, pz, 0.9);
        sfx("explosion", 0.7, 0.8 + g.rng() * 0.5);
        g.cam.shake(0.12 + near() * 0.3);
      }
      if (dying < 2.1) return;
      light.bits(x, ground + 2, z, "#ffffff", 60, 14, 0.3);
      light.bits(x, ground + 4, z, PINK, 90, 14, 0.36);
      light.wave(x, ground + 0.25, z, 2, 34, 1.1, HOT, 1.8);
      light.flare(x, ground + 4, z, 16, 0.5, "#ffffff", 1.6);
      g.fx.fireworks(x, z, 3);
      remove();
    }

    const tower: Tower = {
      eye,
      get health() {
        return left / TOTAL;
      },
      set health(v: number) {
        left = clamp(v, 0, 1) * TOTAL;
      },
      get phase() {
        return phase;
      },
      get dead() {
        return dead;
      },
      get gone() {
        return gone;
      },
      remove,
      take(ax, ay, az, b) {
        if (dead) return false;
        // the nearest the bolt came to the axis of the tower in this step
        const dx = b.x - ax;
        const dz = b.z - az;
        const k = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const px = ax + dx * k;
        const py = ay + (b.y - ay) * k;
        const pz = az + dz * k;
        const i = phase - 1;
        const at = Math.hypot(px - eye.x, py - eye.y, pz - eye.z);
        if (open[i] > 0.5 && at < 1.7) {
          b.x = eye.x;
          b.y = eye.y;
          b.z = eye.z;
          damage(b.damage);
          return true;
        }
        if (Math.hypot(px - x, pz - z) > BODY - 0.2 || py > ground + lift + TALL) return false;
        b.x = px - b.vx * 0.004;
        b.y = py;
        b.z = pz - b.vz * 0.004;
        light.bits(b.x, b.y, b.z, "#9fb0ff", 3, 5, 0.08);
        return true;
      },
      knock(px, pz, reach, amount) {
        if (dead || phase > 1 || open[0] < 0.5 || Math.hypot(px - eye.x, pz - eye.z) > reach) return false;
        damage(amount);
        return true;
      },
      update(dt) {
        if (gone) return;
        t += dt;
        const rising = t < RISE;
        if (rising) {
          scrape -= dt;
          if (scrape <= 0) {
            scrape = 0.2;
            g.cam.shake(0.1 + near() * 0.2);
            const a = g.rng() * Math.PI * 2;
            g.fx.dust(x + Math.sin(a) * 4, z + Math.cos(a) * 4, 4);
            light.bits(x + Math.sin(a) * 3.6, ground + 0.3, z + Math.cos(a) * 3.6, "#6f6a9c", 7, 7, 0.3);
          }
          light.pool(x, ground + 0.22, z, 9, PINK, 1.2 * (1 - t / RISE) + 0.3);
        } else if (dead) crumble(dt);
        else if (quarry.fair) {
          if (phase === 1) first(dt);
          else if (phase === 2) second(dt);
          else third(dt);
          roll(dt);
        }
        if (gone) return;
        shake = Math.max(0, shake - dt * 1.8);
        const up = rising ? -TALL * (1 - smooth(clamp01(t / RISE))) ** 1.4 : dead ? lift - 2.5 * clamp01(dying / 2.1) ** 2 : lift;
        crowd.begin();
        for (let i = 0; i < 3; i++) {
          flash[i] = Math.max(0, flash[i] - dt * 7);
          // the open third keeps its eye on Kit; the others drift, out of true
          const live = i === phase - 1 && !dead;
          const want = live ? headingTo(x, z, quarry.x, quarry.z) : yaws[i] + Math.sin(t * 0.5 + i * 2) * 0.4;
          yaws[i] = dampAngle(yaws[i], want, live ? 2.4 : 0.5, dt);
          if (i < phase - 1 || dead) open[i] = damp(open[i], 0.35, 3, dt);
          // a slow, heavy breath; a shudder when it is hurt
          const sway = Math.sin(t * 0.8 + i * 1.1) * 0.05 + Math.sin(t * 70 + i) * 0.07 * shake;
          const shrink = dead ? 1 - clamp01((dying - 0.5 - (2 - i) * 0.5) / 0.6) : 1;
          const broken = i < phase - 1;
          crowd.put(x + sway, ground + up + i * THIRD, z - sway * 0.6, yaws[i], broken ? 0.035 : 0, broken ? -0.05 : 0, shrink * (i === 0 ? 1.08 : i === 2 ? 0.9 : 1), 1, shrink * (i === 0 ? 1.08 : i === 2 ? 0.9 : 1), flash[i], broken ? 0 : open[i], 0, 1, 0, 0, i * 1.7 + 0.3);
        }
        crowd.end();
        roots.begin();
        roots.put(x, ground, z, 0.4, 0, 0, 1, clamp01(t / 0.8), 1, 0, 0.3 + 0.3 * Math.sin(t * 2), 0, 1);
        roots.end();
        place(phase - 1);
        eye.dead = dead || rising || open[phase - 1] < 0.5;
        if (!dead && open[phase - 1] > 0.1) {
          const k = open[phase - 1];
          light.halo(eye.x, eye.y, eye.z, 3.4, PINK, k * (0.9 + 0.2 * Math.sin(t * 6)) + flash[phase - 1] * 0.8);
          light.halo(eye.x, eye.y, eye.z, 1.5, HOT, k * 0.8);
        }
        light.shade(x, ground + 0.2, z, 7, 0.55);
        light.pool(x, ground + 0.22, z, 8, PINK, 0.4);
        // the bar on the HUD, a few times a second at most
        const bar = Math.round((left / TOTAL) * 200) / 200;
        if (bar !== shown && !dead) {
          shown = bar;
          g.ui.set({ boss: { name: NAME, health: rising ? 1 : bar } });
        } else if (dead && shown !== -2) {
          shown = -2;
          g.ui.set({ boss: null });
        }
      },
    };
    now = tower;
    sfx("boss", 1, 1);
    g.events.emit("boss:phase", { phase: 1 });
    return tower;
  }

  return {
    raise,
    dispose() {
      now?.remove();
      crowd.dispose();
      roots.dispose();
    },
  };
}
