/**
 * The plan of the city: what every tile is, the districts, the lots between the streets, the named places, the road
 * graph and the static obstacles. Sums only, no drawing: the world module draws it, and its stand-in shows the plain map.
 *
 * The map is N x N tiles. Tile (i, j) has i growing east (+X) and j growing south (+Z); the middle of the map is the origin.
 * A road tile is 16 m across: 5 m of carriageway each side of the middle, then 3 m of pavement (see config.ts).
 */
import { LANE, PAVEMENT, TILE } from "./config";
import type { Contact, District, Lane, Lot, PhysicsApi, Poi, Pose, Ramp, Rng, RoadGraph, RoadNode, TileKind, Vec2 } from "./types";
import { clamp } from "./util";

export const N = 80;
export const HALF = (N * TILE) / 2;
/** The middle of tile i, in metres. */
export const mid = (i: number) => (i + 0.5) * TILE - HALF;
/** The tile a coordinate falls in. */
export const tileOf = (x: number) => Math.floor((x + HALF) / TILE);

const KINDS: TileKind[] = ["water", "road", "lot", "park", "plaza", "sand", "dock", "bridge"];
const WATER = 0;
const ROAD = 1;
const LOT = 2;
const PARK = 3;
const PLAZA = 4;
const SAND = 5;
const DOCK = 6;
const BRIDGE = 7;

export const DISTRICTS: District[] = [
  { id: "oldtown", name: "Old Quarter", color: "#ffb45e" },
  { id: "downtown", name: "Downtown", color: "#20e3ff" },
  { id: "techpark", name: "Tech Park", color: "#8a5bff" },
  { id: "heights", name: "The Heights", color: "#00b67a" },
  { id: "docks", name: "Docklands", color: "#ff4a2e" },
  { id: "boardwalk", name: "Boardwalk", color: "#ff2d95" },
  { id: "circuit", name: "Circuit Island", color: "#ffb800" },
];
const districtIndex = (i: number, j: number) => {
  if (j <= 13) return 6;
  if (i >= 53 && j >= 26 && j <= 52) return 4;
  if (j >= 47) return i <= 40 ? 0 : 5;
  if (i <= 25) return 3;
  return j <= 27 ? 2 : 1;
};

/* ---------------------------------------------------------------- the land */

const round = (i: number, j: number, i0: number, j0: number, i1: number, j1: number, r: number) => {
  if (i < i0 || i > i1 || j < j0 || j > j1) return false;
  return Math.hypot(i - clamp(i, i0 + r, i1 - r), j - clamp(j, j0 + r, j1 - r)) <= r + 0.4;
};
const oval = (i: number, j: number, ci: number, cj: number, ri: number, rj: number) => ((i - ci) / ri) ** 2 + ((j - cj) / rj) ** 2 <= 1;

function isLand(i: number, j: number) {
  if (oval(i, j, 62, 7.5, 13.5, 5.2)) return true; // Circuit Island
  if (oval(i, j, 11, 73.5, 3.4, 2.7)) return true; // the lighthouse rock
  if ((i === 43 || i === 44) && j >= 60 && j <= 67) return true; // the pier
  if (!round(i, j, 9, 16, 63, 66, 5)) return false;
  if (oval(i, j, 38, 68, 13, 8)) return false; // the bay
  if ((j === 45 || j === 46) && i <= 40) return false; // the canal, from the west coast ...
  if ((i === 39 || i === 40) && j >= 45 && j <= 62) return false; // ... turning south into the bay
  if (i >= 59 && ((j >= 33 && j <= 36) || (j >= 43 && j <= 46))) return false; // the harbour basins
  if (oval(i, j, 16.5, 28, 2.2, 1.8)) return false; // the pond on the green
  return true;
}

