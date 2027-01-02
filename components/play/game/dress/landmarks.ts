/**
 * The landmarks: one building of its own for every named place, made to be told apart from far away.
 * Each is drawn in a frame whose origin is the middle of its lot and whose +Z looks out of its door:
 * the door itself (the place on the map) is two and a half metres beyond the lot's front edge, at x = 0.
 */
import { ALL, B, beacon, bulbs, canopy, clutter, cratePile, DARK, dish, F, fence, type Kit, L, mixHex, mulHex, nameBoard, nameBoardOn, neonRim, parapet, R, SIDES, solar, stairs, STEEL, T, tree } from "./kit";
import { D, glowBlink, glowSteady } from "./mesh";
import { LAY } from "./textures";

const WHITE = 0xf4f6f8;
const GRAVEL = 0x7d828c;
const LAWN = 0x6cc264;
const TOMATO = 0xff4a2e;
const SUN = 0xffb800;
const CYAN = 0x20e3ff;
const PINK = 0xff2d95;
const VIOLET = 0x8a5bff;
const GREEN = 0x00e68a;
const COBALT = 0x2b3bff;

/** Glass doors in a wall that faces +Z, in a frame of light. */
function doors(k: Kit, x: number, z: number, w: number, h: number, neon: number) {
  const b = k.b;
  b.glow(0).cap().ao(1).light(0.2, 1).ink(0xe6f4ff).tex(LAY.atrium, w, h * 2, true).box(x - w / 2, 0, z, x + w / 2, h, z + 0.12, F | L | R | T);
  b.light(0, 0).ink(neon).tex(LAY.plain).glow(glowSteady(0.9));
  b.box(x - w / 2 - 0.2, 0, z, x - w / 2, h + 0.2, z + 0.22, ALL);
  b.box(x + w / 2, 0, z, x + w / 2 + 0.2, h + 0.2, z + 0.22, ALL);
  b.box(x - w / 2, h, z, x + w / 2, h + 0.2, z + 0.22, ALL | D);
  b.glow(0);
}

/** A disc on a wall that faces +Z: clocks, the vault's door. */
function disc(k: Kit, x: number, y: number, z: number, r: number, segs = 20, from = 0, to = Math.PI * 2) {
  const b = k.b;
  b.ao(1);
  for (let i = 0; i < segs; i++) {
    const a0 = from + ((to - from) * i) / segs;
    const a1 = from + ((to - from) * (i + 1)) / segs;
    b.tri(x, y, z, x + Math.cos(a0) * r, y + Math.sin(a0) * r, z, x + Math.cos(a1) * r, y + Math.sin(a1) * r, z);
  }
}

/** A flat roof with its deck and a low wall round it. */
function deck(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, wallHex: number, h = 0.5) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().ink(GRAVEL).tex(LAY.gravel, 4, 4).box(x0, y - 0.05, z0, x1, y, z1, T);
  b.ink(wallHex).tex(LAY.plain);
  parapet(k, x0, z0, x1, z1, y, h);
}

/** A stack of tyres, or of paint tins. */
function drums(k: Kit, x: number, z: number, n: number, r: number, h: number, hexes: number[]) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().tex(LAY.plain);
  for (let i = 0; i < n; i++) b.ink(hexes[i % hexes.length]).drum(x, z, r, r, i * h, (i + 1) * h - 0.03, 10, true);
  k.post(x, z, r, n * h, "crate");
}

/** A lamp on a wall or a post: a small box of light. */
function lamp(k: Kit, x: number, y: number, z: number, hex = 0xffc27a, s = 0.3, strength = 1.3) {
  k.b.ink(hex).tex(LAY.plain).glow(glowSteady(strength)).ao(1).box(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, ALL | D);
  k.b.glow(0);
}

/** A flood light on a pole, its face turned towards (tx, tz). */
function flood(k: Kit, x: number, z: number, h: number, tx: number, tz: number, w = 4) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().ink(STEEL).tex(LAY.plain).box(x - 0.3, 0, z - 0.3, x + 0.3, h, z + 0.3, SIDES);
  const len = Math.hypot(tx - x, tz - z) || 1;
  const dx = (tx - x) / len;
  const dz = (tz - z) / len;
  // the head: a panel square to the way it looks
  const px = -dz * (w / 2);
  const pz = dx * (w / 2);
  b.ink(DARK).wall(x + px - dx * 0.2, z + pz - dz * 0.2, x - px - dx * 0.2, z - pz - dz * 0.2, h - 0.3, h + 2.8);
  b.ink(0xfff6e0).glow(glowSteady(1.8)).wall(x - px + dx * 0.1, z - pz + dz * 0.1, x + px + dx * 0.1, z + pz + dz * 0.1, h, h + 2.5);
  b.glow(0);
  k.post(x, z, 0.45, h, "post");
}

/* ------------------------------------------------------------- the Studio */

function hq(k: Kit, w: number, d: number) {
  const { b } = k;
  const name = k.signs.named.get("hq");
  const glass = 0x2b6fe0;
  const hw = w / 2 - 4;
  const zf = d / 2 - 6;
  const zb = -d / 2 + 4;
  // the podium: a hall of glass between white piers
  b.glow(0).cap().ao(0.8).light(0.3, 0.9).ink(mixHex(glass, 0xffffff, 0.35)).tex(LAY.atrium, 6, 12.4, true).box(-hw, 0, zb, hw, 12.4, zf, SIDES);
  b.ao(0.9).light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4);
  for (let x = -hw; x <= hw + 0.1; x += (hw * 2) / 4) {
    b.box(x - 0.7, 0, zf - 0.2, x + 0.7, 12.4, zf + 0.6, ALL);
    b.box(x - 0.7, 0, zb - 0.6, x + 0.7, 12.4, zb + 0.2, ALL);
  }
  b.box(-hw - 0.5, 11.6, zb - 0.5, hw + 0.5, 12.6, zf + 0.7, ALL | D);
  deck(k, -hw, zb, hw, zf, 12.6, WHITE, 0.6);
  k.solid(-hw, zb, hw, zf, 12.6);
  // three tiers of tower, each a little slimmer, with a spine of gold up the front and the back
  const cz = -1;
  const tiers: [number, number, number][] = [
    [14, 12.6, 12.6 + 30 * 3.6],
    [11.5, 12.6 + 30 * 3.6, 12.6 + 43 * 3.6],
    [9, 12.6 + 43 * 3.6, 12.6 + 53 * 3.6],
  ];
  for (const [r, y0, y1] of tiers) {
    b.ao(0.92).light(0.7, 0.42).ink(glass).tex(LAY.curtain, 6.6, 7.2, true).box(-r, y0, cz - r, r, y1, cz + r, SIDES);
    b.ao(1).light(0, 0).ink(GRAVEL).tex(LAY.gravel, 4, 4).box(-r, y1 - 0.1, cz - r, r, y1, cz + r, T);
    b.ink(SUN).tex(LAY.plain).glow(glowSteady(0.45));
    b.box(-1.1, y0, cz + r, 1.1, y1 + 1.5, cz + r + 0.5, ALL);
    b.box(-1.1, y0, cz - r - 0.5, 1.1, y1 + 1.5, cz - r, ALL);
    b.ink(CYAN).glow(glowSteady(1.1));
    for (const [ex, ez] of [
      [-r, cz - r],
      [r, cz - r],
      [r, cz + r],
      [-r, cz + r],
    ]) {
      b.box(ex - 0.28, y0, ez - 0.28, ex + 0.28, y1, ez + 0.28, SIDES);
    }
    b.glow(0);
    neonRim(k, -r, cz - r, r, cz + r, y1, SUN, 0.35, 1.2);
    k.solid(-r, cz - r, r, cz + r, y1);
  }
  // the crown: a lantern that is always lit, a hat, a needle
  const top = tiers[2][2];
  b.ao(1).light(0.1, 1).ink(0xffe2a0).tex(LAY.curtain, 4.6, 12, true).glow(glowSteady(0.35)).box(-7, top, cz - 7, 7, top + 12, cz + 7, SIDES);
  b.glow(0).light(0, 0).ink(DARK).tex(LAY.plain).box(-7.4, top + 12, cz - 7.4, 7.4, top + 12.6, cz + 7.4, ALL | D);
  neonRim(k, -7.4, cz - 7.4, 7.4, cz + 7.4, top + 12.6, SUN, 0.45, 1.6);
  b.ink(mulHex(glass, 0.8)).tex(LAY.panel, 3, 3).taper(-6.5, cz - 6.5, 6.5, cz + 6.5, top + 12.6, -0.5, cz - 0.5, 0.5, cz + 0.5, top + 22);
  b.ink(STEEL).tex(LAY.plain).box(-0.25, top + 22, cz - 0.25, 0.25, top + 44, cz + 0.25, SIDES);
  beacon(k, 0, top + 44, cz, 0xff2b2b, 0.9);
  beacon(k, 0, top + 33, cz, 0xff2b2b, 0.7);
  if (name) {
    for (let side = 0; side < 4; side++) {
      const sx = side === 1 ? 7.05 : side === 3 ? -7.05 : 0;
      const sz = cz + (side === 0 ? 7.05 : side === 2 ? -7.05 : 0);
      nameBoardOn(k, name, side, sx, top + 4.6, sz, 13, 1.5);
    }
    nameBoard(k, name, 0, 6.6, zf + 0.62, 15, 1.3);
  }
  // the way in: a gold canopy and doors in a frame of light
  b.ink(SUN).tex(LAY.plain).box(-7, 4.7, zf, 7, 5.2, zf + 5, ALL | D);
  neonRim(k, -7, zf, 7, zf + 5, 5.2, CYAN, 0.16, 1);
  doors(k, 0, zf + 0.6, 7, 4.2, SUN);
}

/* ------------------------------------------------- workshop, garage, bays */

function workshop(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("workshop");
  const brick = 0xa8503a;
  b.glow(0).cap().ao(0.8).light(0.2, 0.55).ink(brick).tex(LAY.brick, 2.4, 2.4).box(-12, 0, -14, 12, 5.5, 3, F | B);
  b.box(-12, 0, -14, 12, 2.2, 3, L | R);
  b.tex(LAY.factoryWin, 8, 6.6, true).box(-12, 2.2, -14, 12, 5.5, 3, L | R);
  b.ao(1).light(0, 0).ink(0x8a3a2a).tex(LAY.corrugated, 2.4, 4).gable(-12, -14, 12, 3, 5.5, 8.8, true, 0.5);
  b.ink(brick).tex(LAY.brick, 2.4, 2.4).gableEnds(-12, -14, 12, 3, 5.5, 8.8, true);
  // the roller door, the way in, with warning stripes down its sides and a lamp over it
  b.ink(TOMATO).tex(LAY.roller, 3, 3).box(-2.6, 0, 3, 2.6, 4.3, 3.14, F | L | R | T);
  b.ink(0xffc21a).tex(LAY.hazard, 1.2, 1.2).box(-3, 0, 3, -2.6, 4.5, 3.2, F | L | R | T);
  b.box(2.6, 0, 3, 3, 4.5, 3.2, F | L | R | T);
  if (name) nameBoard(k, name, 0, 4.6, 3.02, 6.4, 1.1);
  lamp(k, -3.6, 3.6, 3.2);
  lamp(k, 3.6, 3.6, 3.2);
  b.ink(0x9a5a48).tex(LAY.brick, 1.2, 1.2).box(7, 6, -9, 8.2, 11.5, -7.8);
  // a lean-to for the timber, and what is left out in the yard
  b.ao(0.85).ink(0x8a6a4a).tex(LAY.wood, 1.6, 1.6).box(-15.5, 0, -10, -12, 2.6, 0, F | B | L);
  b.ao(1).ink(0x6a707c).tex(LAY.corrugated, 2, 2).quad(-15.8, 2.5, 0.3, -12, 3.6, 0.3, -12, 3.6, -10.3, -15.8, 2.5, -10.3);
  k.solid(-15.5, -10, -12, 0, 2.6);
  cratePile(k, -10.5, 7);
  drums(k, 9.5, 6, 3, 0.45, 0.9, [0x2b5bd6, 0xf5b400, 0x1f9f6a]);
  drums(k, 10.8, 7.2, 2, 0.45, 0.9, [0xe2472e, 0x2b5bd6]);
  b.ink(0x8a6a4a).tex(LAY.wood, 1.2, 1.2).box(5.5, 0, 3.2, 8, 0.9, 4.2);
  k.solid(5.5, 3.2, 8, 4.2, 0.9, "crate");
  k.solid(-12, -14, 12, 3, 8.8);
}

