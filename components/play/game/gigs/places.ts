/**
 * Where the garage's things stand: the bays and booths, the speed cameras and the hidden vehicles. Everything follows
 * from the plan of the city and is checked against what was really built there, so it is the same on every visit.
 */
import { KERB, STEP_WHEEL } from "../config";
import type { Game, Pose, VehicleKind } from "../types";
import { dist, lerp } from "../util";

/** A landmark's own space: z runs out of its door, x to the left of that. */
export interface Yard {
  id: string;
  x: number;
  z: number;
  heading: number;
}
export const inYard = (y: Yard, x: number, z: number) => {
  const s = Math.sin(y.heading);
  const c = Math.cos(y.heading);
  return { x: y.x + c * x + s * z, z: y.z - s * x + c * z };
};
export function yardOf(g: Game, id: string): Yard {
  const door = g.world.poi(id);
  const lot = g.world.lots.find((l) => l.special === id);
  return { id, heading: door.heading, x: lot ? (lot.x0 + lot.x1) / 2 : door.x, z: lot ? (lot.z0 + lot.z1) / 2 : door.z };
}

export interface SpeedCamera extends Pose {
  id: string;
  label: string;
  /** km/h: out of reach for a small car, within reach of a sports car that uses the whole straight */
  target: number;
  /** the middle of the road beside it, and how much of the road counts */
  roadX: number;
  roadZ: number;
}
const S = 0;
const E = Math.PI / 2;
const NORTH = Math.PI;
/**
 * [id, label, x, z of the road's middle, the way the camera's lane runs, target]. Each stands at the end of a long
 * straight; the numbers come from what a small car and a sports car reach there with a full boost.
 */
const CAMERAS: [string, string, number, number, number, number][] = [
  ["north", "The north shore", 2, -344, E, 190],
  ["east", "The harbour road", 280, 176, S, 190],
  ["west", "The west coast", -456, -146, NORTH, 185],
  ["canal", "Middle bridge", -296, 77, S, 180],
  ["bridge", "Island Bridge", 344, -428, NORTH, 145],
  ["circuit", "The main straight", 428, -472, E, 175],
  ["causeway", "The causeway", -456, 436, S, 185],
  ["boardwalk", "The Boardwalk", 84, 296, E, 180],
];

export interface HiddenSpot extends Pose {
  id: string;
  kind: VehicleKind;
  color: string;
}
/** [id, kind, its own paint, x, z to look around, the way it points] */
const HIDDEN: [string, VehicleKind, string, number, number, number][] = [
  // on the sand where the canal runs out into the bay
  ["beach", "buggy", "#ff5a1f", -44, 311, -2.2],
  // behind the house, where nobody looks from the gate
  ["villa", "super", "#a8ff2e", -427.5, -73, NORTH],
  // the far corner of the paddock
  ["paddock", "muscle", "#a13bff", 262, -534, 0.7],
  // the last berth of the south quay
  ["quay", "truck", "#ffd21a", 374, 190, -2.4],
  // behind the lighthouse
  ["rock", "sports", "#12f0c8", -486, 541, 1.2],
];
const NESTS: [number, number][] = [
  [308, 36],
  [-474, 64],
  [424, -540],
  [64, 396],
  [-168, -368],
  [-434, 524],
];

const probe = { x: 0, z: 0 };

/** Room for a vehicle: three circles along its body clear of everything solid, and dry ground all round. */
export function fits(g: Game, x: number, z: number, heading: number, length: number, width: number, room = 0.3) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const r = width / 2;
  const reach = Math.max(0, length / 2 - r);
  for (let i = -1; i <= 1; i++) {
    const px = x + s * reach * i;
    const pz = z + c * reach * i;
    if (g.world.ground(px, pz) > 0.05) return false;
    probe.x = px;
    probe.z = pz;
    if (g.physics.resolve(probe, r + room, 0, STEP_WHEEL)) return false;
  }
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    if (g.world.isWater(x + Math.sin(a) * (length / 2 + 1.2), z + Math.cos(a) * (length / 2 + 1.2))) return false;
  }
  return true;
}
/** On the run-up, the wedge or the landing of a jump. */
export function inJump(g: Game, x: number, z: number, room: number) {
  return g.world.ramps.some((r) => {
    const along = (x - r.x) * Math.sin(r.heading) + (z - r.z) * Math.cos(r.heading);
    const across = Math.abs((x - r.x) * Math.cos(r.heading) - (z - r.z) * Math.sin(r.heading));
    return along > -24 - room && along < r.length + (r.height > 3 ? 62 : 20) + room && across < r.width / 2 + room;
  });
}

