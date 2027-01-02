/**
 * The models of the street furniture, one function for each kind, and what each kind is like to run into.
 * A model stands on y 0 with its front to +Z.
 */
import { PALETTE } from "../config";
import { BLINK, LENS, type P3, Shape } from "./shape";

const { ink, paper, tomato, cobalt, sun, green, pink, cyan, violet, lamp } = PALETTE;
const IRON = "#232838";
const STEEL = "#8d97ad";
const WOOD = "#c58a50";
const WOOD_DARK = "#8a5c36";
const WARM = "#ffd9a0";
const GLASS = "#9fd6e6";

export interface KindSpec {
  build: (s: Shape) => void;
  /** a plainer model for far away */
  far?: (s: Shape) => void;
  /** half its size: across, up and deep */
  half: P3;
  /** the radius that must be free where it is put, when that is not simply its size */
  foot?: number;
  /** how far off it is still drawn, as a share of the draw distance */
  reach: number;
  cast?: boolean;
  /** stands fast: a circle of this radius and height stops everything. Kinds without it can be knocked over. */
  solid?: { r: number; top: number };
  /** solid as a box instead, half across and half deep */
  solidBox?: { x: number; z: number; top: number };
  /** nothing touches it: bushes, flowers, reeds */
  soft?: boolean;
  /** m/s that a middling car loses, and how hard it is to send flying (1 is a bin) */
  drag?: number;
  weight?: number;
  /** what comes off it */
  stuff?: "metal" | "wood" | "soft" | "glass";
  /** light on the ground at night: how far in front, how wide, and the colour */
  pool?: { z: number; r: number; color: string; power: number };
  /** Kit walks through it and sends it rolling, instead of being stopped by it */
  kick?: boolean;
}

const chairs = (s: Shape, x: number, z: number, ry: number) => {
  s.at(x, 0, z, ry);
  for (const a of [-0.19, 0.19]) for (const b of [-0.18, 0.18]) s.bar([a, 0, b], [a, 0.45, b], 0.018, IRON, { seg: 4 });
  s.box(0, 0.44, 0, 0.44, 0.05, 0.42, "#ffffff", { tint: 1 });
  s.box(0, 0.55, -0.21, 0.44, 0.36, 0.04, "#ffffff", { tint: 1, rx: -0.12 });
  s.at();
};
/** A sunshade of eight gores, every other one in the piece's own colour. */
const shade = (s: Shape, y: number, r: number, h: number, other = paper) => {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = ((i + 1) / 8) * Math.PI * 2;
    const A: P3 = [Math.sin(a) * r, y, Math.cos(a) * r];
    const B: P3 = [Math.sin(b) * r, y, Math.cos(b) * r];
    const p = i % 2 ? { tint: 1 } : {};
    const color = i % 2 ? "#ffffff" : other;
    s.quad(A, B, [0, y + h, 0], [0, y + h, 0], color, p);
    s.quad([A[0], y - 0.17, A[2]], [B[0], y - 0.17, B[2]], B, A, color, p);
  }
};
const bulbs = (s: Shape, pts: P3[], r = 0.055, glow = 1.5) => {
  for (const [x, y, z] of pts) s.ball(x, y, z, r, r, r, WARM, { glow }, 0);
};

/* ------------------------------------------------------------ things that stand fast */

const mast = (s: Shape) => {
  s.drum(0, 0, 0, 0.24, 0.17, 0.5, IRON, { seg: 8 });
  s.bar([0, 0.4, 0], [0, 6.5, 0], 0.095, IRON, { seg: 7 }, 0.065);
  // the neck swings out over the road
  s.bar([0, 6.45, 0], [0, 7.1, 0.35], 0.065, IRON, { seg: 6 });
  s.bar([0, 7.1, 0.35], [0, 7.35, 1.25], 0.06, IRON, { seg: 6 });
  s.box(0, 7.26, 1.75, 0.36, 0.13, 1.25, IRON, { rx: 0.02 });
  s.box(0, 7.18, 1.78, 0.28, 0.09, 1.08, WARM, { glow: 1.35 });
  s.ring(0, 4.9, 0, 0.11, 0.03, "#ffffff", { tint: 1, glow: 0.5, seg: 10 });
  // the banner hangs over the pavement, in the colours of the district
  for (const y of [5.62, 3.52]) s.bar([0, y, 0], [0, y, -0.95], 0.025, STEEL, { seg: 4, cap: true });
  s.sign([0.012, 3.55, -0.1], [0.012, 3.55, -0.92], [0.012, 5.6, -0.92], [0.012, 5.6, -0.1], 1, 0.16);
  s.sign([-0.012, 3.55, -0.92], [-0.012, 3.55, -0.1], [-0.012, 5.6, -0.1], [-0.012, 5.6, -0.92], 1, 0.16);
};
const lantern = (s: Shape) => {
  s.drum(0, 0, 0, 0.2, 0.13, 0.35, IRON, { seg: 8 });
  s.drum(0, 0.35, 0, 0.1, 0.07, 0.3, IRON, { seg: 8 });
  s.bar([0, 0.5, 0], [0, 3.2, 0], 0.055, IRON, { seg: 6 }, 0.045);
  s.ring(0, 2.75, 0, 0.085, 0.03, sun, { seg: 8 });
  s.bar([-0.34, 2.6, 0], [0.34, 2.6, 0], 0.022, IRON, { seg: 4, cap: true });
  // the lamp: a glass cage that widens upwards, under a hat
  s.drum(0, 3.2, 0, 0.13, 0.15, 0.06, IRON, { seg: 6 });
  s.drum(0, 3.26, 0, 0.13, 0.22, 0.44, WARM, { seg: 6, glow: 1.25 });
  s.drum(0, 3.7, 0, 0.28, 0.08, 0.2, IRON, { seg: 6 });
  s.ball(0, 3.95, 0, 0.06, 0.08, 0.06, sun, {}, 0);
};
const signal = (s: Shape) => {
  s.drum(0, 0, 0, 0.2, 0.16, 0.4, IRON, { seg: 8 });
  s.bar([0, 0.3, 0], [0, 5.75, 0], 0.09, IRON, { seg: 7 }, 0.07);
  s.bar([0, 5.35, 0], [3.1, 5.6, 0], 0.07, IRON, { seg: 6, cap: true }, 0.05);
  s.bar([0, 4.3, 0], [1.1, 5.42, 0], 0.035, IRON, { seg: 4 });
  const head = (x: number, y: number, k: number) => {
    s.box(x, y - 0.62 * k, 0.02, 0.52 * k, 1.34 * k, 0.07, "#11141f");
    s.box(x, y - 0.55 * k, 0.14, 0.36 * k, 1.2 * k, 0.22, IRON);
    [tomato, sun, "#12e08a"].forEach((color, i) => {
      const ly = y + (0.38 - i * 0.38) * k;
      s.drum(x, ly - 0.01, 0.262, 0.135 * k, 0.135 * k, 0.02, color, { rx: Math.PI / 2, seg: 10, glow: LENS + i });
      s.box(x, ly + 0.13 * k, 0.33, 0.3 * k, 0.025, 0.16, "#11141f", { rx: 0.15 });
    });
  };
  head(2.75, 5.45, 1);
  head(0, 2.9, 0.72);
  // the box that the walkers press
  s.box(0, 1.0, -0.12, 0.16, 0.26, 0.1, sun);
};

