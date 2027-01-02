/**
 * The twelve vehicles as shapes: a side profile for each body, then the parts that make it that kind and no other
 * (bumpers, lamps, wings, stripes, a light bar, a cargo box, a roll cage). All original shapes.
 */
import type { VehicleKind } from "../types";
import { clamp01 } from "../util";
import { BLACK, CHROME, dim, GLASS, Lamps, loft, mat, Mesher, PAINT, profileAt, S_GLOSS, S_RUBBER, SEAT, SECOND, STEEL, TRIM } from "./build";
import type { LampTemplate, Mat, P, Shape, Template } from "./build";

export interface WheelSpot {
  /** the middle of the wheel in the vehicle's own space: x is to the left */
  x: number;
  z: number;
  r: number;
  w: number;
  front: boolean;
}
export interface Design {
  body: Template;
  lamps: LampTemplate;
  wheels: WheelSpot[];
  /** where the two axles are along the length, for the ground under them */
  frontZ: number;
  rearZ: number;
  /** circles along the body that are tested against walls and other vehicles */
  circles: { z: number; r: number }[];
  length: number;
  width: number;
  height: number;
  /** where boost flames leave, and where smoke rises from when it is hurt */
  exhausts: P[];
  bonnet: P;
  /** how far the body leans and nods, in radians for each m/s² */
  rollGain: number;
  pitchGain: number;
  /** how quickly the turning follows the wheel, 1/s: heavy things answer late */
  yawResp: number;
  gears: number;
  /** how far past the grip of the tyres full lock may ask: 1.06 is tidy, more lets the tail step out under power */
  tail: number;
  /** paints to pick from when none is asked for, and the second colour of this kind */
  colors: string[];
  second: string;
  /** width of the pool of light on the road (0: none) */
  beam: number;
}

const LINE = mat("#07080c", S_RUBBER);
const PLATE = mat("#e9e9f0", S_GLOSS);
const AMBER = mat("#ff9d1c", S_GLOSS);

/** Where the flank is at height y, a hair outside it. */
function flankX(shape: Shape, z: number, y: number) {
  const p = profileAt(shape, z);
  const shoulder = p.belt - (shape.cham ?? 0.065);
  const low = p.low + 0.09;
  return p.w - 0.03 * clamp01((shoulder - y) / Math.max(0.01, shoulder - low)) + 0.004;
}

/** A flat patch of colour on both flanks, between two heights: stripes, checks, liveries. */
function panel(m: Mesher, shape: Shape, z0: number, z1: number, y0: number, y1: number, colour: Mat) {
  const cuts = [z0, ...shape.keys.map((k) => k.z).filter((z) => z > z0 + 0.01 && z < z1 - 0.01), z1];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    for (const side of [1, -1]) {
      m.quad([side * flankX(shape, a, y0), y0, a], [side * flankX(shape, a, y1), y1, a], [side * flankX(shape, b, y1), y1, b], [side * flankX(shape, b, y0), y0, b], colour, side, 0, 0);
    }
  }
}

/** The thin dark gaps where doors shut, with a handle behind each. */
function doors(m: Mesher, shape: Shape, lines: number[], handles = true) {
  for (const z of lines) {
    const p = profileAt(shape, z);
    const top = p.belt - (shape.cham ?? 0.065) - 0.01;
    const bottom = p.low + 0.11;
    for (const side of [1, -1]) {
      m.bar([side * flankX(shape, z, top), top, z], [side * flankX(shape, z, bottom), bottom, z], 0.012, 0.018, LINE);
      if (handles) m.box(side * (flankX(shape, z - 0.2, top - 0.09) + 0.006), top - 0.09, z - 0.2, 0.02, 0.032, 0.15, CHROME);
    }
  }
}

function mirrors(m: Mesher, shape: Shape, z: number, colour: Mat = PAINT) {
  const p = profileAt(shape, z);
  m.pair(p.w + 0.1, p.belt + 0.07, z, 0.17, 0.1, 0.09, colour, { topX: 0.8 });
  m.pair(p.w + 0.02, p.belt + 0.04, z, 0.08, 0.04, 0.05, TRIM);
}

interface Ends {
  /** lamps: a pair of blocks, slim blades, or one bar across the tail */
  head?: "block" | "slim";
  tail?: "block" | "bar" | "tall";
  /** share of the nose that the grille takes (0: none) */
  grille?: number;
  /** where the exhaust pipes leave, across the tail */
  pipes?: number[];
  bumper?: Mat;
}