export function placeCameras(g: Game): SpeedCamera[] {
  return CAMERAS.map(([id, label, x, z, heading, target]) => {
    const s = Math.sin(heading);
    const c = Math.cos(heading);
    // on the kerb to the left of the lane; up or down the road a little where something stands there already
    const side = KERB + 0.55;
    let best = 0;
    for (let k = 0; k < 40; k++) {
      const shift = (k % 2 ? 1 : -1) * Math.ceil(k / 2);
      const px = x + s * shift + c * side;
      const pz = z + c * shift - s * side;
      probe.x = px;
      probe.z = pz;
      const kind = g.world.tile(px, pz);
      if (kind !== "road" && kind !== "bridge") continue;
      if (g.physics.resolve(probe, 0.7, 0, 0.02) || g.props.near(px, pz, 1.4).length) continue;
      if (g.world.pois.some((p) => dist(p.x, p.z, px, pz) < 8)) continue;
      best = shift;
      break;
    }
    const roadX = x + s * best;
    const roadZ = z + c * best;
    return { id, label, target, heading, roadX, roadZ, x: roadX + c * side, z: roadZ - s * side };
  });
}

export function placeHidden(g: Game): HiddenSpot[] {
  return HIDDEN.map(([id, kind, color, x, z, heading]) => {
    const spec = g.vehicles.specs[kind];
    for (let k = 0; k < 900; k++) {
      // round the place in a widening spiral
      const r = Math.sqrt(k) * 0.8;
      const px = x + Math.sin(k * 2.39996) * r;
      const pz = z + Math.cos(k * 2.39996) * r;
      const tile = g.world.tile(px, pz);
      if (tile === "road" || tile === "bridge" || tile === "water") continue;
      if (!fits(g, px, pz, heading, spec.length, spec.width, 0.7)) continue;
      if (inJump(g, px, pz, 3) || NESTS.some(([nx, nz]) => dist(px, pz, nx, nz) < 15)) continue;
      if (g.world.pois.some((p) => dist(p.x, p.z, px, pz) < 9 + spec.length / 2) || g.props.near(px, pz, spec.length / 2 + 0.8).length) continue;
      return { id, kind, color, x: px, z: pz, heading };
    }
    g.warn(`garage ${id}`, new Error("no room for a hidden vehicle"));
    return { id, kind, color, x, z, heading };
  });
}

/** The four places on the forecourt, noses fanned out towards the street, with the way to the middle door left open. */
export function forecourt(yard: Yard): Pose[] {
  return [-9.5, -5.2, 5.2, 9.5].map((x) => ({ ...inYard(yard, x, 10), heading: yard.heading + Math.sign(x) * 0.26 }));
}

/** The nearest free piece of kerb to a point, for a vehicle to be brought to: at least a few steps away from the player. */
export function freeKerb(g: Game, x: number, z: number, length: number, width: number): Pose | null {
  const { lanes } = g.world.roads;
  const left = 2.5 - width / 2 - 0.2;
  let best: Pose | null = null;
  let least = Infinity;
  for (const lane of lanes) {
    const ends = length / 2 + 4;
    if (lane.length < ends * 2) continue;
    const mx = (lane.ax + lane.bx) / 2;
    const mz = (lane.az + lane.bz) / 2;
    // the middle of a lane says how near any of it can be
    if (dist(mx, mz, x, z) - lane.length / 2 > Math.min(least, 400)) continue;
    const s = Math.sin(lane.heading);
    const c = Math.cos(lane.heading);
    const foot = (x - lane.ax) * s + (z - lane.az) * c;
    for (let k = 0; k < 15; k++) {
      const t = foot + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 5;
      if (t < ends || t > lane.length - ends) continue;
      const px = lerp(lane.ax, lane.bx, t / lane.length) + c * left;
      const pz = lerp(lane.az, lane.bz, t / lane.length) - s * left;
      const d = dist(px, pz, x, z);
      if (d >= least || d < length / 2 + 3) continue;
      if (!fits(g, px, pz, lane.heading, length, width, 0) || inJump(g, px, pz, 1)) continue;
      if (g.vehicles.nearest(px, pz, length / 2 + 3.4) || g.props.near(px, pz, width / 2 + 0.3).length) continue;
      least = d;
      best = { x: px, z: pz, heading: lane.heading };
    }
  }
  return best;
}