/** A street: along a column (v) or a row (h), from tile a to tile b. bridge: the longest stretch of water it may cross. */
type Line = { v?: number; h?: number; a: number; b: number; bridge?: number };
const LINES: Line[] = [
  { v: 11, a: 18, b: 74, bridge: 6 },
  { v: 16, a: 18, b: 64 },
  { v: 21, a: 18, b: 64, bridge: 2 },
  { v: 26, a: 18, b: 64 },
  { v: 31, a: 18, b: 64, bridge: 2 },
  { v: 36, a: 18, b: 58 },
  { v: 42, a: 18, b: 58 },
  { v: 47, a: 18, b: 64 },
  { v: 52, a: 18, b: 64 },
  { v: 57, a: 18, b: 64 },
  { v: 61, a: 10, b: 18, bridge: 4 },
  { h: 18, a: 11, b: 61 },
  { h: 23, a: 11, b: 57 },
  { h: 28, a: 11, b: 62 },
  { h: 33, a: 11, b: 57 },
  { h: 38, a: 11, b: 62 },
  { h: 43, a: 11, b: 57 },
  { h: 48, a: 11, b: 62, bridge: 2 },
  { h: 53, a: 11, b: 57 },
  { h: 58, a: 11, b: 57, bridge: 2 },
  { h: 64, a: 11, b: 57 },
  // the circuit
  { h: 5, a: 54, b: 70 },
  { h: 10, a: 54, b: 70 },
  { v: 54, a: 5, b: 10 },
  { v: 70, a: 5, b: 10 },
];
/** Blocks joined into one: the streets inside these rectangles are taken out. [i0, j0, i1, j1, what the ground becomes] */
const OPEN: [number, number, number, number, number][] = [
  [32, 34, 41, 37, PARK], // the park in the middle of Downtown
  [27, 19, 41, 22, LOT], // the campus
  [12, 24, 20, 32, PARK], // the green, with its pond
  [22, 54, 30, 57, PLAZA], // the market square
  [48, 59, 56, 63, LOT], // the arena
  [55, 6, 69, 9, PLAZA], // the paddock inside the circuit
  [12, 38, 15, 38, LOT], // long blocks here and there
  [47, 24, 47, 27, LOT],
  [32, 53, 35, 53, LOT],
  [43, 53, 46, 53, LOT],
  [16, 59, 16, 63, LOT],
  [22, 39, 25, 42, PARK], // a square of grass where the Heights meet Downtown
  [43, 61, 44, 67, PLAZA], // the deck of the pier
];

export interface City {
  /** what every tile is, by index into kinds, and its district, by index into districts */
  readonly grid: Uint8Array;
  readonly area: Uint8Array;
  readonly kinds: readonly TileKind[];
  readonly districts: District[];
  readonly lots: Lot[];
  readonly pois: Poi[];
  readonly ramps: Ramp[];
  readonly roads: RoadGraph;
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** What tile (i, j) is: water beyond the edge of the map. */
  kindAt(i: number, j: number): TileKind;
  tile(x: number, z: number): TileKind;
  districtAt(x: number, z: number): District;
  isWater(x: number, z: number): boolean;
  poi(id: string): Poi;
  randomLane(rng: Rng, nearX?: number, nearZ?: number, min?: number, max?: number): Pose | null;
  randomPavement(rng: Rng, nearX?: number, nearZ?: number, min?: number, max?: number): Pose | null;
}

