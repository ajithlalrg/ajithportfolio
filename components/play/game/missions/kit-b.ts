/**
 * What the last five tickets of Sprint 2 share: a stage that remembers everything a ticket builds so that it can all
 * be struck again, signs and lit paint for the ground, arches to drive under, checkpoints that remember a few numbers,
 * and the light boxes: dummy walls, crates and sheds that fly when something drives into them.
 */
import * as THREE from "three";
import { GRAVITY, PALETTE, SEA } from "../config";
import { canvas2d, typefaces } from "../draw";
import type { Game, MissionCtx, Vehicle } from "../types";
import { clamp, clamp01, seeded } from "../util";
import { offerRide, quiet } from "./kit-a";
import { hint, scenery } from "./lib";

/* ------------------------------------------------------------------ the stage */

type Freeable = { dispose(): void };

/** Everything one ticket builds: meshes, what they are made of, and the solid things under them. */
export interface Stage {
  /** the one thing the ticket adds to the scene: everything else hangs from it */
  readonly root: THREE.Group;
  /** false once the ticket has ended: what is left standing only looks after itself from then on */
  readonly live: boolean;
  /** Remembers a geometry, a material or a texture, to be freed when the stage is struck. */
  keep<T extends Freeable>(thing: T): T;
  /** Adds an object to the stage, or to something else in the world (a vehicle): it is taken off again with the stage. */
  add<T extends THREE.Object3D>(object: T, parent?: THREE.Object3D): T;
  box(minX: number, minZ: number, maxX: number, maxZ: number, top: number, tag?: string): number;
  post(x: number, z: number, r: number, top: number, tag?: string): number;
  unbox(id: number): void;
  /** Runs every frame for as long as the stage stands: also after the ticket has shipped, when it stays. */
  each(fn: (dt: number) => void): void;
  /** Something more to undo when the stage is struck. */
  undo(fn: () => void): void;
  strike(): void;
}

/**
 * stays: the set is left standing when the ticket ships, until Kit has gone (a word in lights that vanished with
 * the tape would be a poor reward). It goes at once when the ticket fails or is dropped.
 */
export function stage(m: MissionCtx, stays = false): Stage {
  const g = m.g;
  const root = new THREE.Group();
  root.name = "ticket set";
  g.scene.add(root);
  const kept: Freeable[] = [];
  const loose: THREE.Object3D[] = [];
  const solids = new Set<number>();
  const loops: ((dt: number) => void)[] = [];
  const undos: (() => void)[] = [];
  let struck = false;
  let live = true;
  m.onEnd(() => {
    live = false;
  });
  const st: Stage = {
    root,
    get live() {
      return live;
    },
    keep(thing) {
      kept.push(thing);
      return thing;
    },
    add(object, parent) {
      if (parent && parent !== root) {
        parent.add(object);
        loose.push(object);
      } else root.add(object);
      return object;
    },
    box(minX, minZ, maxX, maxZ, top, tag = "wall") {
      const id = g.physics.addBox(minX, minZ, maxX, maxZ, top, tag);
      solids.add(id);
      return id;
    },
    post(x, z, r, top, tag = "post") {
      const id = g.physics.addCircle(x, z, r, top, tag);
      solids.add(id);
      return id;
    },
    unbox(id) {
      if (solids.delete(id)) g.physics.remove(id);
    },
    each(fn) {
      loops.push(fn);
    },
    undo(fn) {
      undos.push(fn);
    },
    strike() {
      if (struck) return;
      struck = true;
      live = false;
      loops.length = 0;
      for (const fn of undos.splice(0).reverse()) {
        try {
          fn();
        } catch (err) {
          g.warn("ticket set", err);
        }
      }
      g.scene.remove(root);
      for (const o of loose.splice(0)) o.parent?.remove(o);
      for (const id of solids) g.physics.remove(id);
      solids.clear();
      for (const thing of kept.splice(0)) thing.dispose();
    },
  };
  const tick = (dt: number) => {
    for (let i = 0; i < loops.length; i++) loops[i](dt);
  };
  if (stays) scenery(m, st.strike, tick);
  else {
    m.onEnd(st.strike);
    m.each(tick);
  }
  return st;
}

/** A colour brighter than white can be, so that an unlit surface of it glows through the bloom. */
export const glow = (hex: string, strength: number, out = new THREE.Color()) => out.set(hex).multiplyScalar(strength);

