/** Questions about the plan of the city that every part of the ground asks, and small sums they share. */
import * as THREE from "three";
import { HALF, N, type City } from "../city";
import { TILE } from "../config";
import type { TileKind } from "../types";
import type { Rgb } from "./batch";

/** North, east, south, west: the order of the bits of a road mask. */
export const DIRS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export interface Plan {
  readonly city: City;
  kind(i: number, j: number): TileKind;
  isRoad(i: number, j: number): boolean;
  /** dry ground: bridges count as water, since water runs under them */
  land(i: number, j: number): boolean;
  /** the shore here slopes into the water (sand, rocks) instead of dropping down a wall */
  soft(i: number, j: number): boolean;
  /** which sides of a road tile carry on as road: bit 0 north, 1 east, 2 south, 3 west */
  mask(i: number, j: number): number;
  /** a road tile that is neither a plain stretch nor a bridge: a junction, a bend or a dead end */
  node(i: number, j: number): boolean;
  /** on the ring road */
  ring(i: number, j: number): boolean;
  /** part of the race track */
  circuit(i: number, j: number): boolean;
  pier(i: number, j: number): boolean;
  /** the id of the lot a tile belongs to, or -1 */
  lot(i: number, j: number): number;
  /** the west or north edge of tile i, in metres */
  edge(i: number): number;
}

export function makePlan(city: City): Plan {
  const kind = (i: number, j: number) => city.kindAt(i, j);
  const isRoad = (i: number, j: number) => {
    const k = kind(i, j);
    return k === "road" || k === "bridge";
  };
  const mask = (i: number, j: number) => {
    let m = 0;
    DIRS.forEach(([di, dj], d) => {
      if (isRoad(i + di, j + dj)) m |= 1 << d;
    });
    return m;
  };
  const lots = new Int16Array(N * N).fill(-1);
  for (const lot of city.lots) {
    const i0 = Math.round((lot.x0 + HALF) / TILE);
    const j0 = Math.round((lot.z0 + HALF) / TILE);
    const i1 = Math.round((lot.x1 + HALF) / TILE);
    const j1 = Math.round((lot.z1 + HALF) / TILE);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) lots[j * N + i] = lot.id;
  }
  const pier = (i: number, j: number) => (i === 43 || i === 44) && j >= 61 && j <= 67 && kind(i, j) === "plaza";
  return {
    city,
    kind,
    isRoad,
    land: (i, j) => {
      const k = kind(i, j);
      return k !== "water" && k !== "bridge";
    },
    soft: (i, j) => {
      const k = kind(i, j);
      return k === "sand" || k === "park" || (k === "plaza" && j >= 70);
    },
    mask,
    node: (i, j) => {
      if (kind(i, j) !== "road") return false;
      const m = mask(i, j);
      return m !== 0b0101 && m !== 0b1010;
    },
    ring: (i, j) => (i === 11 || i === 57 || j === 18 || j === 64 || (i === 61 && j >= 11 && j <= 17)) && isRoad(i, j),
    circuit: (i, j) => j <= 10 && kind(i, j) === "road",
    pier,
    lot: (i, j) => (i < 0 || j < 0 || i >= N || j >= N ? -1 : lots[j * N + i]),
    edge: (i) => i * TILE - HALF,
  };
}

/** A number 0..1 that is always the same for the same two whole numbers. */
export function hash(i: number, j: number, salt = 0): number {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise 0..1 over the plane: one lump to the unit. */
export function noise(x: number, z: number, salt = 0): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const tx = x - i;
  const tz = z - j;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash(i, j, salt);
  const b = hash(i + 1, j, salt);
  const c = hash(i, j + 1, salt);
  const d = hash(i + 1, j + 1, salt);
  return a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sz;
}

const scratch = new THREE.Color();
/** A colour as the numbers a mesh wants (linear light), from the way it is written for the screen. */
export function lin(hex: string, k = 1): Rgb {
  scratch.set(hex);
  return [scratch.r * k, scratch.g * k, scratch.b * k];
}
export const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