/** Named places. [id, label, tile i, tile j, offset east in metres, offset south in metres, heading] */
type Place = [id: string, label: string, i: number, j: number, dx: number, dz: number, heading: number];
const S = 0;
const E = Math.PI / 2;
const NORTH = Math.PI;
const W = -Math.PI / 2;
const PLACES: Place[] = [
  // where the game begins: the canal bank of the Old Quarter, looking across the water at Downtown
  ["spawn", "The canal bank", 18, 48, -12, 6.5, NORTH],
  ["market", "Market Square", 26, 55, 0, 8, S],
  ["park", "Central Park", 36, 35, 8, 8, S],
  ["green", "The Green", 14, 30, 0, 0, E],
  ["viewpoint", "Sunset Point", 9, 21, 0, 0, W],
  ["beach", "The beach", 34, 60, 0, 0, S],
  ["boardwalk", "The Boardwalk", 50, 58, 0, 6.5, S],
  ["pier", "The pier", 43, 63, 8, 0, S],
  ["port", "Port gate", 58, 38, 2, 10.5, E],
  ["crane", "The big crane", 61, 40, 0, 0, E],
  ["quay-north", "North quay", 61, 30, 0, 0, E],
  ["quay-south", "South quay", 61, 50, 0, 0, E],
  ["bridge", "Island Bridge", 61, 15, 0, 0, NORTH],
  ["circuit", "Start line", 58, 10, 0, 2.5, E],
  ["paddock", "The paddock", 62, 7, 0, 8, S],
  ["causeway", "The causeway", 11, 68, 0, 0, S],
  ["canal-west", "West bridge", 11, 45, 0, 8, S],
  ["canal-mid", "Middle bridge", 21, 45, 0, 8, S],
  ["canal-east", "East bridge", 31, 45, 0, 8, S],
  // where the camera circles behind the title, and at the end
  ["title", "Over the canal", 33, 45, 0, 8, NORTH],
  ["ending", "Above the Studio", 39, 31, 8, 0, S],
];
/** Landmarks: a lot of their own. [id, label, i0, j0, i1, j1, the side its door is on] */
type Special = [id: string, label: string, i0: number, j0: number, i1: number, j1: number, door: "n" | "s" | "e" | "w"];
const SPECIALS: Special[] = [
  ["workshop", "The Workshop", 17, 49, 18, 50, "n"],
  ["garage", "Garage", 27, 49, 28, 50, "n"],
  ["service", "Patch Bay", 33, 49, 34, 50, "n"],
  ["lighthouse", "The Lighthouse", 11, 75, 11, 75, "n"],
  ["hq", "The Studio", 38, 30, 40, 32, "s"],
  ["police", "Police Station", 48, 40, 50, 42, "s"],
  ["paint", "Hotfix Booth", 43, 34, 44, 35, "w"],
  ["vault", "The Vault", 27, 39, 29, 41, "n"],
  ["exchange", "The Exchange", 32, 29, 34, 31, "n"],
  ["serverfarm", "Server Farm", 27, 19, 33, 22, "s"],
  ["campus", "The Campus", 35, 19, 41, 22, "s"],
  ["lab", "The Lab", 43, 24, 45, 26, "n"],
  ["mast", "Radio Mast", 58, 20, 59, 21, "w"],
  ["service-north", "Patch Bay", 48, 19, 49, 20, "n"],
  ["academy", "The Academy", 22, 29, 24, 31, "w"],
  ["villa", "The Villa", 13, 34, 15, 36, "e"],
  ["warehouse", "Warehouse 7", 54, 39, 56, 41, "e"],
  ["paint-docks", "Hotfix Booth", 53, 29, 54, 30, "n"],
  ["service-east", "Patch Bay", 53, 49, 54, 50, "n"],
  ["arena", "The Arena", 49, 59, 56, 63, "n"],
  ["hotel", "Grand Hotel", 58, 54, 60, 56, "w"],
  ["ferris", "The Big Wheel", 43, 66, 44, 67, "n"],
  ["grandstand", "Grandstand", 62, 11, 66, 11, "n"],
  ["depot", "The Depot", 22, 59, 24, 61, "n"],
  ["cinema", "The Picture House", 43, 49, 45, 51, "n"],
];
/**
 * Jumps: the low end is at the place given, and the wedge rises along the heading.
 * [tile i, tile j, offset east, offset south, heading, length, width, height]
 */
const RAMPS: [number, number, number, number, number, number, number, number][] = [
  // over the canal, both ways, where three streets end at the water
  [16, 44, 0, -4, S, 11, 6, 3.2],
  [16, 47, 0, 4, NORTH, 11, 6, 3.2],
  [26, 44, 0, -4, S, 11, 6, 3.2],
  [26, 47, 0, 4, NORTH, 11, 6, 3.2],
  [36, 44, 0, -4, S, 11, 6, 3.2],
  [36, 47, 0, 4, NORTH, 11, 6, 3.2],
  // over the canal's southern arm
  [38, 53, -4, 0, E, 11, 6, 3.2],
  [41, 53, 4, 0, W, 11, 6, 3.2],
  // the long one: along the beach, over the mouth of the canal
  [36, 60, 8, 0, E, 12, 7, 3.6],
  // small ones, for show
  [24, 55, 0, 8, E, 8, 6, 1.6],
  [33, 35, 0, 8, E, 8, 6, 1.6],
  [59, 7, 0, 8, E, 9, 6, 2],
  [65, 7, 0, 8, W, 9, 6, 2],
];