function garage(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("garage");
  b.glow(0).cap().ao(0.82).light(0.4, 0.5).ink(WHITE).tex(LAY.panel, 4, 4).box(-14, 0, -14, 14, 6.2, 4, F | B);
  b.box(-14, 0, -14, 14, 2.4, 4, L | R);
  b.tex(LAY.factoryWin, 8, 7.6, true).box(-14, 2.4, -14, 14, 6.2, 4, L | R);
  // three doors, three colours: the middle one is the way in
  const hexes = [TOMATO, SUN, 0x2b5bd6];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 8.6;
    b.ao(0.9).light(0, 0).ink(hexes[i]).tex(LAY.roller, 3, 3).box(x - 3, 0, 4, x + 3, 4.4, 4.14, F | L | R | T);
  }
  b.ao(1).ink(COBALT).tex(LAY.plain).box(-14.3, 4.8, -14.3, 14.3, 6.4, 4.3, SIDES | D);
  deck(k, -14.3, -14.3, 14.3, 4.3, 6.4, COBALT, 0.4);
  if (name) {
    nameBoard(k, name, 0, 5.05, 4.32, 7.2, 1.2);
    // and again, big, on a frame on the roof
    b.ink(DARK).tex(LAY.plain).box(-5, 6.4, 2, -4.8, 8.2, 2.2);
    b.box(4.8, 6.4, 2, 5, 8.2, 2.2);
    nameBoard(k, name, 0, 7.6, 2, 13, 1.5);
    neonRim(k, -6.62, 2, 6.62, 2.16, 7.6 + 13 / name.aspect + 0.1, CYAN, 0.12, 1.3);
  }
  neonRim(k, -14.3, -14.3, 14.3, 4.3, 6.8, CYAN, 0.14, 1);
  drums(k, -13, 6, 4, 0.42, 0.28, [0x1c1c22]);
  drums(k, 13, 6, 5, 0.42, 0.28, [0x1c1c22]);
  drums(k, 12.1, 6.6, 3, 0.42, 0.28, [0x1c1c22]);
  k.solid(-14, -14, 14, 4, 6.4);
}

/** A two-post car lift with its runways up. */
function lift(k: Kit, x: number, z: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap();
  for (const sx of [-1.7, 1.7]) {
    b.ink(0xffc21a).tex(LAY.hazard, 0.8, 0.8).box(x + sx - 0.18, 0, z - 0.18, x + sx + 0.18, 2.6, z + 0.18, ALL);
    k.post(x + sx, z, 0.3, 2.6, "post");
    b.ink(STEEL).tex(LAY.plain).box(x + Math.sign(sx) * 0.5 - 0.28, 1.7, z - 2.3, x + Math.sign(sx) * 0.5 + 0.28, 1.86, z + 2.3, ALL | D);
    b.box(x + Math.min(sx, Math.sign(sx) * 0.5), 1.6, z - 0.1, x + Math.max(sx, Math.sign(sx) * 0.5), 1.72, z + 0.1, ALL | D);
  }
}

function service(k: Kit, id: string) {
  const { b } = k;
  const name = k.signs.named.get(id);
  const hex = id === "service" ? TOMATO : id === "service-north" ? VIOLET : 0x00b67a;
  // the office at the back
  b.glow(0).cap().ao(0.85).light(0.5, 0.95).ink(WHITE).tex(LAY.diner, 6, 8, true).box(-13, 0, -14, 13, 4, -6, F);
  b.light(0, 0).tex(LAY.panel, 4, 4).box(-13, 0, -14, 13, 4, -6, B | L | R);
  b.ao(1).ink(hex).tex(LAY.plain).box(-13.4, 4, -14.4, 13.4, 4.6, -5.6, ALL | D);
  if (name) {
    b.ink(DARK).box(-3.6, 4.6, -6.4, -3.4, 5.4, -6.2);
    b.box(3.4, 4.6, -6.4, 3.6, 5.4, -6.2);
    nameBoard(k, name, 0, 5.2, -6.4, 9, 1.3);
  }
  k.solid(-13, -14, 13, -6, 4.6);
  // the canopy over the forecourt: white, with a band of the bay's colour and light under it
  canopy(
    k,
    -13,
    -4,
    13,
    12,
    5.6,
    0.7,
    WHITE,
    [
      [-11.5, -2.5],
      [11.5, -2.5],
      [-11.5, 10.5],
      [11.5, 10.5],
    ],
    0.3,
    hex,
  );
  b.ink(hex).tex(LAY.plain);
  b.box(-13.1, 5.75, 12, 13.1, 6.15, 12.1, F | T | D);
  b.box(-13.1, 5.75, -4.1, 13.1, 6.15, -4, B | T | D);
  b.box(-13.1, 5.75, -4, -13, 6.15, 12, L | T | D);
  b.box(13, 5.75, -4, 13.1, 6.15, 12, R | T | D);
  neonRim(k, -13.1, -4.1, 13.1, 12.1, 5.45, SUN, 0.1, 1.1);
  b.ink(0xfff2d0).glow(glowSteady(1.3));
  for (const lx of [-7.5, 0, 7.5]) for (const lz of [0, 8]) b.box(lx - 1.4, 5.52, lz - 0.35, lx + 1.4, 5.6, lz + 0.35, D | SIDES);
  b.glow(0);
  // lifts to either side: the middle stays open to drive in
  lift(k, -7.5, 4);
  lift(k, 7.5, 4);
  b.ink(0xd9342a).tex(LAY.panel, 1, 1).box(-12.4, 0, -5.6, -10.6, 1.1, -4.8);
  k.solid(-12.4, -5.6, -10.6, -4.8, 1.1, "crate");
  drums(k, 12, -5, 4, 0.42, 0.28, [0x1c1c22]);
  b.ink(WHITE).tex(LAY.plain).box(9.6, 0, -5.4, 10.1, 1.5, -4.9);
  lamp(k, 9.85, 1.5, -5.15, CYAN, 0.36, 1.2);
  if (k.signs.named.get("lift")) nameBoardOn(k, k.signs.named.get("lift") ?? k.shop(), 0, 0, 5.72, 12.12, 6, 0.9);
}

/* ------------------------------------------------------------- lighthouse */

function lighthouse(k: Kit) {
  const { b } = k;
  b.glow(0).cap().light(0, 0).ao(0.85).ink(0xcfc8ba).tex(LAY.concrete, 4, 4).drum(0, 0, 4.4, 3.9, 0, 1.4, 18, true);
  const H = 30;
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const r0 = 3.4 - (i / bands) * 1.2;
    const r1 = 3.4 - ((i + 1) / bands) * 1.2;
    b.ao(i === 0 ? 0.85 : 1).ink(i % 2 ? TOMATO : 0xf7f4ec).tex(LAY.plain).drum(0, 0, r0, r1, 1.4 + (H * i) / bands, 1.4 + (H * (i + 1)) / bands, 18, false);
  }
  const g = 1.4 + H;
  b.ao(1).ink(DARK).drum(0, 0, 3.5, 3.5, g, g + 0.35, 18, true);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box(Math.sin(a) * 3.35 - 0.05, g + 0.35, Math.cos(a) * 3.35 - 0.05, Math.sin(a) * 3.35 + 0.05, g + 1.4, Math.cos(a) * 3.35 + 0.05, SIDES);
  }
  b.drum(0, 0, 3.4, 3.4, g + 1.3, g + 1.42, 18, false);
  // the lantern room: glass, always lit
  b.light(0.5, 1).ink(0xfff2b0).tex(LAY.atrium, 1.9, 6.4, true).glow(glowSteady(0.5)).drum(0, 0, 1.9, 1.9, g + 0.35, g + 3.6, 12, false);
  b.glow(0).light(0, 0).ink(TOMATO).tex(LAY.plain).drum(0, 0, 2.6, 0.2, g + 3.6, g + 6, 12, false);
  b.ink(DARK).drum(0, 0, 0.3, 0.3, g + 6, g + 6.8, 6, true);
  // the door, and a few small windows up the tower
  b.ink(0x2b5bd6).tex(LAY.wood, 0.6, 2.2).box(-0.75, 1.4, 3.1, 0.75, 3.8, 3.5);
  b.ink(0xcfc8ba).tex(LAY.concrete, 2, 2).box(-1.6, 0, 3.6, 1.6, 0.7, 6.4, ALL);
  b.box(-1.4, 0.7, 3.6, 1.4, 1.4, 5.4, ALL);
  k.solid(-1.6, 3.6, 1.6, 6.4, 0.35, "stairs");
  k.solid(-1.6, 3.6, 1.6, 5.9, 0.7, "stairs");
  k.solid(-1.4, 3.6, 1.4, 5.4, 1.05, "stairs");
  k.solid(-1.4, 3.6, 1.4, 4.9, 1.4, "stairs");
  lamp(k, 0, 4.1, 3.3, 0xffc27a, 0.3, 1.3);
  k.post(0, 0, 4.2, g + 0.35, "building");
  // the keeper's cottage
  b.ao(0.85).light(0.3, 0.6).ink(0xf7f4ec).tex(LAY.houseWin, 5.6, 6, true).box(4.2, 0, -6.5, 7.6, 3, -1, SIDES);
  b.ao(1).light(0, 0).ink(0xc4553a).tex(LAY.tiles, 1.5, 1.5).gable(4.2, -6.5, 7.6, -1, 3, 4.6, false, 0.35);
  b.ink(0xf7f4ec).tex(LAY.plain).gableEnds(4.2, -6.5, 7.6, -1, 3, 4.6, false);
  k.solid(4.2, -6.5, 7.6, -1, 4.6);
  k.extras.lamp = { x: b.worldX(0, 0), y: b.baseY + g + 2, z: b.worldZ(0, 0) };
}

/* ----------------------------------------------------------------- police */

function police(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("police");
  const stone = 0xdfe6f0;
  const blue = 0x2b6bff;
  const H = 4.6 + 3 * 3.6;
  b.glow(0).cap().ao(0.82).light(0.6, 0.55).ink(stone).tex(LAY.officeWin, 6.8, 9.2, true).box(-20, 0, -18, 20, 4.6, 4, SIDES);
  b.ao(1).tex(LAY.officeWin, 6.8, 7.2, true).box(-20, 4.6, -18, 20, H, 4, SIDES);
  b.light(0, 0).ink(blue).tex(LAY.plain).box(-20.3, H - 1.2, -18.3, 20.3, H, 4.3, SIDES | D);
  b.box(-20.2, 4.4, -18.2, 20.2, 4.8, 4.2, SIDES | D | T);
  deck(k, -20.3, -18.3, 20.3, 4.3, H, blue, 0.5);
  clutter(k, -18, -16, 18, -2, H, "tower");
  k.solid(-20, -18, 20, 4, H);
  // the middle comes forward under a porch on four columns
  b.ao(0.85).light(0.6, 0.6).ink(stone).tex(LAY.officeWin, 6.4, 7.2, true).box(-8, 4.6, 4, 8, H + 2, 8, F | L | R);
  b.tex(LAY.concrete, 4, 4).box(-8, 0, 4, 8, 4.6, 8, F | L | R);
  deck(k, -8, 4, 8, 8, H + 2, stone, 0.5);
  k.solid(-8, 4, 8, 8, H + 2);
  b.ao(0.9).ink(0xf2f4f8).tex(LAY.concrete, 3, 3);
  for (const cx of [-6, -2.2, 2.2, 6]) {
    b.drum(cx, 11, 0.55, 0.5, 0.2, 8, 12, false);
    b.box(cx - 0.75, 8, 10.25, cx + 0.75, 8.4, 11.75, ALL | D);
    k.post(cx, 11, 0.6, 8, "post");
  }
  b.ao(1).box(-7.6, 8.4, 8, 7.6, 9.9, 12, ALL | D);
  b.ink(0xd9dee6).box(-7.4, 0, 8, 7.4, 0.2, 12.6, T | F | L | R);
  k.solid(-7.4, 8, 7.4, 12.6, 0.2, "stairs");
  doors(k, 0, 8, 4.4, 3.4, blue);
  if (name) nameBoard(k, name, 0, 8.55, 12.02, 8.4, 1.2);
  // blue lamps either side of the steps, a mast and a pad for the helicopter on the roof
  for (const lx of [-9.5, 9.5]) {
    b.ink(DARK).tex(LAY.plain).box(lx - 0.12, 0, 12.4, lx + 0.12, 3, 12.64, SIDES);
    b.ink(blue).glow(glowBlink(1.8)).light(lx > 0 ? 0.5 : 0, 0).box(lx - 0.3, 3, 12.22, lx + 0.3, 3.6, 12.82, ALL | D);
    b.glow(0).light(0, 0);
    k.post(lx, 12.52, 0.2, 3, "post");
  }
  b.ink(0x3a4250).tex(LAY.plain).drum(10, -8, 5.5, 5.5, H, H + 0.12, 24, true);
  b.ink(SUN).box(8, H + 0.13, -10.6, 8.6, H + 0.16, -5.4, T);
  b.box(11.4, H + 0.13, -10.6, 12, H + 0.16, -5.4, T);
  b.box(8.6, H + 0.13, -8.3, 11.4, H + 0.16, -7.7, T);
  b.ink(STEEL).box(-14.2, H, -10.2, -13.8, H + 14, -9.8, SIDES);
  beacon(k, -14, H + 14, -10, blue, 0.6);
  dish(k, -10, H, -12, 1.4, 0.6);
  // the yard door for the cars
  b.ink(blue).tex(LAY.roller, 3, 3).box(12, 0, 4, 18, 3.8, 4.12, F | L | R | T);
}