/** Both ends of a car: bumpers, grille, lamps, plates, pipes. Returns where the pipes end. */
function ends(m: Mesher, l: Lamps, shape: Shape, o: Ends = {}): P[] {
  const keys = shape.keys;
  const rear = keys[0];
  const front = keys[keys.length - 1];
  const bumper = o.bumper ?? TRIM;
  const lowF = front.low ?? shape.sill;
  const lowR = rear.low ?? shape.sill;
  const faceF = front.top - lowF;
  const faceR = rear.top - lowR;
  const bF = Math.min(0.2, faceF * 0.42);
  const bR = Math.min(0.2, faceR * 0.36);

  // the nose: a bumper with a lip under it, a grille, lamps in the corners
  m.box(0, lowF + bF / 2, front.z - 0.03, front.w * 2 + 0.06, bF, 0.22, bumper);
  m.box(0, lowF - 0.005, front.z - 0.04, front.w * 2 - 0.12, 0.04, 0.26, BLACK);
  const grille = o.grille ?? 0.5;
  if (grille > 0) m.box(0, lowF + bF + (faceF - bF) * 0.42, front.z + 0.012, front.w * 2 * grille, (faceF - bF) * 0.62, 0.03, BLACK);
  m.box(0, lowF + bF * 0.5, front.z + 0.085, 0.4, 0.1, 0.012, PLATE);
  if (o.head === "slim") {
    l.pair("head", front.w * 0.66, front.top - 0.065, front.z - 0.005, front.w * 0.5, 0.055, 0.08, 1);
  } else {
    const h = Math.min(0.12, (faceF - bF) * 0.6);
    l.pair("head", front.w * 0.72, front.top - 0.04 - h / 2, front.z - 0.005, front.w * 0.42, h, 0.08, 1);
  }
  m.pair(front.w * 0.74, lowF + bF * 0.55, front.z + 0.082, 0.16, 0.04, 0.012, AMBER);

  // the tail
  m.box(0, lowR + bR / 2, rear.z + 0.03, rear.w * 2 + 0.06, bR, 0.22, bumper);
  m.box(0, lowR + bR + 0.1, rear.z - 0.012, 0.44, 0.12, 0.014, PLATE);
  if (o.tail === "bar") {
    l.add("tail", 0, rear.top - 0.08, rear.z - 0.002, rear.w * 1.86, 0.05, 0.07);
    l.flares.push({ role: "tail", x: rear.w * 0.7, y: rear.top - 0.08, z: rear.z, face: -1, size: 0.6 }, { role: "tail", x: -rear.w * 0.7, y: rear.top - 0.08, z: rear.z, face: -1, size: 0.6 });
    l.pair("reverse", rear.w * 0.3, lowR + bR * 0.7, rear.z - 0.085, 0.12, 0.04, 0.02);
  } else if (o.tail === "tall") {
    l.pair("tail", rear.w * 0.9, rear.top - 0.3, rear.z - 0.005, 0.12, 0.42, 0.08, 0.6);
    l.pair("reverse", rear.w * 0.9, rear.top - 0.58, rear.z - 0.005, 0.12, 0.1, 0.08);
  } else {
    const h = Math.min(0.13, (faceR - bR) * 0.5);
    l.pair("tail", rear.w * 0.7, rear.top - 0.05 - h / 2, rear.z + 0.002, rear.w * 0.44, h, 0.08, 0.6);
    l.pair("reverse", rear.w * 0.36, rear.top - 0.05 - h / 2, rear.z + 0.002, rear.w * 0.2, h * 0.7, 0.07);
  }
  const out: P[] = [];
  for (const x of o.pipes ?? []) {
    m.box(x, lowR + 0.02, rear.z - 0.02, 0.11, 0.08, 0.16, CHROME);
    m.box(x, lowR + 0.02, rear.z - 0.102, 0.07, 0.045, 0.01, BLACK);
    out.push([x, lowR + 0.02, rear.z - 0.16]);
  }
  return out;
}

function wheelsFor(shape: Shape, axles: { z: number; r: number; w: number }[], tuck = 0.02): WheelSpot[] {
  const out: WheelSpot[] = [];
  const foremost = Math.max(...axles.map((a) => a.z));
  for (const a of axles) {
    const x = profileAt(shape, a.z).w - tuck - a.w / 2;
    out.push({ x, z: a.z, r: a.r, w: a.w, front: a.z === foremost }, { x: -x, z: a.z, r: a.r, w: a.w, front: a.z === foremost });
  }
  return out;
}

function circlesFor(length: number, width: number) {
  const r = Math.max(0.42, width / 2);
  const reach = Math.max(0, length / 2 - r);
  const n = Math.max(2, Math.ceil((reach * 2) / (r * 1.5)) + 1);
  const out: { z: number; r: number }[] = [];
  for (let i = 0; i < n; i++) out.push({ z: -reach + (reach * 2 * i) / (n - 1), r });
  return out;
}

type Extra = Pick<Design, "rollGain" | "pitchGain" | "yawResp" | "gears" | "colors" | "second"> & Partial<Pick<Design, "beam" | "bonnet" | "tail">>;

function finish(m: Mesher, l: Lamps, shape: Shape | null, wheels: WheelSpot[], exhausts: P[], size: [number, number, number], extra: Extra): Design {
  const zs = wheels.map((w) => w.z);
  const frontZ = Math.max(...zs);
  const rearZ = Math.min(...zs);
  const [length, width, height] = size;
  const nose = shape ? profileAt(shape, frontZ + 0.1) : null;
  return {
    body: m.finish(),
    lamps: l.finish(),
    wheels,
    frontZ,
    rearZ,
    circles: circlesFor(length, width),
    length,
    width,
    height,
    exhausts,
    bonnet: extra.bonnet ?? [0, (nose?.top ?? 0.8) + 0.05, frontZ + 0.15],
    beam: extra.beam ?? 6.5,
    rollGain: extra.rollGain,
    pitchGain: extra.pitchGain,
    yawResp: extra.yawResp,
    gears: extra.gears,
    tail: extra.tail ?? 1.06,
    colors: extra.colors,
    second: extra.second,
  };
}

const BRIGHT = ["#ff4a2e", "#20e3ff", "#ffb800", "#00b67a", "#ff2d95", "#f7f5ff"];

/* ------------------------------------------------------------------ the cars */

/** Hotfix: a tall little hatchback. */
function compact(): Design {
  const shape: Shape = {
    keys: [
      { z: -1.85, top: 0.92, w: 0.76, low: 0.3 },
      { z: -1.74, top: 1.04, w: 0.83 },
      { z: -1.48, top: 1.48, belt: 0.99, w: 0.84, wTop: 0.6 },
      { z: 0.1, top: 1.5, belt: 0.95, w: 0.84, wTop: 0.62 },
      { z: 0.82, top: 0.97, w: 0.84 },
      { z: 1.58, top: 0.86, w: 0.82 },
      { z: 1.85, top: 0.74, w: 0.72, low: 0.28 },
    ],
    sill: 0.2,
    arches: [
      { z: -1.18, r: 0.3 },
      { z: 1.18, r: 0.3 },
    ],
    well: 0.28,
    pillars: [-0.58],
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.42, pipes: [-0.42] });
  doors(m, shape, [-0.58, 0.62]);
  mirrors(m, shape, 0.66);
  // a roof spoiler over the hatch, and rails
  m.box(0, 1.5, -1.5, 1.06, 0.04, 0.24, PAINT, { pitch: -0.12 });
  m.pair(0.5, 1.535, -0.7, 0.03, 0.03, 1.3, TRIM);
  const wheels = wheelsFor(shape, [
    { z: -1.18, r: 0.3, w: 0.21 },
    { z: 1.18, r: 0.3, w: 0.21 },
  ]);
  return finish(m, l, shape, wheels, pipes, [3.7, 1.68, 1.5], { rollGain: 0.0075, pitchGain: 0.0055, yawResp: 11, gears: 5, colors: BRIGHT, second: "#f7f5ff" });
}

