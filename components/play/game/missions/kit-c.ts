/**
 * What the two tickets of Sprint 3 share: a lap to drive round, the glowing modules of the release, light boxes that
 * fly when a car meets them, the robots of the Team standing by, things thrown in an arc, and the hour run by hand.
 */
import * as THREE from "three";
import { GRAVITY, PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game, InputApi, Ped, Pose, Vec2, Vehicle } from "../types";
import { clamp, clamp01, seeded, smooth } from "../util";

/* --------------------------------------------------------------------- a lap */

/** A closed line of points, measured in metres along it. */
export interface Lap {
  readonly length: number;
  readonly points: Vec2[];
  /** The place s metres along, and the way the line runs there. */
  at(s: number, out?: Pose): Pose;
  /** How far along the line the nearest point to (x, z) is. */
  nearest(x: number, z: number): number;
}

export function lap(points: Vec2[]): Lap {
  const n = points.length;
  const starts: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const b = points[(i + 1) % n];
    starts.push(total);
    total += Math.hypot(b.x - points[i].x, b.z - points[i].z);
  }
  return {
    length: total,
    points,
    at(s, out = { x: 0, z: 0, heading: 0 }) {
      const d = ((s % total) + total) % total;
      let i = n - 1;
      while (i > 0 && starts[i] > d) i--;
      const a = points[i];
      const b = points[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const k = (d - starts[i]) / len;
      out.x = a.x + (b.x - a.x) * k;
      out.z = a.z + (b.z - a.z) * k;
      out.heading = Math.atan2(b.x - a.x, b.z - a.z);
      return out;
    },
    nearest(x, z) {
      let best = 0;
      let least = Infinity;
      for (let i = 0; i < n; i++) {
        const a = points[i];
        const b = points[(i + 1) % n];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz || 1;
        const k = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
        const d = Math.hypot(x - a.x - dx * k, z - a.z - dz * k);
        if (d < least) {
          least = d;
          best = starts[i] + Math.sqrt(l2) * k;
        }
      }
      return best;
    },
  };
}

/** A rectangle of streets as a lap in the left-hand lane, with a point every so often: corners are [x, z], in driving order. */
export function streetLap(corners: [number, number][], lane: number, every = 40): Lap {
  const n = corners.length;
  const points: Vec2[] = [];
  const left = (a: [number, number], b: [number, number]) => {
    const h = Math.atan2(b[0] - a[0], b[1] - a[1]);
    return { x: Math.cos(h) * lane, z: -Math.sin(h) * lane };
  };
  // every corner is moved into the lane of the street that arrives and of the one that leaves
  const moved = corners.map((c, i) => {
    const before = left(corners[(i + n - 1) % n], c);
    const after = left(c, corners[(i + 1) % n]);
    return { x: c[0] + before.x + after.x, z: c[1] + before.z + after.z };
  });
  for (let i = 0; i < n; i++) {
    const a = moved[i];
    const b = moved[(i + 1) % n];
    const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / every));
    for (let k = 0; k < steps; k++) points.push({ x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps });
  }
  return lap(points);
}

/* --------------------------------------------------------------- the modules */

export interface ModuleLook {
  readonly geo: THREE.BufferGeometry;
  readonly mats: THREE.MeshStandardMaterial[];
  dispose(): void;
}
export const MODULE_SIZE = 0.82;