/* ------------------------------------------------------------ paint shops */

function paint(k: Kit, id: string) {
  const { b } = k;
  const name = k.signs.named.get(id);
  const colors = [TOMATO, SUN, GREEN, CYAN, COBALT, PINK];
  // a tunnel to drive through: two thick walls and a roof, all of it splashed
  b.glow(0).cap().ao(0.85).light(0, 0).ink(0xfafafa).tex(LAY.splash, 7, 7);
  b.box(-6.4, 0, -12, -3.6, 6.2, 10, SIDES);
  b.box(3.6, 0, -12, 6.4, 6.2, 10, SIDES);
  b.ao(1).box(-3.6, 4.8, -12, 3.6, 6.2, 10, F | B | D);
  b.box(-6.4, 6.15, -12, 6.4, 6.2, 10, T);
  k.solid(-6.4, -12, -3.6, 10, 6.2);
  k.solid(3.6, -12, 6.4, 10, 6.2);
  // the mouth: warning stripes, the name, and a rainbow along the brow
  b.ink(0xffc21a).tex(LAY.hazard, 1.2, 1.2).box(-3.9, 0, 10, -3.5, 4.8, 10.2, F | L | R);
  b.box(3.5, 0, 10, 3.9, 4.8, 10.2, F | L | R);
  if (name) nameBoard(k, name, 0, 5.0, 10.02, 7.2, 1.2);
  colors.forEach((hex, i) => {
    b.ink(hex).tex(LAY.plain).glow(glowSteady(0.7)).box(-6.6, 6.2 + i * 0.22, -12.2, 6.6, 6.4 + i * 0.22, 10.25, SIDES | T);
  });
  b.glow(0);
  // rings of light inside, where the spray comes from
  b.ink(CYAN).tex(LAY.plain).glow(glowSteady(1.1));
  for (const z of [-7, -1, 5]) {
    b.box(-3.6, 0.3, z - 0.1, -3.45, 4.7, z + 0.1, ALL);
    b.box(3.45, 0.3, z - 0.1, 3.6, 4.7, z + 0.1, ALL);
    b.box(-3.45, 4.62, z - 0.1, 3.45, 4.8, z + 0.1, ALL | D);
  }
  b.glow(0);
  // a tin of paint the size of a van on the roof, running over
  b.ink(TOMATO).drum(0, -2, 2.4, 2.4, 7.5, 10.4, 16, false);
  b.ink(0xf4f4f4).drum(0, -2, 2.45, 2.45, 8.4, 9.5, 16, false);
  b.ink(0xc9ced6).drum(0, -2, 2.55, 2.55, 10.4, 10.6, 16, true);
  b.ink(PINK).glow(glowSteady(0.5)).drum(0, -2, 2.2, 2.2, 10.6, 10.68, 16, true);
  b.box(-0.9, 7.6, 0.3, -0.2, 10.66, 0.5, ALL);
  b.box(0.5, 8.6, 0.3, 1.0, 10.66, 0.5, ALL);
  b.glow(0);
  // the till, beside the tunnel
  b.ao(0.85).light(0.4, 0.9).ink(0xfafafa).tex(LAY.splash, 7, 7).box(6.4, 0, -4, 12.5, 3.4, 4, F | B | R);
  b.ink(WHITE).tex(LAY.diner, 6, 6.8, true).box(7, 0, 4, 12, 3.4, 4.05, F);
  deck(k, 6.4, -4, 12.5, 4, 3.4, 0xfafafa, 0.3);
  k.solid(6.4, -4, 12.5, 4, 3.4);
  const fresh = k.signs.named.get("fresh");
  if (fresh) nameBoard(k, fresh, 9.4, 3.6, 3.9, 5, 1);
  drums(k, -9.5, 8, 2, 0.5, 1.1, [PINK, CYAN]);
  drums(k, -10.8, 7, 1, 0.5, 1.1, [SUN]);
  drums(k, -9.6, 6.6, 3, 0.5, 1.1, [GREEN, TOMATO, COBALT]);
}

/* -------------------------------------------------------- vault, exchange */

function vault(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("vault");
  const stone = 0xa9b4c8;
  const gold = 0xe0a83a;
  b.glow(0).cap().ao(0.8).light(0, 0).ink(0x7f8ba3).tex(LAY.brick, 6, 6).box(-19, 0, -19, 19, 3, 9, ALL);
  b.ao(0.95).ink(stone).tex(LAY.concrete, 5, 5).box(-18, 3, -18, 18, 16, 8, F);
  b.light(0.8, 0.3).ink(stone).tex(LAY.officeWin, 9, 13, true).box(-18, 3, -18, 18, 16, 8, B | L | R);
  b.light(0, 0).ink(gold).tex(LAY.plain).glow(glowSteady(0.25)).box(-18.3, 15.2, -18.3, 18.3, 16, 8.3, SIDES | D | T);
  b.glow(0).ink(stone).tex(LAY.concrete, 5, 5).box(-14, 16, -14, 14, 18.5, 4, ALL);
  b.box(-9.5, 18.5, -9.5, 9.5, 20.5, -0.5, ALL);
  b.ink(gold).tex(LAY.panel, 3, 3).glow(glowSteady(0.2)).taper(-6.5, -8, 6.5, -2, 20.5, -0.4, -5.3, 0.4, -4.7, 25);
  b.glow(0);
  k.solid(-19, -19, 19, 9, 3);
  k.solid(-18, -18, 18, 8, 16);
  k.solid(-14, -14, 14, 4, 18.5);
  // the great round door: a ring of gold, a wheel of steel
  b.ink(gold).tex(LAY.plain).glow(glowSteady(0.6));
  disc(k, 0, 7.4, 8.06, 5.6, 28);
  b.glow(0).ink(0xaab4c2).tex(LAY.panel, 3, 3);
  disc(k, 0, 7.4, 8.14, 5, 28);
  b.ink(0x6a7484).tex(LAY.plain);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.beam(Math.cos(a) * 1.2, 7.4 + Math.sin(a) * 1.2, 8.3, Math.cos(a) * 4.4, 7.4 + Math.sin(a) * 4.4, 8.3, 0.4);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box(Math.cos(a) * 4.6 - 0.22, 7.4 + Math.sin(a) * 4.6 - 0.22, 8.14, Math.cos(a) * 4.6 + 0.22, 7.4 + Math.sin(a) * 4.6 + 0.22, 8.4, ALL);
  }
  b.ink(gold).glow(glowSteady(0.4));
  disc(k, 0, 7.4, 8.36, 1.5, 16);
  b.glow(0);
  // the wicket in it, columns to either side and a lintel with the name
  doors(k, 0, 8.4, 3, 3, gold);
  b.ao(0.85).ink(0x7f8ba3).tex(LAY.concrete, 3, 3);
  for (const cx of [-14.5, -9, 9, 14.5]) {
    b.drum(cx, 10, 1, 0.9, 0, 13, 14, false);
    k.post(cx, 10, 1, 13, "post");
  }
  b.ao(1).ink(stone).box(-17, 13, 8, 17, 15.2, 11.4, ALL | D);
  if (name) nameBoard(k, name, 0, 13.45, 11.42, 9, 1.2);
  lamp(k, -14.5, 0, 11.6, SUN, 0.5, 1.2);
  lamp(k, 14.5, 0, 11.6, SUN, 0.5, 1.2);
}

function exchange(k: Kit) {
  const { b, rng } = k;
  const name = k.signs.named.get("exchange");
  const stone = 0xe6dfd0;
  const green = 0x1fae88;
  b.glow(0).cap().ao(0.82).light(0.3, 0.65).ink(stone).tex(LAY.officeWin, 8, 8.66, true).box(-20, 0, -18, 20, 13, 6, SIDES);
  deck(k, -20, -18, 20, 6, 13, stone, 0.6);
  k.solid(-20, -18, 20, 6, 13);
  // the front: six columns under a pediment, and a ticker of lights that never stops
  b.ao(0.9).light(0, 0).ink(0xf4efe4).tex(LAY.concrete, 3, 3);
  for (let i = 0; i < 6; i++) {
    const cx = -15 + i * 6;
    b.drum(cx, 8.6, 0.85, 0.75, 0.2, 10, 14, false);
    k.post(cx, 8.6, 0.85, 10, "post");
  }
  b.ao(1).box(-18, 10, 6, 18, 12.4, 10, ALL | D);
  b.taper(-18, 6, 18, 10, 12.4, -0.4, 6, 0.4, 10, 17);
  b.tex(LAY.plain);
  for (let i = 0; i < 24; i++) {
    const up = rng() < 0.55;
    b.ink(up ? GREEN : TOMATO).glow(glowBlink(1.4)).light(rng(), 0).box(-17.2 + i * 1.45, 10.5, 10, -17.2 + i * 1.45 + 1.1, 11.8, 10.1, F | L | R | T | D);
  }
  b.glow(0).light(0, 0);
  if (name) nameBoard(k, name, 0, 12.75, 10.04, 7, 1.1, stone);
  b.ink(0xd9d2c4).tex(LAY.concrete, 3, 3).box(-17, 0, 6, 17, 0.2, 11.4, T | F | L | R);
  k.solid(-17, 6, 17, 11.4, 0.2, "stairs");
  doors(k, 0, 6, 5, 4, green);
  // the tower behind: green glass, a lantern, a mast
  const y0 = 13;
  const y1 = y0 + 22 * 3.6;
  b.ao(0.92).light(0.35, 0.45).ink(green).tex(LAY.curtain, 6.6, 7.2, true).box(-10, y0, -16, 10, y1, -1, SIDES);
  k.solid(-10, -16, 10, -1, y1);
  b.ink(GREEN).tex(LAY.plain).glow(glowSteady(1)).light(0, 0).ao(1);
  for (const [ex, ez] of [
    [-10, -16],
    [10, -16],
    [10, -1],
    [-10, -1],
  ]) {
    b.box(ex - 0.25, y0, ez - 0.25, ex + 0.25, y1, ez + 0.25, SIDES);
  }
  b.glow(0).light(0.2, 1).ink(0xc8ffe8).tex(LAY.curtain, 6.6, 12, true).box(-8, y1, -14, 8, y1 + 6, -3, SIDES);
  b.light(0, 0).ink(DARK).tex(LAY.plain).box(-8.4, y1 + 6, -14.4, 8.4, y1 + 6.5, -2.6, ALL | D);
  b.ink(GRAVEL).tex(LAY.gravel, 4, 4).box(-10, y1 - 0.1, -16, 10, y1, -1, T);
  neonRim(k, -8.4, -14.4, 8.4, -2.6, y1 + 6.5, GREEN, 0.3, 1.3);
  b.ink(STEEL).tex(LAY.plain).box(-0.2, y1 + 6.5, -8.7, 0.2, y1 + 22, -8.3, SIDES);
  beacon(k, 0, y1 + 22, -8.5, 0xff2b2b, 0.7);
}

/* ------------------------------------------------- server farm and campus */