const leaf = (s: Shape, x: number, y: number, z: number, r: number, h: number, top: string, under: string, sway = 0.05) => s.ball(x, y, z, r, h, r, top, { under, tint: 1, sway, rough: 0.09 });
const oak = (s: Shape) => {
  s.bar([0, 0, 0], [0.06, 2.1, 0.04], 0.24, "#7a5638", { seg: 7 }, 0.16);
  s.bar([0.05, 1.8, 0.03], [0.75, 3.2, 0.2], 0.1, "#7a5638", { seg: 5 }, 0.06);
  s.bar([0.05, 1.8, 0.03], [-0.6, 3.1, -0.3], 0.1, "#7a5638", { seg: 5 }, 0.06);
  leaf(s, 0.05, 4.15, 0, 1.55, 1.35, "#ffffff", "#5c7466");
  leaf(s, 0.95, 3.45, 0.35, 1.05, 0.9, "#eef4e4", "#516a5c");
  leaf(s, -0.85, 3.4, -0.35, 1.1, 0.95, "#e6eede", "#4f685a");
  leaf(s, -0.2, 3.35, 0.95, 0.85, 0.75, "#f4f8ea", "#566e60");
};
/** The outline of a clipped street tree: a flame, widest a third of the way up. */
const CROWN: [number, number][] = [
  [0.05, 2.0],
  [0.62, 2.15],
  [0.98, 2.75],
  [1.02, 3.5],
  [0.86, 4.5],
  [0.56, 5.5],
  [0.24, 6.25],
  [0.0, 6.6],
];
const poplar = (s: Shape) => {
  // stands in a square pit with an iron edge, and wears small lights
  s.box(0, 0, 0, 1.0, 0.06, 1.0, "#3a3026");
  for (const a of [-0.5, 0.5]) {
    s.box(a, 0, 0, 0.07, 0.12, 1.07, IRON);
    s.box(0, 0, a, 1.07, 0.12, 0.07, IRON);
  }
  s.bar([0, 0, 0], [0, 2.2, 0], 0.13, "#6c5140", { seg: 6 }, 0.1);
  s.lathe(0, 0, CROWN, "#ffffff", { under: "#4c6656", tint: 1, sway: 0.03, rough: 0.07, seg: 10 });
  const dots: P3[] = [];
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const a = i * 2.4;
    const r = 1.12 - t * 0.62;
    dots.push([Math.sin(a) * r, 2.6 + t * 3.2, Math.cos(a) * r]);
  }
  bulbs(s, dots, 0.07, 1.5);
};
const palm = (s: Shape) => {
  const pts: P3[] = [
    [0, 0, 0],
    [0.12, 1.5, 0],
    [0.34, 3.0, 0.02],
    [0.62, 4.4, 0.04],
    [0.95, 5.8, 0.05],
  ];
  for (let i = 0; i < 4; i++) s.bar(pts[i], pts[i + 1], 0.2 - i * 0.025, i % 2 ? "#a07a52" : "#8f6a45", { seg: 6 }, 0.17 - i * 0.025);
  const [cx, cy, cz] = pts[4];
  for (const a of [0.4, 2.6, 4.6]) s.ball(cx + Math.sin(a) * 0.2, cy - 0.15, cz + Math.cos(a) * 0.2, 0.14, 0.16, 0.14, "#6b4526", {}, 0);
  // every frond is a folded blade that rises, then hangs
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.2;
    const len = 2.5 + (i % 3) * 0.3;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    const at = (t: number, side: number): P3 => {
      const out = len * t;
      const w = side * (0.5 * Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) + 0.03);
      return [cx + sin * out + cos * w, cy + 0.1 + 1.15 * t - 2.5 * t * t - Math.abs(side) * 0.16, cz + cos * out - sin * w];
    };
    const cuts = [0, 0.34, 0.68, 1];
    for (let k = 0; k < 3; k++) {
      const p = { tint: 1, sway: 0.07 * (k + 1) };
      const color = k === 2 ? "#ffffff" : k === 1 ? "#dfe9d4" : "#b9ccb4";
      s.quad(at(cuts[k], 0), at(cuts[k], 1), at(cuts[k + 1], 1), at(cuts[k + 1], 0), color, p);
      s.quad(at(cuts[k], -1), at(cuts[k], 0), at(cuts[k + 1], 0), at(cuts[k + 1], -1), color, p);
    }
  }
};
const pine = (s: Shape) => {
  s.bar([0, 0, 0], [0, 1.4, 0], 0.2, "#6b4a30", { seg: 6 }, 0.16);
  [
    [1.0, 1.75, 2.2],
    [2.3, 1.4, 2.1],
    [3.6, 1.05, 2.0],
    [4.8, 0.66, 1.8],
  ].forEach(([y, r, h], i) => s.drum(0, y, 0, r, 0.06, h, "#ffffff", { under: "#54705f", tint: 1, seg: 9, cap: false, sway: 0.02 * i }));
};
/* the same, as far as it can be told from a hundred metres away */
const farOak = (s: Shape) => {
  s.bar([0, 0, 0], [0.06, 2.6, 0.04], 0.22, "#7a5638", { seg: 4 }, 0.16);
  s.ball(0.05, 4.0, 0, 1.75, 1.55, 1.7, "#ffffff", { under: "#5c7466", tint: 1, sway: 0.05 }, 0);
  s.ball(0.9, 3.45, 0.35, 1.2, 1.0, 1.2, "#eef4e4", { under: "#516a5c", tint: 1, sway: 0.05 }, 0);
  s.ball(-0.8, 3.4, -0.3, 1.25, 1.05, 1.25, "#e6eede", { under: "#4f685a", tint: 1, sway: 0.05 }, 0);
};
const farPoplar = (s: Shape) => {
  s.bar([0, 0, 0], [0, 2.2, 0], 0.13, "#6c5140", { seg: 4 });
  s.lathe(0, 0, [CROWN[0], CROWN[2], CROWN[4], CROWN[7]], "#ffffff", { under: "#4c6656", tint: 1, sway: 0.03, seg: 6 });
  bulbs(
    s,
    [0, 1, 2, 3, 4, 5].map((i): P3 => [Math.sin(i * 2.4) * (1.05 - i * 0.1), 2.7 + i * 0.6, Math.cos(i * 2.4) * (1.05 - i * 0.1)]),
    0.06,
    1.2,
  );
};
const farPalm = (s: Shape) => {
  s.bar([0, 0, 0], [0.34, 3, 0], 0.2, "#8f6a45", { seg: 4 }, 0.15);
  s.bar([0.34, 3, 0], [0.95, 5.8, 0.05], 0.15, "#a07a52", { seg: 4 }, 0.11);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const at = (out: number, w: number, y: number): P3 => [0.95 + Math.sin(a) * out + Math.cos(a) * w, y, 0.05 + Math.cos(a) * out - Math.sin(a) * w];
    s.quad(at(0.1, 0, 5.9), at(1.3, 0.5, 5.85), at(2.8, 0, 4.75), at(1.3, -0.5, 5.85), "#eef4e4", { tint: 1, sway: 0.1 });
  }
};
const farPine = (s: Shape) => {
  s.bar([0, 0, 0], [0, 1.4, 0], 0.2, "#6b4a30", { seg: 4 });
  s.drum(0, 1, 0, 1.75, 0.5, 2.9, "#dfe9df", { under: "#54705f", tint: 1, seg: 6, cap: false, sway: 0.01 });
  s.drum(0, 3.3, 0, 1.2, 0.05, 3.3, "#ffffff", { under: "#54705f", tint: 1, seg: 6, cap: false, sway: 0.01 });
};
const farMast = (s: Shape) => {
  s.bar([0, 0, 0], [0, 6.6, 0], 0.1, IRON, { seg: 4 });
  s.bar([0, 6.6, 0], [0, 7.3, 1.2], 0.07, IRON, { seg: 3 });
  s.box(0, 7.18, 1.75, 0.36, 0.2, 1.25, WARM, { glow: 1.35 });
  s.sign([0.012, 3.55, -0.1], [0.012, 3.55, -0.92], [0.012, 5.6, -0.92], [0.012, 5.6, -0.1], 1, 0.16);
  s.sign([-0.012, 3.55, -0.92], [-0.012, 3.55, -0.1], [-0.012, 5.6, -0.1], [-0.012, 5.6, -0.92], 1, 0.16);
};
const farLamp = (s: Shape) => {
  s.bar([0, 0, 0], [0, 3.3, 0], 0.07, IRON, { seg: 3 });
  s.drum(0, 3.26, 0, 0.14, 0.24, 0.46, WARM, { seg: 4, glow: 1.25 });
  s.drum(0, 3.72, 0, 0.28, 0.02, 0.25, IRON, { seg: 4, cap: false });
};
const farRail = (s: Shape) => {
  s.box(-1.97, 0, 0, 0.1, 1.1, 0.1, "#ffffff", { tint: 1 });
  for (const y of [0.4, 0.98]) s.box(0, y, 0, 4, 0.08, 0.06, "#ffffff", { tint: 1 });
};
const bush = (s: Shape) => {
  s.ball(0, 0.42, 0, 0.72, 0.58, 0.66, "#ffffff", { under: "#465e50", tint: 1, sway: 0.02, rough: 0.1 });
  s.ball(0.55, 0.3, 0.22, 0.44, 0.4, 0.44, "#eaf2e2", { under: "#465e50", tint: 1, sway: 0.02, rough: 0.1 }, 1);
};
const flowers = (s: Shape) => {
  // a bed: dark earth in a low kerb, and heads in three tones
  s.box(0, 0, 0, 2.6, 0.13, 1.3, "#d8d2c6");
  s.box(0, 0.05, 0, 2.4, 0.13, 1.1, "#4a3424");
  for (let i = 0; i < 26; i++) {
    const x = -1.08 + (i % 9) * 0.27 + (i % 2) * 0.06;
    const z = -0.38 + Math.floor(i / 9) * 0.37 + ((i * 7) % 5) * 0.025;
    const h = 0.34 + ((i * 5) % 7) * 0.025;
    s.ball(x, 0.17, z, 0.13, 0.13, 0.13, "#3f9a55", {}, 0);
    s.ball(x, h, z, 0.1, 0.085, 0.1, i % 3 ? "#ffffff" : "#fff3b8", { tint: i % 3 ? 1 : 0, sway: 0.025, glow: 0.05 }, 0);
  }
};
const reeds = (s: Shape) => {
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const r = 0.16 + (i % 4) * 0.17;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const h = 1.0 + ((i * 3) % 5) * 0.18;
    const w = 0.05;
    const c = Math.cos(a);
    const n = Math.sin(a);
    s.quad([x - c * w, -0.5, z + n * w], [x + c * w, -0.5, z - n * w], [x + n * 0.16, h, z + c * 0.16], [x + n * 0.16, h, z + c * 0.16], "#a8c46a", { under: "#3f6a3c", sway: 0.09 });
    if (i % 3 === 0) s.drum(x + n * 0.1, h - 0.12, z + c * 0.1, 0.035, 0.035, 0.26, "#7a4b2a", { seg: 5, sway: 0.09 });
  }
};
const shelter = (s: Shape) => {
  // the glass back stands to the road; the open side looks over the pavement
  for (const x of [-2, 2]) for (const z of [-0.42, 0.42]) s.box(x, 0, z, 0.08, 2.5, 0.08, IRON);
  s.box(0, 2.5, 0.05, 4.5, 0.1, 1.35, IRON);
  s.box(0, 2.6, 0.05, 4.3, 0.05, 1.2, "#ffffff", { tint: 1 });
  s.box(0, 2.44, 0.1, 3.8, 0.06, 0.16, paper, { glow: 1.2 });
  s.box(-0.55, 0.35, -0.42, 2.8, 1.95, 0.035, GLASS);
  for (const x of [-1.95, -0.55, 0.85]) s.box(x, 0.3, -0.42, 0.05, 2.1, 0.06, STEEL);
  s.box(-0.5, 0.45, -0.12, 2.5, 0.07, 0.36, WOOD);
  for (const x of [-1.5, 0.5]) s.box(x, 0, -0.12, 0.08, 0.46, 0.3, IRON);
  // the lit poster, seen from the road and from the pavement
  s.box(1.45, 0.3, -0.42, 1.24, 2.02, 0.12, IRON);
  s.sign([0.9, 0.4, -0.355], [2, 0.4, -0.355], [2, 2.24, -0.355], [0.9, 2.24, -0.355], 1, 0.42);
  s.sign([2, 0.4, -0.485], [0.9, 0.4, -0.485], [0.9, 2.24, -0.485], [2, 2.24, -0.485], 1, 0.42);
  // the stop's flag
  s.bar([-2.35, 0, -0.42], [-2.35, 3.1, -0.42], 0.04, IRON, { seg: 5 });
  s.sign([-2.35 + 0.02, 2.1, -0.4], [-2.35 + 0.02, 2.1, -0.82], [-2.35 + 0.02, 3.1, -0.82], [-2.35 + 0.02, 3.1, -0.4], 2, 0.3);
  s.sign([-2.35 - 0.02, 2.1, -0.82], [-2.35 - 0.02, 2.1, -0.4], [-2.35 - 0.02, 3.1, -0.4], [-2.35 - 0.02, 3.1, -0.82], 2, 0.3);
};
const kiosk = (s: Shape) => {
  s.box(0, 0, -0.1, 2.5, 1.0, 1.8, "#ffffff", { tint: 1 });
  s.box(0, 0, -0.1, 2.58, 0.14, 1.88, IRON);
  s.box(0, 1.0, 0.72, 2.7, 0.08, 0.5, WOOD);
  for (const x of [-1.18, 1.18]) for (const z of [-0.93, 0.72]) s.box(x, 1, z, 0.12, 1.25, 0.12, IRON);
  s.box(0, 1, -0.9, 2.4, 1.25, 0.1, "#ffe7bd", { glow: 0.5 });
  for (const x of [-1.2, 1.2]) s.box(x, 1, -0.1, 0.06, 1.25, 1.6, "#ffffff", { tint: 1 });
  // what it sells, on two shelves
  for (let i = 0; i < 12; i++) s.box(-0.95 + (i % 6) * 0.38, 1.25 + Math.floor(i / 6) * 0.45, -0.72, 0.24, 0.26, 0.16, [tomato, sun, cyan, pink, green, violet][(i * 5) % 6], { glow: 0.12 });
  s.box(0, 2.25, -0.1, 2.9, 0.12, 2.2, IRON);
  s.box(0, 2.37, -0.1, 2.7, 0.06, 2.0, "#ffffff", { tint: 1 });
  s.box(0, 2.36, 0.78, 2.5, 0.52, 0.1, IRON);
  s.sign([-1.2, 2.4, 0.84], [1.2, 2.4, 0.84], [1.2, 2.85, 0.84], [-1.2, 2.85, 0.84], 1, 0.5);
  s.quad([-1.35, 2.0, 1.75], [1.35, 2.0, 1.75], [1.35, 2.3, 0.95], [-1.35, 2.3, 0.95], "#ffffff", { tint: 1 });
  bulbs(
    s,
    [-1.2, -0.6, 0, 0.6, 1.2].map((x): P3 => [x, 1.98, 1.72]),
    0.06,
    1.3,
  );
};
const rail = (s: Shape) => {
  for (const x of [-1.97, 0]) {
    s.box(x, 0, 0, 0.09, 1.08, 0.09, "#ffffff", { tint: 1 });
    s.ball(x, 1.12, 0, 0.075, 0.075, 0.075, sun, {}, 0);
  }
  s.box(0, 1.0, 0, 4, 0.07, 0.08, "#ffffff", { tint: 1 });
  for (const y of [0.32, 0.64]) s.box(0, y, 0, 4, 0.04, 0.04, "#ffffff", { tint: 1 });
};
const fountain = (s: Shape) => {
  const stone = "#efe4d2";
  s.lathe(
    0,
    0,
    [
      [4.1, 0],
      [4.1, 0.2],
      [3.9, 0.25],
      [3.85, 0.55],
      [4.0, 0.62],
      [3.95, 0.72],
      [3.4, 0.72],
      [3.35, 0.3],
      [0, 0.28],
    ],
    stone,
    { seg: 28 },
  );
  s.drum(0, 0.5, 0, 3.38, 3.38, 0.03, cyan, { under: cyan, seg: 28, glow: 0.28 });
  s.lathe(
    0,
    0,
    [
      [0.75, 0.3],
      [0.55, 0.7],
      [0.34, 1.0],
      [0.4, 1.35],
      [1.45, 1.75],
      [1.62, 1.95],
      [1.5, 1.98],
      [1.3, 1.85],
      [0.3, 1.8],
      [0.22, 2.3],
      [0.3, 2.5],
      [0.62, 2.72],
      [0.7, 2.86],
      [0.55, 2.84],
      [0, 2.78],
    ],
    stone,
    { seg: 18 },
  );
  s.drum(0, 1.88, 0, 1.45, 1.45, 0.03, cyan, { seg: 18, glow: 0.35 });
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    s.ball(Math.sin(a) * 3.0, 0.5, Math.cos(a) * 3.0, 0.14, 0.1, 0.14, i % 2 ? pink : cyan, { glow: 1.1 }, 0);
  }
};