/** Baseline: the plain four-door. */
function sedan(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.25, top: 0.86, w: 0.8, low: 0.3 },
      { z: -2.12, top: 0.97, w: 0.89 },
      { z: -1.5, top: 1.0, w: 0.91 },
      { z: -0.78, top: 1.4, belt: 0.93, w: 0.91, wTop: 0.62 },
      { z: 0.3, top: 1.42, belt: 0.91, w: 0.91, wTop: 0.64 },
      { z: 1.02, top: 0.93, w: 0.91 },
      { z: 2.02, top: 0.8, w: 0.89 },
      { z: 2.25, top: 0.7, w: 0.79, low: 0.27 },
    ],
    sill: 0.21,
    arches: [
      { z: -1.32, r: 0.33 },
      { z: 1.38, r: 0.33 },
    ],
    well: 0.3,
    pillars: [-0.2],
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.5, pipes: [-0.5, 0.5] });
  doors(m, shape, [-0.88, -0.2, 0.86]);
  mirrors(m, shape, 0.9);
  // a bright strip along the sills and the bottom of the windows
  panel(m, shape, -1.0, 1.0, 0.31, 0.35, CHROME);
  const wheels = wheelsFor(shape, [
    { z: -1.32, r: 0.33, w: 0.23 },
    { z: 1.38, r: 0.33, w: 0.23 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.5, 1.82, 1.42], { rollGain: 0.0075, pitchGain: 0.0055, yawResp: 9.5, gears: 5, colors: ["#2b3bff", "#8a5bff", "#c9ccd6", "#1b2138", "#00b67a", "#b3122a", "#20e3ff"], second: "#f7f5ff" });
}

/** Release: a low coupe with a wing. */
function sports(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.175, top: 0.84, w: 0.84, low: 0.32 },
      { z: -2.02, top: 0.95, w: 0.93 },
      { z: -1.5, top: 0.97, w: 0.95 },
      { z: -0.5, top: 1.2, belt: 0.9, w: 0.95, wTop: 0.57 },
      { z: 0.1, top: 1.22, belt: 0.87, w: 0.95, wTop: 0.59 },
      { z: 0.88, top: 0.85, w: 0.95 },
      { z: 1.82, top: 0.75, w: 0.93 },
      { z: 2.175, top: 0.56, w: 0.8, low: 0.24 },
    ],
    sill: 0.17,
    arches: [
      { z: -1.3, r: 0.34 },
      { z: 1.32, r: 0.32 },
    ],
    well: 0.33,
    cham: 0.045,
    crown: 0.025,
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { head: "slim", tail: "bar", grille: 0.62, pipes: [-0.32, 0.32] });
  doors(m, shape, [-0.42, 0.78]);
  mirrors(m, shape, 0.72);
  // side skirts, a splitter, intakes ahead of the back wheels, and the wing
  panel(m, shape, -0.9, 0.9, 0.26, 0.31, BLACK);
  m.box(0, 0.25, 2.12, 1.5, 0.03, 0.3, BLACK);
  m.pair(0.952, 0.55, -0.72, 0.02, 0.2, 0.3, BLACK, { topZ: 0.5, shift: -0.06 });
  m.box(0, 1.12, -2.02, 1.6, 0.035, 0.3, PAINT, { pitch: -0.1 });
  m.pair(0.78, 1.12, -2.02, 0.03, 0.14, 0.34, TRIM);
  m.pair(0.55, 1.03, -1.96, 0.04, 0.16, 0.12, TRIM);
  m.pair(0.3, 0.86, 1.25, 0.18, 0.02, 0.4, BLACK);
  const wheels = wheelsFor(shape, [
    { z: -1.3, r: 0.34, w: 0.27 },
    { z: 1.32, r: 0.32, w: 0.24 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.35, 1.9, 1.22], { rollGain: 0.0042, pitchGain: 0.0042, yawResp: 12, gears: 6, colors: ["#ff4a2e", "#ffb800", "#20e3ff", "#ff2d95", "#f7f5ff", "#00b67a"], second: "#0a0d1c" });
}

/** Legacy V8: long bonnet, short deck, a stripe and a scoop. */
function muscle(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.4, top: 0.9, w: 0.88, low: 0.34 },
      { z: -2.28, top: 1.0, w: 0.95 },
      { z: -1.7, top: 1.01, w: 0.97 },
      { z: -1.0, top: 1.3, belt: 0.96, w: 0.97, wTop: 0.62 },
      { z: -0.1, top: 1.32, belt: 0.94, w: 0.97, wTop: 0.64 },
      { z: 0.55, top: 0.96, w: 0.97 },
      { z: 2.15, top: 0.9, w: 0.95 },
      { z: 2.4, top: 0.82, w: 0.9, low: 0.32 },
    ],
    sill: 0.22,
    arches: [
      { z: -1.45, r: 0.37 },
      { z: 1.5, r: 0.34 },
    ],
    well: 0.36,
    stripe: 0.24,
    cham: 0.06,
    paint: (band, _z, seg) => (band === 0 && seg !== "screen" ? SECOND : undefined),
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.86, pipes: [-0.55, 0.55], bumper: CHROME });
  doors(m, shape, [-0.92, 0.5]);
  mirrors(m, shape, 0.4, CHROME);
  // the scoop, a lip on the boot, a chin, and pipes along the sills
  m.box(0, 0.99, 1.2, 0.5, 0.1, 0.9, SECOND, { topX: 0.8, topZ: 0.86, shift: -0.05 });
  m.box(0, 0.99, 1.655, 0.36, 0.06, 0.012, BLACK);
  m.box(0, 1.05, -2.3, 1.78, 0.035, 0.2, PAINT, { pitch: -0.22 });
  m.box(0, 0.3, 2.42, 1.7, 0.04, 0.2, BLACK);
  m.pair(0.94, 0.25, 0, 0.09, 0.09, 1.7, CHROME);
  panel(m, shape, -2.2, 2.2, 0.48, 0.54, SECOND);
  const wheels = wheelsFor(shape, [
    { z: -1.45, r: 0.37, w: 0.3 },
    { z: 1.5, r: 0.34, w: 0.25 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.8, 1.94, 1.32], { rollGain: 0.0085, pitchGain: 0.0075, yawResp: 8.5, gears: 4, tail: 1.2, colors: ["#ff7a00", "#1b2138", "#b3122a", "#2b3bff", "#00b67a", "#ffb800"], second: "#f7f5ff" });
}