function serverfarm(k: Kit, w: number, d: number) {
  const { b, rng } = k;
  const name = k.signs.named.get("serverfarm");
  const dark = 0x2a3142;
  const hw = w / 2;
  const hd = d / 2;
  // the floor of the arena in the middle: nothing stands on it
  b.glow(0).cap().ao(1).light(0, 0).ink(0x3d4557).tex(LAY.concrete, 8, 8).box(-30, 0, -20, 30, 0.06, 20, T);
  b.ink(0xffc21a).tex(LAY.hazard, 2, 2);
  b.box(-31, 0, 20, 31, 0.07, 21, T);
  b.box(-31, 0, -21, 31, 0.07, -20, T);
  b.box(-31, 0, -20, -30, 0.07, 20, T);
  b.box(30, 0, -20, 31, 0.07, 20, T);
  // two halls of racks, east and west: dark, with rows of little lights on the side that faces the arena
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -hw + 2 : 33.5;
    const x1 = s < 0 ? -33.5 : hw - 2;
    const inner = s < 0 ? x1 : x0;
    b.glow(0).ao(0.8).light(0, 0).ink(dark).tex(LAY.panel, 4, 3).box(x0, 0, -hd + 2, x1, 9, hd - 8, SIDES);
    deck(k, x0, -hd + 2, x1, hd - 8, 9, dark, 0.5);
    b.ink(0xc3c8d0).tex(LAY.panel, 2, 2).cap(LAY.corrugated, 0x3a4050);
    for (let z = -hd + 6; z < hd - 12; z += 6.5) {
      b.box(x0 + 3, 9, z, x0 + 7.5, 10.6, z + 4);
      b.box(x1 - 7.5, 9, z, x1 - 3, 10.6, z + 4);
    }
    b.cap().tex(LAY.plain);
    for (let z = -hd + 4; z < hd - 9; z += 1.6) {
      for (const y of [2, 4.4, 6.8]) {
        b.ink(rng() < 0.7 ? GREEN : CYAN).glow(glowBlink(1.5)).light(rng(), 0);
        b.box(inner + s * -0.06 - 0.03, y, z, inner + s * -0.06 + 0.03, y + 0.3, z + 0.5, ALL);
      }
    }
    b.light(0, 0).ink(CYAN).glow(glowSteady(0.9));
    for (let z = -hd + 7; z < hd - 9; z += 8) b.box(inner - 0.07, 0.4, z, inner + 0.07, 8.4, z + 0.25, ALL);
    b.glow(0);
    neonRim(k, x0, -hd + 2, x1, hd - 8, 9.5, CYAN, 0.16, 1);
    if (name) nameBoard(k, name, (x0 + x1) / 2, 5.6, hd - 7.98, 10, 1.1);
    k.solid(x0, -hd + 2, x1, hd - 8, 9.5);
    // flood lights at the corners of the arena
    flood(k, s * 32, 21.8, 13, 0, 0, 3);
    flood(k, s * 32, -21.8, 13, 0, 0, 3);
    fence(k, s < 0 ? -hw + 1 : hw - 1, hd - 8, s < 0 ? -hw + 1 : hw - 1, hd - 1.5);
  }
  // cooling towers along the back, with a pipe run in front of them
  for (const cx of [-24, -8, 8, 24]) {
    b.ao(0.82).light(0, 0).ink(0xd9d6cf).tex(LAY.concrete, 5, 5).drum(cx, -hd + 6, 4.1, 3, 0, 7, 18, false);
    b.ao(1).drum(cx, -hd + 6, 3, 3.5, 7, 11, 18, false);
    b.ink(0x5a606c).tex(LAY.plain).drum(cx, -hd + 6, 3.55, 3.55, 11, 11.25, 18, false);
    b.ink(CYAN).glow(glowSteady(0.5)).drum(cx, -hd + 6, 3.3, 3.3, 10.6, 10.7, 18, true);
    b.glow(0);
    k.post(cx, -hd + 6, 4.1, 11.25, "building");
  }
  b.ink(STEEL).tex(LAY.plain).beam(-33.5, 6.5, -hd + 10.8, 33.5, 6.5, -hd + 10.8, 0.5);
  b.ink(TOMATO).beam(-33.5, 5.7, -hd + 10.8, 33.5, 5.7, -hd + 10.8, 0.3);
  for (const px of [-16, 0, 16]) {
    b.ink(STEEL).box(px - 0.15, 0, -hd + 10.65, px + 0.15, 6.5, -hd + 10.95, SIDES);
    k.post(px, -hd + 10.8, 0.25, 6.5, "post");
  }
  // the fence, and the gate in the middle of the front
  fence(k, -hw + 1, -hd + 1, hw - 1, -hd + 1);
  fence(k, -hw + 1, hd - 1.5, -6, hd - 1.5);
  fence(k, 6, hd - 1.5, hw - 1, hd - 1.5);
  for (const gx of [-6, 6]) {
    b.ink(0xffc21a).tex(LAY.hazard, 1.2, 1.2).box(gx - 0.5, 0, hd - 2, gx + 0.5, 5, hd - 1, ALL);
    k.solid(gx - 0.5, hd - 2, gx + 0.5, hd - 1, 5);
    lamp(k, gx, 5, hd - 1.5, CYAN, 0.5, 1.4);
  }
  b.ink(dark).tex(LAY.panel, 3, 3).box(-6.5, 5, hd - 1.9, 6.5, 6.5, hd - 1.1, ALL | D);
  if (name) nameBoard(k, name, 0, 5.2, hd - 1.08, 8.4, 1.3);
  // the gate house
  b.ao(0.85).light(0.4, 0.9).ink(WHITE).tex(LAY.diner, 5, 6.4, true).box(8.5, 0, hd - 7.5, 13.5, 3.2, hd - 3, SIDES);
  b.ao(1).light(0, 0).ink(VIOLET).tex(LAY.plain).box(8.1, 3.2, hd - 7.9, 13.9, 3.6, hd - 2.6, ALL | D);
  k.solid(8.5, hd - 7.5, 13.5, hd - 3, 3.6);
}

function campus(k: Kit, w: number, d: number) {
  const { b } = k;
  const name = k.signs.named.get("campus");
  const hw = w / 2;
  const hd = d / 2;
  const glass = 0x6aa0e8;
  b.glow(0).cap().ao(1).light(0, 0).ink(LAWN).tex(LAY.hedge, 7, 7).box(-hw, 0, -hd, hw, 0.08, hd, T);
  b.ink(0xe2ddd2).tex(LAY.concrete, 3, 3).box(-3, 0, 17, 3, 0.1, hd, T);
  // two blocks of glass in white frames, a long low bar behind, and a bridge of glass between the blocks
  const block = (x0: number, x1: number, floors: number, seed: number) => {
    const H = floors * 4.2;
    b.glow(0).ao(0.85).light(seed, 0.5).ink(glass).tex(LAY.techGlass, 6.4, 8.4, true).box(x0 + 0.6, 0, -26, x1 - 0.6, H, 12, SIDES);
    b.ao(1).light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4);
    b.box(x0, H, -26.6, x1, H + 0.6, 12.6, ALL | D);
    b.box(x0, 0, -26.6, x0 + 0.6, H, 12.6, ALL);
    b.box(x1 - 0.6, 0, -26.6, x1, H, 12.6, ALL);
    for (let f = 1; f < floors; f++) b.box(x0 + 0.6, f * 4.2 - 0.25, 11.4, x1 - 0.6, f * 4.2 + 0.25, 12.3, F | T | D);
    solar(k, x0 + 2, -24, x1 - 2, 8, H + 0.6);
    b.ink(VIOLET).tex(LAY.plain).box(x0 - 0.5, 0, 12.6, x0 + 0.7, H + 3, 13.6, ALL);
    b.glow(glowSteady(1)).box(x0 - 0.55, 0.4, 13.6, x0 - 0.3, H + 2.6, 13.66, ALL);
    b.glow(0);
    k.solid(x0, -26.6, x1, 12.6, H + 0.6);
  };
  block(-hw + 4, -30, 3, 0.2);
  block(30, hw - 4, 4, 0.6);
  b.ao(0.85).light(0.9, 0.5).ink(WHITE).tex(LAY.ribbon, 6.4, 8.4, true).box(-30, 0, -28, 30, 8.4, -18, SIDES);
  deck(k, -30, -28, 30, -18, 8.4, WHITE, 0.5);
  solar(k, -26, -27, 26, -19, 8.4);
  k.solid(-30, -28, 30, -18, 8.4);
  b.ao(1).light(0.4, 0.95).ink(mixHex(VIOLET, 0xffffff, 0.45)).tex(LAY.atrium, 5, 6, true).box(-30, 8.4, -7, 30, 11.4, -3, F | B);
  b.light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4).box(-30, 11.4, -7.3, 30, 11.8, -2.7, ALL | D);
  b.box(-30, 8, -7.3, 30, 8.4, -2.7, ALL | D);
  for (const px of [-15, 15]) {
    b.box(px - 0.35, 0, -5.35, px + 0.35, 8, -4.65, SIDES);
    k.post(px, -5, 0.5, 8, "post");
  }
  // the rotunda in the middle of the lawn: a drum of glass under a floating ring
  b.ao(0.85).light(0.1, 0.95).ink(0x9fd8ff).tex(LAY.atrium, 4.7, 9, true).drum(0, 6, 9, 9, 0, 9, 24, false);
  b.ao(1).light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4).drum(0, 6, 11, 11, 9, 9.8, 24, true);
  b.drum(0, 6, 11, 10.2, 8.6, 9, 24, false);
  b.drum(0, 6, 7, 2.5, 9.8, 12.6, 24, true);
  b.ink(STEEL).tex(LAY.plain).box(-0.15, 12.6, 5.85, 0.15, 19, 6.15, SIDES);
  lamp(k, 0, 19, 6, VIOLET, 0.9, 1.6);
  neonRim(k, -7.8, -1.8, 7.8, 13.8, 9.8, VIOLET, 0.12, 1);
  k.post(0, 6, 9, 9.8, "building");
  // a low wall with the name, three flags, a heap of coloured cubes, and trees
  b.ink(WHITE).tex(LAY.panel, 4, 4).box(6, 0, 26.6, 17, 1.9, 27.4, ALL);
  k.solid(6, 26.6, 17, 27.4, 1.9);
  if (name) nameBoard(k, name, 11.5, 0.4, 27.4, 9, 1.2);
  const flags = [VIOLET, CYAN, SUN];
  flags.forEach((hex, i) => {
    const fx = -9 - i * 3;
    b.ink(STEEL).tex(LAY.plain).box(fx - 0.07, 0, 26.93, fx + 0.07, 9, 27.07, SIDES);
    b.ink(hex).quad(fx + 0.07, 7, 27, fx + 2.4, 7.2, 27, fx + 2.4, 8.7, 27, fx + 0.07, 8.9, 27);
    b.quad(fx + 2.4, 7.2, 27, fx + 0.07, 7, 27, fx + 0.07, 8.9, 27, fx + 2.4, 8.7, 27);
    k.post(fx, 27, 0.15, 9, "post");
  });
  const cubes: [number, number, number, number, number][] = [
    [-22, 21, 0, 2.6, VIOLET],
    [-19.2, 21.6, 0, 2.2, CYAN],
    [-21, 21.2, 2.6, 2, SUN],
  ];
  for (const [cx, cz, cy, s, hex] of cubes) {
    b.ao(cy === 0 ? 0.85 : 1).ink(hex).tex(LAY.plain).box(cx - s / 2, cy, cz - s / 2, cx + s / 2, cy + s, cz + s / 2);
    if (cy === 0) k.solid(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, s, "crate");
  }
  for (const tx of [-26, -14, 21, 27]) tree(k, tx, 16 + (tx % 5), 6.5, 0);
  for (const tx of [-24, 24]) tree(k, tx, 29, 6, 0);
}

/* -------------------------------------------------------------------- lab */