/** clock: the game's time in seconds, which the traffic lights follow. */
export function buildCity(clock: () => number = () => 0): City {
  const grid = new Uint8Array(N * N);
  const area = new Uint8Array(N * N);
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= N || j >= N ? WATER : grid[j * N + i]);
  const set = (i: number, j: number, kind: number) => {
    if (i >= 0 && j >= 0 && i < N && j < N) grid[j * N + i] = kind;
  };

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      area[j * N + i] = districtIndex(i, j);
      if (!isLand(i, j)) continue;
      let kind = LOT;
      if (j <= 13) kind = oval(i, j, 62, 7.5, 11.6, 3.9) ? PARK : SAND;
      else if (j >= 70 || ((i === 43 || i === 44) && j >= 61)) kind = PLAZA;
      else if (i >= 58 && j >= 26 && j <= 52) kind = DOCK;
      else if (j >= 56 && oval(i, j, 38, 68, 15.2, 10.2)) kind = SAND;
      else if (i <= 10 || j <= 17 || j >= 65) kind = PARK; // the green edge of the island, outside the ring road
      set(i, j, kind);
    }
  }
  // streets: they stop at the water unless the line may bridge it
  for (const line of LINES) {
    const put = (t: number, kind: number) => (line.v !== undefined ? set(line.v, t, kind) : set(t, line.h ?? 0, kind));
    const get = (t: number) => (line.v !== undefined ? at(line.v, t) : at(t, line.h ?? 0));
    for (let t = line.a; t <= line.b; t++) {
      if (get(t) !== WATER) {
        put(t, ROAD);
        continue;
      }
      let end = t;
      while (end <= line.b && get(end) === WATER) end++;
      const gap = end - t;
      if (end <= line.b && gap <= (line.bridge ?? 0) && get(t - 1) === ROAD) for (let k = t; k < end; k++) put(k, BRIDGE);
      t = end - 1;
    }
  }
  for (const [i0, j0, i1, j1, kind] of OPEN) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (at(i, j) !== WATER) set(i, j, kind);
  }
  // the banks of the canal are promenades, not building land
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (at(i, j) !== LOT) continue;
      const canal = (a: number, b: number) => ((b === 45 || b === 46) && a <= 40) || ((a === 39 || a === 40) && b >= 45 && b <= 62);
      if (canal(i, j - 1) || canal(i, j + 1) || canal(i - 1, j) || canal(i + 1, j)) set(i, j, PLAZA);
    }
  }

  const isRoad = (i: number, j: number) => {
    const k = at(i, j);
    return k === ROAD || k === BRIDGE;
  };

  /* ------------------------------------------------------------------ lots */

  const lots: Lot[] = [];
  const taken = new Uint8Array(N * N);
  const lotKind: Partial<Record<number, Lot["kind"]>> = { [LOT]: "building", [PARK]: "park", [PLAZA]: "plaza", [DOCK]: "dock", [SAND]: "beach" };
  const addLot = (i0: number, j0: number, i1: number, j1: number, kind: Lot["kind"], special?: string) => {
    const faces: Lot["faces"] = [];
    const any = (test: (t: number) => boolean, a: number, b: number) => {
      for (let t = a; t <= b; t++) if (test(t)) return true;
      return false;
    };
    if (any((i) => isRoad(i, j0 - 1), i0, i1)) faces.push("n");
    if (any((i) => isRoad(i, j1 + 1), i0, i1)) faces.push("s");
    if (any((j) => isRoad(i0 - 1, j), j0, j1)) faces.push("w");
    if (any((j) => isRoad(i1 + 1, j), j0, j1)) faces.push("e");
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) taken[j * N + i] = 1;
    lots.push({
      id: lots.length,
      x0: i0 * TILE - HALF,
      z0: j0 * TILE - HALF,
      x1: (i1 + 1) * TILE - HALF,
      z1: (j1 + 1) * TILE - HALF,
      district: DISTRICTS[area[j0 * N + i0]].id,
      kind,
      special,
      faces,
    });
  };
  for (const [id, , i0, j0, i1, j1] of SPECIALS) addLot(i0, j0, i1, j1, "special", id);
  // every other piece of ground, cut into the largest rectangles that fit
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const kind = at(i, j);
      const what = lotKind[kind];
      if (!what || taken[j * N + i]) continue;
      const area0 = area[j * N + i];
      const free = (a: number, b: number) => at(a, b) === kind && !taken[b * N + a] && area[b * N + a] === area0;
      let i1 = i;
      while (i1 + 1 < N && i1 - i < 7 && free(i1 + 1, j)) i1++;
      let j1 = j;
      grow: while (j1 + 1 < N && j1 - j < 7) {
        for (let a = i; a <= i1; a++) if (!free(a, j1 + 1)) break grow;
        j1++;
      }
      addLot(i, j, i1, j1, what);
    }
  }

  /* ----------------------------------------------------------------- roads */

  const nodes: RoadNode[] = [];
  const lanes: Lane[] = [];
  const nodeAt = new Int16Array(N * N).fill(-1);
  const DIRS: [number, number][] = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!isRoad(i, j)) continue;
      const ways = DIRS.map(([di, dj]) => isRoad(i + di, j + dj));
      const count = ways.filter(Boolean).length;
      const straight = count === 2 && ((ways[0] && ways[2]) || (ways[1] && ways[3]));
      if (straight) continue;
      nodeAt[j * N + i] = nodes.length;
      nodes.push({ id: nodes.length, x: mid(i), z: mid(j), out: [], in: [], signal: count === 4 });
    }
  }
  /** lanes that pass over each road tile, for nearestLane */
  const lanesOn = new Map<number, number[]>();
  const fast = (i: number, j: number) => i === 11 || i === 57 || j === 18 || j === 64 || j <= 13 || at(i, j) === BRIDGE;
  for (const node of nodes) {
    const i0 = tileOf(node.x);
    const j0 = tileOf(node.z);
    for (const [di, dj] of DIRS) {
      if (!isRoad(i0 + di, j0 + dj)) continue;
      let i = i0 + di;
      let j = j0 + dj;
      const tiles = [j0 * N + i0];
      let quick = true;
      while (nodeAt[j * N + i] < 0) {
        tiles.push(j * N + i);
        quick &&= fast(i, j);
        i += di;
        j += dj;
      }
      tiles.push(j * N + i);
      const to = nodes[nodeAt[j * N + i]];
      // the middle of the lane: to the left of the way it runs, and clear of both junctions
      const heading = Math.atan2(di, dj);
      const lx = Math.cos(heading) * LANE;
      const lz = -Math.sin(heading) * LANE;
      const lane: Lane = {
        id: lanes.length,
        from: node.id,
        to: to.id,
        ax: node.x + di * (TILE / 2) + lx,
        az: node.z + dj * (TILE / 2) + lz,
        bx: to.x - di * (TILE / 2) + lx,
        bz: to.z - dj * (TILE / 2) + lz,
        length: 0,
        heading,
        next: [],
        limit: quick ? 22 : 14,
      };
      lane.length = Math.hypot(lane.bx - lane.ax, lane.bz - lane.az);
      lanes.push(lane);
      node.out.push(lane.id);
      to.in.push(lane.id);
      for (const t of tiles) {
        const list = lanesOn.get(t);
        if (list) list.push(lane.id);
        else lanesOn.set(t, [lane.id]);
      }
    }
  }
  for (const lane of lanes) {
    const onward = nodes[lane.to].out.filter((id) => lanes[id].to !== lane.from);
    lane.next = onward.length ? onward : nodes[lane.to].out.slice();
  }

  const project = (lane: Lane, x: number, z: number) => {
    const dx = lane.bx - lane.ax;
    const dz = lane.bz - lane.az;
    const t = lane.length > 0 ? clamp(((x - lane.ax) * dx + (z - lane.az) * dz) / (lane.length * lane.length), 0, 1) : 0;
    return { t, dist: Math.hypot(x - (lane.ax + dx * t), z - (lane.az + dz * t)) };
  };
  const roads: RoadGraph = {
    nodes,
    lanes,
    nearestLane(x, z) {
      const i0 = tileOf(x);
      const j0 = tileOf(z);
      let best: { lane: Lane; t: number; dist: number } | null = null;
      const tryLane = (id: number) => {
        const p = project(lanes[id], x, z);
        if (!best || p.dist < best.dist) best = { lane: lanes[id], t: p.t, dist: p.dist };
      };
      for (let r = 1; r <= 3 && !best; r++) {
        for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) lanesOn.get(j * N + i)?.forEach(tryLane);
      }
      if (!best) for (const lane of lanes) tryLane(lane.id);
      return best;
    },
    nearestNode(x, z) {
      let best = nodes[0];
      let least = Infinity;
      for (const n of nodes) {
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < least) {
          least = d;
          best = n;
        }
      }
      return best;
    },
    route(ax, az, bx, bz) {
      const start = roads.nearestLane(ax, az);
      const end = roads.nearestLane(bx, bz);
      if (!start || !end) return [];
      if (start.lane.id === end.lane.id && end.t >= start.t) {
        return [
          { x: ax, z: az },
          { x: bx, z: bz },
        ];
      }
      // shortest way over the junctions, from the far end of the lane we are on to the near end of the lane we want
      const from = start.lane.to;
      const goal = end.lane.from;
      const cost = new Float32Array(nodes.length).fill(Infinity);
      const came = new Int16Array(nodes.length).fill(-1);
      const open: number[] = [from];
      cost[from] = 0;
      const guess = (id: number) => Math.hypot(nodes[id].x - nodes[goal].x, nodes[id].z - nodes[goal].z);
      while (open.length) {
        let at0 = 0;
        for (let k = 1; k < open.length; k++) if (cost[open[k]] + guess(open[k]) < cost[open[at0]] + guess(open[at0])) at0 = k;
        const here = open.splice(at0, 1)[0];
        if (here === goal) break;
        for (const id of nodes[here].out) {
          const lane = lanes[id];
          const c = cost[here] + lane.length + TILE;
          if (c < cost[lane.to]) {
            cost[lane.to] = c;
            came[lane.to] = here;
            if (!open.includes(lane.to)) open.push(lane.to);
          }
        }
      }
      if (from !== goal && came[goal] < 0) return [];
      const path: Vec2[] = [{ x: bx, z: bz }];
      for (let id = goal; id >= 0; id = id === from ? -1 : came[id]) path.push({ x: nodes[id].x, z: nodes[id].z });
      path.push({ x: ax, z: az });
      return path.reverse();
    },
    signal(nodeId, heading) {
      const node = nodes[nodeId];
      if (!node?.signal) return "green";
      // 20 seconds round: north-south goes, amber, then east-west goes, amber
      const t = (clock() + nodeId * 7) % 20;
      const alongZ = Math.abs(Math.cos(heading)) > Math.abs(Math.sin(heading));
      const mine = alongZ ? t : (t + 10) % 20;
      return mine < 8 ? "green" : mine < 10 ? "amber" : "red";
    },
  };

  /* ---------------------------------------------------------------- places */

  const pois: Poi[] = PLACES.map(([id, label, i, j, dx, dz, heading]) => ({ id, label, x: mid(i) + dx, z: mid(j) + dz, heading }));
  for (const [id, label, i0, j0, i1, j1, door] of SPECIALS) {
    // the door: the middle of that side, a step out onto the pavement, facing away from the building
    const cx = ((i0 + i1 + 1) / 2) * TILE - HALF;
    const cz = ((j0 + j1 + 1) / 2) * TILE - HALF;
    const out = TILE / 2 - PAVEMENT + 1;
    if (door === "n") pois.push({ id, label, x: cx, z: j0 * TILE - HALF - out, heading: NORTH });
    else if (door === "s") pois.push({ id, label, x: cx, z: (j1 + 1) * TILE - HALF + out, heading: S });
    else if (door === "w") pois.push({ id, label, x: i0 * TILE - HALF - out, z: cz, heading: W });
    else pois.push({ id, label, x: (i1 + 1) * TILE - HALF + out, z: cz, heading: E });
  }
  const ramps: Ramp[] = RAMPS.map(([i, j, dx, dz, heading, length, width, height]) => ({ x: mid(i) + dx, z: mid(j) + dz, heading, length, width, height }));

  const kindOf = (x: number, z: number) => at(tileOf(x), tileOf(z));
  const pickNear = <T extends { x: number; z: number }>(rng: Rng, make: () => T, x?: number, z?: number, min = 0, max = Infinity): T | null => {
    for (let k = 0; k < 60; k++) {
      const p = make();
      if (x === undefined || z === undefined) return p;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= min && d <= max) return p;
    }
    return null;
  };
  const city: City = {
    grid,
    area,
    kinds: KINDS,
    districts: DISTRICTS,
    lots,
    pois,
    ramps,
    roads,
    bounds: { minX: -HALF, minZ: -HALF, maxX: HALF, maxZ: HALF },
    kindAt: (i, j) => KINDS[at(i, j)],
    tile: (x, z) => KINDS[kindOf(x, z)],
    districtAt(x, z) {
      const i = clamp(tileOf(x), 0, N - 1);
      const j = clamp(tileOf(z), 0, N - 1);
      return DISTRICTS[area[j * N + i]];
    },
    isWater: (x, z) => kindOf(x, z) === WATER,
    poi(id) {
      const found = pois.find((p) => p.id === id);
      if (found) return found;
      console.warn(`[game] no place called ${id}`);
      return pois.find((p) => p.id === "spawn") ?? { id: "spawn", label: "Start", x: 0, z: 0, heading: 0 };
    },
    randomLane(rng, x, z, min, max) {
      // near a point: only the lanes around it are worth trying
      const pool = x === undefined || z === undefined || max === undefined ? lanes : lanes.filter((l) => Math.hypot((l.ax + l.bx) / 2 - x, (l.az + l.bz) / 2 - z) < max + l.length / 2);
      if (!pool.length) return null;
      return pickNear(
        rng,
        () => {
          const lane = pool[Math.floor(rng() * pool.length)];
          const t = rng();
          return { x: lane.ax + (lane.bx - lane.ax) * t, z: lane.az + (lane.bz - lane.az) * t, heading: lane.heading };
        },
        x,
        z,
        min,
        max,
      );
    },
    randomPavement(rng, x, z, min, max) {
      const pool = x === undefined || z === undefined || max === undefined ? lanes : lanes.filter((l) => Math.hypot((l.ax + l.bx) / 2 - x, (l.az + l.bz) / 2 - z) < max + l.length / 2);
      if (!pool.length) return null;
      return pickNear(
        rng,
        () => {
          const lane = pool[Math.floor(rng() * pool.length)];
          const t = rng();
          // from the lane's middle out to the pavement on its own side
          const side = PAVEMENT - LANE;
          return {
            x: lane.ax + (lane.bx - lane.ax) * t + Math.cos(lane.heading) * side,
            z: lane.az + (lane.bz - lane.az) * t - Math.sin(lane.heading) * side,
            heading: rng() < 0.5 ? lane.heading : lane.heading + Math.PI,
          };
        },
        x,
        z,
        min,
        max,
      );
    },
  };
  return city;
}