/** Mainline GT: a wedge with the engine behind the seats. */
function supercar(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.25, top: 0.86, w: 0.9, low: 0.34 },
      { z: -2.08, top: 0.94, w: 0.98 },
      { z: -1.25, top: 0.98, w: 1.0 },
      { z: -0.3, top: 1.1, belt: 0.9, w: 1.0, wTop: 0.55 },
      { z: 0.3, top: 1.09, belt: 0.85, w: 1.0, wTop: 0.56 },
      { z: 1.2, top: 0.76, w: 0.98 },
      { z: 1.9, top: 0.7, w: 0.95 },
      { z: 2.25, top: 0.48, w: 0.82, low: 0.22 },
    ],
    sill: 0.15,
    arches: [
      { z: -1.35, r: 0.35 },
      { z: 1.4, r: 0.31 },
    ],
    well: 0.36,
    cham: 0.04,
    crown: 0.02,
    // a dark roof, so that the paint reads as two sweeps either side of the glass
    paint: (band, _z, seg) => (band <= 1 && seg === "cabin" ? GLASS : undefined),
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { head: "slim", tail: "bar", grille: 0.7, pipes: [-0.12, 0.12] });
  doors(m, shape, [-0.28, 0.95], false);
  mirrors(m, shape, 0.85);
  // big intakes in the flanks, a splitter, a diffuser, slats over the engine and a tall wing
  m.pair(1.0, 0.56, -0.62, 0.03, 0.3, 0.5, BLACK, { topZ: 0.4, shift: -0.12 });
  panel(m, shape, -0.95, 1.0, 0.22, 0.29, BLACK);
  m.box(0, 0.23, 2.2, 1.66, 0.03, 0.34, BLACK);
  m.pair(0.55, 0.3, 2.28, 0.03, 0.12, 0.1, BLACK);
  m.box(0, 0.42, -2.26, 1.5, 0.16, 0.1, BLACK);
  for (let k = 0; k < 3; k++) m.box(0, 1.045 - k * 0.028, -0.75 - k * 0.2, 0.72, 0.02, 0.09, BLACK);
  m.box(0, 1.24, -2.1, 1.84, 0.035, 0.34, PAINT, { pitch: -0.12 });
  m.pair(0.93, 1.25, -2.1, 0.03, 0.2, 0.42, SECOND);
  m.pair(0.5, 1.09, -2.02, 0.045, 0.28, 0.1, TRIM, { shift: -0.06 });
  const wheels = wheelsFor(shape, [
    { z: -1.35, r: 0.35, w: 0.31 },
    { z: 1.4, r: 0.31, w: 0.25 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.5, 2.0, 1.12], { rollGain: 0.003, pitchGain: 0.0034, yawResp: 13, gears: 6, colors: ["#8a5bff", "#ff2d95", "#20e3ff", "#ffb800", "#f7f5ff", "#ff4a2e"], second: "#0a0d1c" });
}

/** Payload: one box on wheels, with a stripe. */
function van(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.5, top: 2.06, belt: 1.15, w: 0.98, wTop: 0.9, low: 0.34 },
      { z: 0.55, top: 2.15, belt: 1.15, w: 1.0, wTop: 0.9 },
      { z: 1.45, top: 2.1, belt: 1.15, w: 1.0, wTop: 0.88 },
      { z: 2.05, top: 1.14, w: 0.98 },
      { z: 2.42, top: 0.98, w: 0.95 },
      { z: 2.5, top: 0.88, w: 0.9, low: 0.3 },
    ],
    sill: 0.26,
    arches: [
      { z: -1.55, r: 0.35 },
      { z: 1.62, r: 0.35 },
    ],
    well: 0.32,
    crown: 0.04,
    // no windows behind the seats
    paint: (band, z, seg) => (band === 3 && seg === "cabin" && z < 0.55 ? PAINT : undefined),
  };
  const m = new Mesher();
  m.shadeTo = 1.3;
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.6, tail: "tall", pipes: [0.6] });
  doors(m, shape, [-1.0, 0.55, 1.5]);
  mirrors(m, shape, 1.55, TRIM);
  // the second colour runs along the flank and kicks up at the back; doors at the back; a rack on the roof
  panel(m, shape, -2.45, 1.4, 0.72, 0.98, SECOND);
  for (const side of [1, -1]) {
    m.quad([side * 1.0, 1.16, -2.45], [side * 0.955, 1.7, -2.45], [side * 0.955, 1.7, -1.75], [side * 1.0, 1.16, -1.1], SECOND, side, 0, 0);
    m.bar([side * 0.94, 2.2, -2.2], [side * 0.94, 2.2, 0.9], 0.04, 0.04, TRIM);
  }
  for (const z of [-2.0, -1.0, 0, 0.8]) m.bar([-0.94, 2.2, z], [0.94, 2.2, z], 0.04, 0.03, TRIM);
  m.box(0, 1.25, -2.508, 0.014, 1.5, 0.012, LINE);
  m.box(0, 1.55, -2.51, 1.5, 0.5, 0.012, GLASS);
  m.pair(0.12, 1.0, -2.515, 0.08, 0.03, 0.02, CHROME);
  const wheels = wheelsFor(shape, [
    { z: -1.55, r: 0.35, w: 0.25 },
    { z: 1.62, r: 0.35, w: 0.25 },
  ]);
  return finish(m, l, shape, wheels, pipes, [5.0, 2.0, 2.2], { rollGain: 0.011, pitchGain: 0.007, yawResp: 7, gears: 5, colors: ["#f7f5ff", "#20e3ff", "#ffb800", "#00b67a", "#8a5bff"], second: "#ff4a2e" });
}

