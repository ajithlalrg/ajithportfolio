/**
 * What the light looks like at each hour: the colours of the sky, the sun and the ambient light, as a table of
 * key hours that is blended in between. The sun and moon paths are here too.
 *
 * The paths are drawn for the picture, not for astronomy: the sun comes up in the north-east, swings round
 * through the south at midday and sets in the north-west, so that the sunset sits over the canal for someone
 * who looks north from the start, and the moon crosses the northern sky for the same reason.
 */
import * as THREE from "three";
import { clamp01, smooth } from "../util";

export const SUNRISE = 6;
export const SUNSET = 19;

const COLOURS = ["zenith", "mid", "horizon", "glow", "sun", "hemiSky", "hemiGround", "cloudLit", "cloudDark"] as const;
const NUMBERS = ["glowAmt", "sunI", "hemiI", "exposure", "stars"] as const;
type ColourName = (typeof COLOURS)[number];
type NumberName = (typeof NUMBERS)[number];

/**
 * zenith, mid, horizon: the sky from top to bottom, on the side away from the sun.
 * glow: the sky round the sun near the horizon; glowAmt: how far it spreads.
 * sun, sunI: the direct light. hemiSky, hemiGround, hemiI: the light from the sky and its bounce off the ground.
 * cloudLit, cloudDark: the sunny and the shaded side of a cloud. stars: 0..1.
 */
export type Look = Record<ColourName, THREE.Color> & Record<NumberName, number> & { hour: number };

// prettier-ignore
const TABLE: [hour: number, zenith: string, mid: string, horizon: string, glow: string, glowAmt: number, sun: string, sunI: number, hemiSky: string, hemiGround: string, hemiI: number, cloudLit: string, cloudDark: string, exposure: number, stars: number][] = [
  // deep night: blue, never black
  [0.0,  "#050a26", "#0b1844", "#1a2f6c", "#3a5cae", 0.40, "#ffffff", 0.0, "#8396e0", "#3c426e", 1.9,  "#33487f", "#090f2c", 1.22, 1.0],
  [4.6,  "#050a26", "#0b1844", "#1a2f6c", "#3a5cae", 0.40, "#ffffff", 0.0, "#8396e0", "#3c426e", 1.9,  "#33487f", "#090f2c", 1.22, 1.0],
  // first light: a band of rose under the blue
  [5.3,  "#141d52", "#4d4189", "#d67a68", "#f58a4e", 0.85, "#ff9a68", 0.0, "#8a90da", "#5c4c68", 1.8,  "#c47684", "#211e50", 1.18, 0.5],
  // sunrise: softer than the evening, peach and gold
  [6.0,  "#2f52a4", "#e394a2", "#f7b87c", "#f59a3c", 1.00, "#ffac6c", 1.5, "#a6acec", "#b98a72", 1.6,  "#ffc0a0", "#6e639c", 1.10, 0.0],
  [7.0,  "#2a68c8", "#8fb8ee", "#fbd9b0", "#fbd294", 0.70, "#ffdcae", 2.5, "#b6cffb", "#a08d77", 1.45, "#fff2e2", "#8e9ec2", 1.02, 0.0],
  [9.0,  "#1c5fd0", "#4a92ea", "#b4d8fa", "#fff0d0", 0.45, "#fff1dc", 3.0, "#bdd8ff", "#938877", 1.4,  "#ffffff", "#8fa6cc", 1.00, 0.0],
  [13.0, "#1857cc", "#3f8aea", "#aed6fb", "#fff4dc", 0.40, "#fff4e4", 3.1, "#bdd8ff", "#938877", 1.4,  "#ffffff", "#8fa6cc", 1.00, 0.0],
  [16.5, "#1b59c8", "#4a8ee6", "#c4dcf2", "#ffe6b4", 0.45, "#ffeccb", 3.0, "#b9d0fb", "#9a8a74", 1.4,  "#fffaf0", "#8ea0c6", 1.00, 0.0],
  // golden hour
  [17.8, "#264fb8", "#6f8fdc", "#f4c080", "#f5a040", 0.75, "#ffc98a", 2.8, "#aeb8f0", "#b48c6e", 1.45, "#ffdcae", "#767cb4", 1.03, 0.0],
  // where the game starts: indigo above, pink in the middle, fire on the water
  [18.6, "#2e3c9c", "#c2729f", "#f28a5e", "#f58a24", 1.00, "#ff9852", 2.5, "#9c98e6", "#c08060", 1.7,  "#ff9c7c", "#584a90", 1.06, 0.0],
  // sunset
  [19.0, "#25267a", "#b04a86", "#ee6a40", "#f4561c", 1.00, "#ff6c32", 1.2, "#9088da", "#a0606e", 1.8,  "#fb6468", "#3b2e72", 1.10, 0.05],
  // afterglow
  [19.5, "#151956", "#5f3486", "#c84a64", "#ee5c30", 0.90, "#ff6c32", 0.0, "#8484d4", "#6a4c6c", 1.95, "#b84a82", "#211c52", 1.15, 0.35],
  // blue hour
  [20.3, "#0a103a", "#182664", "#343884", "#7c4486", 0.55, "#ffffff", 0.0, "#7f8cdc", "#3e3e68", 1.95, "#44448a", "#0e1236", 1.2,  0.85],
  [21.5, "#050a26", "#0b1844", "#1a2f6c", "#3a5cae", 0.40, "#ffffff", 0.0, "#8396e0", "#3c426e", 1.9,  "#33487f", "#090f2c", 1.22, 1.0],
  [24.0, "#050a26", "#0b1844", "#1a2f6c", "#3a5cae", 0.40, "#ffffff", 0.0, "#8396e0", "#3c426e", 1.9,  "#33487f", "#090f2c", 1.22, 1.0],
];