/** The page's typefaces, for signs. */
export const fontsOf = (g: Game) => typefaces(g.canvas);
export type Fonts = Awaited<ReturnType<typeof typefaces>>;

/** A picture drawn once on a canvas, as a texture that goes with the stage. */
export function picture(st: Stage, width: number, height: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const [canvas, c] = canvas2d(width, height);
  draw(c, width, height);
  const map = st.keep(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Diagonal stripes of two colours, the way a barrier is painted. */
export function stripes(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a: string, b: string, pitch: number) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = a;
  c.fillRect(x, y, w, h);
  c.fillStyle = b;
  for (let s = -h; s < w + h; s += pitch * 2) {
    c.beginPath();
    c.moveTo(x + s, y + h);
    c.lineTo(x + s + pitch, y + h);
    c.lineTo(x + s + pitch + h, y);
    c.lineTo(x + s + h, y);
    c.closePath();
    c.fill();
  }
  c.restore();
}

/* ------------------------------------------------------------ paint and arches */

/**
 * Lit paint on the ground: a flat panel whose picture has its top towards the heading given. It lies just above the
 * road, is never in anything's way, and glows by the strength of its colour.
 */
export function paint(st: Stage, x: number, z: number, heading: number, width: number, length: number, opts: { map?: THREE.Texture; color?: string; strength?: number; opacity?: number; y?: number } = {}) {
  const g = st.root;
  const geo = st.keep(new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2));
  const mat = st.keep(
    new THREE.MeshBasicMaterial({
      map: opts.map ?? null,
      color: glow(opts.color ?? "#ffffff", opts.strength ?? 1.6),
      transparent: true,
      opacity: opts.opacity ?? 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  // the picture's top points north as it is made: turned so that it points along the heading
  mesh.rotation.y = heading - Math.PI;
  mesh.position.set(x, opts.y ?? 0.07, z);
  mesh.renderOrder = 4;
  g.add(mesh);
  return mesh;
}

export interface Arch {
  readonly group: THREE.Group;
  /** 0..1: how brightly the banner is lit */
  light(k: number): void;
}
/**
 * An arch over the road to drive under: two posts and a banner between them, in two colours, with a word on it that
 * reads from both sides. heading is the way the road runs. The posts are solid.
 */
export function arch(st: Stage, fonts: Fonts, x: number, z: number, heading: number, span: number, a: string, b: string, word: string, opts: { height?: number; solid?: boolean } = {}): Arch {
  const height = opts.height ?? 6.4;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = heading;
  const map = picture(st, 512, 96, (c, w, h) => {
    stripes(c, 0, 0, w, h, a, b, 26);
    c.fillStyle = PALETTE.ink;
    const tw = Math.min(w - 90, 60 + word.length * 34);
    c.fillRect((w - tw) / 2, 12, tw, h - 24);
    c.fillStyle = "#ffffff";
    c.font = `800 52px ${fonts.display}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(word.toUpperCase(), w / 2, h / 2 + 3, tw - 24);
  });
  const bannerMat = st.keep(new THREE.MeshStandardMaterial({ map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 1.5, roughness: 0.7 }));
  const banner = new THREE.Mesh(st.keep(new THREE.BoxGeometry(span + 0.6, 1.5, 0.3)), bannerMat);
  banner.position.y = height;
  banner.castShadow = true;
  const postGeo = st.keep(new THREE.BoxGeometry(0.5, height + 0.6, 0.5));
  const postMat = st.keep(new THREE.MeshStandardMaterial({ color: a, emissive: a, emissiveIntensity: 0.9, roughness: 0.5 }));
  const left = new THREE.Mesh(postGeo, postMat);
  const right = new THREE.Mesh(postGeo, postMat);
  left.position.set(span / 2, (height + 0.6) / 2, 0);
  right.position.set(-span / 2, (height + 0.6) / 2, 0);
  left.castShadow = right.castShadow = true;
  group.add(banner, left, right);
  st.add(group);
  if (opts.solid !== false) {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    st.post(x + cos * (span / 2), z - sin * (span / 2), 0.4, height);
    st.post(x - cos * (span / 2), z + sin * (span / 2), 0.4, height);
  }
  return {
    group,
    light(k) {
      bannerMat.emissiveIntensity = 0.5 + 2.1 * clamp01(k);
    },
  };
}

/**
 * A fence of heavy striped blocks along straight lines that run north-south or east-west: [ax, az, bx, bz] each.
 * Solid, and low enough to see over. One draw call for all of it.
 */
export function fence(st: Stage, lines: readonly (readonly [number, number, number, number])[], a: string = PALETTE.sun, b: string = PALETTE.ink) {
  const LONG = 3.6;
  const HIGH = 0.95;
  const THICK = 0.62;
  const map = picture(st, 256, 64, (c, w, h) => {
    stripes(c, 0, 0, w, h, a, b, 22);
    c.fillStyle = "rgba(255,255,255,0.85)";
    c.fillRect(0, 0, w, 7);
  });
  const geo = st.keep(new THREE.BoxGeometry(LONG, HIGH, THICK).translate(0, HIGH / 2, 0));
  const mat = st.keep(new THREE.MeshStandardMaterial({ map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.28, roughness: 0.7 }));
  let count = 0;
  for (const [ax, az, bx, bz] of lines) count += Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / (LONG + 0.25)));
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  let i = 0;
  for (const [ax, az, bx, bz] of lines) {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / (LONG + 0.25)));
    const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    q.setFromAxisAngle(up, alongX ? 0 : Math.PI / 2);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      mtx.compose(at.set(ax + (bx - ax) * t, 0, az + (bz - az) * t), q, one);
      mesh.setMatrixAt(i++, mtx);
    }
    const half = THICK / 2;
    st.box(Math.min(ax, bx) - (alongX ? 0 : half), Math.min(az, bz) - (alongX ? half : 0), Math.max(ax, bx) + (alongX ? 0 : half), Math.max(az, bz) + (alongX ? half : 0), HIGH, "wall");
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  st.add(mesh);
  return mesh;
}

/* -------------------------------------------------------------- checkpoints */

/** Takes a checkpoint that also remembers a few whole numbers: how far the ticket is, what is left on its clock. */
export function mark(m: MissionCtx, name: string, data: Record<string, number> = {}) {
  const parts = [name];
  for (const key in data) parts.push(`${key}=${Math.round(data[key])}`);
  m.checkpoint(parts.join(";"));
}
/** What the last checkpoint remembered: its name ("" on a first try) and its numbers. */
export function recall(m: MissionCtx) {
  const parts = (m.lastCheckpoint ?? "").split(";");
  const data = new Map<string, number>();
  for (const part of parts.slice(1)) {
    const at = part.indexOf("=");
    if (at > 0) data.set(part.slice(0, at), Number(part.slice(at + 1)));
  }
  return {
    name: parts[0],
    num(key: string, fallback: number) {
      const v = data.get(key);
      return v !== undefined && Number.isFinite(v) ? v : fallback;
    },
  };
}

/* ------------------------------------------------------------------- helpers */

/** Waits until Kit is in a vehicle, with a ring round it and the key to press. */
export async function board(m: MissionCtx, v: Vehicle, verb = "Get in") {
  const g = m.g;
  if (g.player.vehicle === v) return;
  const how = hint(g, "enter");
  m.objective(`${verb} the ${v.spec.name}`, v.spec.open ? how : how.replace("get on", "get in"));
  const ring = m.marker(v.x, v.z, { radius: 2.6, color: PALETTE.pink, label: v.spec.name, icon: "vehicle", tall: false });
  const follow = m.each(() => {
    if (Math.abs(ring.x - v.x) + Math.abs(ring.z - v.z) > 0.5) ring.move(v.x, v.z);
  });
  const offer = offerRide(m, v);
  await m.until(() => g.player.vehicle === v);
  offer();
  follow();
  ring.remove();
}

/** Traffic Control looks the other way for this ticket, and is given back its eyes when the ticket ends. */
export function offDuty(m: MissionCtx) {
  const g = m.g;
  quiet(m);
  const was = g.heat.enabled;
  g.heat.clear();
  g.heat.enabled = false;
  m.onEnd(() => {
    g.heat.enabled = was;
  });
}

/** Thins the traffic for this ticket, and puts it back after. */
export function thinTraffic(m: MissionCtx, density: number) {
  const g = m.g;
  const was = g.traffic.density;
  g.traffic.density = density;
  m.onEnd(() => {
    g.traffic.density = was;
  });
}

/** Keeps a circle of streets empty of traffic for as long as the ticket runs (one sweep lasts half a minute). */
export function keepClear(m: MissionCtx, x: number, z: number, r: number) {
  const g = m.g;
  let left = 0;
  m.each((dt) => {
    left -= dt;
    if (left > 0) return;
    left = 24;
    g.traffic.clear(x, z, r);
  });
}

/** Counts three, two, one with the player held where they are, then lets go. */
export async function countIn(m: MissionCtx, go = "Go", sub?: string) {
  const g = m.g;
  g.player.frozen = true;
  m.onEnd(() => {
    g.player.frozen = false;
  });
  for (const count of ["3", "2", "1"]) {
    g.ui.banner("info", count, undefined, 0.7);
    g.audio.sfx("countdown");
    await m.wait(0.7);
  }
  g.player.frozen = false;
  g.ui.banner("info", go, sub, 1.4);
  g.audio.sfx("go");
}

/** Where a point lies in a vehicle's own space: ahead of its middle, and to its left. */
export function inCar(v: Vehicle, x: number, z: number, out: { ahead: number; left: number }) {
  const sin = Math.sin(v.heading);
  const cos = Math.cos(v.heading);
  const dx = x - v.x;
  const dz = z - v.z;
  out.ahead = dx * sin + dz * cos;
  out.left = dx * cos - dz * sin;
  return out;
}

/* ------------------------------------------------------------ the light boxes */

/** One face for every light box: pale boards in a dark frame with a brace, so that each box's own colour tints it. */
export function boxFace(st: Stage) {
  return picture(st, 128, 128, (c, w, h) => {
    c.fillStyle = "#f4efe4";
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      c.fillStyle = i % 2 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.2)";
      c.fillRect(0, i * 32, w, 30);
    }
    c.strokeStyle = "rgba(16,14,30,0.55)";
    c.lineWidth = 14;
    c.strokeRect(7, 7, w - 14, h - 14);
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(14, h - 14);
    c.lineTo(w - 14, 14);
    c.stroke();
    c.strokeStyle = "rgba(255,255,255,0.4)";
    c.lineWidth = 2;
    c.strokeRect(15, 15, w - 30, h - 30);
  });
}

export interface Boxes {
  readonly mesh: THREE.InstancedMesh;
  readonly count: number;
  /** how many have been knocked out of place since they were last put back */
  readonly knocked: number;
  /** Adds a box with its underside at y, standing square to the heading. Returns its number. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, heading: number, color: string): number;
  /** Called the first time each box is knocked out of place: by is the vehicle that did it, when one did. */
  onKnock: ((i: number, x: number, z: number, speed: number, by: Vehicle | null) => void) | null;
  /** Has this box been knocked out of place? */
  down(i: number): boolean;
  /** Puts boxes back where they were built: those within r of a point, or all of them. */
  restore(x?: number, z?: number, r?: number): void;
}

const ASLEEP = 0;
const FLYING = 1;
const SETTLING = 2;
const RESTING = 3;
const GONE = 4;

/**
 * Boxes that stand where they are put until something runs into them, and then fly: each has a speed, a spin, falls,
 * bounces, and comes to rest flat on one of its faces. They are light: they never stop a vehicle, only take a little
 * of its speed, and they do not push one another about (a box that loses what it stood on simply falls).
 * One draw call for all of them.
 */
export function lightBoxes(m: MissionCtx, st: Stage, cap: number, seed: number): Boxes {
  const g = m.g;
  const rng = seeded(seed);
  const map = boxFace(st);
  const geo = st.keep(new THREE.BoxGeometry(1, 1, 1));
  const mat = st.keep(new THREE.MeshStandardMaterial({ map, roughness: 0.74, metalness: 0.02 }));
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  st.add(mesh);

  const pos = new Float32Array(cap * 3);
  const vel = new Float32Array(cap * 3);
  const spin = new Float32Array(cap * 3);
  const rot = new Float32Array(cap * 4);
  const size = new Float32Array(cap * 3);
  const home = new Float32Array(cap * 7);
  const state = new Uint8Array(cap);
  /** game time before which a box cannot be struck again (or it would be struck every frame while it is still inside the car) */
  const free = new Float32Array(cap);
  /** what a settling box turns towards, and how far it has got */
  const goal = new Float32Array(cap * 4);
  const ease = new Float32Array(cap);
  const counted = new Uint8Array(cap);
  let n = 0;
  let knocked = 0;
  let awake = 0;
  let lastThud = -1;

  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const dq = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const p3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const mtx = new THREE.Matrix4();
  const tint = new THREE.Color();
  const local = { ahead: 0, left: 0 };
  const probe = { x: 0, z: 0 };

  const write = (i: number) => {
    const gone = state[i] === GONE;
    p3.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    q.set(rot[i * 4], rot[i * 4 + 1], rot[i * 4 + 2], rot[i * 4 + 3]);
    if (gone) s3.setScalar(0.0001);
    else s3.set(size[i * 3], size[i * 3 + 1], size[i * 3 + 2]);
    mtx.compose(p3, q, s3);
    mesh.setMatrixAt(i, mtx);
  };
  /** How far the box reaches below its middle, turned as it is. */
  const reach = (i: number) => {
    const x = rot[i * 4];
    const y = rot[i * 4 + 1];
    const z = rot[i * 4 + 2];
    const w = rot[i * 4 + 3];
    // the second row of the turn: how much of each of the box's own axes points up
    const ux = 2 * (x * y + w * z);
    const uy = 1 - 2 * (x * x + z * z);
    const uz = 2 * (y * z - w * x);
    return (Math.abs(ux) * size[i * 3] + Math.abs(uy) * size[i * 3 + 1] + Math.abs(uz) * size[i * 3 + 2]) / 2;
  };
  const wake = (i: number, vx: number, vy: number, vz: number, turn: number, x: number, z: number, by: Vehicle | null, speed: number) => {
    if (state[i] === GONE) return;
    const first = state[i] === ASLEEP;
    if (state[i] === ASLEEP || state[i] === RESTING) awake++;
    state[i] = FLYING;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    spin[i * 3] = (rng() - 0.5) * turn;
    spin[i * 3 + 1] = (rng() - 0.5) * turn;
    spin[i * 3 + 2] = (rng() - 0.5) * turn;
    free[i] = g.time + 0.35;
    if (!counted[i]) {
      counted[i] = 1;
      knocked++;
      if (st.live) boxes.onKnock?.(i, x, z, speed, by);
    }
    if (!first) return;
    // what stood on it has nothing under it now
    const hx = home[i * 7];
    const hy = home[i * 7 + 1];
    const hz = home[i * 7 + 2];
    const wide = Math.max(size[i * 3], size[i * 3 + 2]) * 0.85;
    for (let j = 0; j < n; j++) {
      if (state[j] !== ASLEEP || home[j * 7 + 1] <= hy + 0.05) continue;
      if (Math.abs(home[j * 7] - hx) > wide || Math.abs(home[j * 7 + 2] - hz) > wide) continue;
      wake(j, vx * (0.25 + rng() * 0.4), 0.6 + rng() * 1.6, vz * (0.25 + rng() * 0.4), turn * 0.5, x, z, by, speed * 0.5);
    }
  };

  /** A vehicle ploughs through: every box its body covers is thrown ahead of it and to the side. */
  const sweepCar = (v: Vehicle) => {
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 1.2) return;
    const halfL = v.spec.length / 2 + 0.25;
    const halfW = v.spec.width / 2 + 0.15;
    const far = halfL + 2.5;
    let drag = 0;
    let hits = 0;
    let hx = 0;
    let hz = 0;
    for (let i = 0; i < n; i++) {
      if (state[i] === GONE || g.time < free[i]) continue;
      const x = pos[i * 3];
      const z = pos[i * 3 + 2];
      const dx = x - v.x;
      const dz = z - v.z;
      if (dx > far || dx < -far || dz > far || dz < -far) continue;
      const r = Math.max(size[i * 3], size[i * 3 + 2]) * 0.5;
      inCar(v, x, z, local);
      if (Math.abs(local.ahead) > halfL + r || Math.abs(local.left) > halfW + r) continue;
      const y = pos[i * 3 + 1];
      if (y - size[i * 3 + 1] > v.y + 2.6 || y + size[i * 3 + 1] < v.y - 0.3) continue;
      // thrown the way the car goes, a little faster than it, and out to the side it was caught on
      const side = clamp(local.left / halfW, -1, 1) * speed * 0.3;
      const cos = Math.cos(v.heading);
      const sin = Math.sin(v.heading);
      const k = 1.05 + rng() * 0.4;
      wake(i, v.vx * k + cos * side, Math.min(11, 2.4 + speed * (0.2 + rng() * 0.22)), v.vz * k - sin * side, 4 + speed * 0.7, x, z, v, speed);
      const volume = size[i * 3] * size[i * 3 + 1] * size[i * 3 + 2];
      drag += Math.min(0.05, (volume * 0.5) / (v.spec.mass * 10));
      hits++;
      hx = x;
      hz = z;
    }
    if (!hits) return;
    // the weight of what was hit: a little of the speed goes with it
    const keepSpeed = Math.max(0.8, 1 - drag);
    v.vx *= keepSpeed;
    v.vz *= keepSpeed;
    g.fx.dust(hx, hz, Math.min(8, 2 + hits));
    if (g.time - lastThud > 0.1) {
      lastThud = g.time;
      // it sounds and shakes like any street furniture sent flying
      g.events.emit("prop:hit", { kind: "crate", x: hx, z: hz, by: v });
    }
  };

  /** Kit on foot shoulders a box aside. */
  const sweepFoot = () => {
    const p = g.player;
    if (p.mode !== "foot" || p.speed < 1.5) return;
    for (let i = 0; i < n; i++) {
      if (state[i] === GONE || g.time < free[i]) continue;
      const dx = pos[i * 3] - p.pos.x;
      const dz = pos[i * 3 + 2] - p.pos.z;
      const r = Math.max(size[i * 3], size[i * 3 + 2]) * 0.5 + 0.4;
      if (dx * dx + dz * dz > r * r || Math.abs(pos[i * 3 + 1] - p.pos.y - 0.8) > 1.2) continue;
      const d = Math.hypot(dx, dz) || 1;
      wake(i, (dx / d) * 3.5, 2.6, (dz / d) * 3.5, 5, pos[i * 3], pos[i * 3 + 2], null, 3);
      if (g.time - lastThud > 0.2) {
        lastThud = g.time;
        g.events.emit("prop:hit", { kind: "crate", x: pos[i * 3], z: pos[i * 3 + 2] });
      }
    }
  };

  const fly = (i: number, dt: number) => {
    const a = i * 3;
    const r = i * 4;
    vel[a + 1] -= GRAVITY * dt;
    pos[a] += vel[a] * dt;
    pos[a + 1] += vel[a + 1] * dt;
    pos[a + 2] += vel[a + 2] * dt;
    // the spin turns it
    const wx = spin[a];
    const wy = spin[a + 1];
    const wz = spin[a + 2];
    const rate = Math.hypot(wx, wy, wz);
    if (rate > 0.01) {
      dq.setFromAxisAngle(axis.set(wx / rate, wy / rate, wz / rate), rate * dt);
      q.set(rot[r], rot[r + 1], rot[r + 2], rot[r + 3]).premultiply(dq).normalize();
      rot[r] = q.x;
      rot[r + 1] = q.y;
      rot[r + 2] = q.z;
      rot[r + 3] = q.w;
    }
    // walls turn it back
    probe.x = pos[a];
    probe.z = pos[a + 2];
    const wall = g.physics.resolve(probe, Math.max(size[a], size[a + 2]) * 0.4, pos[a + 1] - size[a + 1] * 0.5, 0.3);
    if (wall) {
      pos[a] = probe.x;
      pos[a + 2] = probe.z;
      const into = vel[a] * wall.nx + vel[a + 2] * wall.nz;
      if (into < 0) {
        vel[a] -= 1.5 * into * wall.nx;
        vel[a + 2] -= 1.5 * into * wall.nz;
      }
    }
    const floor = g.world.ground(pos[a], pos[a + 2]);
    if (g.world.isWater(pos[a], pos[a + 2])) {
      if (pos[a + 1] < SEA) {
        g.fx.splash(pos[a], pos[a + 2], 0.6);
        state[i] = GONE;
        awake--;
      }
      return;
    }
    const low = reach(i);
    if (pos[a + 1] - low > floor) return;
    pos[a + 1] = floor + low;
    if (vel[a + 1] < -2.2) {
      // a bounce: some of the fall comes back, and the blow sets it tumbling another way
      vel[a + 1] *= -0.36;
      vel[a] *= 0.74;
      vel[a + 2] *= 0.74;
      spin[a] = spin[a] * 0.6 + vel[a + 2] * 0.5;
      spin[a + 2] = spin[a + 2] * 0.6 - vel[a] * 0.5;
      spin[a + 1] *= 0.6;
      return;
    }
    vel[a + 1] = 0;
    const slow = Math.exp(-3.4 * dt);
    vel[a] *= slow;
    vel[a + 2] *= slow;
    const still = Math.exp(-5 * dt);
    spin[a] *= still;
    spin[a + 1] *= still;
    spin[a + 2] *= still;
    if (vel[a] * vel[a] + vel[a + 2] * vel[a + 2] > 0.5 || rate > 1.4) return;
    // nearly still: it tips onto whichever face is nearest the ground
    const x = rot[r];
    const y = rot[r + 1];
    const z = rot[r + 2];
    const w = rot[r + 3];
    const ux = 2 * (x * y + w * z);
    const uy = 1 - 2 * (x * x + z * z);
    const uz = 2 * (y * z - w * x);
    const ax = Math.abs(ux);
    const ay = Math.abs(uy);
    const az = Math.abs(uz);
    if (ax >= ay && ax >= az) axis.set(Math.sign(ux), 0, 0);
    else if (ay >= az) axis.set(0, Math.sign(uy), 0);
    else axis.set(0, 0, Math.sign(uz));
    q.set(x, y, z, w);
    axis.applyQuaternion(q);
    q2.setFromUnitVectors(axis, up).multiply(q).normalize();
    goal[r] = q2.x;
    goal[r + 1] = q2.y;
    goal[r + 2] = q2.z;
    goal[r + 3] = q2.w;
    ease[i] = 0;
    state[i] = SETTLING;
    vel[a] = vel[a + 2] = 0;
  };

  const settle = (i: number, dt: number) => {
    const r = i * 4;
    ease[i] = Math.min(1, ease[i] + dt / 0.22);
    q.set(rot[r], rot[r + 1], rot[r + 2], rot[r + 3]);
    q2.set(goal[r], goal[r + 1], goal[r + 2], goal[r + 3]);
    q.slerp(q2, ease[i]);
    rot[r] = q.x;
    rot[r + 1] = q.y;
    rot[r + 2] = q.z;
    rot[r + 3] = q.w;
    pos[i * 3 + 1] = g.world.ground(pos[i * 3], pos[i * 3 + 2]) + reach(i);
    if (ease[i] < 1) return;
    state[i] = RESTING;
    awake--;
  };

  st.each((dt) => {
    if (dt <= 0 || n === 0) return;
    const p = g.player.pos;
    for (const v of g.vehicles.all) {
      if (Math.abs(v.x - p.x) > 90 || Math.abs(v.z - p.z) > 90) continue;
      sweepCar(v);
    }
    sweepFoot();
    if (awake <= 0) return;
    for (let i = 0; i < n; i++) {
      if (state[i] === FLYING) fly(i, dt);
      else if (state[i] === SETTLING) settle(i, dt);
      else continue;
      write(i);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  const boxes: Boxes = {
    mesh,
    get count() {
      return n;
    },
    get knocked() {
      return knocked;
    },
    onKnock: null,
    add(x, y, z, sx, sy, sz, heading, color) {
      if (n >= cap) return n - 1;
      const i = n++;
      q.setFromAxisAngle(up, heading);
      pos[i * 3] = home[i * 7] = x;
      pos[i * 3 + 1] = home[i * 7 + 1] = y + sy / 2;
      pos[i * 3 + 2] = home[i * 7 + 2] = z;
      rot[i * 4] = home[i * 7 + 3] = q.x;
      rot[i * 4 + 1] = home[i * 7 + 4] = q.y;
      rot[i * 4 + 2] = home[i * 7 + 5] = q.z;
      rot[i * 4 + 3] = home[i * 7 + 6] = q.w;
      size[i * 3] = sx;
      size[i * 3 + 1] = sy;
      size[i * 3 + 2] = sz;
      state[i] = ASLEEP;
      write(i);
      mesh.setColorAt(i, tint.set(color));
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return i;
    },
    down: (i) => counted[i] === 1,
    restore(x, z, r) {
      for (let i = 0; i < n; i++) {
        if (state[i] === ASLEEP) continue;
        if (x !== undefined && z !== undefined && r !== undefined && Math.hypot(home[i * 7] - x, home[i * 7 + 2] - z) > r) continue;
        if (state[i] === FLYING || state[i] === SETTLING) awake--;
        state[i] = ASLEEP;
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = home[i * 7 + k];
        for (let k = 0; k < 4; k++) rot[i * 4 + k] = home[i * 7 + 3 + k];
        if (counted[i]) {
          counted[i] = 0;
          knocked--;
        }
        write(i);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
  return boxes;
}
