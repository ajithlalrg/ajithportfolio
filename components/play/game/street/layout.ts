/**
 * Where everything stands. Each part of the city is furnished by its own rules, always the same way (one seed), and
 * every single place is checked: nothing stands on a carriageway, at a junction, at a named place, in the way of a
 * jump, in the water, or inside a building.
 */
import * as THREE from "three";
import { HALF, tileOf } from "../city";
import { PALETTE, TILE } from "../config";
import type { Game, Lane, Ramp, Rng, TileKind } from "../types";
import { pick, range, seeded } from "../util";
import type { Field, Item } from "./field";
import * as models from "./models";
import { isKind, KINDS, type KindName, type KindSpec } from "./models";
import type { SignSheet } from "./signs";

type Tint = readonly [number, number, number];
const color = new THREE.Color();
const tint = (hex: string): Tint => {
  color.set(hex);
  return [color.r, color.g, color.b];
};
const tints = (...list: string[]) => list.map(tint);

const GREENS = tints("#62b552", "#77c24c", "#4aa45a", "#8fca52");
const GOLDS = tints("#f0b73e", "#f08a3c", "#e8c24a");
const BLOSSOM = tints("#ff9ccb", "#ffc0dc", "#ff7fb6");
const COLUMNS = tints("#4db36b", "#5dbb5f", "#43a47a");
const FIRS = tints("#3f9a66", "#358a63", "#4ea35a");
const FRONDS = tints("#62c95a", "#4fbf6a", "#7ace52");
const BUSHES = tints("#58ad50", "#6fbb48", "#44985c", "#e07aa8");
const BRIGHT = tints(PALETTE.tomato, "#3f66f0", PALETTE.sun, PALETTE.green, PALETTE.pink, PALETTE.violet, PALETTE.cyan);
const BINS = tints("#1f9f6a", "#2b6bd6", "#2f8f8a");
const PALE = tints("#e9e1d2", "#d8dde8", "#f0d9c0");
const TIMBER = tints("#ffffff", "#ffe2c0", "#e8d0b0");
const DRUMS = tints("#2b6bd6", "#f0b000", "#1f9f6a", "#e2472e");
const RAILS = { canal: tint("#2c3a5c"), pier: tint("#f4f1ea") };
const WHITE: Tint = [1, 1, 1];
const METER = tint("#a9b6d6");

export interface Lit {
  item: Item;
  node: number;
  heading: number;
}
export interface Plan {
  /** traffic lights, to be told what they show */
  signals: Lit[];
  /** where the water jets are: place, height of the nozzle, height of the jet */
  fountains: { x: number; z: number }[];
  /** obstacles made, to be taken away at the end */
  solids: number[];
}

interface PutOptions {
  tint?: Tint;
  a?: number;
  b?: number;
  scale?: number;
  tall?: number;
  /** what the ground may be (any dry ground when left out) */
  on?: TileKind;
  /** room to keep to the water, in metres */
  shore?: number;
  /** room it needs beyond its own size */
  room?: number;
}

/** The half of its ground plan that must be free. */
const footOf = (spec: KindSpec) => spec.foot ?? (spec.solid ? spec.solid.r + 0.3 : spec.soft ? 0.5 : Math.max(spec.half[0], spec.half[2]) * 0.9);