const newLook = (): Look => ({
  hour: 0,
  zenith: new THREE.Color(),
  mid: new THREE.Color(),
  horizon: new THREE.Color(),
  glow: new THREE.Color(),
  sun: new THREE.Color(),
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  cloudLit: new THREE.Color(),
  cloudDark: new THREE.Color(),
  glowAmt: 0,
  sunI: 0,
  hemiI: 0,
  exposure: 1,
  stars: 0,
});
export { newLook };

const KEYS: Look[] = TABLE.map((row) => {
  const k = newLook();
  k.hour = row[0];
  k.zenith.set(row[1]);
  k.mid.set(row[2]);
  k.horizon.set(row[3]);
  k.glow.set(row[4]);
  k.glowAmt = row[5];
  k.sun.set(row[6]);
  k.sunI = row[7];
  k.hemiSky.set(row[8]);
  k.hemiGround.set(row[9]);
  k.hemiI = row[10];
  k.cloudLit.set(row[11]);
  k.cloudDark.set(row[12]);
  k.exposure = row[13];
  k.stars = row[14];
  return k;
});

export const wrapHour = (h: number) => ((h % 24) + 24) % 24;

/** Fills out with the look of an hour, blended between the two key hours round it. */
export function sampleLook(hour: number, out: Look): Look {
  const h = wrapHour(hour);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].hour <= h) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = clamp01((h - a.hour) / (b.hour - a.hour));
  out.hour = h;
  for (const name of COLOURS) out[name].copy(a[name]).lerp(b[name], t);
  for (const name of NUMBERS) out[name] = a[name] + (b[name] - a[name]) * t;
  return out;
}

const RAD = Math.PI / 180;
/** A compass bearing (0 north, 90 east) and a height above the horizon, both in degrees, as a unit vector. North is −Z. */
const fromCompass = (bearing: number, height: number, out: THREE.Vector3) => {
  const b = bearing * RAD;
  const e = height * RAD;
  return out.set(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e));
};

/** Where the sun is: up from 6 to 19, 58 degrees high at its best, and under the northern horizon all night. */
export function sunAt(hour: number, out: THREE.Vector3): THREE.Vector3 {
  const h = wrapHour(hour);
  if (h >= SUNRISE && h <= SUNSET) {
    const u = (h - SUNRISE) / (SUNSET - SUNRISE);
    return fromCompass(25 + 310 * u, 58 * Math.sin(Math.PI * u), out);
  }
  const v = wrapHour(h - SUNSET) / (24 - SUNSET + SUNRISE);
  return fromCompass(335 + 50 * v, -38 * Math.sin(Math.PI * v), out);
}

/** Where the moon is: it rises in the east as the sun goes, and crosses the north at about 30 degrees. */
export function moonAt(hour: number, out: THREE.Vector3): THREE.Vector3 {
  const u = wrapHour(hour - 18.5) / 12;
  if (u >= 1) return fromCompass(-80, -12, out);
  return fromCompass(80 - 160 * u, -4 + 34 * Math.pow(Math.sin(Math.PI * u), 0.7), out);
}

/** 0 by day, 1 at night: the city's lamps and windows follow this. It leads the dark a little, so that lights come on in the last of the sun. */
export function nightAt(hour: number): number {
  const h = wrapHour(hour);
  if (h >= 12) return smooth(clamp01((h - 17.6) / 1.8));
  return 1 - smooth(clamp01((h - 5.4) / 1.6));
}

/** How much of the moon's light there is: none until the sun has gone under, none again before it comes back. */
export function moonGate(hour: number): number {
  const h = wrapHour(hour);
  if (h >= 12) return smooth(clamp01((h - 19.2) / 0.8));
  return 1 - smooth(clamp01((h - 5.0) / 0.8));
}

export type Phase = "dawn" | "day" | "dusk" | "night";
export function phaseAt(hour: number): Phase {
  const h = wrapHour(hour);
  if (h >= 5 && h < 7.5) return "dawn";
  if (h >= 7.5 && h < 17.6) return "day";
  if (h >= 17.6 && h < 20.3) return "dusk";
  return "night";
}