function lab(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("lab");
  const glass = 0x5fc0a8;
  const H = 8.4;
  b.glow(0).cap().ao(0.85).light(0.5, 0.55).ink(glass).tex(LAY.techGlass, 6.4, 8.4, true).box(-17.4, 0.5, -17.4, 17.4, H, 1.4, SIDES);
  b.ao(1).light(0, 0).ink(0xffc21a).tex(LAY.hazard, 1.5, 1.5).box(-18, 0, -18, 18, 0.5, 2, SIDES | T);
  b.ink(WHITE).tex(LAY.panel, 4, 4).box(-18, H, -18, 18, H + 0.6, 2, ALL | D);
  b.box(-18, 0.5, -18, -17.4, H, 2, ALL);
  b.box(17.4, 0.5, -18, 18, H, 2, ALL);
  k.solid(-18, -18, 18, 2, H + 0.6);
  // the dome on the roof, with a ring of green light where it sits
  const y = H + 0.6;
  b.ink(WHITE).tex(LAY.panel, 3, 3);
  b.drum(0, -8, 9, 8.3, y, y + 2.8, 24, false);
  b.drum(0, -8, 8.3, 6.2, y + 2.8, y + 5.4, 24, false);
  b.drum(0, -8, 6.2, 3.2, y + 5.4, y + 7.2, 24, false);
  b.drum(0, -8, 3.2, 0.2, y + 7.2, y + 8, 24, false);
  b.ink(GREEN).tex(LAY.plain).glow(glowSteady(1)).drum(0, -8, 9.08, 9.08, y + 0.1, y + 0.45, 24, false);
  b.box(-0.5, y + 0.5, 0.2, 0.5, y + 6.6, 0.4, ALL);
  b.glow(0);
  k.post(0, -8, 9, y + 8, "building");
  // three flues with glowing tips, a dish, and two tanks outside
  for (const [fx, fz] of [
    [13, -15],
    [15.2, -12.4],
    [11.4, -12],
  ]) {
    b.ink(STEEL).tex(LAY.plain).drum(fx, fz, 0.5, 0.5, y, y + 6.5, 10, false);
    b.ink(GREEN).glow(glowSteady(1.4)).drum(fx, fz, 0.55, 0.55, y + 6.5, y + 6.9, 10, true);
    b.glow(0);
  }
  dish(k, -13, y, -3, 1.6, 0.8);
  for (const tx of [-14.5, -11]) {
    b.ao(0.85).ink(0xf2f2f2).tex(LAY.panel, 3, 3).drum(tx, 8.5, 1.5, 1.5, 0, 3.6, 14, false);
    b.ao(1).ink(0xffc21a).tex(LAY.hazard, 1, 1).drum(tx, 8.5, 1.53, 1.53, 1.4, 2.2, 14, false);
    b.ink(0xdfe3e8).tex(LAY.plain).drum(tx, 8.5, 1.5, 0.4, 3.6, 4.3, 14, true);
    k.post(tx, 8.5, 1.5, 4.3, "building");
  }
  // the airlock: a hall of glass, and the way in
  b.ao(0.9).light(0.2, 1).ink(0xd8fff0).tex(LAY.atrium, 4, 8.4, true).box(-4.4, 0, 2, 4.4, 4.2, 7, F | L | R);
  b.light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4).box(-4.8, 4.2, 1.6, 4.8, 4.7, 7.4, ALL | D);
  neonRim(k, -4.8, 1.6, 4.8, 7.4, 4.7, GREEN, 0.12, 1.1);
  doors(k, 0, 7, 3, 3, GREEN);
  k.solid(-4.4, 2, -1.7, 7, 4.7);
  k.solid(1.7, 2, 4.4, 7, 4.7);
  if (name) nameBoard(k, name, 0, 5.1, 7.2, 6.4, 1.2);
}

/* ------------------------------------------------------------- radio mast */

function mast(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("mast");
  const H = 110;
  const half = (y: number) => 0.8 + (5.5 - 0.8) * Math.pow(1 - y / H, 1.25);
  const sections = 11;
  b.glow(0).cap().ao(1).light(0, 0).tex(LAY.plain);
  for (let i = 0; i < sections; i++) {
    const y0 = (H * i) / sections;
    const y1 = (H * (i + 1)) / sections;
    const h0 = half(y0);
    const h1 = half(y1);
    const t = 0.5 - i * 0.025;
    b.ink(i % 2 ? 0xf4f4f4 : 0xe2342a);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      b.beam(sx * h0, y0, sz * h0, sx * h1, y1, sz * h1, t);
      // the ring at the head of the section, and a brace across each face
      b.beam(sx * h1, y1, sz * h1, -sz * h1, y1, sx * h1, t * 0.6);
      b.beam(sx * h0, y0, sz * h0, -sz * h1, y1, sx * h1, t * 0.5);
    }
  }
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    b.ink(0xcfc8ba).tex(LAY.concrete, 2, 2).box(sx * 5.5 - 0.9, 0, sz * 5.5 - 0.9, sx * 5.5 + 0.9, 0.8, sz * 5.5 + 0.9);
    k.solid(sx * 5.5 - 0.9, sz * 5.5 - 0.9, sx * 5.5 + 0.9, sz * 5.5 + 0.9, 0.8);
    for (const y of [40, 80]) beacon(k, sx * half(y), y, sz * half(y), 0xff2b2b, 0.7);
  }
  // platforms with dishes, and the needle at the top with its lamp
  for (const y of [60, 90]) {
    const r = half(y) + 1.2;
    b.ink(STEEL).tex(LAY.corrugated, 1, 1).box(-r, y, -r, r, y + 0.25, r, ALL | D);
    dish(k, r - 0.4, y + 0.25, 0, 1.3, 1.57);
    dish(k, -r + 0.4, y + 0.25, 0, 1.3, -1.57);
    dish(k, 0, y + 0.25, r - 0.4, 1.1, 0);
  }
  b.ink(0xf4f4f4).tex(LAY.plain).box(-0.25, H, -0.25, 0.25, H + 14, 0.25, SIDES);
  beacon(k, 0, H + 14, 0, 0xff2b2b, 1);
  beacon(k, 0, H, 0.6, 0xff2b2b, 0.7);
  // the hut, its fence, and the name by the gate
  b.ao(0.85).ink(WHITE).tex(LAY.panel, 3, 3).box(7.5, 0, -13, 13.5, 3.2, -7.5, SIDES);
  deck(k, 7.5, -13, 13.5, -7.5, 3.2, WHITE, 0.3);
  b.ink(TOMATO).tex(LAY.wood, 0.6, 2.2).box(9, 0, -7.5, 10.2, 2.3, -7.42);
  dish(k, 12, 3.2, -11, 1, 2.4);
  k.solid(7.5, -13, 13.5, -7.5, 3.2);
  if (name) nameBoard(k, name, 10.5, 2.45, -7.48, 5.4, 1);
  fence(k, -15, -15, 15, -15);
  fence(k, -15, -15, -15, 15);
  fence(k, 15, -15, 15, 15);
  fence(k, -15, 15, -4, 15);
  fence(k, 4, 15, 15, 15);
}

/* ------------------------------------------------------ academy and villa */

function academy(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("academy");
  const brick = 0xb5533c;
  const stone = 0xe6dfd0;
  const slate = 0x55627a;
  const H = 4 + 2 * 3.6;
  b.glow(0).cap().ao(0.82).light(0.3, 0.45).ink(brick).tex(LAY.brickWin, 6.6, 8, true).box(-20, 0, -16, 20, 4, 2, SIDES);
  b.ao(1).tex(LAY.brickWin, 6.6, 7.2, true).box(-20, 4, -16, 20, H, 2, SIDES);
  b.light(0, 0).ink(slate).tex(LAY.tiles, 1.6, 1.6).gable(-20, -16, 20, 2, H, H + 4.4, true, 0.5);
  b.ink(brick).tex(LAY.brick, 2.4, 2.4).gableEnds(-20, -16, 20, 2, H, H + 4.4, true);
  k.solid(-20, -16, 20, 2, H + 4.4);
  // a wing forward at each end, with its gable to the street
  for (const x0 of [-20, 12]) {
    b.ao(0.82).light(0.7, 0.45).ink(brick).tex(LAY.brickWin, 8, 7.47, true).box(x0, 0, 2, x0 + 8, H, 9, F | L | R);
    b.ao(1).light(0, 0).ink(slate).tex(LAY.tiles, 1.6, 1.6).gable(x0, -4, x0 + 8, 9, H, H + 3.2, false, 0.45);
    b.ink(brick).tex(LAY.brick, 2.4, 2.4).gableEnds(x0, -4, x0 + 8, 9, H, H + 3.2, false);
    b.ink(stone).tex(LAY.plain).box(x0 - 0.1, 3.85, 2, x0 + 8.1, 4.15, 9.1, F | L | R | T | D);
    k.solid(x0, 2, x0 + 8, 9, H + 3.2);
  }
  // the clock tower over the door
  const T0 = 25;
  b.ao(0.85).ink(brick).tex(LAY.brick, 2.4, 2.4).box(-3.5, 0, 0, 3.5, T0, 7, SIDES);
  b.ao(1).ink(stone).tex(LAY.plain);
  for (const y of [11, 16.5, T0 - 0.4]) b.box(-3.7, y, -0.2, 3.7, y + 0.4, 7.2, SIDES | T | D);
  for (const [ex, ez] of [
    [-3.5, 7],
    [3.5, 7],
    [-3.5, 0],
    [3.5, 0],
  ]) {
    b.box(ex - 0.35, 0, ez - 0.35, ex + 0.35, T0, ez + 0.35, SIDES);
  }
  b.ink(stone);
  disc(k, 0, 20.6, 7.06, 2.5, 24);
  b.ink(0xfff6dc).glow(glowSteady(0.7));
  disc(k, 0, 20.6, 7.12, 2.15, 24);
  b.glow(0).ink(DARK);
  b.beam(0, 20.6, 7.2, 0, 22.3, 7.2, 0.16);
  b.beam(0, 20.6, 7.2, 1.1, 20.0, 7.2, 0.2);
  b.ink(0x24242c).box(-1.2, 12.4, 7, 1.2, 15.4, 7.06, F);
  b.ink(0x3f9a8a).tex(LAY.panel, 2, 2).taper(-3.9, -0.4, 3.9, 7.4, T0, -0.2, 3.3, 0.2, 3.7, T0 + 8);
  b.ink(STEEL).tex(LAY.plain).box(-0.08, T0 + 8, 3.42, 0.08, T0 + 12, 3.58, SIDES);
  b.ink(SUN).quad(0.08, T0 + 10.4, 3.5, 2, T0 + 10.6, 3.5, 2, T0 + 11.7, 3.5, 0.08, T0 + 11.9, 3.5);
  b.quad(2, T0 + 10.6, 3.5, 0.08, T0 + 10.4, 3.5, 0.08, T0 + 11.9, 3.5, 2, T0 + 11.7, 3.5);
  k.solid(-3.5, 0, 3.5, 7, T0);
  b.ink(stone).tex(LAY.concrete, 2, 2).box(-2.6, 0, 7, 2.6, 4.6, 7.5, F | L | R | T);
  doors(k, 0, 7.5, 3, 3.3, SUN);
  if (name) nameBoard(k, name, 0, 4.9, 7.02, 6.6, 1.1);
  b.ink(0xd9d2c4).box(-3, 0, 7.5, 3, 0.2, 10, T | F | L | R);
  k.solid(-3, 7.5, 3, 10, 0.2, "stairs");
  // the yard: a low wall with lamps on its pillars, and two trees
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -22.5 : 5;
    const x1 = s < 0 ? -5 : 22.5;
    b.ao(0.85).ink(brick).tex(LAY.brick, 2.4, 2.4).box(x0, 0, 22, x1, 1.2, 22.5, ALL);
    k.solid(x0, 22, x1, 22.5, 1.2, "wall");
    const px = s < 0 ? -5 : 5;
    b.ao(1).ink(stone).tex(LAY.concrete, 2, 2).box(px - 0.5, 0, 21.8, px + 0.5, 2.4, 22.7, ALL);
    lamp(k, px, 2.4, 22.25, 0xffe2a0, 0.55, 1.3);
    tree(k, s * 15, 15.5, 7, 0);
  }
}