/* ---------------------------------------------------------------- obstacles */

type Box = { id: number; minX: number; minZ: number; maxX: number; maxZ: number; top: number; tag: string; r: number };

/** Static obstacles in a grid of buckets, so that a test only looks at what is near. ground: the height of the open ground. */
export function createPhysics(ground: (x: number, z: number) => number): PhysicsApi {
  const CELL = TILE;
  const cells = new Map<number, Box[]>();
  const byId = new Map<number, Box>();
  let next = 1;
  const key = (cx: number, cz: number) => (cz + 512) * 1024 + (cx + 512);
  const span = (b: Box, fn: (k: number) => void) => {
    for (let cz = Math.floor(b.minZ / CELL); cz <= Math.floor(b.maxZ / CELL); cz++) {
      for (let cx = Math.floor(b.minX / CELL); cx <= Math.floor(b.maxX / CELL); cx++) fn(key(cx, cz));
    }
  };
  const add = (b: Box) => {
    byId.set(b.id, b);
    span(b, (k) => {
      const list = cells.get(k);
      if (list) list.push(b);
      else cells.set(k, [b]);
    });
    return b.id;
  };
  const contact: Contact = { nx: 0, nz: 0, depth: 0, tag: "" };
  const hit = { t: 0, nx: 0, nz: 0, tag: "" };
  const seen = new Set<number>();

  /** Where the segment enters a box (or a circle): t in 0..1, or -1. Writes the normal into hit. */
  const enter = (b: Box, ax: number, az: number, dx: number, dz: number) => {
    if (b.r > 0) {
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const fx = ax - cx;
      const fz = az - cz;
      const a = dx * dx + dz * dz;
      const bb = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - b.r * b.r;
      const disc = bb * bb - 4 * a * c;
      if (a === 0 || disc < 0) return -1;
      const t = (-bb - Math.sqrt(disc)) / (2 * a);
      if (t < 0 || t > 1) return -1;
      hit.nx = (ax + dx * t - cx) / b.r;
      hit.nz = (az + dz * t - cz) / b.r;
      return t;
    }
    let t0 = 0;
    let t1 = 1;
    let nx = 0;
    let nz = 0;
    for (let axis = 0; axis < 2; axis++) {
      const o = axis ? az : ax;
      const d = axis ? dz : dx;
      const lo = axis ? b.minZ : b.minX;
      const hi = axis ? b.maxZ : b.maxX;
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) return -1;
        continue;
      }
      let near = (lo - o) / d;
      let far = (hi - o) / d;
      let sign = -1;
      if (near > far) {
        [near, far] = [far, near];
        sign = 1;
      }
      if (near > t0) {
        t0 = near;
        nx = axis ? 0 : sign;
        nz = axis ? sign : 0;
      }
      t1 = Math.min(t1, far);
      if (t0 > t1) return -1;
    }
    if (nx === 0 && nz === 0) return -1; // it starts inside
    hit.nx = nx;
    hit.nz = nz;
    return t0;
  };

  const api: PhysicsApi = {
    addBox(minX, minZ, maxX, maxZ, top, tag = "wall") {
      return add({ id: next++, minX, minZ, maxX, maxZ, top, tag, r: 0 });
    },
    addCircle(x, z, r, top, tag = "post") {
      return add({ id: next++, minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r, top, tag, r });
    },
    remove(id) {
      const b = byId.get(id);
      if (!b) return;
      byId.delete(id);
      span(b, (k) => {
        const list = cells.get(k);
        if (!list) return;
        const at0 = list.indexOf(b);
        if (at0 >= 0) list.splice(at0, 1);
      });
    },
    resolve(p, r, y, step) {
      let deepest = 0;
      // twice, so that a corner between two walls is settled
      for (let pass = 0; pass < 2; pass++) {
        const cx0 = Math.floor((p.x - r) / CELL);
        const cx1 = Math.floor((p.x + r) / CELL);
        const cz0 = Math.floor((p.z - r) / CELL);
        const cz1 = Math.floor((p.z + r) / CELL);
        let moved = false;
        for (let cz = cz0; cz <= cz1; cz++) {
          for (let cx = cx0; cx <= cx1; cx++) {
            const list = cells.get(key(cx, cz));
            if (!list) continue;
            for (const b of list) {
              if (b.top <= y + step) continue;
              let nx = 0;
              let nz = 0;
              let depth = 0;
              if (b.r > 0) {
                const dx = p.x - (b.minX + b.maxX) / 2;
                const dz = p.z - (b.minZ + b.maxZ) / 2;
                const d = Math.hypot(dx, dz);
                depth = b.r + r - d;
                if (depth <= 0) continue;
                nx = d > 1e-6 ? dx / d : 1;
                nz = d > 1e-6 ? dz / d : 0;
              } else {
                const qx = clamp(p.x, b.minX, b.maxX);
                const qz = clamp(p.z, b.minZ, b.maxZ);
                const dx = p.x - qx;
                const dz = p.z - qz;
                const d2 = dx * dx + dz * dz;
                if (d2 >= r * r) continue;
                if (d2 > 1e-9) {
                  const d = Math.sqrt(d2);
                  nx = dx / d;
                  nz = dz / d;
                  depth = r - d;
                } else {
                  // the middle is inside: out by the nearest side
                  const left = p.x - b.minX;
                  const right = b.maxX - p.x;
                  const up = p.z - b.minZ;
                  const down = b.maxZ - p.z;
                  const least = Math.min(left, right, up, down);
                  if (least === left) nx = -1;
                  else if (least === right) nx = 1;
                  else if (least === up) nz = -1;
                  else nz = 1;
                  depth = least + r;
                }
              }
              p.x += nx * depth;
              p.z += nz * depth;
              moved = true;
              if (depth > deepest) {
                deepest = depth;
                contact.nx = nx;
                contact.nz = nz;
                contact.depth = depth;
                contact.tag = b.tag;
              }
            }
          }
        }
        if (!moved) break;
      }
      return deepest > 0 ? contact : null;
    },
    support(x, z, y, step) {
      let best = ground(x, z);
      const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!list) return best;
      for (const b of list) {
        if (b.top <= best || b.top > y + step || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (b.r > 0 && Math.hypot(x - (b.minX + b.maxX) / 2, z - (b.minZ + b.maxZ) / 2) > b.r) continue;
        best = b.top;
      }
      return best;
    },
    ray(ax, az, bx, bz, y) {
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz);
      let best = 2;
      let found: { t: number; nx: number; nz: number; tag: string } | null = null;
      seen.clear();
      // walk the buckets along the way, a bucket's width at a time
      const steps = Math.max(1, Math.ceil(length / (CELL * 0.5)));
      for (let s = 0; s <= steps; s++) {
        const px = ax + (dx * s) / steps;
        const pz = az + (dz * s) / steps;
        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            const k = key(Math.floor(px / CELL) + ox, Math.floor(pz / CELL) + oz);
            if (seen.has(k)) continue;
            seen.add(k);
            const list = cells.get(k);
            if (!list) continue;
            for (const b of list) {
              if (b.top <= y) continue;
              const t = enter(b, ax, az, dx, dz);
              if (t >= 0 && t < best) {
                best = t;
                found = { t, nx: hit.nx, nz: hit.nz, tag: b.tag };
              }
            }
          }
        }
      }
      return found;
    },
    clear: (ax, az, bx, bz, y) => api.ray(ax, az, bx, bz, y) === null,
  };
  return api;
}