/** Bulk Import: a cab over the engine and a tall box behind it. */
function truck(): Design {
  const shape: Shape = {
    keys: [
      { z: 1.7, top: 2.72, belt: 1.55, w: 1.15, wTop: 1.08, low: 0.55 },
      { z: 3.0, top: 2.72, belt: 1.5, w: 1.15, wTop: 1.06 },
      { z: 3.48, top: 1.48, w: 1.15 },
      { z: 3.6, top: 1.32, w: 1.12, low: 0.5 },
    ],
    sill: 0.55,
    arches: [{ z: 2.45, r: 0.48 }],
    well: 0.42,
    crown: 0.04,
    paint: (band, z, seg) => (band === 3 && seg === "cabin" && z < 2.25 ? PAINT : undefined),
  };
  const m = new Mesher();
  m.shadeTo = 1.6;
  const l = new Lamps();
  loft(m, shape);
  // chassis, tanks, the box with its ribs and a bold band of the cab's colour
  m.box(0, 0.78, -0.95, 1.0, 0.24, 5.3, TRIM);
  m.pair(0.93, 0.66, 0.55, 0.42, 0.42, 1.0, STEEL);
  const box = dim(SECOND, 1);
  m.box(0, 2.08, -1.0, 2.4, 2.06, 5.0, box);
  for (const z of [-3.1, -2.05, -1.0, 0.05, 1.1]) m.pair(1.21, 2.08, z, 0.03, 2.0, 0.09, dim(SECOND, 0.8));
  for (const side of [1, -1]) {
    m.quad([side * 1.204, 1.2, -3.3], [side * 1.204, 1.2, -1.9], [side * 1.204, 2.95, -0.4], [side * 1.204, 2.95, -1.8], PAINT, side, 0, 0);
    m.quad([side * 1.204, 1.2, -1.6], [side * 1.204, 1.2, -1.2], [side * 1.204, 2.95, 0.3], [side * 1.204, 2.95, -0.1], PAINT, side, 0, 0);
  }
  m.box(0, 2.08, -3.505, 0.016, 1.96, 0.012, LINE);
  m.pair(0.1, 1.7, -3.51, 0.05, 0.5, 0.02, CHROME);
  m.box(0, 0.78, -3.56, 2.3, 0.14, 0.1, TRIM);
  m.pair(1.02, 0.62, -3.3, 0.04, 0.5, 0.5, BLACK);
  l.pair("tail", 0.98, 0.78, -3.62, 0.26, 0.12, 0.06, 0.6);
  l.pair("reverse", 0.68, 0.78, -3.62, 0.14, 0.1, 0.06);
  // the cab: a big bumper with the lamps in it, a grille, a visor, a wind deflector, mirrors on arms and a stack
  m.box(0, 0.66, 3.6, 2.4, 0.36, 0.2, TRIM);
  m.box(0, 1.06, 3.61, 1.6, 0.42, 0.04, BLACK);
  for (let k = 0; k < 3; k++) m.box(0, 0.93 + k * 0.13, 3.635, 1.5, 0.03, 0.012, CHROME);
  l.pair("head", 0.9, 0.68, 3.7, 0.34, 0.14, 0.04, 1.1);
  m.pair(0.55, 0.68, 3.705, 0.18, 0.08, 0.012, AMBER);
  m.box(0, 2.64, 3.1, 2.1, 0.05, 0.3, TRIM, { pitch: 0.5 });
  m.box(0, 2.98, 2.25, 2.1, 0.5, 1.0, PAINT, { topX: 0.88, topZ: 0.3, shift: -0.32 });
  for (const side of [1, -1]) {
    m.bar([side * 1.15, 2.0, 3.1], [side * 1.38, 2.0, 3.2], 0.04, 0.04, TRIM);
    m.box(side * 1.4, 1.95, 3.2, 0.08, 0.46, 0.16, TRIM);
  }
  m.bar([1.02, 1.0, 1.58], [1.02, 3.05, 1.58], 0.11, 0.11, CHROME);
  doors(m, shape, [2.1, 3.0]);
  m.pair(1.16, 0.75, 2.55, 0.04, 0.05, 0.3, STEEL);
  const wheels: WheelSpot[] = [];
  for (const z of [-2.65, -1.5, 2.45]) {
    for (const side of [1, -1]) wheels.push({ x: side * (z > 0 ? 0.95 : 0.98), z, r: 0.48, w: 0.34, front: z > 0 });
  }
  return finish(m, l, shape, wheels, [[1.02, 3.1, 1.58]], [7.2, 2.4, 3.1], {
    rollGain: 0.011,
    pitchGain: 0.006,
    yawResp: 4.5,
    gears: 6,
    colors: ["#ff4a2e", "#2b3bff", "#00b67a", "#ffb800", "#8a5bff"],
    second: "#f1f1f6",
    bonnet: [0, 1.3, 3.5],
    beam: 8,
  });
}