export function furnish(g: Game, field: Field, signs: SignSheet): Plan {
  const world = g.world;
  const rng = seeded(60607);
  const plan: Plan = { signals: [], fountains: [], solids: [] };
  const probe = { x: 0, z: 0 };
  /** Open ground that a ticket builds on or drives through: [x, z, r]. */
  const workshop = world.poi("workshop");
  const market = world.poi("market");
  const park = world.poi("park");
  const keep: [number, number, number][] = [
    // the crates that the story begins in, on the promenade, and the scooter by the Workshop
    [workshop.x + 30, 123, 7.5],
    [workshop.x + 22, 123, 6],
    [workshop.x + 38, 123, 6],
    [workshop.x, workshop.z, 7],
    // the mosaics in the middle of the square and of the park stay open
    [market.x, market.z, 9],
    [park.x, park.z, 9],
    [world.poi("garage").x - 4, world.poi("garage").z - 9, 7],
    // the bug nests, and room for a fight round each
    [308, 36, 10.5],
    [-474, 64, 10.5],
    [424, -540, 10.5],
    [64, 396, 10.5],
    [-168, -368, 10.5],
    [-434, 524, 10.5],
  ];
  // cars turn in at these doors
  for (const id of ["garage", "service", "service-north", "service-east", "paint", "paint-docks"]) {
    const door = world.poi(id);
    keep.push([door.x, door.z, 6.5]);
  }

  const inJump = (r: Ramp, x: number, z: number, room: number) => {
    const sin = Math.sin(r.heading);
    const cos = Math.cos(r.heading);
    const dx = x - r.x;
    const dz = z - r.z;
    const along = dx * sin + dz * cos;
    const across = Math.abs(dx * cos - dz * sin);
    if (along > -15 - room && along < r.length + 15 + room && across < r.width / 2 + 2 + room) return true;
    // a jump over the water lands a long way off
    return r.height > 3 && along > 0 && along < r.length + 66 && across < r.width / 2 + 1.5 + room;
  };
  const clear = (x: number, z: number, foot: number, stands: boolean, shore: number) => {
    for (const p of world.pois) if (Math.hypot(p.x - x, p.z - z) < (stands ? 4.4 : 3.1) + foot) return false;
    for (const [kx, kz, r] of keep) if (Math.hypot(kx - x, kz - z) < r + foot) return false;
    for (const r of world.ramps) if (inJump(r, x, z, foot)) return false;
    const w = foot + shore;
    if (world.isWater(x, z) || world.isWater(x + w, z) || world.isWater(x - w, z) || world.isWater(x, z + w) || world.isWater(x, z - w)) return false;
    return true;
  };

  /** Puts one piece down if there is room for it. */
  const put = (name: KindName, x: number, z: number, heading: number, o: PutOptions = {}): Item | null => {
    const spec: KindSpec = KINDS[name];
    const foot = footOf(spec) * (o.scale ?? 1);
    const stands = !!(spec.solid || spec.solidBox);
    if (o.on && world.tile(x, z) !== o.on) return null;
    if (!clear(x, z, foot, stands, o.shore ?? 0.8)) return null;
    probe.x = x;
    probe.z = z;
    const room = o.room ?? 0;
    if (g.physics.resolve(probe, foot + room, 0, 0.02)) return null;
    let free = true;
    field.around(x, z, foot + 5, (it) => {
      const k = it.kind.spec;
      if (k.soft && spec.soft) return;
      if (Math.hypot(it.x - x, it.z - z) < foot + room + footOf(k)) free = false;
    });
    if (!free) return null;
    return force(name, x, z, heading, o);
  };
  /** The same without asking. */
  const force = (name: KindName, x: number, z: number, heading: number, o: PutOptions = {}) => {
    const spec: KindSpec = KINDS[name];
    const item = field.add(name, x, world.ground(x, z), z, heading, o);
    if (spec.solid) plan.solids.push(g.physics.addCircle(x, z, spec.solid.r * (o.scale ?? 1), spec.solid.top, name === "oak" || name === "palm" || name === "pine" || name === "poplar" ? "tree" : "post"));
    else if (spec.solidBox) {
      const side = Math.abs(Math.sin(heading)) > 0.7;
      const hx = side ? spec.solidBox.z : spec.solidBox.x;
      const hz = side ? spec.solidBox.x : spec.solidBox.z;
      plan.solids.push(g.physics.addBox(x - hx, z - hz, x + hx, z + hz, spec.solidBox.top, name === "rail" ? "rail" : "wall"));
    }
    return item;
  };
  const turned = (r: Rng) => r() * Math.PI * 2;
  const tree = (name: "oak" | "poplar" | "palm" | "pine", x: number, z: number, list: readonly Tint[], o: PutOptions = {}) =>
    put(name, x, z, name === "poplar" ? 0 : turned(rng), { tint: pick(rng, list), scale: range(rng, 0.86, 1.2), tall: range(rng, 0.92, 1.14), room: 0.5, ...o });

  /* -------------------------------------------------------------- pavements */

  const { nodes, lanes } = world.roads;
  /** Left of a lane: the kerb runs here, and the walls of the houses there (from the middle of the lane). */
  const KERB = 3.0;
  const WALL = 4.95;
  const spotOn = (lane: Lane, s: number, off: number) => {
    const sin = Math.sin(lane.heading);
    const cos = Math.cos(lane.heading);
    return { x: lane.ax + sin * s + cos * off, z: lane.az + cos * s - sin * off };
  };
  const along = (name: KindName, lane: Lane, s: number, off: number, heading: number, o: PutOptions = {}) => {
    // a row of things ends where the corner begins
    if (s < 0.6 || s > lane.length - 0.6) return null;
    const p = spotOn(lane, s, off);
    return put(name, p.x, p.z, heading, { on: "road", ...o });
  };
  const onTrack = (lane: Lane) => nodes[lane.from].z < -380 && nodes[lane.to].z < -380;
  const stood = (kind: KindName, lane: Lane, s: number) => {
    const into = lane.heading + Math.PI / 2;
    switch (kind) {
      case "bin":
        return along("bin", lane, s, KERB, into, { tint: pick(rng, BINS) });
      case "newsbox": {
        const n = Math.floor(rng() * 3);
        const one = along("newsbox", lane, s, KERB, into, { a: signs.papers[n], tint: BRIGHT[n] });
        if (rng() < 0.7) along("newsbox", lane, s + 0.75, KERB, into, { a: signs.papers[(n + 1) % 3], tint: BRIGHT[(n + 1) % 3] });
        return one;
      }
      case "meter":
        for (let k = 1; k < 4; k++) along("meter", lane, s + k * 3.4, KERB - 0.1, into, { tint: METER });
        return along("meter", lane, s, KERB - 0.1, into, { tint: METER });
      case "bench":
        return along("bench", lane, s, KERB, into, { tint: pick(rng, BRIGHT) });
      case "planter":
        return along("planter", lane, s, KERB, into, { tint: pick(rng, PALE) });
      case "board":
        return along("board", lane, s, WALL - 0.25, lane.heading, { a: pick(rng, signs.boards) });
      case "table":
        // by the kerb, its chairs along the street: nobody has to walk through them, and no awning is in the way of its shade
        return along("table", lane, s, KERB + 0.3, lane.heading, { tint: pick(rng, BRIGHT) });
      case "crate":
        for (let k = 1; k < 3; k++) if (rng() < 0.6) along("crate", lane, s + k * 0.95, WALL - 0.3, into + range(rng, -0.1, 0.1), { tint: pick(rng, TIMBER) });
        return along("crate", lane, s, WALL - 0.3, into, { tint: pick(rng, TIMBER) });
      case "barrel":
        for (let k = 1; k < 4; k++) if (rng() < 0.6) along("barrel", lane, s + k * 0.7, WALL - 0.3 + (k % 2) * 0.1, turned(rng), { tint: pick(rng, DRUMS) });
        return along("barrel", lane, s, WALL - 0.3, turned(rng), { tint: pick(rng, DRUMS) });
      case "cone":
        for (let k = 1; k < 4; k++) along("cone", lane, s + k * 1.6, KERB - 0.1, 0);
        return along("cone", lane, s, KERB - 0.1, 0);
      case "bollard":
        for (let k = 1; k < 5; k++) along("bollard", lane, s + k * 1.5, KERB - 0.15, 0);
        return along("bollard", lane, s, KERB - 0.15, 0);
      default:
        return along(kind, lane, s, KERB, into);
    }
  };

  interface Manner {
    light: "mast" | "lamp";
    /** metres between lamps on one side */
    gap: number;
    banner: number;
    /** trees between the lamps: which, and how many of the places are taken */
    trees: number;
    things: KindName[];
    /** how many of the places left are taken */
    busy: number;
    shelter: number;
  }
  const MANNERS: Record<string, Manner> = {
    oldtown: { light: "lamp", gap: 18, banner: 0, trees: 0.75, things: ["bench", "bin", "table", "table", "board", "postbox", "planter", "hydrant", "newsbox"], busy: 0.34, shelter: 0.1 },
    downtown: { light: "mast", gap: 24, banner: 0.7, trees: 0.8, things: ["newsbox", "meter", "bin", "bench", "hydrant", "postbox", "planter", "bollard", "board"], busy: 0.46, shelter: 0.3 },
    techpark: { light: "mast", gap: 24, banner: 0.45, trees: 0.7, things: ["bench", "bin", "planter", "bollard", "hydrant", "board"], busy: 0.32, shelter: 0.24 },
    heights: { light: "lamp", gap: 20, banner: 0, trees: 0.9, things: ["hydrant", "bin", "bench", "postbox", "planter", "meter"], busy: 0.2, shelter: 0.1 },
    docks: { light: "mast", gap: 24, banner: 0.2, trees: 0, things: ["barrel", "crate", "barrel", "crate", "cone", "barrier", "bin", "bollard"], busy: 0.26, shelter: 0 },
    boardwalk: { light: "mast", gap: 24, banner: 0.8, trees: 0.9, things: ["bench", "table", "table", "bin", "board", "newsbox", "planter", "hydrant"], busy: 0.34, shelter: 0.16 },
    circuit: { light: "mast", gap: 24, banner: 1, trees: 0, things: ["tyres", "cone"], busy: 0.1, shelter: 0 },
  };
  const avenue = (district: string, x: number, z: number) => {
    if (district === "boardwalk") return tree("palm", x, z, FRONDS, { on: "road" });
    if (district === "downtown" || district === "techpark") return tree("poplar", x, z, COLUMNS, { on: "road", scale: range(rng, 0.92, 1.1) });
    const r = rng();
    return tree("oak", x, z, district === "heights" ? (r < 0.42 ? BLOSSOM : GREENS) : r < 0.3 ? GOLDS : GREENS, { on: "road", scale: range(rng, 0.78, 0.98), tall: range(rng, 1.06, 1.24) });
  };

  // traffic lights first, and street names: they have the say at the corners
  for (const node of nodes) {
    if (node.z < -410) continue;
    const ns = signs.ns[tileOf(node.x)] ?? -1;
    const ew = signs.ew[tileOf(node.z)] ?? -1;
    node.out.forEach((id, k) => {
      const lane = lanes[id];
      if (node.signal) {
        // beyond the junction, on the side the driver keeps to, looking back at him; the arm reaches over his lane
        const p = spotOn(lane, 0.95, KERB);
        if (world.tile(p.x, p.z) === "road") {
          const item = force("signal", p.x, p.z, lane.heading + Math.PI, { a: 0 });
          if (item) plan.signals.push({ item, node: node.id, heading: lane.heading });
        }
      }
      if (k % 2 || (ns < 0 && ew < 0)) return;
      const p = spotOn(lane, 1.7, WALL);
      const sx = p.x < node.x;
      const sz = p.z < node.z;
      // turned so that both names point at the junction
      const h = sx === sz ? (sx ? 0 : Math.PI) : sx ? Math.PI / 2 : -Math.PI / 2;
      put("sign", p.x, p.z, h, sx === sz ? { a: ew, b: ns, on: "road" } : { a: ns, b: ew, on: "road" });
    });
  }

  let works = 0;
  for (const lane of lanes) {
    if (onTrack(lane) || lane.length < 14) continue;
    const mid = spotOn(lane, lane.length / 2, KERB);
    const district = world.districtAt(mid.x, mid.z).id;
    const m = MANNERS[district];
    if (!m) continue;
    const back = Math.abs(lane.heading) > 2 || lane.heading < -0.1;
    const out = lane.heading + Math.PI / 2;
    // the lamps of the two sides stand in turn
    const first = back ? 5.5 + m.gap / 2 : 5.5;
    const last = lane.length - 5;
    for (let s = first; s <= last; s += m.gap) {
      // the districts with lanterns fly their banner too, at the start of a street now and then
      const flag = m.light === "lamp" && s === first && rng() < 0.3;
      const lit = m.light === "mast" || flag ? along("mast", lane, s, KERB, lane.heading - Math.PI / 2, { a: flag || rng() < m.banner ? signs.banners[district] : -1, tint: tint(world.districtAt(mid.x, mid.z).color) }) : along("lamp", lane, s, KERB, lane.heading);
      if (!lit) along("lamp", lane, s + 1.5, KERB, lane.heading);
    }
    if (m.shelter && lane.length > 40 && rng() < m.shelter) {
      const s = lane.length * range(rng, 0.4, 0.6);
      along("shelter", lane, s, KERB + 0.1, out, { a: pick(rng, signs.posters), b: signs.stop, tint: pick(rng, BRIGHT), room: 0.1 });
    }
    // a hole in the pavement, fenced off: half a dozen of them in the whole city
    if (works < 7 && lane.length > 40 && rng() < 0.05) {
      works++;
      const s0 = lane.length * 0.62;
      for (let k = 0; k < 3; k++) along("barrier", lane, s0 + k * 2.1, KERB - 0.1, out);
      for (let k = 0; k < 5; k++) along("cone", lane, s0 - 2.2 - k * 1.5, KERB - 0.1, 0);
      along("barrel", lane, s0 + 6, KERB + 0.1, 0, { tint: DRUMS[1] });
    }
    for (let s = first + m.gap / 3; s <= last; s += m.gap / 3) {
      if (rng() > m.trees) continue;
      const p = spotOn(lane, s, KERB + 0.12);
      // not under a lamp
      let lamp = false;
      field.around(p.x, p.z, 3.2, (it) => {
        if ((it.kind.name === "mast" || it.kind.name === "lamp") && Math.hypot(it.x - p.x, it.z - p.z) < 3) lamp = true;
      });
      if (!lamp) avenue(district, p.x, p.z);
    }
    for (let s = 6; s <= last - 1; s += 3.1) if (rng() < m.busy) stood(pick(rng, m.things), lane, s + range(rng, -0.6, 0.6));
  }

  /* ------------------------------------------------------- parks and greens */

  /** Distance from a point to a path: a straight line, or an oval. */
  type Path = { a: [number, number]; b: [number, number]; w: number } | { c: [number, number]; r: [number, number]; w: number };
  const offPath = (paths: Path[], x: number, z: number, room: number) =>
    paths.every((p) => {
      if ("c" in p) {
        const k = Math.hypot((x - p.c[0]) / p.r[0], (z - p.c[1]) / p.r[1]);
        return Math.abs(k - 1) * Math.min(p.r[0], p.r[1]) > p.w / 2 + room;
      }
      const dx = p.b[0] - p.a[0];
      const dz = p.b[1] - p.a[1];
      const t = Math.min(1, Math.max(0, ((x - p.a[0]) * dx + (z - p.a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - p.a[0] - dx * t, z - p.a[1] - dz * t) > p.w / 2 + room;
    });
  /** Clumps of trees with bushes at their feet, over a rectangle of grass. */
  const grove = (x0: number, z0: number, x1: number, z1: number, count: number, paths: Path[], what: (x: number, z: number) => void) => {
    for (let k = 0; k < count; k++) {
      const cx = range(rng, x0 + 3, x1 - 3);
      const cz = range(rng, z0 + 3, z1 - 3);
      const n = 1 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        const x = cx + range(rng, -5, 5);
        const z = cz + range(rng, -5, 5);
        if (x < x0 + 2 || x > x1 - 2 || z < z0 + 2 || z > z1 - 2 || !offPath(paths, x, z, 1.6)) continue;
        if (world.tile(x, z) !== "park") continue;
        what(x, z);
        if (rng() < 0.5) {
          const bx = x + range(rng, -2, 2);
          const bz = z + range(rng, -2, 2);
          if (offPath(paths, bx, bz, 0.8)) put("bush", bx, bz, turned(rng), { on: "park", tint: pick(rng, BUSHES), scale: range(rng, 0.8, 1.4) });
        }
      }
    }
  };
  const leafy = (share: number) => (x: number, z: number) => {
    const r = rng();
    tree("oak", x, z, r < share ? BLOSSOM : r < share + 0.12 ? GOLDS : GREENS, { on: "park", scale: range(rng, 0.9, 1.45), room: 1.1 });
  };
  /** Along a path: benches that look at it, lamps, bins and flower beds. */
  const walk = (points: { x: number; z: number; nx: number; nz: number }[], off: number) => {
    points.forEach((p, i) => {
      const side = i % 2 ? 1 : -1;
      const x = p.x + p.nx * off * side;
      const z = p.z + p.nz * off * side;
      const look = Math.atan2(-p.nx * side, -p.nz * side);
      if (i % 3 === 0) put("lamp", x, z, look, { on: "park" });
      else if (i % 3 === 1) {
        put("bench", x, z, look, { on: "park", tint: pick(rng, BRIGHT) });
        if (rng() < 0.5) put("bin", x + Math.cos(look) * 1.7, z - Math.sin(look) * 1.7, look, { on: "park", tint: BINS[0] });
      } else put("flowers", x, z, look, { on: "park", tint: pick(rng, BRIGHT), room: 0.2 });
    });
  };
  const ovalWalk = (cx: number, cz: number, rx: number, rz: number, n: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + 0.07;
      const nx = Math.cos(a) / rx;
      const nz = Math.sin(a) / rz;
      const l = Math.hypot(nx, nz);
      return { x: cx + Math.cos(a) * rx, z: cz + Math.sin(a) * rz, nx: nx / l, nz: nz / l };
    });
  const straightWalk = (ax: number, az: number, bx: number, bz: number, step: number) => {
    const l = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / l;
    const dz = (bz - az) / l;
    return Array.from({ length: Math.floor(l / step) }, (_, i) => ({ x: ax + dx * (i + 0.5) * step, z: az + dz * (i + 0.5) * step, nx: dz, nz: -dx }));
  };
  const fountain = (x: number, z: number) => {
    if (put("fountain", x, z, 0, { room: 1 })) plan.fountains.push({ x, z });
  };

  // Central Park: the long walk stays open to whoever cuts through it by car, apart from the fountain in its eastern half
  fountain(park.x + 34, park.z);
  const central: Path[] = [
    { a: [-128, -64], b: [32, -64], w: 13 },
    { a: [-48, -96], b: [-48, -32], w: 3.2 },
    { c: [-48, -64], r: [62, 23], w: 2.6 },
  ];
  walk(ovalWalk(-48, -64, 62, 23, 46), 2.3);
  walk(straightWalk(-48, -94, -48, -34, 4.2), 2.6);
  walk(straightWalk(-124, -71.5, 28, -71.5, 9), 0.1);
  grove(-128, -96, 32, -32, 62, central, leafy(0.3));

  // the Green, round its pond
  const green: Path[] = [
    { c: [-368, -184], r: [50, 40], w: 2.6 },
    { a: [-447, -184], b: [-418, -184], w: 2.6 },
    { a: [-318, -184], b: [-305, -184], w: 2.6 },
    { a: [-368, -255], b: [-368, -224], w: 2.6 },
    { a: [-368, -144], b: [-368, -113], w: 2.6 },
  ];
  walk(ovalWalk(-368, -184, 50, 40, 48), 2.3);
  grove(-448, -256, -304, -112, 74, green, leafy(0.22));
  // reeds stand where the grass meets the water
  for (let i = 0; i < 260; i++) {
    const a = turned(rng);
    for (let r = 24; r < 46; r += 0.6) {
      const x = -368 + Math.cos(a) * r;
      const z = -184 + Math.sin(a) * r * 0.86;
      if (world.isWater(x, z)) continue;
      if (Math.sin(a * 5) > -0.25) field.add("reeds", x - Math.cos(a) * 0.5, -0.05, z - Math.sin(a) * 0.5, turned(rng), { scale: range(rng, 0.8, 1.3) });
      break;
    }
  }

  // the little square between the Heights and Downtown
  fountain(-256, 16);
  const small: Path[] = [
    { a: [-286, -14], b: [-226, 46], w: 2.6 },
    { a: [-226, -14], b: [-286, 46], w: 2.6 },
    { c: [-256, 16], r: [9, 9], w: 4 },
  ];
  walk(straightWalk(-284, -12, -226, 46, 5), 2.3);
  walk(straightWalk(-228, -12, -286, 46, 5), 2.3);
  grove(-288, -16, -224, 48, 24, small, leafy(0.8));

  // the green belt outside the ring road: firs and oaks, thinly
  const belt = (i: number, j: number) => {
    const x0 = i * TILE - HALF;
    const z0 = j * TILE - HALF;
    const n = rng() < 0.55 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const x = x0 + range(rng, 2, 14);
      const z = z0 + range(rng, 2, 14);
      const r = rng();
      if (r < 0.5) tree("pine", x, z, FIRS, { on: "park", shore: 3, scale: range(rng, 0.85, 1.4) });
      else if (r < 0.78) tree("oak", x, z, GREENS, { on: "park", shore: 3, scale: range(rng, 0.9, 1.4) });
      else put("bush", x, z, turned(rng), { on: "park", shore: 2, tint: pick(rng, BUSHES), scale: range(rng, 0.9, 1.6) });
    }
  };
  for (let j = 14; j < 70; j++) {
    for (let i = 8; i < 66; i++) {
      if (world.tile(i * TILE - HALF + 8, j * TILE - HALF + 8) !== "park") continue;
      if (i <= 10 || j <= 17 || j >= 65) belt(i, j);
    }
  }

  /* ------------------------------------------------- the market and squares */

  const east = market.x;
  // two rows of stalls that look at each other across a lane, along the south of the square
  for (let x = -281; x <= -150; x += 5.3) {
    if (Math.abs(x - east) < 6) continue;
    put("stall", x, 267, 0, { tint: pick(rng, BRIGHT), on: "plaza" });
    put("stall", x + 1.2, 279, Math.PI, { tint: pick(rng, BRIGHT), on: "plaza" });
    if (rng() < 0.6) put("crate", x + 2.5, 265.6 + rng(), turned(rng), { tint: pick(rng, TIMBER), on: "plaza" });
    if (rng() < 0.5) put("barrel", x + 2.4, 280.5, 0, { tint: pick(rng, DRUMS), on: "plaza" });
  }
  fountain(-170, 245);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    put("table", -170 + Math.sin(a) * 9.4, 245 + Math.cos(a) * 9.4, a, { tint: BRIGHT[i % 2 ? 0 : 2], on: "plaza" });
    const b = a + 0.31;
    put(i % 2 ? "bench" : "planter", -170 + Math.sin(b) * 6.4, 245 + Math.cos(b) * 6.4, b + Math.PI, { tint: i % 2 ? pick(rng, BRIGHT) : PALE[0], on: "plaza" });
  }
  put("kiosk", -281, 234, Math.PI / 2, { a: signs.kiosks[0], tint: BRIGHT[0], on: "plaza" });
  put("kiosk", -281, 246, Math.PI / 2, { a: signs.kiosks[2], tint: BRIGHT[4], on: "plaza" });
  put("kiosk", -150, 232, -Math.PI / 2, { a: signs.kiosks[1], tint: BRIGHT[6], on: "plaza" });
  for (let i = 0; i < 6; i++) put("table", -274 + (i % 2) * 4, 231 + Math.floor(i / 2) * 5.5, turned(rng), { tint: BRIGHT[3], on: "plaza" });
  for (let x = -284; x <= -148; x += 17) {
    put("lamp", x, 226.5, 0, { on: "plaza" });
    put("lamp", x + 2.6, 273, 0, { on: "plaza" });
    put("lamp", x + 6, 286, 0, { on: "plaza" });
    tree("oak", x + 8.5, 286, GREENS, { on: "plaza", scale: 0.85 });
    if (Math.abs(x + 8.5 - east) > 24) tree("oak", x + 8.5, 226.6, GOLDS, { on: "plaza", scale: 0.85 });
  }

  /* ------------------------------------------------ the water's edge, tile by tile */

  const SIDES: [number, number][] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  const isPier = (i: number, j: number) => (i === 43 || i === 44) && j >= 61;
  for (let j = 40; j < 69; j++) {
    for (let i = 8; i < 58; i++) {
      const cx = i * TILE - HALF + 8;
      const cz = j * TILE - HALF + 8;
      if (world.tile(cx, cz) !== "plaza") continue;
      const pier = isPier(i, j);
      for (const [dx, dz] of SIDES) {
        if (!world.isWater(cx + dx * 16, cz + dz * 16)) continue;
        const heading = Math.atan2(dx, dz);
        // t runs along the edge, d goes inland from it
        const tx = Math.abs(dz);
        const tz = Math.abs(dx);
        const at = (t: number, d: number) => ({ x: cx + dx * (8 - d) + tx * t, z: cz + dz * (8 - d) + tz * t });
        for (const t of [-6, -2, 2, 6]) {
          const p = at(t, pier ? 0.4 : 0.7);
          if (world.ramps.some((r) => inJump(r, p.x, p.z, 2))) continue;
          probe.x = p.x;
          probe.z = p.z;
          if (g.physics.resolve(probe, 0.5, 0, 0.02)) continue;
          force("rail", p.x, p.z, heading, { tint: pier ? RAILS.pier : RAILS.canal });
        }
        const thing = (name: KindName, t: number, d: number, h: number, o: PutOptions = {}) => {
          const p = at(t, d);
          return put(name, p.x, p.z, h, { on: "plaza", shore: 0, ...o });
        };
        if (pier) {
          thing("bench", -3, 1.5, heading, { tint: pick(rng, BRIGHT) });
          thing("lamp", 5, 1.6, 0);
          if (rng() < 0.5) thing("bin", -5, 1.5, heading, { tint: BINS[1] });
          if (rng() < 0.6) thing("table", 1.2, 3.4, turned(rng), { tint: pick(rng, BRIGHT) });
          else if (rng() < 0.6) thing("umbrella", 2, 3, 0, { tint: pick(rng, BRIGHT) });
        } else {
          thing("lamp", -5, 1.7, 0);
          thing("lamp", 7, 1.7, 0);
          thing("bench", 1, 2, heading, { tint: pick(rng, BRIGHT) });
          if (rng() < 0.5) thing("planter", -2, 1.8, heading, { tint: pick(rng, PALE) });
          const p = at(range(rng, -4, 4), 11.6);
          const r = rng();
          if (r < 0.7) tree("oak", p.x, p.z, r < 0.25 ? BLOSSOM : r < 0.4 ? GOLDS : GREENS, { on: "plaza", scale: range(rng, 0.85, 1.1) });
          else if (r < 0.85) thing("table", range(rng, -5, 5), 12, turned(rng), { tint: pick(rng, BRIGHT) });
          else thing("bin", 3.4, 1.8, heading, { tint: BINS[0] });
        }
      }
    }
  }
  put("kiosk", 52.5, 352, Math.PI / 2, { a: signs.kiosks[2], tint: BRIGHT[4], on: "plaza" });
  put("kiosk", 75.5, 364, -Math.PI / 2, { a: signs.kiosks[1], tint: BRIGHT[1], on: "plaza" });
  put("kiosk", 52.5, 390, Math.PI / 2, { a: signs.kiosks[0], tint: BRIGHT[2], on: "plaza" });
  put("kiosk", 75.5, 402, -Math.PI / 2, { a: signs.kiosks[3], tint: BRIGHT[5], on: "plaza" });

  // the lighthouse rock
  const light = world.poi("lighthouse");
  for (let i = 0; i < 26; i++) {
    const x = light.x + range(rng, -44, 44);
    const z = light.z + range(rng, -26, 34);
    const away = Math.atan2(x - light.x, z - light.z);
    put(i % 4 === 0 ? "bench" : i % 4 === 1 ? "lamp" : "bush", x, z, away, { on: "plaza", shore: 3, tint: i % 4 > 1 ? pick(rng, BUSHES) : pick(rng, BRIGHT) });
  }

  /* -------------------------------------------------------------- the beach */

  /** A large piece with a model of its own, at the nearest clear place to the one asked for. */
  const piece = (name: string, build: KindSpec["build"], x: number, z: number, heading: number, room: number, on: TileKind, shore: number, solids: (x: number, z: number) => void, half: [number, number, number]) => {
    for (let k = 0; k < 90; k++) {
      const a = k * 2.4;
      const r = Math.sqrt(k) * 2.2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (world.tile(px, pz) !== on || !clear(px, pz, room, true, shore)) continue;
      probe.x = px;
      probe.z = pz;
      if (g.physics.resolve(probe, room, 0, 0.02)) continue;
      let free = true;
      field.around(px, pz, room + 5, (it) => {
        if (Math.hypot(it.x - px, it.z - pz) < room + footOf(it.kind.spec)) free = false;
      });
      if (!free) continue;
      field.define(name, { build, half, reach: 0.7, cast: true });
      field.add(name, px, 0, pz, heading);
      solids(px, pz);
      keep.push([px, pz, room]);
      return;
    }
  };
  const block = (x: number, z: number, r: number, top: number, tag = "wall") => void plan.solids.push(g.physics.addCircle(x, z, r, top, tag));
  piece("volley", models.volley, -146, 316, 0, 9, "sand", 1, (x, z) => [-4.6, 4.6].forEach((d) => block(x, z + d, 0.12, 2.7, "post")), [8, 1.4, 4.7]);
  piece("tower", models.tower, -116, 326, 0, 2.4, "sand", 3, (x, z) => block(x, z, 1.35, 4.6), [1.5, 3, 1.8]);
  piece("tower-east", models.tower, 104, 332, 0, 2.4, "sand", 3, (x, z) => block(x, z, 1.35, 4.6), [1.5, 3, 1.8]);
  piece("bar", models.bar, 92, 318, 0, 4.6, "sand", 2, (x, z) => block(x, z, 2.7, 3.2), [4, 2.5, 4]);
  for (let j = 56; j < 70; j++) {
    for (let i = 20; i < 56; i++) {
      const x0 = i * TILE - HALF;
      const z0 = j * TILE - HALF;
      if (world.tile(x0 + 8, z0 + 8) !== "sand") continue;
      const inland = SIDES.some(([dx, dz]) => ["road", "plaza", "lot"].includes(world.tile(x0 + 8 + dx * 16, z0 + 8 + dz * 16)));
      // everyone looks at the middle of the bay
      const sea = Math.atan2(-32 - x0, 448 - z0);
      if (inland) for (let k = 0; k < 2; k++) tree("palm", x0 + range(rng, 2, 14), z0 + range(rng, 2, 14), FRONDS, { on: "sand", shore: 5 });
      for (let k = 0; k < 3; k++) {
        if (rng() > 0.8) continue;
        const x = x0 + 3 + k * 5.2 + range(rng, -1.2, 1.2);
        const z = z0 + range(rng, 3, 13);
        const shade = put("umbrella", x, z, turned(rng), { on: "sand", shore: 2.4, tint: pick(rng, BRIGHT) });
        if (!shade) continue;
        const cloth = pick(rng, BRIGHT);
        for (const side of [-1, 1]) put("lounger", x + Math.cos(sea) * 1.75 * side + Math.sin(sea) * 0.4, z - Math.sin(sea) * 1.75 * side + Math.cos(sea) * 0.4, sea + range(rng, -0.12, 0.12), { on: "sand", shore: 1.6, tint: cloth });
      }
    }
  }

  // strings of coloured lights over the pier, from masts along its two sides
  const masts: [number, number][] = [];
  for (let z = 344; z <= 408; z += 16) masts.push([-14.2, z - 376], [14.2, z - 376]);
  field.define("festoons", {
    half: [15, 3, 34],
    reach: 1,
    build(s) {
      for (const [x, z] of masts) {
        s.bar([x, 0, z], [x, 5.2, z], 0.07, "#f4f1ea", { seg: 6 });
        s.ball(x, 5.25, z, 0.13, 0.13, 0.13, PALETTE.pink, { glow: 1.4 }, 1);
      }
      for (let k = 0; k + 2 < masts.length; k += 2) {
        const [ax, az] = masts[k];
        const [bx, bz] = masts[k + 1];
        const cz = masts[k + 2][1];
        models.festoon(s, [ax, 5.1, az], [bx, 5.1, cz], 1, 24);
        models.festoon(s, [bx, 5.1, bz], [ax, 5.1, cz], 1, 24);
        models.festoon(s, [ax, 5.1, az], [ax, 5.1, cz], 0.6, 12);
        models.festoon(s, [bx, 5.1, bz], [bx, 5.1, cz], 0.6, 12);
      }
    },
  });
  field.add("festoons", 64, 0, 376, 0);
  for (const [x, z] of masts) block(64 + x, 376 + z, 0.1, 5, "post");

  /* -------------------------------------------------- Circuit Island, the docks */

  const paddock = world.poi("paddock");
  piece(
    "podium",
    models.podium,
    paddock.x,
    paddock.z - 18,
    0,
    4.2,
    "plaza",
    0,
    (x, z) => plan.solids.push(g.physics.addBox(x - 2.6, z - 0.85, x + 2.6, z + 0.85, 0.62, "wall"), g.physics.addBox(x - 3.3, z - 1.25, x + 3.3, z - 1, 4, "wall")),
    [3.3, 2, 1],
  );
  for (let x = 250; x <= 470; x += 27.5) {
    put("mast", x, -541, 0, { a: signs.banners.circuit, tint: tint(PALETTE.sun), on: "plaza" });
    put("mast", x + 13, -483, Math.PI, { a: signs.banners.circuit, tint: tint(PALETTE.sun), on: "plaza" });
  }
  for (let n = 0; n < 7; n++) {
    // heaps of tyres at both ends, three to a side
    for (let k = 0; k < 3; k++) {
      put("tyres", 244 + k * 0.92, -536 + n * 8, 0, { tint: k % 2 ? tint(PALETTE.tomato) : WHITE, on: "plaza" });
      put("tyres", 476 - k * 0.92, -536 + n * 8, 0, { tint: k % 2 ? tint(PALETTE.tomato) : WHITE, on: "plaza" });
    }
  }
  // the crews' places along the back: tyres to both sides, drums and boxes between them, a table in the shade, and two
  // kiosks for whoever came to watch. The southern half stays open for driving.
  for (let n = 0; n < 11; n++) {
    const x = 262 + n * 18;
    const team = BRIGHT[n % BRIGHT.length];
    if (n === 3 || n === 8) {
      put("kiosk", x, -537, 0, { a: signs.kiosks[n === 3 ? 1 : 2], tint: team, on: "plaza" });
      for (const d of [-3.4, 3.4]) put("table", x + d, -533.5, d, { tint: team, on: "plaza" });
      continue;
    }
    for (const d of [-5.4, 5.4]) {
      for (let k = 0; k < 3; k++) put("tyres", x + d, -540 + k * 0.95, 0, { tint: k % 2 ? WHITE : team, on: "plaza" });
      put("bollard", x + d, -536, 0, { on: "plaza" });
    }
    for (let k = 0; k < 3; k++) put(n % 2 ? "barrel" : "crate", x - 3.6 + k * 1.02, -540.4, 0, { tint: n % 2 ? DRUMS[(n + k) % 4] : TIMBER[k], on: "plaza", room: 0.02 });
    if (n % 3 === 1) put("umbrella", x + 2, -538, 0, { tint: team, on: "plaza" });
    else put("stall", x + 1.8, -538.6, 0, { tint: team, on: "plaza" });
    put("board", x + 3.9, -535.6, 0.3, { a: signs.boards[n % 4], on: "plaza" });
  }
  for (let n = 0; n < 9; n++) put("cone", 262 + n * 3, -498 + (n % 2) * 3, 0, { on: "plaza" });
  for (let n = 0; n < 9; n++) put("cone", 434 + n * 3, -526 + (n % 2) * 3, 0, { on: "plaza" });
  for (let n = 0; n < 5; n++) put("barrier", 340 + n * 10, -486, 0, { on: "plaza" });
  // walls of tyres outside the four corners of the track
  for (const [i, j, sx, sz] of [
    [54, 5, -1, -1],
    [70, 5, 1, -1],
    [54, 10, -1, 1],
    [70, 10, 1, 1],
  ]) {
    const x = i * TILE - HALF + 8;
    const z = j * TILE - HALF + 8;
    for (let t = -7; t <= 9; t += 0.95) {
      put("tyres", x + sx * 9.2, z - sz * t, 0, { tint: Math.round(t) % 2 ? tint(PALETTE.tomato) : WHITE, shore: 0 });
      put("tyres", x - sx * t, z + sz * 9.2, 0, { tint: Math.round(t) % 2 ? tint(PALETTE.tomato) : WHITE, shore: 0 });
    }
  }
  for (let k = 0; k < 130; k++) {
    const x = range(rng, 150, 560);
    const z = range(rng, -610, -430);
    if (world.tile(x, z) !== "park" && world.tile(x, z) !== "sand") continue;
    // well off the track: whoever leaves it has room to come back
    if (SIDES.some(([dx, dz]) => world.tile(x + dx * 5, z + dz * 5) === "road")) continue;
    if (rng() < 0.6) tree("palm", x, z, FRONDS, { shore: 4 });
    else put("bush", x, z, turned(rng), { shore: 3, tint: pick(rng, BUSHES), scale: range(rng, 0.9, 1.5) });
  }

  // loose cargo on the quays: in heaps that are asking for it
  for (const lot of world.lots) {
    if (lot.kind !== "dock") continue;
    const size = (lot.x1 - lot.x0) * (lot.z1 - lot.z0);
    for (let k = 0; k < Math.max(1, size / 620); k++) {
      const x = range(rng, lot.x0 + 3, lot.x1 - 3);
      const z = range(rng, lot.z0 + 3, lot.z1 - 3);
      const what: KindName = rng() < 0.5 ? "barrel" : "crate";
      const n = 2 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) put(what, x + (i % 3) * 1.05 + range(rng, -0.1, 0.1), z + Math.floor(i / 3) * 1.05, what === "crate" ? range(rng, -0.2, 0.2) : 0, { on: "dock", shore: 2, tint: pick(rng, what === "crate" ? TIMBER : DRUMS), room: 0.05 });
    }
  }
  // squares that nobody has thought of yet
  for (const lot of world.lots) {
    if (lot.kind !== "plaza" || lot.district === "circuit" || lot.z1 > 290 || (lot.x0 >= -289 && lot.x1 <= -143 && lot.z0 >= 223)) continue;
    const size = (lot.x1 - lot.x0) * (lot.z1 - lot.z0);
    for (let k = 0; k < size / 190; k++) {
      const x = range(rng, lot.x0 + 2, lot.x1 - 2);
      const z = range(rng, lot.z0 + 2, lot.z1 - 2);
      const r = rng();
      put(r < 0.35 ? "planter" : r < 0.6 ? "table" : r < 0.8 ? "bin" : "bench", x, z, Math.round(rng() * 4) * (Math.PI / 2), { on: "plaza", tint: pick(rng, r < 0.35 ? PALE : r > 0.6 && r < 0.8 ? BINS : BRIGHT), room: 1.2 });
    }
  }
  return plan;
}

export const defaultsFor = (name: string, n: number): { tint?: Tint } => {
  if (!isKind(name)) return {};
  if (name === "crate") return { tint: TIMBER[n % TIMBER.length] };
  if (name === "barrel") return { tint: DRUMS[n % DRUMS.length] };
  if (name === "bin") return { tint: BINS[n % BINS.length] };
  if (name === "planter") return { tint: PALE[n % PALE.length] };
  return { tint: BRIGHT[n % BRIGHT.length] };
};