/* ------------------------------------------------------------------ the map */

const MAP_COLORS: Record<TileKind, string> = {
  water: "#0b2a4a",
  road: "#3b4258",
  lot: "#1c2233",
  park: "#14553f",
  plaza: "#4a4660",
  sand: "#b59a63",
  dock: "#4b4f57",
  bridge: "#59617d",
  rail: "#3b4258",
};

/** The plain map, north up: a picture scale pixels to the metre. The real world module draws a better one over it. */
export function drawMap(city: City, scale = 1): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.round(N * TILE * scale);
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const s = TILE * scale;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      c.fillStyle = MAP_COLORS[city.kindAt(i, j)];
      c.fillRect(i * s, j * s, s + 0.5, s + 0.5);
    }
  }
  // building land takes a little of its district's colour
  c.globalAlpha = 0.16;
  for (const lot of city.lots) {
    if (lot.kind !== "building" && lot.kind !== "special") continue;
    c.fillStyle = city.districts.find((d) => d.id === lot.district)?.color ?? "#fff";
    c.fillRect((lot.x0 + HALF) * scale + 1, (lot.z0 + HALF) * scale + 1, (lot.x1 - lot.x0) * scale - 2, (lot.z1 - lot.z0) * scale - 2);
  }
  c.globalAlpha = 1;
  return canvas;
}