/* ------------------------------------------------------------ things that fly */

const bench = (s: Shape) => {
  for (const x of [-0.78, 0.78]) {
    s.box(x, 0, 0.02, 0.07, 0.44, 0.42, IRON);
    s.box(x, 0.42, -0.24, 0.07, 0.52, 0.07, IRON, { rx: -0.16 });
    s.box(x, 0.6, 0.0, 0.06, 0.05, 0.44, IRON);
  }
  for (const z of [-0.13, 0.02, 0.17]) s.box(0, 0.43, z, 1.9, 0.05, 0.125, WOOD, { tint: 0.0 });
  for (const y of [0.56, 0.74]) s.box(0, y, -0.25 - (y - 0.56) * 0.16, 1.9, 0.13, 0.045, "#ffffff", { rx: -0.16, tint: 1 });
};
const bin = (s: Shape) => {
  s.drum(0, 0.06, 0, 0.25, 0.3, 0.78, "#ffffff", { tint: 1, seg: 10 });
  s.drum(0, 0, 0, 0.27, 0.27, 0.07, IRON, { seg: 10 });
  s.drum(0, 0.84, 0, 0.33, 0.33, 0.07, IRON, { seg: 10 });
  s.drum(0, 0.91, 0, 0.3, 0.1, 0.16, IRON, { seg: 10 });
  s.ring(0, 0.5, 0, 0.285, 0.022, paper, { seg: 10 });
};
const hydrant = (s: Shape) => {
  s.drum(0, 0, 0, 0.24, 0.22, 0.1, "#b8321c", { seg: 8 });
  s.drum(0, 0.1, 0, 0.17, 0.15, 0.48, tomato, { seg: 8 });
  s.drum(0, 0.56, 0, 0.21, 0.2, 0.07, tomato, { seg: 8 });
  s.ball(0, 0.63, 0, 0.16, 0.16, 0.16, tomato, {}, 1);
  s.drum(0, 0.77, 0, 0.05, 0.05, 0.09, sun, { seg: 5 });
  s.bar([-0.28, 0.42, 0], [0.28, 0.42, 0], 0.075, sun, { seg: 7, cap: true });
  s.bar([0, 0.36, 0.1], [0, 0.36, 0.27], 0.09, sun, { seg: 7, cap: true });
};
const postbox = (s: Shape) => {
  s.drum(0, 0, 0, 0.33, 0.33, 0.16, IRON, { seg: 12 });
  s.drum(0, 0.16, 0, 0.3, 0.3, 1.1, pink, { seg: 12 });
  s.drum(0, 1.26, 0, 0.35, 0.35, 0.09, pink, { seg: 12 });
  s.ball(0, 1.33, 0, 0.33, 0.16, 0.33, pink, {}, 1);
  s.box(0, 1.02, 0.28, 0.34, 0.07, 0.06, ink);
  s.box(0, 0.62, 0.285, 0.26, 0.26, 0.04, paper);
};
const newsbox = (s: Shape) => {
  for (const x of [-0.2, 0.2]) s.box(x, 0, 0, 0.06, 0.25, 0.3, IRON);
  s.box(0, 0.25, 0, 0.56, 0.86, 0.44, "#ffffff", { tint: 1 });
  s.box(0, 1.1, -0.03, 0.6, 0.06, 0.5, IRON, { rx: 0.14 });
  s.sign([-0.23, 0.53, 0.225], [0.23, 0.53, 0.225], [0.23, 1.0, 0.225], [-0.23, 1.0, 0.225], 1, 0.1);
  s.box(0, 0.4, 0.23, 0.3, 0.05, 0.05, STEEL);
};
const meter = (s: Shape) => {
  s.drum(0, 0, 0, 0.13, 0.11, 0.08, IRON, { seg: 7 });
  s.bar([0, 0, 0], [0, 1.1, 0], 0.035, STEEL, { seg: 6 });
  s.box(0, 1.08, 0, 0.24, 0.3, 0.17, "#ffffff", { tint: 1 });
  s.drum(0, 1.38, 0, 0.13, 0.05, 0.1, IRON, { seg: 8 });
  s.box(0, 1.22, 0.09, 0.15, 0.1, 0.012, "#a8ffcf", { glow: 0.7 });
};
const cone = (s: Shape) => {
  s.box(0, 0, 0, 0.46, 0.05, 0.46, "#1e2230");
  const r = (y: number) => 0.18 - y * 0.19;
  const bands: [number, number, string][] = [
    [0.05, 0.26, "#ff5a1f"],
    [0.26, 0.4, paper],
    [0.4, 0.54, "#ff5a1f"],
    [0.54, 0.62, paper],
    [0.62, 0.74, "#ff5a1f"],
  ];
  for (const [a, b, color] of bands) s.drum(0, a, 0, r(a), r(b), b - a, color, { seg: 10, cap: b > 0.7, glow: color === paper ? 0.16 : 0.07 });
};
const barrier = (s: Shape) => {
  for (const x of [-0.8, 0.8]) {
    s.box(x, 0, 0, 0.09, 1.0, 0.07, STEEL);
    s.box(x, 0, 0, 0.12, 0.08, 0.62, IRON);
  }
  // two boards in slanted stripes
  for (const y of [0.42, 0.74]) {
    s.box(0, y, 0, 1.96, 0.23, 0.04, paper, { glow: 0.05 });
    for (const z of [0.024, -0.024]) {
      for (let i = 0; i < 5; i++) {
        const x = -0.9 + i * 0.4;
        const a: P3 = [x, y + 0.005, z];
        const b: P3 = [x + 0.2, y + 0.005, z];
        const c: P3 = [x + 0.3, y + 0.225, z];
        const d: P3 = [x + 0.1, y + 0.225, z];
        if (z > 0) s.quad(a, b, c, d, tomato, { glow: 0.12 });
        else s.quad(b, a, d, c, tomato, { glow: 0.12 });
      }
    }
  }
  for (const x of [-0.8, 0.8]) s.ball(x, 1.09, 0, 0.1, 0.1, 0.07, "#ffae1a", { glow: BLINK }, 1);
};
const crate = (s: Shape) => {
  s.box(0, 0.04, 0, 0.82, 0.78, 0.82, WOOD, { tint: 1 });
  for (const a of [-0.41, 0.41]) {
    for (const b of [-0.41, 0.41]) s.box(a, 0, b, 0.1, 0.86, 0.1, WOOD_DARK);
    for (const y of [0, 0.76]) {
      s.box(a, y, 0, 0.1, 0.1, 0.8, WOOD_DARK);
      s.box(0, y, a, 0.8, 0.1, 0.1, WOOD_DARK);
    }
    s.box(0, 0.38, a, 0.06, 0.1, 0.06, WOOD_DARK);
  }
  for (const z of [-0.425, 0.425]) s.box(0, 0.38, z, 1.0, 0.09, 0.03, WOOD_DARK, { rz: 0.74 });
};
const barrel = (s: Shape) => {
  s.lathe(
    0,
    0,
    [
      [0, 0],
      [0.3, 0],
      [0.31, 0.08],
      [0.3, 0.3],
      [0.325, 0.32],
      [0.3, 0.34],
      [0.3, 0.58],
      [0.325, 0.6],
      [0.3, 0.62],
      [0.31, 0.86],
      [0.3, 0.92],
      [0.27, 0.9],
      [0, 0.89],
    ],
    "#ffffff",
    { tint: 1, seg: 12 },
  );
  s.ring(0, 0.46, 0, 0.3, 0.035, paper, { seg: 12 });
  s.drum(0.12, 0.89, 0.06, 0.045, 0.045, 0.04, IRON, { seg: 6 });
};
const sign = (s: Shape) => {
  s.drum(0, 0, 0, 0.1, 0.07, 0.14, IRON, { seg: 6 });
  s.bar([0, 0, 0], [0, 2.9, 0], 0.035, IRON, { seg: 6 });
  s.ball(0, 2.94, 0, 0.06, 0.06, 0.06, sun, {}, 0);
  const blade = (which: 1 | 2, y: number) => {
    const w = 1.5;
    const h = 0.3;
    for (const k of [1, -1]) {
      const d = 0.03 * k;
      const a = k > 0 ? 0.04 : 0.04 + w;
      const b = k > 0 ? 0.04 + w : 0.04;
      const p = (t: number, yy: number): P3 => (which === 1 ? [t, yy, d] : [d, yy, t]);
      // the second blade runs along Z, so its front is the other way about
      if (which === 1) s.sign(p(a, y), p(b, y), p(b, y + h), p(a, y + h), 1, 0.2);
      else s.sign(p(b, y), p(a, y), p(a, y + h), p(b, y + h), 2, 0.2);
    }
  };
  blade(1, 2.5);
  blade(2, 2.16);
};
const board = (s: Shape) => {
  for (const k of [1, -1]) {
    const foot = 0.26 * k;
    const head = 0.04 * k;
    const w = 0.32 * k;
    s.sign([-w, 0.06, foot], [w, 0.06, foot], [w, 0.84, head], [-w, 0.84, head], 1, 0.06);
  }
  s.box(0, 0.82, 0, 0.66, 0.05, 0.12, WOOD);
  for (const x of [-0.31, 0.31]) for (const k of [1, -1]) s.bar([x, 0, 0.27 * k], [x, 0.84, 0.05 * k], 0.022, WOOD, { seg: 4 });
};
const planter = (s: Shape) => {
  s.box(0, 0, 0, 1.25, 0.5, 0.52, "#ffffff", { tint: 1 });
  s.box(0, 0.5, 0, 1.33, 0.07, 0.6, "#ffffff", { tint: 1 });
  s.box(0, 0.55, 0, 1.18, 0.04, 0.44, "#4a3424");
  for (let i = 0; i < 4; i++) s.ball(-0.45 + i * 0.3, 0.68, (i % 2) * 0.1 - 0.05, 0.22, 0.2, 0.22, "#4fae62", { under: "#24603a", sway: 0.015, rough: 0.08 }, 1);
  for (let i = 0; i < 9; i++) s.ball(-0.5 + i * 0.125, 0.85 + (i % 3) * 0.03, ((i * 3) % 4) * 0.08 - 0.12, 0.07, 0.06, 0.07, [pink, sun, paper][i % 3], { sway: 0.02, glow: 0.05 }, 0);
};
const bollard = (s: Shape) => {
  s.drum(0, 0, 0, 0.1, 0.09, 0.8, IRON, { seg: 8 });
  s.drum(0, 0.62, 0, 0.1, 0.1, 0.09, WARM, { seg: 8, glow: 0.8 });
  s.ball(0, 0.8, 0, 0.095, 0.07, 0.095, IRON, {}, 1);
};
const table = (s: Shape) => {
  s.drum(0, 0, 0, 0.3, 0.26, 0.05, IRON, { seg: 10 });
  s.bar([0, 0, 0], [0, 2.3, 0], 0.03, paper, { seg: 6 });
  s.drum(0, 0.7, 0, 0.46, 0.46, 0.045, paper, { seg: 14 });
  shade(s, 2.0, 1.2, 0.42);
  chairs(s, 0, 0.82, Math.PI);
  chairs(s, 0, -0.82, 0);
  s.drum(0.2, 0.745, 0.14, 0.035, 0.045, 0.08, tomato, { seg: 6 });
  s.drum(-0.18, 0.745, -0.12, 0.035, 0.045, 0.08, cobalt, { seg: 6 });
  s.ball(0, 0.82, 0.02, 0.05, 0.06, 0.05, WARM, { glow: 1.1 }, 0);
};
const stall = (s: Shape) => {
  // a counter on trestles under a striped awning, with heaps of fruit
  for (const x of [-1.25, 1.25]) {
    s.bar([x, 0, -0.75], [x, 2.55, -0.75], 0.045, WOOD_DARK, { seg: 5 });
    s.bar([x, 0, 0.75], [x, 2.15, 0.75], 0.045, WOOD_DARK, { seg: 5 });
  }
  s.box(0, 0.1, 0.05, 2.5, 0.72, 0.9, WOOD);
  s.box(0, 0.16, 0.51, 2.5, 0.6, 0.02, "#ffffff", { tint: 1 });
  s.box(0, 0.82, 0.05, 2.7, 0.06, 1.1, WOOD_DARK);
  const fruit = [tomato, sun, "#7bd84a", "#ff8a1f", violet];
  for (let b = 0; b < 4; b++) {
    const x = -0.95 + b * 0.63;
    s.box(x, 0.88, 0.1, 0.56, 0.12, 0.82, WOOD);
    for (let i = 0; i < 8; i++) s.ball(x - 0.16 + (i % 3) * 0.16, 1.04 + (i > 5 ? 0.08 : 0), -0.14 + Math.floor((i % 6) / 3) * 0.24 + (i > 5 ? 0.12 : 0), 0.1, 0.1, 0.1, fruit[(b * 2) % 5], {}, 0);
  }
  for (let i = 0; i < 8; i++) {
    const x = -1.45 + i * 0.3625;
    const p = i % 2 ? { tint: 1 } : {};
    const c = i % 2 ? "#ffffff" : paper;
    s.quad([x, 2.1, 1.1], [x + 0.3625, 2.1, 1.1], [x + 0.3625, 2.75, 0], [x, 2.75, 0], c, p);
    s.quad([x, 2.75, 0], [x + 0.3625, 2.75, 0], [x + 0.3625, 2.2, -1], [x, 2.2, -1], c, p);
    s.quad([x, 1.88, 1.12], [x + 0.3625, 1.88, 1.12], [x + 0.3625, 2.1, 1.1], [x, 2.1, 1.1], c, p);
  }
  bulbs(
    s,
    [-1.1, -0.37, 0.37, 1.1].map((x): P3 => [x, 1.92, 0.7]),
    0.065,
    1.4,
  );
};
const parasol = (s: Shape) => {
  s.bar([0, 0, 0], [0.18, 2.35, 0], 0.03, paper, { seg: 6 });
  s.at(0.16, 0, 0);
  shade(s, 1.95, 1.35, 0.5);
  s.at();
};
const lounger = (s: Shape) => {
  for (const x of [-0.28, 0.28]) s.box(x, 0.24, 0, 0.05, 0.06, 1.3, WOOD);
  for (const z of [-0.5, 0.6]) for (const x of [-0.28, 0.28]) s.box(x, 0, z, 0.05, 0.26, 0.05, WOOD);
  s.box(0, 0.3, 0.25, 0.56, 0.06, 1.0, "#ffffff", { tint: 1 });
  s.box(0, 0.42, -0.52, 0.56, 0.06, 0.74, "#ffffff", { tint: 1, rx: 0.62 });
  s.box(0, 0.56, -0.66, 0.4, 0.08, 0.2, paper, { rx: 0.62 });
};
const tyres = (s: Shape) => {
  const c = ["#20232e", "#20232e", "#ffffff", "#20232e"];
  c.forEach((color, i) => s.ring((i % 2) * 0.03, 0.13 + i * 0.25, ((i + 1) % 2) * 0.03, 0.31, 0.135, color, { seg: 12, tint: color === "#ffffff" ? 1 : 0 }));
};