/** Patch: a courier's scooter, with a box on the back. */
function bike(): Design {
  const m = new Mesher();
  m.shadeFrom = 0.1;
  m.shadeTo = 0.7;
  const l = new Lamps();
  // the floor, the leg shield that rises from it, and the nose over the front wheel
  m.box(0, 0.3, 0.02, 0.36, 0.07, 0.72, TRIM, { top: SEAT });
  m.box(0, 0.62, 0.44, 0.44, 0.64, 0.1, PAINT, { pitch: -0.28, topX: 0.72 });
  m.box(0, 0.5, 0.62, 0.3, 0.3, 0.26, PAINT, { topX: 0.7, topZ: 0.5, shift: -0.06 });
  m.box(0, 0.5, 0.68, 0.18, 0.05, 0.5, PAINT, { pitch: 0.25 });
  // the fork and the bars
  m.bar([0.1, 0.27, 0.68], [0.1, 0.72, 0.52], 0.035, 0.035, STEEL);
  m.bar([-0.1, 0.27, 0.68], [-0.1, 0.72, 0.52], 0.035, 0.035, STEEL);
  m.bar([0, 0.82, 0.42], [0, 1.04, 0.34], 0.06, 0.06, TRIM);
  m.bar([-0.32, 1.05, 0.33], [0.32, 1.05, 0.33], 0.04, 0.04, STEEL);
  m.pair(0.3, 1.05, 0.33, 0.12, 0.055, 0.055, BLACK);
  m.box(0, 0.98, 0.4, 0.26, 0.16, 0.14, PAINT, { topX: 0.7 });
  m.pair(0.26, 1.2, 0.3, 0.1, 0.07, 0.02, TRIM);
  m.bar([0.26, 1.06, 0.33], [0.26, 1.18, 0.3], 0.018, 0.018, STEEL);
  m.bar([-0.26, 1.06, 0.33], [-0.26, 1.18, 0.3], 0.018, 0.018, STEEL);
  l.add("head", 0, 0.97, 0.475, 0.14, 0.09, 0.03, 0.9);
  // the body under the seat, the seat, the rack and its box
  m.box(0, 0.5, -0.44, 0.42, 0.4, 0.86, PAINT, { topX: 0.82, topZ: 0.94 });
  m.box(0, 0.745, -0.36, 0.33, 0.1, 0.7, SEAT, { topX: 0.86, topZ: 0.92 });
  m.box(0, 0.42, -0.84, 0.16, 0.05, 0.44, PAINT, { pitch: -0.3 });
  m.bar([0.14, 0.72, -0.72], [0.14, 0.82, -0.98], 0.025, 0.025, STEEL);
  m.bar([-0.14, 0.72, -0.72], [-0.14, 0.82, -0.98], 0.025, 0.025, STEEL);
  m.box(0, 1.0, -0.88, 0.42, 0.36, 0.4, SECOND, { topX: 0.94, topZ: 0.94 });
  m.box(0, 1.19, -0.88, 0.43, 0.03, 0.41, TRIM);
  m.box(0, 1.0, -1.083, 0.24, 0.12, 0.01, PAINT);
  l.add("tail", 0, 0.62, -0.88, 0.16, 0.06, 0.03, 0.5);
  // the pipe and the stand
  m.bar([-0.2, 0.3, -0.2], [-0.23, 0.34, -0.86], 0.09, 0.09, CHROME);
  m.bar([0.08, 0.27, -0.1], [0.16, 0.06, -0.16], 0.02, 0.02, STEEL);
  const wheels: WheelSpot[] = [
    { x: 0, z: -0.62, r: 0.25, w: 0.13, front: false },
    { x: 0, z: 0.68, r: 0.25, w: 0.12, front: true },
  ];
  return finish(m, l, null, wheels, [[-0.23, 0.34, -0.9]], [1.95, 0.72, 1.2], {
    rollGain: -0.034,
    pitchGain: 0.008,
    yawResp: 13,
    gears: 3,
    colors: ["#ff2d95", "#20e3ff", "#00b67a", "#ff4a2e", "#8a5bff", "#f7f5ff"],
    second: "#ffb800",
    bonnet: [0, 0.6, -0.4],
    beam: 3.4,
  });
}

/** Fetch Cab: a tall, roomy cab with a chequered band and a sign on the roof. */
function taxi(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.275, top: 0.94, w: 0.82, low: 0.3 },
      { z: -2.15, top: 1.06, w: 0.9 },
      { z: -1.82, top: 1.1, w: 0.92 },
      { z: -1.28, top: 1.56, belt: 1.02, w: 0.92, wTop: 0.68 },
      { z: 0.38, top: 1.58, belt: 0.98, w: 0.92, wTop: 0.68 },
      { z: 1.02, top: 1.0, w: 0.92 },
      { z: 2.02, top: 0.88, w: 0.9 },
      { z: 2.275, top: 0.78, w: 0.8, low: 0.28 },
    ],
    sill: 0.22,
    arches: [
      { z: -1.38, r: 0.33 },
      { z: 1.4, r: 0.33 },
    ],
    well: 0.3,
    pillars: [-0.42],
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.56, pipes: [-0.5] });
  doors(m, shape, [-0.95, -0.42, 0.86]);
  mirrors(m, shape, 0.9, TRIM);
  // the checks: two rows, out of step
  const size = 0.13;
  for (let k = 0; k < 15; k++) {
    const z = -0.9 + k * size;
    if (z + size > 0.95) break;
    const row = k % 2;
    panel(m, shape, z, z + size, 0.6 + row * size, 0.6 + (row + 1) * size, SECOND);
  }
  panel(m, shape, -0.9, 0.92, 0.575, 0.6, SECOND);
  panel(m, shape, -0.9, 0.92, 0.86, 0.885, SECOND);
  m.box(0, 1.63, -0.4, 0.5, 0.04, 0.2, TRIM);
  l.add("sign", 0, 1.72, -0.4, 0.42, 0.14, 0.14, 0.8);
  const wheels = wheelsFor(shape, [
    { z: -1.38, r: 0.33, w: 0.23 },
    { z: 1.4, r: 0.33, w: 0.23 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.55, 1.84, 1.58], { rollGain: 0.009, pitchGain: 0.006, yawResp: 9, gears: 5, colors: ["#ffb800"], second: "#0a0d1c" });
}