/** A dark block with a circuit drawn on every face in light: three colours of the same thing. */
export function moduleLook(): ModuleLook {
  const [canvas, c] = canvas2d(128, 128);
  c.fillStyle = "#000";
  c.fillRect(0, 0, 128, 128);
  c.strokeStyle = "#fff";
  c.lineWidth = 9;
  c.strokeRect(11, 11, 106, 106);
  c.fillStyle = "#fff";
  c.fillRect(44, 44, 40, 40);
  c.lineWidth = 5;
  c.beginPath();
  for (const p of [52, 64, 76]) {
    c.moveTo(p, 44);
    c.lineTo(p, 24);
    c.moveTo(p, 84);
    c.lineTo(p, 104);
    c.moveTo(44, p);
    c.lineTo(24, p);
    c.moveTo(84, p);
    c.lineTo(104, p);
  }
  c.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.BoxGeometry(MODULE_SIZE, MODULE_SIZE, MODULE_SIZE);
  const mats = [PALETTE.cyan, PALETTE.sun, PALETTE.pink].map((tint) => new THREE.MeshStandardMaterial({ color: "#262052", roughness: 0.4, metalness: 0.3, emissive: tint, emissiveMap: tex, emissiveIntensity: 3.4 }));
  return {
    geo,
    mats,
    dispose() {
      geo.dispose();
      tex.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export interface Badge {
  /** A new panel to hang on something: they all share one shape and one picture. */
  make(): THREE.Mesh;
  dispose(): void;
}
/** The back door of Creep's hauler: a violet panel with a "+1" on it in light, so that it is known from behind. */
export function plusOne(width: number, height: number): Badge {
  const [canvas, c] = canvas2d(256, 224);
  c.fillStyle = "#000";
  c.fillRect(0, 0, 256, 224);
  c.fillStyle = "#fff";
  // the plus, then the one: drawn as bars, so that no typeface has to be waited for
  c.fillRect(38, 98, 84, 26);
  c.fillRect(67, 69, 26, 84);
  c.fillRect(170, 44, 30, 136);
  c.beginPath();
  c.moveTo(170, 44);
  c.lineTo(170, 80);
  c.lineTo(140, 96);
  c.lineTo(140, 66);
  c.closePath();
  c.fill();
  c.fillRect(144, 162, 82, 22);
  // chevrons along the sill: the hauler is always going somewhere
  for (let x = 14; x < 250; x += 30) {
    c.beginPath();
    c.moveTo(x, 214);
    c.lineTo(x + 12, 200);
    c.lineTo(x + 20, 200);
    c.lineTo(x + 8, 214);
    c.closePath();
    c.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(width, height);
  const mat = new THREE.MeshStandardMaterial({ color: "#3b1f8f", roughness: 0.55, metalness: 0.1, emissive: PALETTE.pink, emissiveMap: tex, emissiveIntensity: 2.6 });
  return {
    make() {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      return mesh;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}

/* ---------------------------------------------------------------- light boxes */

const PER_KIND = 14;
const PIECE_R = 0.42;
interface Piece {
  kind: number;
  slot: number;
  live: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wz: number;
  /** lying still on the road */
  rest: boolean;
  /** something drove into it: it goes once it has landed */
  struck: boolean;
  age: number;
  /** seconds since it began to go: it shrinks away */
  going: number;
}

/** Crates, drums and cones with no weight to speak of: they lie in the road until a vehicle sends them flying. */
export interface Junk {
  /** Lets one go from (x, y, z) with a push: it tumbles, lands and lies there. kind: 0 crate, 1 drum, 2 cone. */
  drop(kind: number, x: number, y: number, z: number, vx: number, vz: number): void;
  update(dt: number): void;
  /** how many lie or fly about */
  readonly count: number;
  dispose(): void;
}

/** onHit: a vehicle has driven into one at (x, z). */
export function createJunk(g: Game, onHit: (x: number, z: number, by: Vehicle) => void): Junk {
  const rng = seeded(77411);
  const group = new THREE.Group();
  group.name = "one more thing";
  const geos = [new THREE.BoxGeometry(0.86, 0.78, 0.86), new THREE.CylinderGeometry(0.36, 0.36, 0.92, 14), new THREE.ConeGeometry(0.34, 0.8, 14)];
  // every channel carries a little light of its own, or the night would swallow them
  const mats = [
    new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, emissive: "#3a2a66", emissiveIntensity: 0.55 }),
    new THREE.MeshStandardMaterial({ color: "#ff5fb0", roughness: 0.45, metalness: 0.2, emissive: PALETTE.pink, emissiveIntensity: 0.9 }),
    new THREE.MeshStandardMaterial({ color: "#ff8a4a", roughness: 0.6, emissive: PALETTE.tomato, emissiveIntensity: 1.1 }),
  ];
  const tints = [PALETTE.sun, "#c9b8ff", "#f1e7d0", PALETTE.violet];
  const color = new THREE.Color();
  const meshes = geos.map((geo, k) => {
    const mesh = new THREE.InstancedMesh(geo, mats[k], PER_KIND);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.count = PER_KIND;
    for (let i = 0; i < PER_KIND; i++) mesh.setColorAt(i, color.set(k === 0 ? tints[i % tints.length] : "#ffffff"));
    group.add(mesh);
    return mesh;
  });
  g.scene.add(group);
  const pieces: Piece[] = [];
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < PER_KIND; i++) pieces.push({ kind: k, slot: i, live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wz: 0, rest: false, struck: false, age: 0, going: -1 });
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const place = (p: Piece) => {
    const k = !p.live ? 0 : p.going >= 0 ? 1 - smooth(clamp01(p.going / 0.45)) : smooth(clamp01(p.age / 0.15));
    m4.compose(v3.set(p.x, p.y, p.z), q.setFromEuler(e.set(p.rx, p.ry, p.rz)), s3.setScalar(k));
    meshes[p.kind].setMatrixAt(p.slot, m4);
    meshes[p.kind].instanceMatrix.needsUpdate = true;
  };
  for (const p of pieces) place(p);
  let live = 0;

  /** Does this vehicle's body reach the piece? */
  const touches = (v: Vehicle, p: Piece) => {
    const dx = p.x - v.x;
    const dz = p.z - v.z;
    if (Math.abs(dx) + Math.abs(dz) > 9 || Math.abs(p.y - v.y) > 2.2) return false;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const side = dx * c - dz * s;
    const along = dx * s + dz * c;
    const hw = v.spec.width / 2;
    const hl = v.spec.length / 2;
    const ox = side - clamp(side, -hw, hw);
    const oz = along - clamp(along, -hl, hl);
    return ox * ox + oz * oz < PIECE_R * PIECE_R;
  };

  return {
    get count() {
      return live;
    },
    drop(kind, x, y, z, vx, vz) {
      // a free one of its kind, or else the one that has lain there longest
      let pick: Piece | null = null;
      for (const p of pieces) {
        if (p.kind !== kind) continue;
        if (!p.live) {
          pick = p;
          break;
        }
        if (!pick || p.age > pick.age) pick = p;
      }
      if (!pick) return;
      if (!pick.live) live++;
      Object.assign(pick, { live: true, x, y, z, vx, vy: 2.2 + rng() * 1.6, vz, rx: 0, ry: rng() * 6.28, rz: 0, wx: (rng() - 0.5) * 9, wz: (rng() - 0.5) * 9, rest: false, struck: false, age: 0, going: -1 });
    },
    update(dt) {
      if (!live) return;
      const all = g.vehicles.all;
      const mine = g.player.vehicle;
      const px = g.player.pos.x;
      const pz = g.player.pos.z;
      for (const p of pieces) {
        if (!p.live) continue;
        p.age += dt;
        if (p.going >= 0) {
          p.going += dt;
          if (p.going > 0.45) {
            p.live = false;
            live--;
          }
        } else if (p.age > 50 || Math.abs(p.x - px) + Math.abs(p.z - pz) > 320) p.going = 0;
        if (!p.live) {
          place(p);
          continue;
        }
        if (!p.rest) {
          p.vy -= GRAVITY * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.rx += p.wx * dt;
          p.rz += p.wz * dt;
          const floor = g.world.ground(p.x, p.z) + PIECE_R;
          if (p.y <= floor) {
            if (g.world.isWater(p.x, p.z)) {
              g.fx.splash(p.x, p.z, 0.7);
              p.live = false;
              live--;
            } else {
              p.y = floor;
              if (p.vy < -3) {
                p.vy = -p.vy * 0.36;
                g.fx.dust(p.x, p.z, 2);
              } else p.vy = 0;
              const drag = Math.exp(-3.2 * dt);
              p.vx *= drag;
              p.vz *= drag;
              p.wx *= drag;
              p.wz *= drag;
              if (p.vy === 0 && Math.hypot(p.vx, p.vz) < 0.5) {
                p.rest = true;
                p.vx = p.vz = 0;
                // it settles on a face, not on a corner
                p.rx = Math.round(p.rx / (Math.PI / 2)) * (Math.PI / 2);
                p.rz = Math.round(p.rz / (Math.PI / 2)) * (Math.PI / 2);
                if (p.struck) p.going = Math.max(p.going, 0) - 1.1;
              }
            }
          }
        }
        if (p.live && p.going < 0 && !p.struck && p.age > 0.5) {
          for (let i = all.length - 1; i >= 0; i--) {
            const v = all[i];
            const pace = Math.hypot(v.vx, v.vz);
            if (pace < 2.5 || !touches(v, p)) continue;
            p.struck = true;
            p.rest = false;
            p.vx = v.vx * 1.08 + (rng() - 0.5) * 5;
            p.vz = v.vz * 1.08 + (rng() - 0.5) * 5;
            p.vy = 3.6 + Math.min(6.5, pace * 0.16);
            p.wx = (rng() - 0.5) * 18;
            p.wz = (rng() - 0.5) * 18;
            if (v === mine) {
              // no weight to speak of, but enough to feel
              v.vx *= 0.94;
              v.vz *= 0.94;
            }
            onHit(p.x, p.z, v);
            break;
          }
        }
        // one that was struck and has landed waits a moment, then goes
        if (p.live && p.struck && p.rest && p.going < 0) {
          p.going += dt;
          if (p.going >= 0) p.going = 0;
        }
        place(p);
      }
    },
    dispose() {
      g.scene.remove(group);
      for (const mesh of meshes) mesh.dispose();
      for (const geo of geos) geo.dispose();
      for (const mat of mats) mat.dispose();
    },
  };
}

/* -------------------------------------------------------------- thrown things */

/** Small lights thrown in an arc: the Team throwing Kit something, a module on its way home. */
export interface Lobs {
  toss(fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number, seconds: number, landed: () => void, color?: string): void;
  update(dt: number): void;
  dispose(): void;
}

export function createLobs(g: Game, count = 4): Lobs {
  const geo = new THREE.IcosahedronGeometry(0.24, 1);
  const balls = Array.from({ length: count }, () => {
    const mat = new THREE.MeshStandardMaterial({ color: "#123", emissive: PALETTE.green, emissiveIntensity: 3.2, roughness: 0.4 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    g.scene.add(mesh);
    return { mesh, mat, t: -1, seconds: 1, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, landed: null as (() => void) | null, trail: 0 };
  });
  return {
    toss(fromX, fromY, fromZ, toX, toY, toZ, seconds, landed, color = PALETTE.green) {
      const b = balls.find((one) => one.t < 0) ?? balls[0];
      Object.assign(b, { t: 0, seconds, ax: fromX, ay: fromY, az: fromZ, bx: toX, by: toY, bz: toZ, landed, trail: 0 });
      b.mat.emissive.set(color);
      b.mesh.visible = true;
      b.mesh.position.set(fromX, fromY, fromZ);
    },
    update(dt) {
      for (const b of balls) {
        if (b.t < 0) continue;
        b.t += dt / b.seconds;
        const k = clamp01(b.t);
        const lift = Math.sin(k * Math.PI) * (2.5 + b.seconds * 2.2);
        b.mesh.position.set(b.ax + (b.bx - b.ax) * k, b.ay + (b.by - b.ay) * k + lift, b.az + (b.bz - b.az) * k);
        b.mesh.rotation.y += dt * 9;
        b.trail -= dt;
        if (b.trail <= 0) {
          b.trail = 0.07;
          g.fx.burst(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, `#${b.mat.emissive.getHexString()}`, 1);
        }
        if (k < 1) continue;
        b.t = -1;
        b.mesh.visible = false;
        const done = b.landed;
        b.landed = null;
        done?.();
      }
    },
    dispose() {
      for (const b of balls) {
        g.scene.remove(b.mesh);
        b.mat.dispose();
      }
      geo.dispose();
    },
  };
}

/* ------------------------------------------------------------------ the Team */

/** A small set of colours, so that the robots share their materials. */
export const TEAM_COLOURS = [PALETTE.sun, PALETTE.cyan, PALETTE.pink, PALETTE.green];

export interface Team {
  readonly robots: Ped[];
  /** Everybody jumps or nods, with a sign over the head. */
  cheer(): void;
  /** They dance from now on. */
  dance(): void;
  /** They run to a ring of radius r round (x, z), and face its middle when they get there. */
  ring(x: number, z: number, r: number): void;
  /** Keeps them at it: call every frame. */
  update(dt: number): void;
  nearest(x: number, z: number): Ped | null;
  remove(): void;
}

/** Robots standing where they are told, each turned the way its place says. They are not part of the crowd. */
export function gatherTeam(g: Game, spots: Pose[]): Team {
  const robots = spots.map((s, i) => g.peds.spawn(s.x, s.z, { color: TEAM_COLOURS[i % TEAM_COLOURS.length], scripted: true, heading: s.heading }));
  let dancing = false;
  let look = 0;
  const step = (r: Ped) => {
    try {
      if (r.rig.clip !== "Dance") r.rig.play("Dance", { fade: 0.3 });
    } catch {
      // a stand-in body has no dance in it
    }
  };
  return {
    robots,
    cheer() {
      robots.forEach((r, i) => {
        if (r.state === "down") return;
        r.emote?.(i % 3 === 0 ? "Jump" : i % 3 === 1 ? "Yes" : "ThumbsUp");
        r.feel?.(i % 2 ? "bang" : "heart", 1.6);
      });
    },
    dance() {
      dancing = true;
      for (const r of robots) if (r.state === "idle") step(r);
    },
    ring(x, z, r) {
      robots.forEach((one, i) => {
        const a = (i / robots.length) * Math.PI * 2 + 0.4;
        void one.walkTo(x + Math.sin(a) * r, z + Math.cos(a) * r, true).then(() => {
          one.heading = Math.atan2(x - one.x, z - one.z);
        });
      });
    },
    update(dt) {
      if (!dancing) return;
      look -= dt;
      if (look > 0) return;
      look = 0.6;
      // one that was knocked over, or had something else to do, picks the dance up again
      for (const r of robots) if (r.state === "idle") step(r);
    },
    nearest(x, z) {
      let best: Ped | null = null;
      let least = Infinity;
      for (const r of robots) {
        const d = Math.hypot(r.x - x, r.z - z);
        if (r.state !== "down" && d < least) {
          least = d;
          best = r;
        }
      }
      return best;
    },
    remove() {
      for (const r of robots.splice(0)) r.remove();
    },
  };
}

/* ------------------------------------------------------------------ the hour */

/** Hours from a to b going forward round the clock. */
export const hoursOn = (a: number, b: number) => (((b - a) % 24) + 24) % 24;

/**
 * Runs the clock forward to an hour over some real seconds, in steps small enough for the sky to follow, and sets it
 * squarely at the end. Returns what to call each frame: it answers true once the hour is reached.
 */
export function runHour(g: Game, to: number, seconds: number): () => boolean {
  const from = g.env.hour;
  const span = hoursOn(from, to);
  let t = span < 0.01 ? 1 : 0;
  return () => {
    if (t >= 1) return true;
    t = Math.min(1, t + Math.min(0.1, g.realDt) / seconds);
    const h = (from + span * smooth(t)) % 24;
    if (t >= 1) g.env.setHour(to);
    else g.env.hour = h;
    return t >= 1;
  };
}

/* ------------------------------------------------------------------ controls */

const FIRE: Record<InputApi["device"], string> = {
  keyboard: "Click or K to fire · hold Space in the air to fly",
  gamepad: "Right trigger to fire · hold A in the air to fly",
  touch: "Tap Fire · hold Jump in the air to fly",
};
/** How to shoot and fly, in the words of whatever the player is holding. */
export const fireHint = (g: Game) => FIRE[g.input.device];