function villa(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("villa");
  const white = 0xfafafa;
  b.glow(0).cap().ao(1).light(0, 0).ink(LAWN).tex(LAY.hedge, 6, 6).box(-23, 0, -23, 23, 0.08, 23, T);
  // the garden wall, open at the gate
  const wall = (x0: number, z0: number, x1: number, z1: number) => {
    b.ao(0.85).ink(white).tex(LAY.plain).box(x0, 0, z0, x1, 1.7, z1, ALL);
    b.ao(1).ink(0xc9b79a).box(x0 - 0.05, 1.7, z0 - 0.05, x1 + 0.05, 1.85, z1 + 0.05, ALL);
    k.solid(x0, z0, x1, z1, 1.85, "wall");
  };
  wall(-23.5, -23.5, 23.5, -23);
  wall(-23.5, -23, -23, 23);
  wall(23, -23, 23.5, 23);
  wall(-23.5, 23, -5, 23.5);
  wall(5, 23, 23.5, 23.5);
  for (const px of [-5, 5]) {
    b.ink(white).box(px - 0.5, 0, 22.8, px + 0.5, 2.6, 23.7, ALL);
    lamp(k, px, 2.6, 23.25, 0xffe2a0, 0.5, 1.3);
  }
  if (name) nameBoard(k, name, 12, 0.42, 23.5, 8, 1.1);
  // the house: a long low room of glass, and a white box laid across it that hangs out over the terrace
  b.ao(0.85).light(0.3, 0.9).ink(0xbfe8f8).tex(LAY.atrium, 4.4, 7.2, true).box(-16, 0, -16, 6, 3.6, -2, F | R);
  b.light(0, 0).ink(white).tex(LAY.panel, 4, 4).box(-16, 0, -16, 6, 3.6, -2, B | L);
  b.ao(1).box(-16.6, 3.6, -16.6, 6.6, 3.95, -1.2, ALL | D);
  k.solid(-16, -16, 6, -2, 3.95);
  b.light(0.7, 0.7).ink(white).tex(LAY.ribbon, 6, 7.5, true).box(-8, 3.95, -14, 17, 7.7, -4, F | B);
  b.light(0, 0).tex(LAY.panel, 4, 4).box(-8, 3.95, -14, 17, 7.7, -4, L | R | D);
  b.box(-8.6, 7.7, -14.6, 17.6, 8.05, -3.4, ALL | D);
  for (const pz of [-13, -5]) {
    b.ink(0xdfe3e8).tex(LAY.plain).box(16.2, 0, pz - 0.2, 16.6, 3.95, pz + 0.2, SIDES);
    k.post(16.4, pz, 0.3, 3.95, "post");
  }
  b.ink(0x8a8478).tex(LAY.brick, 3, 3).box(-13, 0, -10, -10.6, 10, -7.6);
  k.solid(6, -14, 17, -4, 8.05);
  // the terrace, the pool (lit from below), loungers and a parasol, palms
  b.ink(0xb8824a).tex(LAY.wood, 1.6, 1.6).box(-16, 0, -2, 8, 0.14, 5, T | F | L | R);
  b.ink(white).tex(LAY.plain).box(8.4, 0, 0.4, 20.6, 0.2, 13.6, T | SIDES);
  b.light(0, 0).ink(0x30d8f0).tex(LAY.atrium, 4, 4).glow(glowSteady(0.3)).box(9, 0.2, 1, 20, 0.22, 13, T);
  b.glow(0).ink(white).tex(LAY.plain);
  for (const lx of [-3, 0]) {
    b.box(lx - 0.45, 0.14, 1.4, lx + 0.45, 0.5, 3.4);
    b.box(lx - 0.45, 0.5, 1.4, lx + 0.45, 1, 1.7);
  }
  b.ink(STEEL).box(-5.06, 0.14, 2.94, -4.94, 2.6, 3.06, SIDES);
  b.ink(TOMATO).tex(LAY.stripes, 1, 2).drum(-5, 3, 1.9, 0.1, 2.3, 3, 10, false);
  tree(k, 20.5, 18, 8, 2);
  tree(k, -19.5, 16, 7, 2);
  tree(k, -20, -19.5, 7.5, 2);
  tree(k, 20, -19, 8.5, 2);
  tree(k, 14, 19.5, 6.5, 2);
}

/* ------------------------------------------------------------ Warehouse 7 */

function warehouse(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("warehouse");
  const hex = 0x5f8fbd;
  b.glow(0).cap().ao(0.8).light(0, 0).ink(0x8f4a3a).tex(LAY.brick, 2.4, 2.4).box(-20.1, 0, -20.1, 20.1, 1.4, 6.1, ALL);
  b.ao(1).ink(hex).tex(LAY.corrugated, 2.4, 4).box(-20, 1.4, -20, 20, 8, 6, SIDES);
  // a barrel roof: an arc of sheeting from wall to wall
  const segs = 12;
  const px = (i: number) => -20 * Math.cos((i / segs) * Math.PI);
  const py = (i: number) => 8 + 5.5 * Math.sin((i / segs) * Math.PI);
  for (let i = 0; i < segs; i++) {
    b.ink(i % 2 ? mulHex(hex, 0.9) : mulHex(hex, 0.8)).tex(LAY.corrugated, 2.4, 4);
    b.quad(px(i), py(i), 6.3, px(i + 1), py(i + 1), 6.3, px(i + 1), py(i + 1), -20.3, px(i), py(i), -20.3);
    b.ink(hex);
    b.tri(0, 8, 6, px(i + 1), py(i + 1), 6, px(i), py(i), 6);
    b.tri(0, 8, -20, px(i), py(i), -20, px(i + 1), py(i + 1), -20);
  }
  b.ink(0xdfe3e8).tex(LAY.panel, 2, 2).box(-1, 13.3, -18, 1, 14.1, 4, ALL);
  // the great door, and the name over it
  b.ink(SUN).tex(LAY.roller, 4, 4).box(-4.6, 0, 6, 4.6, 6.4, 6.16, F | L | R | T);
  b.ink(0xffc21a).tex(LAY.hazard, 1.4, 1.4).box(-5.2, 0, 6, -4.6, 6.8, 6.22, F | L | R | T);
  b.box(4.6, 0, 6, 5.2, 6.8, 6.22, F | L | R | T);
  b.box(-5.2, 6.4, 6, 5.2, 6.8, 6.22, F | T | D);
  if (name) nameBoard(k, name, 0, 7.4, 6.02, 12, 1.1);
  lamp(k, -6.4, 5.4, 6.2, 0xfff2d0, 0.4, 1.4);
  lamp(k, 6.4, 5.4, 6.2, 0xfff2d0, 0.4, 1.4);
  k.solid(-20, -20, 20, 6, 13.5);
  // containers left out on the apron
  const boxes: [number, number, number, number][] = [
    [-18, 0, 0xe2472e, 14],
    [-18, 2.59, 0x1ca3a3, 14],
    [-15.4, 0, 0xf5b400, 14],
    [17, 0, 0x2b5bd6, 14],
  ];
  for (const [cx, cy, paintHex, cz] of boxes) {
    b.ao(cy === 0 ? 0.85 : 1).ink(paintHex).tex(LAY.container, 3.05, 2.59).cap(LAY.corrugated, mulHex(paintHex, 0.8)).box(cx - 1.22, cy, cz - 6.1, cx + 1.22, cy + 2.56, cz + 6.1);
  }
  b.cap();
  k.solid(-19.22, 7.9, -16.78, 20.1, 5.18, "container");
  k.solid(-16.62, 7.9, -14.18, 20.1, 2.59, "container");
  k.solid(15.78, 7.9, 18.22, 20.1, 2.59, "container");
  cratePile(k, 9, 9);
}

/* ------------------------------------------------------------------ arena */

function arena(k: Kit, w: number, d: number) {
  const { b } = k;
  const name = k.signs.named.get("arena");
  const cz = -3;
  const A = w / 2 - 5;
  const Bz = d / 2 - 6;
  const a = A - 21;
  const bz = Bz - 15;
  const segs = 36;
  const HI = 17;
  const LO = 1.6;
  const ox = (t: number) => A * Math.cos(t);
  const oz = (t: number) => cz + Bz * Math.sin(t);
  const ix = (t: number) => a * Math.cos(t);
  const iz = (t: number) => cz + bz * Math.sin(t);
  b.glow(0).cap().light(0, 0);
  // the pitch, mown in stripes, with a goal at each end
  for (let i = 0; i < 10; i++) {
    b.ao(1).ink(i % 2 ? 0x4fae54 : 0x66c264).tex(LAY.hedge, 6, 6).box(-30 + i * 6, 0, cz - 14, -24 + i * 6, 0.08, cz + 14, T);
  }
  b.ink(0xf4f4f4).tex(LAY.plain);
  for (const s of [-1, 1]) {
    b.box(s * 30 - 0.08, 0, cz - 3.7, s * 30 + 0.08, 2.5, cz - 3.54, SIDES);
    b.box(s * 30 - 0.08, 0, cz + 3.54, s * 30 + 0.08, 2.5, cz + 3.7, SIDES);
    b.box(s * 30 - 0.08, 2.42, cz - 3.7, s * 30 + 0.08, 2.58, cz + 3.7, ALL | D);
    k.post(s * 30, cz - 3.62, 0.12, 2.5, "post");
    k.post(s * 30, cz + 3.62, 0.12, 2.5, "post");
  }
  // the bowl: a ring of stands, open towards the door
  const gap = 0.24;
  for (let i = 0; i < segs; i++) {
    const t0 = (i / segs) * Math.PI * 2;
    const t1 = ((i + 1) / segs) * Math.PI * 2;
    const tm = (t0 + t1) / 2;
    if (Math.abs(tm - Math.PI / 2) < gap) continue;
    b.ao(1).light(0, 0).ink(0xffffff).tex(LAY.seats, 6, 6).quad(ix(t0), LO, iz(t0), ix(t1), LO, iz(t1), ox(t1), HI, oz(t1), ox(t0), HI, oz(t0));
    b.ao(0.85).light(i / segs, 0.6).ink(0xe4e8ee).tex(LAY.fins, 9, 19, true).wall(ox(t1), oz(t1), ox(t0), oz(t0), 0, HI + 2);
    b.ao(1).light(0, 0).ink(i % 3 === 0 ? SUN : i % 3 === 1 ? TOMATO : 0x2b5bd6).tex(LAY.plain).wall(ix(t0), iz(t0), ix(t1), iz(t1), 0, LO);
    // the roof: white above, grey below, hanging out over the back rows
    const mx0 = ox(t0) + (ix(t0) - ox(t0)) * 0.5;
    const mz0 = oz(t0) + (iz(t0) - oz(t0)) * 0.5;
    const mx1 = ox(t1) + (ix(t1) - ox(t1)) * 0.5;
    const mz1 = oz(t1) + (iz(t1) - oz(t1)) * 0.5;
    b.ink(WHITE).tex(LAY.panel, 4, 4).quad(mx0, HI + 5.5, mz0, mx1, HI + 5.5, mz1, ox(t1), HI + 2, oz(t1), ox(t0), HI + 2, oz(t0));
    b.ink(0xaab0bc).quad(mx1, HI + 5.5, mz1, mx0, HI + 5.5, mz0, ox(t0), HI + 2, oz(t0), ox(t1), HI + 2, oz(t1));
    b.ink(SUN).tex(LAY.plain).glow(glowSteady(0.9)).beam(mx0, HI + 5.4, mz0, mx1, HI + 5.4, mz1, 0.3);
    b.glow(0);
    // the ends of the stands at the gate
    for (const [t, open] of [
      [t0, Math.abs(t0 - Math.PI / 2) < gap + 0.1],
      [t1, Math.abs(t1 - Math.PI / 2) < gap + 0.1],
    ] as [number, boolean][]) {
      if (!open) continue;
      b.ink(0xe4e8ee).tex(LAY.concrete, 4, 4);
      b.quad(ix(t), 0, iz(t), ox(t), 0, oz(t), ox(t), HI + 2, oz(t), ix(t), LO, iz(t));
      b.quad(ox(t), 0, oz(t), ix(t), 0, iz(t), ix(t), LO, iz(t), ox(t), HI + 2, oz(t));
    }
    // three blocks from the front row to the back: nobody walks through a stand
    for (let s = 0; s < 3; s++) {
      const f0 = s / 3;
      const f1 = (s + 1) / 3;
      const xs = [ix(t0) + (ox(t0) - ix(t0)) * f0, ix(t1) + (ox(t1) - ix(t1)) * f0, ix(t0) + (ox(t0) - ix(t0)) * f1, ix(t1) + (ox(t1) - ix(t1)) * f1];
      const zs = [iz(t0) + (oz(t0) - iz(t0)) * f0, iz(t1) + (oz(t1) - iz(t1)) * f0, iz(t0) + (oz(t0) - iz(t0)) * f1, iz(t1) + (oz(t1) - iz(t1)) * f1];
      k.solid(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), LO + (HI - LO) * f1 + (s === 2 ? 2 : 0));
    }
  }
  // the gate: two towers and a beam with the name
  const gz = cz + Bz;
  for (const gx of [-10.5, 10.5]) {
    b.ao(0.85).light(0.3, 0.7).ink(0xe4e8ee).tex(LAY.fins, 6, 12, true).box(gx - 2, 0, gz - 3, gx + 2, 13, gz + 1.5, SIDES);
    b.ao(1).light(0, 0).ink(SUN).tex(LAY.plain).box(gx - 2.2, 13, gz - 3.2, gx + 2.2, 13.6, gz + 1.7, ALL | D);
    k.solid(gx - 2, gz - 3, gx + 2, gz + 1.5, 13.6);
    lamp(k, gx, 13.6, gz - 0.75, SUN, 0.9, 1.6);
  }
  b.ink(0x2b3142).tex(LAY.panel, 4, 4).box(-8.5, 8.6, gz - 1.5, 8.5, 12.2, gz + 0.5, ALL | D);
  if (name) nameBoard(k, name, 0, 9.4, gz + 0.52, 15, 1.5);
  neonRim(k, -8.5, gz - 1.5, 8.5, gz + 0.5, 12.2, SUN, 0.2, 1.3);
  // flood lights on four masts, and a score board over the far end
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) flood(k, sx * (A + 1.5), cz + sz * (Bz - 1), 33, 0, cz, 6);
  const board = k.board();
  b.ink(DARK).tex(LAY.plain).box(-8.4, HI + 2, cz - Bz + 2.2, 8.4, HI + 11.2, cz - Bz + 2.8, ALL | D);
  b.sign(board.layer, board.v0, board.v1, -8, cz - Bz + 2.82, 8, cz - Bz + 2.82, HI + 2.8, HI + 10.8, 1.1);
  neonRim(k, -8.4, cz - Bz + 2.2, 8.4, cz - Bz + 2.8, HI + 11.2, CYAN, 0.2, 1.2);
}