/** The light bar of the police kinds: red to the left, blue to the right. */
function lightBar(m: Mesher, l: Lamps, y: number, z: number, width: number, tall: number) {
  m.box(0, y + 0.02, z, width + 0.1, 0.04, 0.3, TRIM);
  m.box(0, y + 0.04 + tall / 2, z, 0.12, tall, 0.26, TRIM);
  l.add("sirenA", width / 4 + 0.03, y + 0.04 + tall / 2, z, width / 2 - 0.06, tall, 0.26, 2.6);
  l.add("sirenB", -width / 4 - 0.03, y + 0.04 + tall / 2, z, width / 2 - 0.06, tall, 0.26, 2.6);
}

/** Audit: a broad patrol saloon, white doors between dark ends. */
function police(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.35, top: 0.88, w: 0.84, low: 0.3 },
      { z: -2.22, top: 0.99, w: 0.93 },
      { z: -1.58, top: 1.02, w: 0.95 },
      { z: -0.85, top: 1.42, belt: 0.95, w: 0.95, wTop: 0.64 },
      { z: 0.28, top: 1.44, belt: 0.93, w: 0.95, wTop: 0.66 },
      { z: 1.02, top: 0.95, w: 0.95 },
      { z: 2.1, top: 0.84, w: 0.93 },
      { z: 2.35, top: 0.74, w: 0.84, low: 0.28 },
    ],
    sill: 0.22,
    arches: [
      { z: -1.4, r: 0.34 },
      { z: 1.45, r: 0.34 },
    ],
    well: 0.31,
    pillars: [-0.22],
    paint: (band, _z, seg) => (seg === "body" && band <= 5 ? SECOND : undefined),
    capFront: SECOND,
    capRear: SECOND,
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { grille: 0.6, pipes: [-0.52, 0.52] });
  doors(m, shape, [-0.86, -0.22, 0.9]);
  mirrors(m, shape, 0.9, SECOND);
  // a bright stripe along the doors, the light bar, a push bar and a lamp on the pillar
  panel(m, shape, -1.55, 1.0, 0.58, 0.66, mat("#20e3ff", S_GLOSS));
  panel(m, shape, -1.55, 1.0, 0.5, 0.56, SECOND);
  lightBar(m, l, 1.47, -0.25, 1.1, 0.12);
  for (const side of [1, -1]) {
    m.bar([side * 0.36, 0.3, 2.4], [side * 0.36, 0.92, 2.44], 0.05, 0.05, TRIM);
    m.box(side * 1.0, 1.06, 0.98, 0.1, 0.1, 0.12, CHROME);
  }
  m.bar([-0.42, 0.62, 2.44], [0.42, 0.62, 2.44], 0.05, 0.05, TRIM);
  m.bar([-0.42, 0.9, 2.45], [0.42, 0.9, 2.45], 0.05, 0.05, TRIM);
  const wheels = wheelsFor(shape, [
    { z: -1.4, r: 0.34, w: 0.25 },
    { z: 1.45, r: 0.34, w: 0.25 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.7, 1.9, 1.6], { rollGain: 0.0065, pitchGain: 0.005, yawResp: 10, gears: 5, colors: ["#f7f5ff"], second: "#16235e" });
}

/** Audit Interceptor: the fast one, low and dark with a white sweep. */
function interceptor(): Design {
  const shape: Shape = {
    keys: [
      { z: -2.25, top: 0.86, w: 0.86, low: 0.32 },
      { z: -2.1, top: 0.96, w: 0.94 },
      { z: -1.55, top: 0.98, w: 0.96 },
      { z: -0.6, top: 1.24, belt: 0.92, w: 0.96, wTop: 0.58 },
      { z: 0.1, top: 1.26, belt: 0.89, w: 0.96, wTop: 0.6 },
      { z: 0.9, top: 0.87, w: 0.96 },
      { z: 1.88, top: 0.77, w: 0.94 },
      { z: 2.25, top: 0.6, w: 0.82, low: 0.24 },
    ],
    sill: 0.17,
    arches: [
      { z: -1.35, r: 0.34 },
      { z: 1.38, r: 0.33 },
    ],
    well: 0.33,
    cham: 0.045,
    crown: 0.025,
    stripe: 0.3,
    paint: (band, _z, seg) => (band === 0 && seg !== "screen" ? SECOND : undefined),
  };
  const m = new Mesher();
  const l = new Lamps();
  loft(m, shape);
  const pipes = ends(m, l, shape, { head: "slim", tail: "bar", grille: 0.66, pipes: [-0.4, 0.4] });
  doors(m, shape, [-0.5, 0.8]);
  mirrors(m, shape, 0.75);
  // the doors in the second colour with a bright line under them, a low light bar, a splitter and a lip at the back
  panel(m, shape, -0.5, 0.8, 0.34, 0.8, SECOND);
  panel(m, shape, -1.5, 1.6, 0.27, 0.33, mat("#20e3ff", S_GLOSS));
  lightBar(m, l, 1.27, -0.2, 0.96, 0.08);
  m.box(0, 0.25, 2.2, 1.56, 0.03, 0.3, BLACK);
  m.box(0, 1.02, -2.16, 1.7, 0.035, 0.22, PAINT, { pitch: -0.2 });
  m.pair(0.3, 0.88, 1.3, 0.18, 0.02, 0.4, BLACK);
  m.bar([-0.34, 0.36, 2.28], [0.34, 0.36, 2.28], 0.05, 0.05, TRIM);
  const wheels = wheelsFor(shape, [
    { z: -1.35, r: 0.34, w: 0.28 },
    { z: 1.38, r: 0.33, w: 0.25 },
  ]);
  return finish(m, l, shape, wheels, pipes, [4.5, 1.92, 1.4], { rollGain: 0.004, pitchGain: 0.004, yawResp: 12, gears: 6, colors: ["#16235e"], second: "#f7f5ff" });
}