/* ------------------------------------------------------------------ the sheet */

const metal = "metal" as const;
const wood = "wood" as const;
const glass = "glass" as const;
const soft = "soft" as const;

export const KINDS = {
  mast: { build: mast, far: farMast, half: [0.3, 3.7, 1.5], reach: 0.72, cast: true, solid: { r: 0.18, top: 7 }, pool: { z: 1.9, r: 8.5, color: lamp, power: 0.62 } },
  signal: { build: signal, half: [1.5, 2.9, 0.3], reach: 0.55, cast: true, solid: { r: 0.17, top: 6 } },
  oak: { build: oak, far: farOak, half: [2, 2.7, 2], reach: 0.9, cast: true, solid: { r: 0.28, top: 3 } },
  poplar: { build: poplar, far: farPoplar, half: [1, 3.3, 1], reach: 0.9, cast: true, solid: { r: 0.3, top: 3 } },
  palm: { build: palm, far: farPalm, half: [2.5, 3, 2.5], reach: 0.9, cast: true, solid: { r: 0.26, top: 4 } },
  pine: { build: pine, far: farPine, half: [1.7, 3.3, 1.7], reach: 0.9, cast: true, solid: { r: 0.32, top: 4 } },
  bush: { build: bush, half: [0.8, 0.5, 0.7], reach: 0.42, cast: true, soft: true },
  flowers: { build: flowers, half: [1.3, 0.25, 0.65], reach: 0.25, soft: true },
  reeds: { build: reeds, half: [0.7, 0.8, 0.7], reach: 0.3, soft: true },
  shelter: { build: shelter, half: [2.3, 1.3, 0.6], reach: 0.5, cast: true, solidBox: { x: 2.1, z: 0.46, top: 2.6 }, pool: { z: 0.4, r: 4, color: paper, power: 0.3 } },
  kiosk: { build: kiosk, half: [1.4, 1.45, 1.1], reach: 0.5, cast: true, solidBox: { x: 1.32, z: 1.02, top: 2.4 }, pool: { z: 1.5, r: 4.2, color: lamp, power: 0.45 } },
  rail: { build: rail, far: farRail, half: [2, 0.55, 0.1], foot: 0.25, reach: 0.5, solidBox: { x: 2, z: 0.1, top: 1.1 } },
  fountain: { build: fountain, half: [4.1, 1.5, 4.1], reach: 0.6, cast: true, solid: { r: 4.05, top: 0.72 }, pool: { z: 0, r: 8, color: cyan, power: 0.3 } },

  lamp: { build: lantern, far: farLamp, half: [0.22, 2, 0.22], reach: 0.5, cast: true, drag: 1.9, weight: 2.2, stuff: glass, pool: { z: 0, r: 5.6, color: lamp, power: 0.58 } },
  bench: { build: bench, half: [0.95, 0.46, 0.3], reach: 0.32, cast: true, drag: 1.7, weight: 1.9, stuff: wood },
  bin: { build: bin, half: [0.32, 0.53, 0.32], reach: 0.27, cast: true, drag: 0.7, weight: 1, stuff: metal },
  hydrant: { build: hydrant, half: [0.25, 0.42, 0.25], reach: 0.25, cast: true, drag: 2.2, weight: 1.9, stuff: metal },
  postbox: { build: postbox, half: [0.34, 0.75, 0.34], reach: 0.3, cast: true, drag: 2, weight: 2.1, stuff: metal },
  newsbox: { build: newsbox, half: [0.3, 0.58, 0.25], reach: 0.26, drag: 0.8, weight: 1, stuff: metal },
  meter: { build: meter, half: [0.13, 0.74, 0.12], reach: 0.26, drag: 0.7, weight: 1, stuff: metal },
  cone: { build: cone, half: [0.23, 0.37, 0.23], reach: 0.3, cast: true, drag: 0.12, weight: 0.35, stuff: soft, kick: true },
  barrier: { build: barrier, half: [0.98, 0.58, 0.3], reach: 0.36, cast: true, drag: 0.7, weight: 0.9, stuff: wood },
  crate: { build: crate, half: [0.46, 0.43, 0.46], reach: 0.32, cast: true, drag: 0.7, weight: 0.9, stuff: wood },
  barrel: { build: barrel, half: [0.32, 0.46, 0.32], reach: 0.32, cast: true, drag: 0.9, weight: 1.1, stuff: metal },
  sign: { build: sign, half: [0.12, 1.48, 0.12], reach: 0.3, drag: 0.6, weight: 1, stuff: metal },
  board: { build: board, half: [0.34, 0.43, 0.27], reach: 0.24, drag: 0.2, weight: 0.45, stuff: wood, kick: true },
  planter: { build: planter, half: [0.66, 0.45, 0.3], reach: 0.3, cast: true, drag: 1.9, weight: 2, stuff: soft },
  bollard: { build: bollard, half: [0.11, 0.43, 0.11], reach: 0.27, drag: 0.4, weight: 0.8, stuff: metal },
  table: { build: table, half: [0.95, 1.15, 0.95], reach: 0.35, cast: true, drag: 0.6, weight: 0.9, stuff: wood },
  stall: { build: stall, half: [1.4, 1.3, 1], reach: 0.5, cast: true, drag: 2.6, weight: 1.9, stuff: wood, pool: { z: 0.9, r: 3.6, color: lamp, power: 0.45 } },
  umbrella: { build: parasol, half: [1.2, 1.2, 1.2], foot: 0.7, reach: 0.5, cast: true, drag: 0.25, weight: 0.5, stuff: soft },
  lounger: { build: lounger, half: [0.32, 0.35, 0.8], reach: 0.28, cast: true, drag: 0.4, weight: 0.7, stuff: wood },
  tyres: { build: tyres, half: [0.43, 0.5, 0.43], reach: 0.35, cast: true, drag: 1, weight: 1.1, stuff: soft },
} satisfies Record<string, KindSpec>;
export type KindName = keyof typeof KINDS;
export const isKind = (name: string): name is KindName => Object.hasOwn(KINDS, name);