/* ------------------------------------------------------------ Grand Hotel */

function hotel(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("hotel");
  const cream = 0xffe6cc;
  const roof = 0x2fb8a8;
  const gold = 0xe0a83a;
  const block = (x0: number, z0: number, x1: number, z1: number, floors: number, seed: number) => {
    const H = 5 + floors * 3.3;
    const bays = Math.round((x1 - x0) / 3.6);
    b.glow(0).cap().ao(0.82).light(seed, 0.95).ink(0xfff0d8).tex(LAY.atrium, 4.4, 10, true).box(x0 + 0.3, 0, z0 + 0.3, x1 - 0.3, 5, z1 - 0.3, SIDES);
    b.ao(0.95).light(seed, 0.5).ink(cream).tex(LAY.hotelWin, ((x1 - x0) / bays) * 2, 6.6, true).box(x0, 5, z0, x1, H, z1, SIDES);
    b.ao(1).light(0, 0).ink(0xffffff).tex(LAY.plain);
    for (let f = 0; f <= floors; f++) b.box(x0 - 0.15, 5 + f * 3.3 - 0.18, z1, x1 + 0.15, 5 + f * 3.3, z1 + 0.7, F | L | R | T | D);
    for (const ex of [x0, x1]) b.box(ex - 0.35, 0, z1 - 0.3, ex + 0.35, H, z1 + 0.8, ALL);
    // a mansard: the roof leans in on all four sides
    b.ink(roof).tex(LAY.tiles, 1.6, 1.6).taper(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3, H, x0 + 2, z0 + 2, x1 - 2, z1 - 2, H + 4.6);
    neonRim(k, x0 + 2, z0 + 2, x1 - 2, z1 - 2, H + 4.6, PINK, 0.2, 1.1);
    k.solid(x0, z0, x1, z1, H + 4.6);
    return H + 4.6;
  };
  block(-22, -14, -11, 2, 8, 0.2);
  block(11, -14, 22, 2, 8, 0.8);
  const top = block(-11, -16, 11, 4, 13, 0.5);
  // a cupola on the middle, with a flag
  b.ao(1).light(0.3, 1).ink(0xfff0d8).tex(LAY.atrium, 3, 8, true).box(-3, top, -9, 3, top + 4, -3, SIDES);
  b.light(0, 0).ink(roof).tex(LAY.tiles, 1.6, 1.6).taper(-3.6, -9.6, 3.6, -2.4, top + 4, -0.2, -6.2, 0.2, -5.8, top + 9);
  b.ink(STEEL).tex(LAY.plain).box(-0.08, top + 9, -6.08, 0.08, top + 14, -5.92, SIDES);
  beacon(k, 0, top + 14, -6, PINK, 0.6);
  if (name) {
    b.ink(DARK).box(-6, top, 1, -5.8, top + 1.6, 1.2);
    b.box(5.8, top, 1, 6, top + 1.6, 1.2);
    nameBoard(k, name, 0, top + 0.8, 1, 15, 1.5);
    neonRim(k, -7.62, 1, 7.62, 1.16, top + 0.8 + 15 / name.aspect + 0.1, PINK, 0.14, 1.4);
  }
  // the porch for the cars: a white roof on gold posts, lamps all round it, a red carpet
  canopy(
    k,
    -7,
    4,
    7,
    11.5,
    4.7,
    0.5,
    0xffffff,
    [
      [-6.2, 10.7],
      [6.2, 10.7],
    ],
    0.3,
    gold,
  );
  bulbs(k, -7, 11.5, 7, 11.5, 4.6, 0xffe2a0, 0.7);
  bulbs(k, -7, 4.6, -7, 11.5, 4.6, 0xffe2a0, 0.7);
  bulbs(k, 7, 4.6, 7, 11.5, 4.6, 0xffe2a0, 0.7);
  b.ink(0xd9342a).tex(LAY.plain).box(-1.8, 0, 4, 1.8, 0.05, 16, T);
  doors(k, 0, 4, 5, 3.6, gold);
  // a fountain, and palms
  b.ao(0.85).ink(0xe6dfd0).tex(LAY.concrete, 3, 3).drum(-15, 12, 3, 3.2, 0, 0.7, 18, false);
  b.ao(1).ink(0x30d8f0).tex(LAY.atrium, 3, 3).glow(glowSteady(0.35)).drum(-15, 12, 2.8, 2.8, 0.5, 0.56, 18, true);
  b.glow(0).ink(0xe6dfd0).tex(LAY.plain).drum(-15, 12, 0.5, 0.3, 0.5, 2, 10, true);
  b.ink(0xdff6ff).glow(glowSteady(0.5)).drum(-15, 12, 0.12, 0.5, 2, 3.2, 8, false);
  b.glow(0);
  k.post(-15, 12, 3.2, 0.7, "wall");
  tree(k, 15, 9, 8, 2);
  tree(k, 19.5, 15, 7, 2);
  tree(k, -20.5, 18, 7.5, 2);
  tree(k, 12, 18, 6.5, 2);
}

/* -------------------------------------------------------------- Big Wheel */

function ferris(k: Kit, heading: number) {
  const { b } = k;
  const name = k.signs.named.get("ferris");
  const R = 19;
  const hub = 23.5;
  // the stage it stands on, and the two A-frames that carry the axle
  b.glow(0).cap().ao(0.85).light(0, 0).ink(0xb8824a).tex(LAY.wood, 1.6, 1.6).box(-13, 0, -5.5, 13, 0.3, 5.5, ALL);
  k.solid(-13, -5.5, 13, 5.5, 0.3, "stairs");
  b.ao(1).ink(0xf4f4f4).tex(LAY.panel, 3, 3);
  for (const z of [-2.8, 2.8]) {
    for (const s of [-1, 1]) {
      b.beam(s * 10.5, 0.3, z, 0, hub, z, 0.95);
      b.ink(0x2b5bd6).box(s * 10.5 - 1.1, 0.3, z - 0.9, s * 10.5 + 1.1, 1.5, z + 0.9, ALL);
      b.ink(0xf4f4f4);
      k.solid(s * 10.5 - 1.1, z - 0.9, s * 10.5 + 1.1, z + 0.9, 3);
    }
    b.beam(-5.2, 12, z, 5.2, 12, z, 0.5);
  }
  b.ink(0xffb800).tex(LAY.plain).beam(0, hub, -3.2, 0, hub, 3.2, 1.3);
  // the ticket booth, the arch with the name, and lamps round the stage
  b.ao(0.85).ink(PINK).tex(LAY.stripes, 1, 3).box(8.5, 0, 8, 11.5, 2.8, 11, SIDES);
  b.ao(1).ink(TOMATO).tex(LAY.plain).drum(10, 9.5, 2.6, 0.1, 2.8, 4.4, 8, false);
  b.light(0.5, 1).ink(0xe6f4ff).tex(LAY.atrium, 2, 2.8, true).box(9, 1.1, 11, 11, 2.2, 11.05, F);
  b.light(0, 0);
  k.solid(8.5, 8, 11.5, 11, 2.8);
  for (const px of [-5.5, 5.5]) {
    b.ink(0xf4f4f4).tex(LAY.plain).box(px - 0.2, 0, 12.3, px + 0.2, 5.6, 12.7, SIDES);
    k.post(px, 12.5, 0.3, 5.6, "post");
    lamp(k, px, 5.6, 12.5, SUN, 0.6, 1.6);
  }
  if (name) nameBoard(k, name, 0, 4.1, 12.44, 10.4, 1.5);
  bulbs(k, -5.3, 12.7, 5.3, 12.7, 5.65, 0xffe2a0, 0.6);
  bulbs(k, -13, 5.6, 13, 5.6, 0.45, PINK, 1.3);
  bulbs(k, -13, -5.6, 13, -5.6, 0.45, CYAN, 1.3);
  k.extras.wheel = { x: b.worldX(0, 0), y: b.baseY + hub, z: b.worldZ(0, 0), heading, radius: R };
}

/* ---------------------------------------------- grandstand, pits, marshals */

function grandstand(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("grandstand");
  b.glow(0).cap().light(0, 0);
  // the stand: seats climbing away from the track under a roof that hangs out over them
  b.ao(1).ink(0xffffff).tex(LAY.seats, 6, 6).quad(-24, 1.1, 5, 24, 1.1, 5, 24, 8.5, -5.5, -24, 8.5, -5.5);
  b.ink(0xf4f4f4).tex(LAY.checker, 2.2, 1.1).box(-24, 0, 5, 24, 1.1, 5.3, F | L | R | T);
  b.ao(0.85).ink(0xd9dee6).tex(LAY.concrete, 4, 4).box(-24, 0, -7.5, 24, 12.4, -5.5, ALL);
  for (const s of [-1, 1]) {
    b.quad(s * 24, 0, s > 0 ? 5 : -5.5, s * 24, 0, s > 0 ? -5.5 : 5, s * 24, s > 0 ? 8.5 : 1.1, s > 0 ? -5.5 : 5, s * 24, s > 0 ? 1.1 : 8.5, s > 0 ? 5 : -5.5);
  }
  b.ao(1).ink(WHITE).tex(LAY.panel, 4, 4).quad(-25, 11.4, 7, 25, 11.4, 7, 25, 12.9, -7.8, -25, 12.9, -7.8);
  b.ink(0xaab0bc).quad(25, 11.4, 7, -25, 11.4, 7, -25, 12.9, -7.8, 25, 12.9, -7.8);
  b.ink(TOMATO).tex(LAY.plain).box(-25, 11.3, 7, 25, 12.1, 7.2, ALL | D);
  if (name) nameBoard(k, name, 0, 11.45, 7.22, 5, 1.2, TOMATO);
  b.ink(0xfff2d0).glow(glowSteady(1.2));
  for (let x = -20; x <= 20; x += 8) b.box(x - 1.5, 11.5, 3, x + 1.5, 11.62, 3.5, ALL | D);
  b.glow(0);
  k.solid(-24, 2, 24, 5.3, 2.9);
  k.solid(-24, -1.8, 24, 2, 5.8);
  k.solid(-24, -7.5, 24, -1.8, 12.4);
  // the pit garages, with a roof that can be climbed to
  const hexes = [TOMATO, SUN, 0x2b5bd6];
  b.ao(0.85).ink(WHITE).tex(LAY.panel, 4, 4).box(26, 0, -7, 38, 4.2, 2.5, SIDES);
  for (let i = 0; i < 3; i++) {
    b.ao(0.9).ink(hexes[i]).tex(LAY.roller, 3, 3).box(26.5 + i * 3.9, 0, 2.5, 26.5 + i * 3.9 + 3.2, 3.2, 2.62, F | L | R | T);
  }
  b.ao(1).ink(0x15151c).tex(LAY.checker, 1.2, 1.2).box(25.9, 3.5, -7.1, 38.1, 4.2, 2.6, SIDES);
  deck(k, 26, -7, 38, 2.5, 4.2, WHITE, 0.25);
  const pit = k.signs.named.get("pit");
  if (pit) nameBoard(k, pit, 32, 4.45, 2.3, 6, 1.2);
  k.solid(26, -7, 38, 2.5, 4.2);
  stairs(k, 38.2, 39.6, 2.3, -1, 4.2, 0, SUN);
  k.roof(32, 4.2, -2.5, "circuit");
  // race control: a glass room on a white stalk, looking down the straight
  b.ao(0.85).light(0.4, 0.6).ink(0x6aa0e8).tex(LAY.techGlass, 4, 8.4, true).box(-37.4, 0, -5.4, -30.6, 8.4, 1.4, SIDES);
  b.ao(1).light(0, 0).ink(0x15151c).tex(LAY.checker, 1.2, 1.2).box(-39, 7.8, -7, -29, 8.4, 3, SIDES | D);
  b.light(0.2, 1).ink(0xbfe6ff).tex(LAY.atrium, 5, 7.2, true).box(-39, 8.4, -7, -29, 12, 3, SIDES);
  b.light(0, 0).ink(WHITE).tex(LAY.panel, 4, 4).box(-39.4, 12, -7.4, -28.6, 12.5, 3.4, ALL | D);
  const control = k.signs.named.get("control");
  if (control) nameBoard(k, control, -34, 12.7, 3.1, 7, 1.2);
  b.ink(STEEL).tex(LAY.plain).box(-34.1, 12.5, -2.1, -33.9, 19, -1.9, SIDES);
  beacon(k, -34, 19, -2, 0xff2b2b, 0.6);
  k.solid(-38, -6, -30, 2, 12.5);
  // the marshals' hut, with the flag
  b.ao(0.85).light(0.6, 0.8).ink(0xf07a1a).tex(LAY.diner, 3, 5.2, true).box(-28.4, 0, -1.5, -25.4, 2.6, 1.5, SIDES);
  b.ao(1).light(0, 0).ink(WHITE).tex(LAY.plain).box(-28.7, 2.6, -1.8, -25.1, 2.8, 1.8, ALL | D);
  b.ink(STEEL).box(-25.3, 0, 1.6, -25.2, 5, 1.7, SIDES);
  b.ink(0xffffff).tex(LAY.checker, 1.6, 1.6).quad(-25.2, 3.8, 1.65, -23.4, 3.8, 1.65, -23.4, 5, 1.65, -25.2, 5, 1.65);
  b.quad(-23.4, 3.8, 1.65, -25.2, 3.8, 1.65, -25.2, 5, 1.65, -23.4, 5, 1.65);
  k.solid(-28.4, -1.5, -25.4, 1.5, 2.8);
  const race = k.signs.named.get("race");
  if (race) nameBoardOn(k, race, 2, 0, 9.6, -7.52, 12, 0.9);
}

