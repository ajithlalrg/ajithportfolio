import type { Rng, Vec2 } from "./types";

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** Moves a towards b so that the gap shrinks by the same share every second, whatever the frame rate. */
export const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
/** The shortest turn from heading a to heading b, in -PI..PI. */
export const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const dampAngle = (a: number, b: number, rate: number, dt: number) => a + turn(a, b) * (1 - Math.exp(-rate * dt));
export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
export const dist2 = (ax: number, az: number, bx: number, bz: number) => (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
/** The heading that looks from a towards b. */
export const headingTo = (ax: number, az: number, bx: number, bz: number) => Math.atan2(bx - ax, bz - az);
export const ahead = (h: number, out: Vec2 = { x: 0, z: 0 }) => {
  out.x = Math.sin(h);
  out.z = Math.cos(h);
  return out;
};
export const leftOf = (h: number, out: Vec2 = { x: 0, z: 0 }) => {
  out.x = Math.cos(h);
  out.z = -Math.sin(h);
  return out;
};

/** A seeded random source: the same seed gives the same city, traffic and missions. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)];
export const range = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);

/** "21:40" from an hour such as 21.67. */
export const clockText = (hour: number) => {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${h < 10 ? "0" : ""}${h}:${m < 10 ? "0" : ""}${m}`;
};