/* ------------------------------------------------- one-off pieces, each standing in its own frame */

/** A raised chair for the lifeguard, with a hut's roof and a ladder up the front. */
export const tower = (s: Shape) => {
  for (const x of [-1, 1]) for (const z of [-0.9, 0.9]) s.bar([x * 1.15, 0, z * 1.15], [x * 0.85, 2.3, z * 0.85], 0.09, paper, { seg: 6 });
  s.box(0, 2.3, 0, 2.5, 0.14, 2.3, WOOD);
  s.box(0, 2.44, -0.95, 2.3, 1.7, 0.1, paper);
  for (const x of [-1.1, 1.1]) s.box(x, 2.44, -0.3, 0.1, 1.7, 1.3, tomato);
  s.box(0, 3.3, 1.02, 2.3, 0.07, 0.07, paper);
  for (const x of [-1.1, 1.1]) s.box(x, 2.44, 1.02, 0.07, 0.9, 0.07, paper);
  s.box(0, 4.1, 0.1, 3.0, 0.14, 2.9, tomato, { rx: 0.1 });
  s.box(0, 4.24, 0.1, 2.2, 0.06, 2.2, paper, { rx: 0.1 });
  for (let i = 0; i < 7; i++) s.box(0.5, 0.2 + i * 0.33, 1.72 - i * 0.11, 0.8, 0.06, 0.12, WOOD_DARK);
  s.bar([-1.2, 4.2, -1], [-1.2, 6.3, -1], 0.035, STEEL, { seg: 5 });
  s.quad([-1.2, 5.5, -1], [-0.1, 5.65, -1], [-0.1, 6.2, -1], [-1.2, 6.25, -1], sun, { sway: 0.06 });
  s.ring(0, 2.9, 1.1, 0.32, 0.09, tomato, { rx: Math.PI / 2, seg: 14 });
  s.ball(0, 4.55, 0.1, 0.14, 0.14, 0.14, "#ffae1a", { glow: BLINK }, 1);
};
/** A net between two posts on a court marked out with tape: 16 by 8 metres, the net across the middle. */
export const volley = (s: Shape) => {
  for (const z of [-4.6, 4.6]) {
    s.bar([0, 0, z], [0, 2.7, z], 0.07, sun, { seg: 7 });
    s.ball(0, 2.74, z, 0.09, 0.09, 0.09, tomato, {}, 0);
  }
  for (let i = 0; i <= 18; i++) s.box(0, 1.55, -4.5 + i * 0.5, 0.02, 0.95, 0.025, paper);
  for (let i = 0; i <= 5; i++) s.box(0, 1.52 + i * 0.19, 0, i === 5 || i === 0 ? 0.05 : 0.02, i === 5 ? 0.08 : 0.025, 9.1, i === 5 ? pink : paper);
  for (const z of [-4, 4]) s.box(0, 0.01, z, 16, 0.02, 0.09, cobalt);
  for (const x of [-8, 8]) s.box(x, 0.01, 0, 0.09, 0.02, 8, cobalt);
  s.ball(3.4, 0.17, 1.6, 0.17, 0.17, 0.17, sun, {}, 1);
};
/** A bar on the sand: a round counter under a roof of straw, with stools and a string of lights. */
export const bar = (s: Shape) => {
  s.drum(0, 0, 0, 2.5, 2.5, 1.02, "#ffffff", { seg: 16, cap: false, under: "#c9b48c" });
  s.drum(0, 0.3, 0, 2.53, 2.53, 0.34, pink, { seg: 16, cap: false });
  s.drum(0, 1.02, 0, 2.75, 2.75, 0.1, WOOD, { seg: 16 });
  s.drum(0, 0, 0, 0.85, 0.85, 2.0, WOOD_DARK, { seg: 10 });
  for (let i = 0; i < 14; i++) s.drum(Math.sin(i * 0.449) * 0.95, 1.3 + (i % 2) * 0.35, Math.cos(i * 0.449) * 0.95, 0.06, 0.03, 0.28, [cyan, pink, sun, green, violet][i % 5], { seg: 5, glow: 0.45 });
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    s.bar([Math.sin(a) * 2.45, 1, Math.cos(a) * 2.45], [Math.sin(a) * 2.35, 2.9, Math.cos(a) * 2.35], 0.07, WOOD_DARK, { seg: 5 });
  }
  s.drum(0, 2.65, 0, 4.1, 2.2, 1.0, "#d9b061", { seg: 16, cap: false, under: "#9c7434", sway: 0.015 });
  s.drum(0, 3.5, 0, 2.6, 0.12, 1.5, "#e8c478", { seg: 16, cap: false, under: "#a67c3a", sway: 0.015 });
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.25) / 9) * Math.PI * 2;
    s.drum(Math.sin(a) * 3.3, 0, Math.cos(a) * 3.3, 0.16, 0.05, 0.1, IRON, { seg: 7 });
    s.bar([Math.sin(a) * 3.3, 0, Math.cos(a) * 3.3], [Math.sin(a) * 3.3, 0.7, Math.cos(a) * 3.3], 0.035, STEEL, { seg: 5 });
    s.drum(Math.sin(a) * 3.3, 0.7, Math.cos(a) * 3.3, 0.22, 0.22, 0.08, [tomato, sun, cyan][i % 3], { seg: 10 });
  }
  const dots: P3[] = [];
  for (let i = 0; i < 24; i++) dots.push([Math.sin((i / 24) * Math.PI * 2) * 4.0, 2.58 - (i % 2) * 0.08, Math.cos((i / 24) * Math.PI * 2) * 4.0]);
  bulbs(s, dots, 0.085, 1.7);
};
/** A string of coloured lights that hangs between two points; its wire is a thin bar. */
export const festoon = (s: Shape, a: P3, b: P3, sag: number, count: number) => {
  const at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  const colors = [WARM, pink, WARM, cyan, WARM, sun];
  for (let i = 0; i < count; i++) {
    if (i % 2 === 0) s.bar(at(i / count), at(Math.min(1, (i + 2) / count)), 0.012, ink, { seg: 3 });
    const p = at((i + 0.5) / count);
    s.ball(p[0], p[1] - 0.09, p[2], 0.085, 0.11, 0.085, colors[i % 6], { glow: 1.7 }, 0);
  }
};
/** The winners' steps in the paddock, under an arch. */
export const podium = (s: Shape) => {
  const steps: [number, number, string][] = [
    [-1.7, 0.6, STEEL],
    [0, 0.95, sun],
    [1.7, 0.4, "#c9773a"],
  ];
  for (const [x, h, color] of steps) {
    s.box(x, 0, 0, 1.65, h, 1.6, paper);
    s.box(x, h, 0, 1.7, 0.06, 1.66, color, { glow: 0.12 });
  }
  for (const x of [-3.2, 3.2]) s.bar([x, 0, -1.1], [x, 4, -1.1], 0.1, IRON, { seg: 6 });
  s.box(0, 1.5, -1.1, 6.3, 2.5, 0.08, cobalt);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) s.box(-3 + i * 0.4, 3.6 + j * 0.2, -1.05, 0.4, 0.2, 0.03, paper, { glow: 0.2 });
  const dots: P3[] = [];
  for (let i = 0; i <= 14; i++) dots.push([-3.1 + i * 0.443, 4.1, -1.05]);
  bulbs(s, dots, 0.07, 1.6);
};