/* ------------------------------------------------------- depot and cinema */

function depot(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("depot");
  const green = 0x2f6f5a;
  const cream = 0xf3e3bd;
  const H = 8.5;
  b.glow(0).cap().ao(0.8).light(0, 0).ink(0x9a4a3a).tex(LAY.brick, 2.4, 2.4).box(-21.1, 0, -20.1, 21.1, 1.4, 4.1, ALL);
  b.ao(1).ink(green).tex(LAY.corrugated, 2.4, 4).box(-21, 1.4, -20, 21, H, 4, F | B);
  b.box(-21, 1.4, -20, 21, H - 3, 4, L | R);
  b.light(0.4, 0.4).tex(LAY.factoryWin, 8, 6, true).box(-21, H - 3, -20, 21, H, 4, L | R);
  // four doors for the trams, each under a round head
  for (let i = 0; i < 4; i++) {
    const x = -15.75 + i * 10.5;
    b.light(0, 0).ink(cream).tex(LAY.roller, 4, 4).box(x - 3.6, 0, 4, x + 3.6, 5, 4.14, F | L | R);
    b.tex(LAY.plain);
    disc(k, x, 5, 4.14, 3.6, 12, 0, Math.PI);
    b.ink(0x9a4a3a).tex(LAY.brick, 1.2, 1.2).box(x - 4.2, 0, 4, x - 3.6, 5, 4.24, F | L | R | T);
    b.box(x + 3.6, 0, 4, x + 4.2, 5, 4.24, F | L | R | T);
    // the rails out to the street
    b.ink(0x9aa3b2).tex(LAY.plain);
    b.box(x - 0.8, 0, 4.2, x - 0.66, 0.05, 23.5, T);
    b.box(x + 0.66, 0, 4.2, x + 0.8, 0.05, 23.5, T);
  }
  // a saw-tooth roof behind a brick front with a clock
  const teeth = 6;
  const tw = 42 / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = -21 + i * tw;
    const c = a + tw;
    b.light(0.3, 0.5).ink(0x9fd0e8).tex(LAY.atrium, 3, 5.2, true).wall(a, -20, a, 4, H, H + 2.6);
    b.light(0, 0).ink(mulHex(green, 0.85)).tex(LAY.corrugated, 2.4, 4).quad(c, H, 4, c, H, -20, a, H + 2.6, -20, a, H + 2.6, 4);
    b.ink(green);
    b.tri(a, H, 4, c, H, 4, a, H + 2.6, 4);
    b.tri(c, H, -20, a, H, -20, a, H + 2.6, -20);
  }
  b.ink(0x9a4a3a).tex(LAY.brick, 2.4, 2.4).box(-7, H, 3.6, 7, H + 5, 4.2, ALL);
  b.ink(cream).tex(LAY.plain).glow(glowSteady(0.6));
  disc(k, 0, H + 3.5, 4.26, 1.2, 20);
  b.glow(0).ink(DARK);
  b.beam(0, H + 3.5, 4.32, 0, H + 4.4, 4.32, 0.12);
  b.beam(0, H + 3.5, 4.32, -0.6, H + 3.2, 4.32, 0.14);
  if (name) nameBoard(k, name, 0, H + 0.5, 4.22, 10, 1.1);
  k.solid(-21, -20, 21, 4, H + 2.6);
  // a tram left out in the yard
  b.ao(0.9).light(0.5, 0.7).ink(TOMATO).tex(LAY.diner, 5.5, 5.8, true).box(12.6, 0.5, 7, 15.4, 3.4, 18, SIDES);
  b.ao(1).light(0, 0).ink(cream).tex(LAY.plain).box(12.5, 3.4, 6.9, 15.5, 3.75, 18.1, ALL | D);
  b.ink(0x1c1c22).box(12.8, 0, 8, 15.2, 0.5, 10, SIDES);
  b.box(12.8, 0, 15, 15.2, 0.5, 17, SIDES);
  lamp(k, 14, 1.2, 18.02, 0xfff2d0, 0.4, 1.4);
  k.solid(12.6, 7, 15.4, 18, 3.75, "wall");
}

function cinema(k: Kit) {
  const { b } = k;
  const name = k.signs.named.get("cinema");
  const wallHex = 0xffd2c2;
  const teal = 0x20b8b0;
  // the hall, stepping up like a wedding cake, each step edged in neon
  b.glow(0).cap().ao(0.82).light(0, 0).ink(wallHex).tex(LAY.panel, 3, 14).box(-18, 0, -20, 18, 14, 0, SIDES);
  b.ao(1).box(-15, 14, -18, 15, 16, -2, ALL);
  b.box(-11, 16, -16, 11, 17.6, -4, ALL);
  b.ink(GRAVEL).tex(LAY.gravel, 4, 4).box(-18, 13.95, -20, 18, 14, 0, T);
  neonRim(k, -18, -20, 18, 0, 14, PINK, 0.18, 1.2);
  neonRim(k, -15, -18, 15, -2, 16, CYAN, 0.16, 1.2);
  neonRim(k, -11, -16, 11, -4, 17.6, PINK, 0.14, 1.2);
  k.solid(-18, -20, 18, 0, 14);
  k.solid(-15, -18, 15, -2, 16);
  // the lobby: cream, with glass doors and posters lit from behind
  b.ao(0.85).ink(0xfff2d8).tex(LAY.plain).box(-12, 0, 0, 12, 9, 6, F | L | R);
  b.ao(1).light(0.3, 1).ink(0xfff0d0).tex(LAY.atrium, 4, 7.4, true).box(-7, 0, 6, 7, 3.7, 6.06, F);
  b.light(0, 0).ink(TOMATO).tex(LAY.plain).box(-7.2, 0, 6, -7, 3.9, 6.12, F | L | R);
  b.box(7, 0, 6, 7.2, 3.9, 6.12, F | L | R);
  deck(k, -12, 0, 12, 6, 9, 0xfff2d8, 0.5);
  neonRim(k, -12, 0, 12, 6, 9.5, CYAN, 0.14, 1.2);
  k.solid(-12, 0, 12, 6, 9);
  for (const px of [-9.6, 9.6]) {
    const poster = k.board();
    b.ink(SUN).tex(LAY.plain).glow(glowSteady(0.8)).box(px - 1.95, 0.85, 6, px + 1.95, 2.95, 6.06, F | L | R | T | D);
    b.glow(0).sign(poster.layer, poster.v0, poster.v1, px - 1.8, 6.08, px + 1.8, 6.08, 1, 2.8, 1);
  }
  // the marquee: what is showing, in lights
  b.ink(TOMATO).tex(LAY.plain).box(-10, 4.2, 6, 10, 5.7, 10.5, ALL);
  b.ink(0xfff2d0).glow(glowSteady(1)).box(-9.6, 4.14, 6.3, 9.6, 4.2, 10.2, D);
  b.glow(0);
  const now = k.signs.named.get("now-showing");
  const also = k.signs.named.get("also-showing");
  if (now) b.sign(now.layer, now.v0, now.v1, -4.6, 10.52, 4.6, 10.52, 4.37, 4.37 + 9.2 / now.aspect, 1.2);
  if (also) {
    b.sign(also.layer, also.v0, also.v1, 10.02, 10.3, 10.02, 6.2, 4.7, 4.7 + 4.1 / also.aspect, 1.2);
    b.sign(also.layer, also.v0, also.v1, -10.02, 6.2, -10.02, 10.3, 4.7, 4.7 + 4.1 / also.aspect, 1.2);
  }
  bulbs(k, -10, 10.6, 10, 10.6, 4.2, 0xffe2a0, 0.55);
  bulbs(k, -10, 10.6, 10, 10.6, 5.72, 0xffe2a0, 0.55);
  bulbs(k, -10.1, 6.2, -10.1, 10.5, 4.2, 0xffe2a0, 0.55);
  bulbs(k, 10.1, 6.2, 10.1, 10.5, 4.2, 0xffe2a0, 0.55);
  if (name) nameBoard(k, name, 0, 6.5, 6.02, 9.6, 1.4);
  // the fin over the door: chevrons of light chasing up it, a ball of light on top
  b.ink(teal).tex(LAY.plain).box(-1.1, 9, 5.4, 1.1, 26, 8.6, ALL | D);
  b.ink(SUN).glow(glowSteady(1.2)).box(-0.2, 9, 8.6, 0.2, 26, 8.75, ALL);
  for (let i = 0; i < 10; i++) {
    const y = 10 + i * 1.55;
    b.ink(i % 2 ? PINK : SUN).glow(glowBlink(1.5)).light((i % 4) / 4, 0);
    b.box(1.1, y, 5.9, 1.18, y + 0.9, 8.1, ALL);
    b.box(-1.18, y, 5.9, -1.1, y + 0.9, 8.1, ALL);
  }
  b.light(0, 0).ink(0xfff2c8).glow(glowSteady(1.8)).drum(0, 7, 1.3, 1.3, 26, 27.2, 10, true);
  b.glow(0);
}

export function landmark(k: Kit, id: string, w: number, d: number, district: string): void {
  switch (id) {
    case "hq":
      return hq(k, w, d);
    case "workshop":
      return workshop(k);
    case "garage":
      return garage(k);
    case "service":
    case "service-north":
    case "service-east":
      return service(k, id);
    case "lighthouse":
      return lighthouse(k);
    case "police":
      return police(k);
    case "paint":
    case "paint-docks":
      return paint(k, id);
    case "vault":
      return vault(k);
    case "exchange":
      return exchange(k);
    case "serverfarm":
      return serverfarm(k, w, d);
    case "campus":
      return campus(k, w, d);
    case "lab":
      return lab(k);
    case "mast":
      return mast(k);
    case "academy":
      return academy(k);
    case "villa":
      return villa(k);
    case "warehouse":
      return warehouse(k);
    case "arena":
      return arena(k, w, d);
    case "hotel":
      return hotel(k);
    case "ferris":
      return ferris(k, k.g.world.poi(id).heading);
    case "grandstand":
      return grandstand(k);
    case "depot":
      return depot(k);
    case "cinema":
      return cinema(k);
    default: {
      // a place the plan has and this file does not know yet: a plain hall with its name, so that nothing is left empty
      const b = k.b;
      const name = k.signs.named.get(id);
      b.glow(0).cap().ao(0.82).light(0.5, 0.5).ink(0xdfe3e8).tex(LAY.officeWin, 6.6, 7.2, true).box(-w / 2 + 5, 0, -d / 2 + 5, w / 2 - 5, 10.8, d / 2 - 8, SIDES);
      deck(k, -w / 2 + 5, -d / 2 + 5, w / 2 - 5, d / 2 - 8, 10.8, 0xdfe3e8);
      if (name) nameBoard(k, name, 0, 4.4, d / 2 - 7.98, 8, 1.1);
      doors(k, 0, d / 2 - 8, 4, 3.4, district === "downtown" ? CYAN : SUN);
      k.solid(-w / 2 + 5, -d / 2 + 5, w / 2 - 5, d / 2 - 8, 10.8);
    }
  }
}
