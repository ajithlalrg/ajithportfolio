/**
 * What the first six tickets of Sprint 2 share: a stage that remembers everything a ticket puts in the world so that
 * it can all be struck again, the parcel that is seen on whatever carries it, a second bar on the HUD, what a
 * checkpoint remembers, and a few small helpers for roads and for getting into things.
 */
import * as THREE from "three";
import { tileOf, mid } from "../city";
import { KERB, PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Ability, Blip, Game, MissionCtx, Vehicle } from "../types";
import { clamp01 } from "../util";
import { hint, scenery } from "./lib";

/* ------------------------------------------------------------------ the stage */

type Freeable = { dispose(): void };

/** Everything one ticket builds: meshes, what they are made of, and the solid boxes under them. */
export interface Stage {
  /** the one thing the ticket adds to the scene: everything else hangs from it */
  readonly root: THREE.Group;
  /** Remembers a geometry, a material or a texture, to be freed when the stage is struck. */
  keep<T extends Freeable>(thing: T): T;
  /** Adds an object to the stage, or to something else in the world (a vehicle, Kit): it is taken off again with the stage. */
  add<T extends THREE.Object3D>(object: T, parent?: THREE.Object3D): T;
  /** A solid box, and a solid post: both go with the stage. */
  box(minX: number, minZ: number, maxX: number, maxZ: number, top: number, tag?: string): number;
  post(x: number, z: number, r: number, top: number, tag?: string): number;
  unbox(id: number): void;
  strike(): void;
}

/**
 * stays: the set may still be under Kit's feet when the ticket ships, so it is left standing until Kit has gone
 * (each, when given, keeps it alive until then). Otherwise it goes the moment the ticket ends.
 */
export function stage(m: MissionCtx, stays = false, each?: (dt: number) => void): Stage {
  const g = m.g;
  const root = new THREE.Group();
  root.name = "ticket set";
  g.scene.add(root);
  const kept: Freeable[] = [];
  const loose: THREE.Object3D[] = [];
  const solids = new Set<number>();
  let struck = false;
  const st: Stage = {
    root,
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
      if (!solids.delete(id)) return;
      g.physics.remove(id);
    },
    strike() {
      if (struck) return;
      struck = true;
      g.scene.remove(root);
      for (const o of loose.splice(0)) o.parent?.remove(o);
      for (const id of solids) g.physics.remove(id);
      solids.clear();
      for (const thing of kept.splice(0)) thing.dispose();
    },
  };
  if (stays) scenery(m, st.strike, each);
  else {
    m.onEnd(st.strike);
    if (each) m.each(each);
  }
  return st;
}

/** A colour brighter than white can be, so that an unlit surface of it glows through the bloom. */
export const glow = (hex: string, strength: number, out = new THREE.Color()) => out.set(hex).multiplyScalar(strength);