/** Sandbox: a tub, a cage, and four fat tyres out in the open. */
function buggy(): Design {
  const shape: Shape = {
    keys: [
      { z: -1.55, top: 0.86, w: 0.42, low: 0.5 },
      { z: -0.95, top: 0.98, w: 0.58 },
      { z: 0.6, top: 0.94, w: 0.58 },
      { z: 1.3, top: 0.78, w: 0.46 },
      { z: 1.62, top: 0.64, w: 0.32, low: 0.5 },
    ],
    sill: 0.42,
    arches: [],
    well: 0.1,
    cham: 0.05,
    // the top is open where the seats are
    paint: (band, z) => (band <= 1 && z > -0.8 && z < 0.5 ? SEAT : undefined),
  };
  const m = new Mesher();
  m.shadeFrom = 0.3;
  m.shadeTo = 1;
  const l = new Lamps();
  loft(m, shape);
  // seats, the dash and a small wheel
  m.pair(0.26, 1.02, -0.58, 0.36, 0.5, 0.1, SEAT, { pitch: -0.18, topX: 0.86 });
  m.box(0, 0.98, 0.5, 0.96, 0.12, 0.1, TRIM);
  m.bar([0.26, 0.96, 0.46], [0.26, 1.06, 0.3], 0.03, 0.03, TRIM);
  m.box(0.26, 1.07, 0.29, 0.24, 0.035, 0.035, BLACK);
  // the cage: two hoops joined along the roof, braced to the tail
  const tube = mat("#20222c", S_GLOSS);
  const hoop = (z: number, lean: number) => {
    for (const side of [1, -1]) m.bar([side * 0.56, 0.9, z], [side * 0.5, 1.62, z + lean], 0.06, 0.06, tube);
    m.bar([-0.5, 1.62, z + lean], [0.5, 1.62, z + lean], 0.06, 0.06, tube);
  };
  hoop(0.55, -0.42);
  hoop(-0.75, 0.1);
  for (const side of [1, -1]) {
    m.bar([side * 0.5, 1.62, 0.13], [side * 0.5, 1.62, -0.65], 0.06, 0.06, tube);
    m.bar([side * 0.5, 1.62, -0.65], [side * 0.38, 0.9, -1.45], 0.055, 0.055, tube);
  }
  m.box(0, 1.645, -0.26, 1.0, 0.03, 0.8, PAINT);
  // lamps on the roof bar and the nose, a bull bar, the engine in the open at the back
  for (const x of [-0.33, -0.11, 0.11, 0.33]) l.add("head", x, 1.74, 0.1, 0.16, 0.13, 0.06, x === -0.33 || x === 0.33 ? 0.9 : 0);
  m.box(0, 1.7, 0.06, 0.92, 0.05, 0.06, TRIM);
  l.pair("head", 0.2, 0.68, 1.625, 0.14, 0.1, 0.04, 0.8);
  m.bar([-0.42, 0.5, 1.72], [0.42, 0.5, 1.72], 0.06, 0.06, tube);
  m.bar([-0.3, 0.76, 1.7], [0.3, 0.76, 1.7], 0.05, 0.05, tube);
  for (const side of [1, -1]) m.bar([side * 0.3, 0.44, 1.6], [side * 0.3, 0.78, 1.7], 0.05, 0.05, tube);
  m.box(0, 0.98, -1.2, 0.56, 0.3, 0.5, STEEL, { topX: 0.8 });
  m.pair(0.2, 1.22, -1.2, 0.08, 0.22, 0.08, CHROME);
  m.box(0, 1.16, -1.2, 0.3, 0.06, 0.34, AMBER);
  l.pair("tail", 0.3, 0.78, -1.56, 0.12, 0.08, 0.04, 0.5);
  // arms out to the wheels, and guards over them
  const wheels: WheelSpot[] = [];
  for (const z of [-1.05, 1.08]) {
    const r = z < 0 ? 0.42 : 0.4;
    const wide = z < 0 ? 0.34 : 0.3;
    for (const side of [1, -1]) {
      wheels.push({ x: side * 0.82, z, r, w: wide, front: z > 0 });
      m.bar([side * 0.4, 0.52, z - 0.18], [side * 0.68, r, z], 0.04, 0.04, STEEL);
      m.bar([side * 0.4, 0.52, z + 0.18], [side * 0.68, r, z], 0.04, 0.04, STEEL);
      m.bar([side * 0.45, 0.9, z], [side * 0.7, r + 0.1, z], 0.05, 0.05, AMBER);
      m.box(side * 0.82, r * 2 + 0.06, z, wide + 0.02, 0.05, r * 1.25, TRIM, { topZ: 0.55, topX: 0.9 });
    }
  }
  return finish(m, l, shape, wheels, [[0.2, 1.36, -1.2], [-0.2, 1.36, -1.2]], [3.4, 1.98, 1.66], {
    rollGain: 0.012,
    pitchGain: 0.009,
    yawResp: 11,
    gears: 4,
    tail: 1.12,
    colors: ["#00b67a", "#ff4a2e", "#ffb800", "#20e3ff", "#ff2d95"],
    second: "#0a0d1c",
    bonnet: [0, 1.1, -1.2],
    beam: 6,
  });
}

const BUILDERS: Record<VehicleKind, () => Design> = { compact, sedan, sports, muscle, super: supercar, van, truck, bike, taxi, police, interceptor, buggy };
const made = new Map<VehicleKind, Design>();

/** The design of a kind, built the first time it is asked for. */
export function designOf(kind: VehicleKind): Design {
  let d = made.get(kind);
  if (!d) made.set(kind, (d = BUILDERS[kind]()));
  return d;
}
export function forgetDesigns() {
  made.clear();
}