/** Arrowheads pointing along the picture's +U, white on nothing: scrolled over a launch strip or a hand-over bay. */
export function chevrons(st: Stage) {
  const [canvas, c] = canvas2d(64, 64);
  c.clearRect(0, 0, 64, 64);
  c.strokeStyle = "#ffffff";
  c.lineWidth = 9;
  c.lineJoin = "miter";
  for (const x of [6, 38]) {
    c.beginPath();
    c.moveTo(x, 8);
    c.lineTo(x + 20, 32);
    c.lineTo(x, 56);
    c.stroke();
  }
  const map = st.keep(new THREE.CanvasTexture(canvas));
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/**
 * A strip of light lying on the ground, with arrowheads that run along it towards its heading: length metres long,
 * width across. One mesh. Returns it with the function that keeps the arrows moving.
 */
export function strip(st: Stage, x: number, y: number, z: number, heading: number, length: number, width: number, color: string) {
  const map = chevrons(st);
  map.repeat.set(Math.max(1, Math.round(length / width)), 1);
  const geo = st.keep(new THREE.PlaneGeometry(length, width).rotateX(-Math.PI / 2));
  const mat = st.keep(new THREE.MeshBasicMaterial({ map, color: glow(color, 2.4), transparent: true, depthWrite: false, fog: false }));
  const mesh = new THREE.Mesh(geo, mat);
  // the plane's long side is its own X: turned so that X runs along the heading
  mesh.rotation.y = heading - Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.renderOrder = 2;
  st.add(mesh);
  return {
    mesh,
    run(dt: number, speed = 1.6) {
      map.offset.x -= dt * speed;
    },
  };
}

/* ----------------------------------------------------------------- the parcel */

/** One face of the parcel: pale card, dark tape both ways, a lit label. The same picture lights it. */
function parcelFace(st: Stage) {
  const [canvas, c] = canvas2d(64, 64);
  c.fillStyle = "#fff4d2";
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = "#3a2f58";
  c.fillRect(27, 0, 10, 64);
  c.fillRect(0, 27, 64, 10);
  c.fillStyle = "#ffffff";
  c.fillRect(6, 6, 16, 10);
  c.fillRect(42, 48, 16, 10);
  const map = st.keep(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** A glowing box: the thing being delivered. One mesh. */
export function parcelMesh(st: Stage, color: string = PALETTE.sun, size = 0.62) {
  const map = parcelFace(st);
  const geo = st.keep(new THREE.BoxGeometry(size, size * 0.8, size));
  const mat = st.keep(new THREE.MeshStandardMaterial({ map, emissive: color, emissiveMap: map, emissiveIntensity: 1.9, roughness: 0.6 }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

const box3 = new THREE.Box3();
const roofs = new WeakMap<Vehicle, number>();
/** How high a vehicle's roof is above its wheels (measured once, before anything of ours sits on it). */
export function roofOf(v: Vehicle) {
  const known = roofs.get(v);
  if (known !== undefined) return known;
  v.root.updateWorldMatrix(true, true);
  box3.setFromObject(v.root);
  const h = Number.isFinite(box3.max.y) ? Math.min(3.6, Math.max(0.9, box3.max.y - v.root.position.y)) : 1.5;
  roofs.set(v, h);
  return h;
}

export type Holder = Vehicle | "kit" | null;
export interface Carried {
  readonly mesh: THREE.Mesh;
  /** Who has it now: a vehicle (on its roof, or its rack), Kit (on its back), or nobody (it is hidden). */
  on(holder: Holder): void;
  readonly holder: Holder;
}
/** The parcel, seen on whoever carries it. It turns slowly where it sits so that it catches the eye. */
export function carry(m: MissionCtx, st: Stage, color: string = PALETTE.sun): Carried {
  const g = m.g;
  const mesh = parcelMesh(st, color);
  let holder: Holder = null;
  let spin = 0;
  mesh.visible = false;
  st.add(mesh);
  // it rides on things that are not the stage's: it is taken off them when the ticket ends
  m.onEnd(() => mesh.parent?.remove(mesh));
  m.each((dt) => {
    if (!holder) return;
    spin += dt * 1.4;
    mesh.rotation.y = holder === "kit" ? 0 : spin;
  });
  return {
    mesh,
    get holder() {
      return holder;
    },
    on(next) {
      holder = next;
      mesh.visible = next !== null;
      if (!next) return;
      if (next === "kit") {
        g.player.root.add(mesh);
        mesh.position.set(0, 1.12, -0.36);
        mesh.scale.setScalar(0.72);
        return;
      }
      // measured before the parcel is on it, so that the parcel is not taken for the roof
      mesh.parent?.remove(mesh);
      const roof = roofOf(next);
      next.root.add(mesh);
      if (next.spec.open) mesh.position.set(0, Math.min(roof, 1.05), -next.spec.length * 0.36);
      else mesh.position.set(0, roof + 0.32, next.kind === "truck" ? next.spec.length * 0.24 : -0.2);
      mesh.scale.setScalar(next.spec.open ? 0.8 : 1);
    },
  };
}

/** Something thrown from one place to another in an arc: it is there for the flight and gone when it lands. */
export function fling(m: MissionCtx, st: Stage, mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, seconds: number, landed?: () => void) {
  let t = 0;
  st.add(mesh);
  const stop = m.each((dt) => {
    t += dt / seconds;
    const k = clamp01(t);
    mesh.position.lerpVectors(from, to, k);
    mesh.position.y += Math.sin(k * Math.PI) * (2 + from.distanceTo(to) * 0.12);
    mesh.rotation.x += dt * 9;
    mesh.rotation.z += dt * 6;
    if (t < 1) return;
    stop();
    st.root.remove(mesh);
    landed?.();
  });
}

/* ---------------------------------------------------------------------- HUD */

/**
 * A second bar, for a ticket that has two things to watch: the wide bar at the top of the screen, with a name.
 * Returns the function that sets it, 0..1.
 */
export function sideBar(m: MissionCtx, name: string) {
  const g = m.g;
  let shown = -1;
  m.onEnd(() => g.ui.set({ boss: null }));
  return (share: number) => {
    const v = Math.round(clamp01(share) * 50) / 50;
    if (v === shown) return;
    shown = v;
    g.ui.set({ boss: { name, health: v } });
  };
}

/* -------------------------------------------------------------- checkpoints */

/** Takes a checkpoint that also remembers a few whole numbers: how far the ticket is, what is left on its clock. */
export function mark(m: MissionCtx, stageName: string, data: Record<string, number> = {}) {
  const parts = [stageName];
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
    stage: parts[0],
    num(key: string, fallback: number) {
      const v = data.get(key);
      return v !== undefined && Number.isFinite(v) ? v : fallback;
    },
  };
}

/* ------------------------------------------------------------------- helpers */

/**
 * Offers the ticket's own ride from anywhere along its side, its nose or its tail. The city's offer counts from the
 * middle of a vehicle, which at the tail of the long truck is further than it reaches, and it may mean another car.
 */
export function offerRide(m: MissionCtx, v: Vehicle) {
  const g = m.g;
  const p = g.player;
  const text = `Get ${v.spec.open ? "on" : "in"} ${v.spec.name}`;
  /** climbing in takes a moment: a second press of the key meanwhile would only start it again */
  let busy = 0;
  const use = () => {
    busy = g.time + 1.4;
    p.enter(v);
  };
  return m.each(() => {
    if (p.mode !== "foot" || p.frozen || v.dead || g.time < busy) return;
    const sin = Math.sin(v.heading);
    const cos = Math.cos(v.heading);
    const dx = p.pos.x - v.x;
    const dz = p.pos.z - v.z;
    if (Math.abs(dx * sin + dz * cos) < v.spec.length / 2 + 2 && Math.abs(dx * cos - dz * sin) < v.spec.width / 2 + 2.2) g.interact.offer(text, use, 1.6);
  });
}

/** Waits until Kit is in (or on) a vehicle, with a ring round it and the key to press. */
export async function board(m: MissionCtx, v: Vehicle, verb = "Get in") {
  const g = m.g;
  if (g.player.vehicle === v) return;
  const how = hint(g, "enter");
  m.objective(`${verb} the ${v.spec.name}`, verb === "Get on" ? how : how.replace("get on", "get in"));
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

/**
 * Keeps the objective honest while a stretch of a ticket is about one vehicle, and can be let go of when the ticket
 * moves on to the next: out of the vehicle, the objective says to get back in and the map shows where it is.
 */
export function riding(m: MissionCtx, v: Vehicle, back: string) {
  let text = "";
  let sub: string | undefined;
  let out = false;
  let blip: Blip | null = null;
  const show = () => {
    if (out) m.objective(back);
    else if (text) m.objective(text, sub);
  };
  const stop = m.each(() => {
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
    stop() {
      stop();
      blip?.remove();
      blip = null;
    },
  };
}

/**
 * A ticket's own ride takes its knocks: what a crash costs is the seconds it loses, not the ticket. Its health never
 * falls to where it would catch fire, and it mends as it goes.
 */
export function sturdy(m: MissionCtx, v: Vehicle, floor = 0.5, mend = 7) {
  m.each((dt) => {
    const full = v.spec.health;
    if (v.dead || v.health >= full) return;
    v.health = Math.min(full, Math.max(v.health, full * floor) + dt * mend);
  });
}

/** Nobody in the street stops Kit for a chat: the key that talks is the key that gets into the ticket's ride. */
export function quiet(m: MissionCtx) {
  const g = m.g;
  g.social.enabled = false;
  m.onEnd(() => {
    g.social.enabled = true;
  });
}

/**
 * Hands Kit something new for the length of the ticket. It is Kit's for good once the ticket ships; a ticket that
 * fails or is dropped takes it back. Returns false when Kit had it already.
 */
export function lend(m: MissionCtx, ability: Ability, id: string) {
  const g = m.g;
  const own = g.save.data.upgrades;
  if (own[ability]) return false;
  g.player.grant(ability);
  m.onEnd(() => {
    delete own[ability];
    // whether the ticket has shipped is only written down after its things are cleared away
    queueMicrotask(() => {
      if (g.save.data.missionsDone.includes(id)) g.player.grant(ability);
    });
  });
  return true;
}

/**
 * The work is done and only the last line is still to be said: from here on nothing that happens to Kit or to the
 * ride can take the ticket back.
 */
export function won(m: MissionCtx) {
  m.allow?.("wreck");
  m.allow?.("down");
}

/** Traffic Control looks the other way for this ticket and the street keeps to itself; both are put back when it ends. */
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

/** Thins the traffic (or thickens it) for this ticket. */
export function trafficAt(m: MissionCtx, density: number) {
  const g = m.g;
  const was = g.traffic.density;
  g.traffic.density = density;
  m.onEnd(() => {
    g.traffic.density = was;
  });
}

/**
 * Is this point on tarmac? On a stretch of street the carriageway is the middle ten metres; where streets cross, all
 * but the four corners. Anything that is not a street at all is not tarmac.
 */
export function onTarmac(g: Game, x: number, z: number) {
  const kind = g.world.tile(x, z);
  if (kind !== "road" && kind !== "bridge") return false;
  const i = tileOf(x);
  const j = tileOf(z);
  const dx = Math.abs(x - mid(i));
  const dz = Math.abs(z - mid(j));
  const street = (a: number, b: number) => {
    const k = g.world.tile(mid(a), mid(b));
    return k === "road" || k === "bridge";
  };
  const alongX = street(i - 1, j) || street(i + 1, j);
  const alongZ = street(i, j - 1) || street(i, j + 1);
  if (alongX && alongZ) return dx < KERB || dz < KERB;
  return alongX ? dz < KERB : dx < KERB;
}

/** The middle of the lane for a vehicle going along a street with this heading: traffic keeps to the left. */
export const laneAt = (x: number, z: number, heading: number, out = { x: 0, z: 0 }) => {
  out.x = x + Math.cos(heading) * 2.5;
  out.z = z - Math.sin(heading) * 2.5;
  return out;
};

/** Counts three, two, one with the player held where they are, then lets go. */
export async function countIn(m: MissionCtx, go = "Go", sub?: string) {
  const g = m.g;
  g.player.frozen = true;
  m.onEnd(() => {
    g.player.frozen = false;
  });
  for (const count of ["3", "2", "1"]) {
    g.ui.banner("info", count, undefined, 0.6);
    g.audio.sfx("countdown");
    await m.wait(0.6);
  }
  g.player.frozen = false;
  g.ui.banner("info", go, sub, 1.4);
  g.audio.sfx("go");
}
