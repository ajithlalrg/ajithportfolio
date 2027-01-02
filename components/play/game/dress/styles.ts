/**
 * One building for one plot, in the manner of its district. The builder's frame is already the plot's own:
 * the origin is the middle of the plot, +Z is its street front, +X runs along the front.
 */
import { clamp, clamp01, lerp } from "../util";
import { ALL, B, beacon, billboard, bulbs, clutter, cratePile, crateSteps, DARK, F, hedge, type Kit, L, mixHex, mulHex, nameBoard, NEON, neonRim, parapet, pickOf, R, SIDES, solar, stairs, STEEL, T, tree } from "./kit";
import { glowSteady } from "./mesh";
import type { Plot } from "./plots";
import { LAY } from "./textures";

export type Style = (k: Kit, p: Plot, climb: boolean) => void;

const PLASTER = [0xf2c14e, 0xe8824a, 0xd9534f, 0xeda3a0, 0x7fb7a4, 0x6fa8d6, 0xf3e3bd, 0xcf7450, 0xa67cc0, 0xf0a35e, 0x8fc98a, 0xf7d070];
const BRICKS = [0xb5533c, 0x9a4a3a, 0xc46a48, 0x8a5a4a];
const ROOFS = [0xc4553a, 0xa84a36, 0xd0694a, 0x55627a];
const AWNINGS = [0xd9342a, 0x1f6fd0, 0x1f9f6a, 0xf0a000, 0x8a4bd0, 0xe04a90];
const GLASS = [0x2d7fd0, 0x1d9fae, 0x5a6ee0, 0x3a5a8a, 0x1fae88, 0xc08a3a, 0x7b5bd6, 0x2a4a7a, 0x3aa0e0, 0xd0607a];
const STONE = [0xd9d3c6, 0xc9c2b4, 0xb8bcc6, 0xe6dfd0];
const PASTEL = [0xffa9c0, 0x9fe6de, 0xffe08a, 0xc9b6ff, 0xffc49a, 0xaef0c0, 0xfff4e0, 0x9fd0ff];
const HOUSES = [0xf5efe0, 0xcfe3f0, 0xf7d9c4, 0xd8ead0, 0xf2d478, 0xe9b9b0, 0xffffff, 0xb9d6c8];
const HOUSE_ROOFS = [0xb5533c, 0x50627a, 0x3f7a6a, 0x7a4a3a, 0x8a3a3a];
const SHEDS = [0x7a8a99, 0xb5533c, 0x4a6a8a, 0xd9a441, 0x5f8a7a, 0x8a93a3];
const DOORS = [0xe2472e, 0xf5b400, 0x2b5bd6, 0x1f9f6a];
const LAWN = 0x6cc264;

/** The plain walls of a block: every side is drawn, the ones nobody sees without windows. */
function shell(k: Kit, p: Plot, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, winLay: number, bay: number, floor: number, blankLay: number, blankHex: number, hex: number) {
  const b = k.b;
  const seen = F | (p.back ? B : 0) | (p.left ? L : 0) | (p.right ? R : 0);
  b.ink(hex).tex(winLay, bay * 2, floor * 2, true).box(x0, y0, z0, x1, y1, z1, seen);
  if (seen !== SIDES) b.ink(blankHex).tex(blankLay, 2.4, 2.4).box(x0, y0, z0, x1, y1, z1, SIDES & ~seen);
}

/** A flat roof: the deck, a parapet and whatever stands on it. */
function flatRoof(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, wallHex: number, kind: "old" | "tower" | "tech" | "shed", bare = false) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap();
  b.ink(0x7d828c).tex(LAY.gravel, 4, 4).box(x0, y - 0.05, z0, x1, y, z1, T);
  b.ink(mulHex(wallHex, 0.9)).tex(LAY.plain);
  parapet(k, x0, z0, x1, z1, y, bare ? 0.25 : 0.55);
  if (!bare) clutter(k, x0 + 0.8, z0 + 0.8, x1 - 0.8, z1 - 0.8, y, kind);
}

/** A striped awning over a shop front, seen from above and from below. */
function awning(k: Kit, x0: number, x1: number, y: number, z: number, out: number, hex: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).ink(hex).tex(LAY.stripes, 1.2, 2);
  b.quad(x0, y - 0.6, z + out, x1, y - 0.6, z + out, x1, y, z, x0, y, z);
  b.ink(mulHex(hex, 0.7));
  b.quad(x1, y - 0.6, z + out, x0, y - 0.6, z + out, x0, y, z, x1, y, z);
  b.ink(hex).tex(LAY.stripes, 1.2, 0.6);
  b.quad(x0, y - 0.9, z + out, x1, y - 0.9, z + out, x1, y - 0.6, z + out, x0, y - 0.6, z + out);
}

function balcony(k: Kit, x0: number, x1: number, y: number, z: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().ink(0xd9d4ca).tex(LAY.plain);
  b.box(x0, y - 0.12, z, x1, y, z + 0.85, ALL | 32);
  b.ink(DARK);
  b.box(x0, y, z + 0.8, x1, y + 0.9, z + 0.85);
  b.box(x0, y, z, x0 + 0.05, y + 0.9, z + 0.8);
  b.box(x1 - 0.05, y, z, x1, y + 0.9, z + 0.8);
}

/* ------------------------------------------------------------ Old Quarter */

export const oldtown: Style = (k, p, climb) => {
  const { b, rng } = k;
  const x0 = -p.w / 2;
  const x1 = p.w / 2 - (climb ? 1.8 : 0);
  const zb = -p.d / 2;
  const zf = p.d / 2;
  const w = x1 - x0;
  const floors = climb ? 3 : 2 + Math.floor(rng() * 3.7);
  const gH = 3.7;
  const fH = 3.1;
  const H = gH + (floors - 1) * fH;
  const brick = rng() < 0.27;
  const hex = brick ? pickOf(rng, BRICKS) : pickOf(rng, PLASTER);
  const winLay = brick ? LAY.brickWin : rng() < 0.4 ? LAY.archWin : LAY.oldWin;
  const blankLay = brick ? LAY.brick : LAY.plain;
  const bays = Math.max(2, Math.round(w / 2.7));
  const bay = w / bays;
  const seed = rng();
  b.glow(0).cap().light(seed, 0.3 + rng() * 0.45).ao(0.82);
  shell(k, p, x0, gH, zb, x1, H, zf, winLay, bay, fH, blankLay, mulHex(hex, 0.9), hex);

  // the ground floor: a shop on a street, a front door elsewhere
  const shop = p.street && rng() < 0.78;
  if (shop) {
    const shopBays = Math.max(2, Math.round(w / 3.6));
    const trim = rng() < 0.5 ? mulHex(hex, 0.72) : pickOf(rng, [0x2f4a5a, 0x5a2f2a, 0x2f5a44, 0x3a3a52, 0xe9e2d0]);
    b.light(seed, 0.95).ink(trim).tex(LAY.shop, (w / shopBays) * 2, gH * 2, true).box(x0, 0, zb, x1, gH, zf, F);
    b.light(seed, 0.4).ink(mulHex(hex, 0.86)).tex(blankLay, 2.4, 2.4).box(x0, 0, zb, x1, gH, zf, B | L | R);
    // the fascia and its sign
    b.ao(1).ink(mulHex(trim, 0.8)).tex(LAY.plain).box(x0, gH - 0.85, zf, x1, gH + 0.1, zf + 0.16, F | L | R | T | 32);
    const ref = k.shop();
    const sw = Math.min(w - 0.6, 5.6);
    b.sign(ref.layer, ref.v0, ref.v1, -sw / 2 + (x0 + x1) / 2, zf + 0.18, sw / 2 + (x0 + x1) / 2, zf + 0.18, gH - 0.72, gH - 0.72 + sw / ref.aspect, 0.9);
    if (rng() < 0.6) awning(k, x0 + 0.2, x1 - 0.2, gH - 0.85, zf + 0.16, 1.3, pickOf(rng, AWNINGS));
    // a lantern by the door
    b.ink(DARK).tex(LAY.plain).box(x1 - 0.5, 3.0, zf, x1 - 0.42, 3.08, zf + 0.5);
    b.ink(0xffc27a).glow(glowSteady(1.3)).box(x1 - 0.6, 2.7, zf + 0.38, x1 - 0.32, 3.0, zf + 0.66, ALL | 32);
    b.glow(0);
  } else {
    b.ink(hex).tex(winLay, bay * 2, gH * 2, true).box(x0, 0, zb, x1, gH, zf, F);
    b.ink(mulHex(hex, 0.86)).tex(blankLay, 2.4, 2.4).box(x0, 0, zb, x1, gH, zf, B | L | R);
    // the front door, in the middle of a bay, with a step
    const dx = x0 + bay * (0.5 + Math.floor(bays / 2)) - bay / 2;
    b.ao(1).ink(pickOf(rng, [0x2f5a44, 0x6a2a2a, 0x2a3a6a, 0x4a3a2a])).tex(LAY.wood, 0.6, 2.4).box(dx - 0.6, 0, zf, dx + 0.6, 2.4, zf + 0.08);
    b.ink(0xd9d4ca).tex(LAY.plain).box(dx - 0.85, 0, zf, dx + 0.85, 0.18, zf + 0.5);
    b.box(dx - 0.8, 2.4, zf, dx + 0.8, 2.6, zf + 0.25);
  }
  // mouldings: over the ground floor and under the roof
  b.ao(1).light(0, 0).ink(mulHex(hex, 1.15)).tex(LAY.plain);
  b.box(x0 - 0.08, gH + 0.1, zf, x1 + 0.08, gH + 0.28, zf + 0.14, F | L | R | T | 32);
  b.box(x0 - 0.15, H - 0.12, zf, x1 + 0.15, H + 0.28, zf + 0.32, F | L | R | T | 32);
  b.ink(DARK).box(x0 + 0.12, 0, zf, x0 + 0.26, H - 0.12, zf + 0.12, F | L | R);
  if (rng() < 0.45 && floors > 2) {
    const f = 1 + Math.floor(rng() * (floors - 1));
    const bx = x0 + bay * Math.floor(rng() * bays);
    balcony(k, bx + 0.25, bx + bay - 0.25, gH + (f - 1) * fH + 0.25, zf);
  }

  let top = H;
  if (!climb && rng() < 0.45) {
    // a tiled roof, its ridge along the street
    const rise = Math.min(3.4, p.d * 0.2);
    top = H + rise;
    b.ao(1).ink(pickOf(rng, ROOFS)).tex(LAY.tiles, 1.6, 1.6).gable(x0, zb, x1, zf, H, top, true, 0.35);
    b.ink(mulHex(hex, 0.9)).tex(blankLay, 2.4, 2.4).gableEnds(x0, zb, x1, zf, H, top, true);
    const cx = x0 + 1 + rng() * (w - 2);
    b.ink(0x9a5a48).tex(LAY.brick, 1.2, 1.2).box(cx - 0.4, H + rise * 0.4, -1.2, cx + 0.4, top + 0.9, -0.4);
  } else {
    flatRoof(k, x0, zb, x1, zf, H, hex, "old", climb);
    if (!climb && p.w > 9 && rng() < 0.12) billboard(k, 0, 0, H, Math.min(8, w - 1), 2.2);
  }
  k.solid(x0, zb, x1, zf, top);
  if (climb) {
    stairs(k, x1 + 0.2, x1 + 1.6, zf - 0.8, -1, H);
    k.roof((x0 + x1) / 2, H, 0, "oldtown");
  }
};

/* --------------------------------------------------------------- Downtown */

export const downtown: Style = (k, p, climb) => {
  const { b, rng, g } = k;
  const hq = g.world.poi("hq");
  const far = Math.hypot(b.worldX(0, 0) - hq.x, b.worldZ(0, 0) - (hq.z - 30));
  const x0 = -p.w / 2 + 1;
  const x1 = p.w / 2 - 1 - (climb ? 1.8 : 0);
  const zb = -p.d / 2 + 1;
  const zf = p.d / 2 - 1;
  const w = x1 - x0;
  const d = zf - zb;
  const small = Math.min(w, d) < 13;
  let floors = clamp(Math.round(lerp(40, 13, clamp01(far / 380)) + (rng() - 0.5) * 16), 12, 45);
  if (small) floors = Math.min(floors, 16);
  const fH = 3.6;
  const seed = rng();
  const stone = rng() < 0.22;
  const tint = stone ? pickOf(rng, STONE) : pickOf(rng, GLASS);
  const lay = stone ? LAY.officeWin : pickOf(rng, [LAY.curtain, LAY.curtain, LAY.ribbon, LAY.fins]);
  const neon = pickOf(rng, NEON);
  const bay = 3.3;

  // the podium: two or three tall floors of shops and lobbies, lit
  const pFloors = small ? 1 : 2 + Math.floor(rng() * 2);
  const pH = 5 + (pFloors - 1) * 4.2;
  const gH = 5;
  const pier = stone ? tint : pickOf(rng, [0xe4e6ea, 0x39414f, 0xd9cfbf, 0x2b3142, 0xc9d0da]);
  const bays = Math.max(2, Math.round(w / 5.2));
  const sideBays = Math.max(2, Math.round(d / 5.2));
  b.glow(0).cap().ao(0.8).light(seed, 0.95).ink(pier);
  b.tex(LAY.shop, (w / bays) * 2, gH * 2, true).box(x0, 0, zb, x1, gH, zf, F | B);
  b.tex(LAY.shop, (d / sideBays) * 2, gH * 2, true).box(x0, 0, zb, x1, gH, zf, L | R);
  if (pFloors > 1) {
    b.ao(0.95).light(seed + 0.31, 0.6).ink(stone ? tint : mixHex(tint, 0xffffff, 0.3));
    b.tex(stone ? LAY.officeWin : LAY.ribbon, 6.4, 8.4, true).box(x0, gH, zb, x1, pH, zf, SIDES);
  }
  // piers up the front between the shops, a band over them, a cornice at the top
  b.ao(0.92).light(0, 0).ink(pier).tex(LAY.concrete, 3, 3);
  for (let i = 0; i <= bays; i++) {
    const px = x0 + (w * i) / bays;
    b.box(px - 0.4, 0, zf - 0.05, px + 0.4, pH - 0.5, zf + 0.35, F | L | R);
  }
  b.ao(1).ink(mulHex(pier, 0.82)).tex(LAY.plain).box(x0 - 0.1, gH - 0.95, zb - 0.1, x1 + 0.1, gH + 0.05, zf + 0.42, SIDES | T | 32);
  b.ink(0xe4e6ea).tex(LAY.concrete, 4, 4).box(x0 - 0.3, pH - 0.5, zb - 0.3, x1 + 0.3, pH + 0.1, zf + 0.45, SIDES | 32);
  // a name over every other shop, a strip of light under the band, and the way in under a canopy
  if (p.street) {
    for (let i = rng() < 0.5 ? 0 : 1; i < bays; i += 2) {
      if (bays % 2 === 1 && i === (bays - 1) / 2) continue;
      const ref = k.shop();
      const sw = Math.min(w / bays - 1.2, 4.6);
      const mx = x0 + (w * (i + 0.5)) / bays;
      b.sign(ref.layer, ref.v0, ref.v1, mx - sw / 2, zf + 0.44, mx + sw / 2, zf + 0.44, gH - 0.8, gH - 0.8 + sw / ref.aspect, 1);
    }
  }
  b.ink(neon).tex(LAY.plain).glow(glowSteady(0.8)).box(x0, gH - 1.05, zf + 0.3, x1, gH - 0.95, zf + 0.42, F | 32);
  b.glow(0).ink(DARK).box(-3, 3.7, zf, 3, 3.95, zf + 2.4, ALL | 32);
  b.ink(neon).glow(glowSteady(0.9)).box(-3, 3.6, zf + 2.3, 3, 3.7, zf + 2.4, ALL | 32);
  b.ink(0xfff2d0).glow(glowSteady(1)).box(-2.2, 3.64, zf + 0.5, 2.2, 3.7, zf + 1.9, 32);
  b.glow(0);
  if (p.street && rng() < 0.5 && w > 12 && pFloors > 1) nameBoard(k, k.shop(), 0, gH + 0.9, zf + 0.02, Math.min(7, w - 2), 1);

  // the tower
  const m = small ? 0.6 : 2.5 + rng() * 2.5;
  const tx0 = x0 + m;
  const tx1 = x1 - m;
  const tz0 = zb + m;
  const tz1 = zf - m;
  const tw = tx1 - tx0;
  const td = tz1 - tz0;
  const H = pH + floors * fH;
  const lit = 0.25 + rng() * 0.4;
  const roll = rng();
  b.ao(0.88).light(seed, lit).ink(tint).tex(lay, bay * 2, fH * 2, true);
  let cx0 = tx0;
  let cx1 = tx1;
  let cz0 = tz0;
  let cz1 = tz1;
  if (roll < 0.3 || small) {
    b.box(tx0, pH, tz0, tx1, H, tz1, SIDES);
    k.solid(tx0, tz0, tx1, tz1, H);
  } else if (roll < 0.55) {
    // three steps back
    const h1 = pH + Math.round(floors * 0.55) * fH;
    const h2 = pH + Math.round(floors * 0.82) * fH;
    const s = 1.6 + rng() * 1.4;
    b.box(tx0, pH, tz0, tx1, h1, tz1, SIDES);
    b.box(tx0 + s, h1, tz0 + s, tx1 - s, h2, tz1 - s, SIDES);
    b.box(tx0 + s * 2, h2, tz0 + s * 2, tx1 - s * 2, H, tz1 - s * 2, SIDES);
    b.ao(1).light(0, 0).ink(0x7d828c).tex(LAY.gravel, 4, 4);
    b.box(tx0, h1 - 0.1, tz0, tx1, h1, tz1, T);
    b.box(tx0 + s, h2 - 0.1, tz0 + s, tx1 - s, h2, tz1 - s, T);
    k.solid(tx0, tz0, tx1, tz1, h1);
    k.solid(tx0 + s, tz0 + s, tx1 - s, tz1 - s, h2);
    k.solid(tx0 + s * 2, tz0 + s * 2, tx1 - s * 2, tz1 - s * 2, H);
    cx0 += s * 2;
    cx1 -= s * 2;
    cz0 += s * 2;
    cz1 -= s * 2;
  } else if (roll < 0.72) {
    // a round tower
    const r = Math.min(tw, td) / 2;
    b.drum(0 + (tx0 + tx1) / 2, (tz0 + tz1) / 2, r, r, pH, H, 24, false);
    k.post((tx0 + tx1) / 2, (tz0 + tz1) / 2, r, H, "building");
    cx0 = (tx0 + tx1) / 2 - r * 0.6;
    cx1 = (tx0 + tx1) / 2 + r * 0.6;
    cz0 = (tz0 + tz1) / 2 - r * 0.6;
    cz1 = (tz0 + tz1) / 2 + r * 0.6;
    b.ao(1).light(0, 0).ink(0x7d828c).tex(LAY.gravel, 4, 4).drum((tx0 + tx1) / 2, (tz0 + tz1) / 2, r, r, H - 0.1, H, 24, true);
  } else if (roll < 0.88) {
    // two slabs of different heights with a dark core between them
    const split = tx0 + tw * (0.42 + rng() * 0.16);
    const h2 = pH + Math.round(floors * (0.62 + rng() * 0.2)) * fH;
    const tall = rng() < 0.5;
    b.box(tx0, pH, tz0, split - 0.8, tall ? H : h2, tz1, SIDES);
    b.box(split + 0.8, pH, tz0 + 1.5, tx1, tall ? h2 : H, tz1 - 1.5, SIDES);
    b.light(0, 0).ink(DARK).tex(LAY.panel, 3, 3).box(split - 0.8, pH, tz0 + 2.5, split + 0.8, H + 2, tz1 - 2.5, ALL);
    b.ao(1).ink(0x7d828c).tex(LAY.gravel, 4, 4);
    b.box(tx0, (tall ? H : h2) - 0.1, tz0, split - 0.8, tall ? H : h2, tz1, T);
    b.box(split + 0.8, (tall ? h2 : H) - 0.1, tz0 + 1.5, tx1, tall ? h2 : H, tz1 - 1.5, T);
    k.solid(tx0, tz0, split, tz1, tall ? H : h2);
    k.solid(split, tz0 + 1.5, tx1, tz1 - 1.5, tall ? h2 : H);
    if (tall) cx1 = split - 0.8;
    else {
      cx0 = split + 0.8;
      cz0 += 1.5;
      cz1 -= 1.5;
    }
  } else {
    // a slab with a sloping glass cap
    b.box(tx0, pH, tz0, tx1, H, tz1, SIDES);
    const rise = Math.min(14, td * 0.7);
    b.taper(tx0, tz0, tx1, tz1, H, tx0, tz0, tx1, tz0 + td * 0.25, H + rise);
    k.solid(tx0, tz0, tx1, tz1, H);
    cx0 = cx1 = 0;
  }

  // the crown
  b.ao(1).light(0, 0).cap();
  const cw = cx1 - cx0;
  const cd = cz1 - cz0;
  if (cw > 4 && cd > 4) {
    const kind = rng();
    if (kind < 0.35) {
      // a lantern: one more floor of glass, all lit, with a rim of neon
      const ch = 5 + rng() * 4;
      b.light(seed, 1).ink(mixHex(tint, 0xffffff, 0.3)).tex(LAY.curtain, bay * 2, ch * 2, true).box(cx0 + 1.5, H, cz0 + 1.5, cx1 - 1.5, H + ch, cz1 - 1.5, SIDES);
      b.light(0, 0).ink(DARK).tex(LAY.plain).box(cx0 + 1.2, H + ch, cz0 + 1.2, cx1 - 1.2, H + ch + 0.4, cz1 - 1.2, ALL);
      neonRim(k, cx0 + 1.2, cz0 + 1.2, cx1 - 1.2, cz1 - 1.2, H + ch + 0.4, neon, 0.3, 1.2);
    } else if (kind < 0.65) {
      // a plant room and a mast
      const ch = 3 + rng() * 2.5;
      b.ink(0x5a606c).tex(LAY.corrugated, 2, 2).box(cx0 + 2, H, cz0 + 2, cx1 - 2, H + ch, cz1 - 2, ALL);
      const mh = 8 + rng() * 14;
      const mx = (cx0 + cx1) / 2;
      const mz = (cz0 + cz1) / 2;
      b.ink(STEEL).tex(LAY.plain).box(mx - 0.18, H + ch, mz - 0.18, mx + 0.18, H + ch + mh, mz + 0.18, SIDES);
      beacon(k, mx, H + ch + mh, mz);
      clutter(k, cx0 + 0.5, cz0 + 0.5, cx1 - 0.5, cz0 + 2, H, "tower");
    } else if (kind < 0.85) {
      // a pointed hat
      const ch = Math.min(cw, cd) * (0.5 + rng() * 0.5);
      const mx = (cx0 + cx1) / 2;
      const mz = (cz0 + cz1) / 2;
      b.ink(mulHex(tint, 0.8)).tex(LAY.panel, 3, 3).taper(cx0 + 0.5, cz0 + 0.5, cx1 - 0.5, cz1 - 0.5, H, mx - 0.3, mz - 0.3, mx + 0.3, mz + 0.3, H + ch);
      b.ink(STEEL).tex(LAY.plain).box(mx - 0.12, H + ch, mz - 0.12, mx + 0.12, H + ch + 7, mz + 0.12, SIDES);
      beacon(k, mx, H + ch + 7, mz);
    } else {
      clutter(k, cx0 + 0.8, cz0 + 0.8, cx1 - 0.8, cz1 - 0.8, H, "tower");
      if (floors > 26) beacon(k, cx0 + 0.6, H, cz0 + 0.6);
    }
    b.ink(0x7d828c).tex(LAY.gravel, 4, 4).glow(0).box(cx0, H - 0.1, cz0, cx1, H, cz1, T);
    b.ink(mulHex(tint, 0.7)).tex(LAY.plain);
    parapet(k, cx0, cz0, cx1, cz1, H, 0.6, 0.35);
  }
  // neon up the corners of some, and a lit band on others
  if (roll >= 0.72 || roll < 0.55) {
    const edge = rng();
    if (edge < 0.45) {
      b.ink(neon).tex(LAY.plain).glow(glowSteady(1));
      const e = 0.22;
      for (const [ex, ez] of [
        [tx0, tz0],
        [tx1, tz0],
        [tx1, tz1],
        [tx0, tz1],
      ]) {
        b.box(ex - e, pH, ez - e, ex + e, pH + Math.round(floors * 0.55) * fH, ez + e, SIDES);
      }
      b.glow(0);
    } else if (edge < 0.7) {
      neonRim(k, tx0, tz0, tx1, tz1, pH + Math.round(floors * 0.55) * fH - 0.3, neon, 0.3, 1.1);
    }
  }
  // the podium's roof terrace
  b.glow(0).light(0, 0).ao(1).ink(0x8a8f99).tex(LAY.gravel, 4, 4).box(x0, pH, zb, x1, pH + 0.1, zf, T);
  k.solid(x0, zb, x1, zf, pH + 0.1);
  if (!small && rng() < 0.3 && m > 3.4) billboard(k, 0, zf - 1.2, pH + 0.1, Math.min(10, w - 3), 1.6);
  if (climb) {
    stairs(k, x1 + 0.2, x1 + 1.6, zf - 0.8, -1, pH + 0.1, 0, 0x20e3ff);
    k.roof((x0 + x1) / 2, pH + 0.1, (zf + tz1) / 2, "downtown");
  }
};

/* -------------------------------------------------------------- Tech Park */

export const techpark: Style = (k, p, climb) => {
  const { b, rng } = k;
  const accent = pickOf(rng, [0x8a5bff, 0x20c8e8, 0xff4a2e, 0x00b67a, 0xffb800]);
  const glass = pickOf(rng, [0x4ab8d8, 0x5fc0a8, 0x6aa0e8, 0x58c8c0]);
  const seed = rng();
  // the lawn the building stands on
  b.glow(0).light(0, 0).ao(1).cap().ink(LAWN).tex(LAY.hedge, 7, 7).box(-p.w / 2, 0, -p.d / 2, p.w / 2, 0.08, p.d / 2, T);
  const x0 = -p.w / 2 + 4;
  const x1 = p.w / 2 - 4 - (climb ? 1.8 : 0);
  const zb = -p.d / 2 + 4;
  const zf = p.d / 2 - 7;
  const w = x1 - x0;
  const d = zf - zb;
  if (w < 6 || d < 6) return;
  const floors = climb ? 2 : 2 + Math.floor(rng() * 2.6);
  const fH = 4.2;
  const H = floors * fH;
  const bay = 3.2;
  b.ao(0.85).light(seed, 0.45);
  if (rng() < 0.6 || d < 24) {
    // one long block of glass in a white frame
    b.ink(glass).tex(LAY.techGlass, bay * 2, fH * 2, true).box(x0 + 0.6, 0, zb + 0.6, x1 - 0.6, H, zf - 0.6, SIDES);
    b.ao(1).light(0, 0).ink(0xf4f6f8).tex(LAY.panel, 4, 4);
    b.box(x0, H, zb, x1, H + 0.6, zf, ALL | 32);
    b.box(x0, 0, zb, x0 + 0.6, H, zf, ALL);
    b.box(x1 - 0.6, 0, zb, x1, H, zf, ALL);
    for (let f = 1; f < floors; f++) b.box(x0 + 0.6, f * fH - 0.25, zf - 0.6, x1 - 0.6, f * fH + 0.25, zf + 0.25, F | T | 32);
    k.solid(x0, zb, x1, zf, H + 0.6);
  } else {
    // two wings, one higher, with a white core where they meet
    const split = zb + d * (0.4 + rng() * 0.2);
    const h2 = Math.max(1, floors - 1) * fH;
    b.ink(glass).tex(LAY.techGlass, bay * 2, fH * 2, true).box(x0, 0, split, x1, H, zf, SIDES);
    b.ink(0xf4f6f8).tex(LAY.ribbon, bay * 2, fH * 2, true).box(x0 + 3, 0, zb, x1 - 3, h2, split, SIDES);
    b.ao(1).light(0, 0).ink(0xf4f6f8).tex(LAY.panel, 4, 4);
    b.box(x0 - 0.4, H, split - 0.4, x1 + 0.4, H + 0.5, zf + 0.4, ALL | 32);
    b.box(x0 + 2.6, h2, zb - 0.4, x1 - 2.6, h2 + 0.5, split, ALL | 32);
    k.solid(x0, split, x1, zf, H + 0.5);
    k.solid(x0 + 3, zb, x1 - 3, split, h2 + 0.5);
  }
  // the entrance: a box of colour with a glass hall above it, and a strip of light
  const ex = rng() < 0.5 ? x0 + w * 0.3 : x0 + w * 0.7;
  const ew = Math.min(9, w * 0.4);
  b.ao(0.85).light(seed, 0.95).ink(mixHex(glass, 0xffffff, 0.35)).tex(LAY.atrium, 4.5, fH * 2, true).box(ex - ew / 2, 0, zf - 1, ex + ew / 2, H + 2.4, zf + 3.2, SIDES);
  b.ao(1).light(0, 0).ink(0xf4f6f8).tex(LAY.panel, 4, 4).box(ex - ew / 2 - 0.3, H + 2.4, zf - 1.3, ex + ew / 2 + 0.3, H + 2.9, zf + 3.5, ALL | 32);
  b.ink(accent).tex(LAY.plain).box(ex - ew / 2 - 1.2, 0, zf + 0.4, ex - ew / 2, H + 4, zf + 1.4, ALL);
  b.glow(glowSteady(1)).box(ex - ew / 2 - 1.25, 0.4, zf + 1.4, ex - ew / 2 - 1.0, H + 3.6, zf + 1.46, ALL);
  b.glow(0);
  k.solid(ex - ew / 2 - 1.2, zf - 1, ex + ew / 2, zf + 3.2, H + 2.9);
  if (rng() < 0.5) nameBoard(k, k.shop(), ex, H + 0.6, zf + 3.22, Math.min(5.6, ew - 1), 0.9, 0xf4f6f8);
  // the roof: sun panels, and a dish or two
  b.ink(0x8a8f99).tex(LAY.gravel, 4, 4).glow(0);
  if (!climb) {
    solar(k, x0 + 1.5, zb + 1.5 + (d > 24 ? d * 0.5 : 0), x1 - 1.5, zf - 2, H + 0.6);
    clutter(k, x0 + 1.5, zb + 1.5, x1 - 1.5, zb + Math.min(8, d * 0.3), H + 0.6, "tech");
  }
  // trees on the lawn
  for (let i = 0; i < 3; i++) {
    const tx = -p.w / 2 + 2 + rng() * (p.w - 4);
    if (Math.abs(tx - ex) < ew / 2 + 2.5) continue;
    tree(k, tx, p.d / 2 - 2 - rng() * 2.5, 5 + rng() * 2.5, 0);
  }
  if (climb) {
    stairs(k, x1 + 0.3, x1 + 1.7, zf - 1, -1, H + 0.6, 0, accent);
    k.roof((x0 + x1) / 2, H + 0.6, (zb + zf) / 2, "techpark");
  }
};

/* ------------------------------------------------------------ The Heights */

export const heights: Style = (k, p, climb) => {
  const { b, rng } = k;
  const hw = p.w / 2;
  const hd = p.d / 2;
  const seed = rng();
  b.glow(0).light(0, 0).ao(1).cap().ink(LAWN).tex(LAY.hedge, 6, 6).box(-hw, 0, -hd, hw, 0.08, hd, T);
  if (climb || (p.w > 15 && rng() < 0.14)) {
    // a small block of flats, with balconies
    const x0 = -hw + 1.5;
    const x1 = hw - 1.5 - (climb ? 1.8 : 0);
    const zb = -hd + 1.5;
    const zf = hd - 3.5;
    const floors = 3 + (climb ? 0 : Math.floor(rng() * 2));
    const fH = 3;
    const H = floors * fH;
    const hex = pickOf(rng, PASTEL);
    const bays = Math.max(2, Math.round((x1 - x0) / 3.4));
    b.ao(0.82).light(seed, 0.5);
    shell(k, { ...p, left: true, right: true, back: true }, x0, 0, zb, x1, H, zf, LAY.hotelWin, (x1 - x0) / bays, fH, LAY.plain, hex, hex);
    b.ao(1).light(0, 0).ink(0xffffff).tex(LAY.plain);
    for (let f = 1; f <= floors; f++) b.box(x0 - 0.1, f * fH - 0.16, zf, x1 + 0.1, f * fH, zf + 0.7, F | L | R | T | 32);
    b.ink(pickOf(rng, DOORS)).tex(LAY.wood, 0.6, 2.4).box(-0.7, 0, zf, 0.7, 2.4, zf + 0.1);
    flatRoof(k, x0, zb, x1, zf, H, hex, "old", climb);
    k.solid(x0, zb, x1, zf, H);
    hedge(k, -hw + 0.2, hd - 0.9, -1.6, hd - 0.2);
    hedge(k, 1.6, hd - 0.9, hw - 0.2, hd - 0.2);
    if (climb) {
      stairs(k, x1 + 0.2, x1 + 1.6, zf - 0.6, -1, H, 0, 0xff4a2e);
      k.roof((x0 + x1) / 2, H, (zb + zf) / 2, "heights");
    }
    return;
  }
  // a house: two floors under a tiled roof, a porch, sometimes a garage or a wing to the front
  const w = Math.min(p.w - 4.5, 8 + rng() * 3);
  const d = Math.min(p.d - 8, 7 + rng() * 2);
  const side = rng() < 0.5 ? -1 : 1;
  const cx = side * (hw - w / 2 - 2.2) * (p.w > w + 7 ? 0.6 : 0);
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const zb = -hd + 2.5;
  const zf = zb + d;
  const floors = rng() < 0.75 ? 2 : 1;
  const fH = 2.9;
  const H = floors * fH + (floors === 1 ? 0.4 : 0);
  const hex = pickOf(rng, HOUSES);
  const roofHex = pickOf(rng, HOUSE_ROOFS);
  const bays = Math.max(2, Math.round(w / 3));
  const all = { ...p, left: true, right: true, back: true };
  b.ao(0.82).light(seed, 0.55);
  shell(k, all, x0, 0, zb, x1, H, zf, LAY.houseWin, w / bays, H / floors, LAY.plain, hex, hex);
  const rise = Math.min(3.2, d * 0.36);
  const alongX = rng() < 0.7;
  b.ao(1).light(0, 0).ink(roofHex).tex(LAY.tiles, 1.5, 1.5).gable(x0, zb, x1, zf, H, H + rise, alongX, 0.5);
  b.ink(hex).tex(LAY.plain).gableEnds(x0, zb, x1, zf, H, H + rise, alongX);
  const top = H + rise;
  if (alongX && rng() < 0.45 && w > 8) {
    // a wing that comes forward, with its own gable to the street
    const wx0 = side > 0 ? x0 : x1 - w * 0.45;
    const wx1 = wx0 + w * 0.45;
    b.ao(0.82).light(seed, 0.55);
    shell(k, all, wx0, 0, zf - 0.5, wx1, H, zf + 2.4, LAY.houseWin, (wx1 - wx0) / 1, H / floors, LAY.plain, hex, hex);
    const r2 = Math.min(rise, (wx1 - wx0) * 0.36);
    b.ao(1).light(0, 0).ink(roofHex).tex(LAY.tiles, 1.5, 1.5).gable(wx0, zf - 3, wx1, zf + 2.4, H, H + r2, false, 0.45);
    b.ink(hex).tex(LAY.plain).gableEnds(wx0, zf - 3, wx1, zf + 2.4, H, H + r2, false);
    k.solid(wx0, zf - 0.5, wx1, zf + 2.4, H + r2);
  }
  // chimney, door, porch and path
  const chx = x0 + 1 + rng() * (w - 2);
  b.ink(0xa85a44).tex(LAY.brick, 1.2, 1.2).box(chx - 0.35, H, (zb + zf) / 2 - 0.35, chx + 0.35, top + 0.8, (zb + zf) / 2 + 0.35);
  const dx = x0 + (side > 0 ? w * 0.72 : w * 0.28);
  b.ink(pickOf(rng, DOORS)).tex(LAY.wood, 0.6, 2.2).box(dx - 0.55, 0, zf, dx + 0.55, 2.2, zf + 0.08);
  b.ink(0xffffff).tex(LAY.plain).box(dx - 1.2, 2.45, zf, dx + 1.2, 2.6, zf + 1.4, ALL | 32);
  b.box(dx - 1.1, 0, zf + 1.2, dx - 0.98, 2.45, zf + 1.32, SIDES);
  b.box(dx + 0.98, 0, zf + 1.2, dx + 1.1, 2.45, zf + 1.32, SIDES);
  b.ink(0xd9d4ca).tex(LAY.concrete, 2, 2).box(dx - 0.8, 0, zf, dx + 0.8, 0.14, hd, T | F | L | R);
  // warm light by the door at night
  b.ink(0xffc27a).glow(glowSteady(1.1)).box(dx + 0.7, 2.0, zf, dx + 0.9, 2.25, zf + 0.18, ALL | 32);
  b.glow(0);
  k.solid(x0, zb, x1, zf, top);
  if (p.w > w + 6.5) {
    // a garage beside the house, with its drive
    const gx0 = side > 0 ? x0 - 3.6 : x1 + 0.2;
    const gx1 = gx0 + 3.4;
    b.ao(0.85).ink(hex).tex(LAY.plain).box(gx0, 0, zb + 1, gx1, 2.7, zf - 0.6, SIDES);
    b.ao(1).ink(0x8a8f99).tex(LAY.gravel, 3, 3).box(gx0 - 0.15, 2.7, zb + 0.85, gx1 + 0.15, 2.85, zf - 0.45, ALL | 32);
    b.ink(0xf4f4f4).tex(LAY.roller, 2.4, 2.4).box(gx0 + 0.3, 0, zf - 0.6, gx1 - 0.3, 2.3, zf - 0.52, F);
    b.ink(0xc9c4ba).tex(LAY.concrete, 3, 3).box(gx0 + 0.2, 0, zf - 0.5, gx1 - 0.2, 0.12, hd, T);
    k.solid(gx0, zb + 1, gx1, zf - 0.6, 2.85);
  }
  // the hedge along the street, open at the path and the drive, and a tree or two
  const gapA = dx - 1.2;
  const gapB = dx + 1.2;
  if (gapA - (-hw + 0.3) > 1) hedge(k, -hw + 0.3, hd - 0.9, gapA, hd - 0.25);
  if (hw - 0.3 - gapB > 4.6) hedge(k, gapB, hd - 0.9, hw - 4.2, hd - 0.25);
  const trees = Math.floor(rng() * 2.4);
  for (let i = 0; i < trees; i++) {
    const tx = -hw + 1.5 + rng() * (p.w - 3);
    const tz = rng() < 0.5 ? hd - 2.5 - rng() * 2 : -hd + 1.2;
    if (tz > 0 && Math.abs(tx - dx) < 1.8) continue;
    if (tz < 0 || tx < x0 - 1 || tx > x1 + 1 || tz > zf + 2.8) tree(k, tx, tz, 4.5 + rng() * 3, rng() < 0.3 ? 1 : 0);
  }
};

/* -------------------------------------------------------------- Docklands */

/** A tall striped chimney with a lamp on top. */
function stack(k: Kit, x: number, z: number, h: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap().tex(LAY.brick, 2, 2);
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const r0 = 1.25 - (i / bands) * 0.45;
    const r1 = 1.25 - ((i + 1) / bands) * 0.45;
    b.ink(i % 2 || i < 2 ? 0xb5533c : 0xf2f2f2).drum(x, z, r0, r1, (h * i) / bands, (h * (i + 1)) / bands, 10, i === bands - 1);
  }
  beacon(k, x, h, z);
  k.post(x, z, 1.25, h, "building");
}

export const docks: Style = (k, p, climb) => {
  const { b, rng } = k;
  const hw = p.w / 2;
  const hd = p.d / 2;
  const seed = rng();
  const roll = climb ? 0.9 : rng();
  b.glow(0).cap();
  if (roll < 0.68) {
    // a warehouse under a saw-tooth roof
    const x0 = -hw + 1.5;
    const x1 = hw - 1.5;
    const zb = -hd + 1.5;
    const zf = hd - 5;
    const w = x1 - x0;
    const h = 7.5 + rng() * 3;
    const hex = pickOf(rng, SHEDS);
    const all = { ...p, left: true, right: true, back: true };
    b.ao(0.8).light(0, 0).ink(0x8f4a3a).tex(LAY.brick, 2.4, 2.4).box(x0 - 0.1, 0, zb - 0.1, x1 + 0.1, 1.4, zf + 0.1, ALL);
    b.ao(1).ink(hex).tex(LAY.corrugated, 2.4, 4).box(x0, 1.4, zb, x1, h - 3, zf, SIDES);
    b.light(seed, 0.35);
    shell(k, all, x0, h - 3, zb, x1, h, zf, LAY.factoryWin, 4, 3, LAY.corrugated, hex, hex);
    // the teeth: glass to one side, a slope of sheeting to the other
    const teeth = Math.max(2, Math.round(w / 7));
    const tw = w / teeth;
    const th = 2.6;
    for (let i = 0; i < teeth; i++) {
      const a = x0 + i * tw;
      const c = a + tw;
      b.light(seed, 0.5).ink(0x9fd0e8).tex(LAY.atrium, 3, th * 2, true).wall(a, zb, a, zf, h, h + th);
      b.light(0, 0).ink(mulHex(hex, 0.85)).tex(LAY.corrugated, 2.4, 4);
      b.quad(c, h, zf, c, h, zb, a, h + th, zb, a, h + th, zf);
      b.ink(hex);
      b.tri(a, h, zf, c, h, zf, a, h + th, zf);
      b.tri(c, h, zb, a, h, zb, a, h + th, zb);
    }
    // loading doors under a canopy, and a name
    const doors = Math.max(1, Math.min(3, Math.floor(w / 9)));
    const doorHex = pickOf(rng, DOORS);
    for (let i = 0; i < doors; i++) {
      const dx = x0 + (w * (i + 0.5)) / doors;
      b.ink(doorHex).tex(LAY.roller, 3, 3).box(dx - 2.1, 0, zf, dx + 2.1, 4.4, zf + 0.12, F | L | R | T);
      b.ink(0xffc21a).tex(LAY.hazard, 1.2, 1.2).box(dx - 2.4, 0, zf, dx - 2.1, 4.4, zf + 0.16, F | L | R);
      b.box(dx + 2.1, 0, zf, dx + 2.4, 4.4, zf + 0.16, F | L | R);
    }
    b.ink(0xdfe3e8).tex(LAY.corrugated, 2, 2).box(x0 + 1, 4.9, zf, x1 - 1, 5.1, zf + 2.6, ALL | 32);
    const ref = pickOf(rng, k.signs.freight);
    nameBoard(k, ref, 0, h - 2.6, zf + 0.02, Math.min(9, w - 3), 0.5, doorHex);
    k.solid(x0, zb, x1, zf, h + th);
    if (rng() < 0.7) cratePile(k, x0 + 1 + rng() * 3, zf + 2.6);
    if (rng() < 0.3) stack(k, x1 - 2, zb + 2.5, 26 + rng() * 8);
  } else if (roll < 0.84) {
    // silos: fat drums with pointed lids, a walkway across their shoulders
    const r = 3.8 + rng() * 0.8;
    const n = Math.max(2, Math.min(4, Math.floor((p.w - 4) / (r * 2 + 0.6))));
    const h = 18 + rng() * 8;
    const band = pickOf(rng, DOORS);
    const zc = -hd + r + 3;
    for (let i = 0; i < n; i++) {
      const sx = (i - (n - 1) / 2) * (r * 2 + 0.6);
      b.ao(0.8).light(0, 0).ink(0xe6e2d8).tex(LAY.concrete, 6, 6).drum(sx, zc, r, r, 0, h - 3, 16, false);
      b.ao(1).ink(band).tex(LAY.plain).drum(sx, zc, r + 0.03, r + 0.03, h - 6, h - 3, 16, false);
      b.ink(0xcfcbc2).tex(LAY.panel, 4, 4).drum(sx, zc, r, 0.6, h - 3, h, 16, true);
      b.ink(STEEL).tex(LAY.plain).box(sx - 0.3, 0, zc + r, sx + 0.3, h - 3, zc + r + 0.12, F | L | R);
      k.post(sx, zc, r, h, "building");
    }
    const span = (n - 1) * (r * 2 + 0.6);
    b.ink(STEEL).tex(LAY.corrugated, 1, 1).box(-span / 2 - 1, h + 0.1, zc - 0.6, span / 2 + 1, h + 0.3, zc + 0.6, ALL | 32);
    b.ink(0xffb800).tex(LAY.plain).box(-span / 2 - 1, h + 1.2, zc + 0.55, span / 2 + 1, h + 1.3, zc + 0.62);
    b.box(-span / 2 - 1, h + 1.2, zc - 0.62, span / 2 + 1, h + 1.3, zc - 0.55);
    beacon(k, span / 2 + 1, h + 1.3, zc);
    // the pump house in front
    b.ao(0.85).ink(0x9a5040).tex(LAY.brick, 2.4, 2.4).box(-4, 0, hd - 9, 4, 3.6, hd - 4, SIDES);
    flatRoof(k, -4, hd - 9, 4, hd - 4, 3.6, 0x9a5040, "shed");
    b.ink(pickOf(rng, DOORS)).tex(LAY.roller, 2, 2).box(-1.4, 0, hd - 4, 1.4, 2.8, hd - 3.9, F);
    k.solid(-4, hd - 9, 4, hd - 4, 3.6);
    b.ink(STEEL).tex(LAY.plain).beam(0, 3.6, hd - 7, 0, h - 4, zc + r * 0.7, 0.35);
  } else {
    // a yard: an office with a flat roof, crates, a tank
    const x0 = -hw + 2;
    const x1 = Math.min(hw - 8, x0 + 14);
    const zb = -hd + 2;
    const zf = zb + 9;
    const H = 4.4;
    const hex = pickOf(rng, [0x9a5040, 0x7a8a99, 0xd9a441]);
    b.ao(0.82).light(seed, 0.5);
    shell(k, { ...p, left: true, right: true, back: true }, x0, 0, zb, x1, H, zf, LAY.factoryWin, 3.4, H, LAY.brick, hex, hex);
    flatRoof(k, x0, zb, x1, zf, H, hex, "shed", climb);
    b.ink(pickOf(rng, DOORS)).tex(LAY.wood, 0.6, 2.2).box(x0 + 1.2, 0, zf, x0 + 2.4, 2.3, zf + 0.08);
    k.solid(x0, zb, x1, zf, H);
    if (climb) {
      crateSteps(k, x1 + 3.46, zf - 2, 3, -1);
      // the last hop is from the top crate onto the roof
      k.roof((x0 + x1) / 2, H, (zb + zf) / 2, "docks");
    }
    // a round tank on the other side of the yard
    const r = Math.min(4.5, (hw - 2 - (x1 + 6)) / 2 + 2.2);
    if (r > 2.2) {
      const tx = hw - 2 - r;
      const tz = -hd + 2 + r;
      b.ao(0.8).light(0, 0).ink(0xf2f2f2).tex(LAY.panel, 4, 4).drum(tx, tz, r, r, 0, 7, 16, false);
      b.ao(1).ink(pickOf(rng, DOORS)).tex(LAY.plain).drum(tx, tz, r + 0.03, r + 0.03, 5, 6.2, 16, false);
      b.ink(0xdfe3e8).tex(LAY.panel, 4, 4).drum(tx, tz, r, r * 0.3, 7, 8, 16, true);
      k.post(tx, tz, r, 8, "building");
    }
    cratePile(k, -2 + rng() * 4, hd - 6);
    cratePile(k, x0 + 2, zf + 3.5);
  }
};

/* -------------------------------------------------------------- Boardwalk */

/** An ice-cream cone big enough to be seen from the pier. */
function bigCone(k: Kit, x: number, y: number, z: number) {
  const b = k.b;
  b.glow(0).light(0, 0).ao(1).cap();
  b.ink(0xd9a05a).tex(LAY.checker, 0.8, 0.8).drum(x, z, 0.15, 1.1, y, y + 2.6, 10, false);
  const scoops = [0xff8fb8, 0xfff2c8, 0x8fe0d0];
  for (let i = 0; i < 2; i++) {
    const sy = y + 2.5 + i * 1.1;
    const hex = scoops[(i + Math.floor(k.rng() * 3)) % 3];
    b.ink(hex).tex(LAY.plain).drum(x, z, 0.8, 1.2, sy, sy + 0.6, 10, false);
    b.drum(x, z, 1.2, 0.5, sy + 0.6, sy + 1.4, 10, true);
  }
  b.ink(0xe2472e).drum(x, z, 0.25, 0.25, y + 5, y + 5.4, 8, true);
}

export const boardwalk: Style = (k, p, climb) => {
  const { b, rng } = k;
  const x0 = -p.w / 2 + 0.3;
  const x1 = p.w / 2 - 0.3 - (climb ? 1.8 : 0);
  const zb = -p.d / 2 + 0.5;
  const zf = p.d / 2 - 1.2;
  const w = x1 - x0;
  const seed = rng();
  const hex = pickOf(rng, PASTEL);
  const neonA = pickOf(rng, NEON);
  const neonB = pickOf(rng, NEON);
  b.glow(0).cap();
  if (!climb && p.w > 15 && rng() < 0.55) {
    // a seaside hotel: a glass lobby, then floor on floor of balconies
    const floors = 5 + Math.floor(rng() * 7);
    const gH = 4.6;
    const fH = 3.2;
    const H = gH + floors * fH;
    const bays = Math.max(3, Math.round(w / 3.6));
    const all = { ...p, left: true, right: true, back: true };
    b.ao(0.82).light(seed, 0.95).ink(mixHex(hex, 0xffffff, 0.5)).tex(LAY.atrium, 4, gH * 2, true).box(x0 + 0.4, 0, zb + 0.4, x1 - 0.4, gH, zf - 0.4, SIDES);
    b.ao(0.92).light(seed, 0.5);
    shell(k, all, x0, gH, zb, x1, H, zf, LAY.hotelWin, w / bays, fH, LAY.plain, hex, hex);
    b.ao(1).light(0, 0).ink(0xffffff).tex(LAY.plain);
    for (let f = 0; f <= floors; f++) b.box(x0 - 0.15, gH + f * fH - 0.18, zf, x1 + 0.15, gH + f * fH, zf + 0.75, F | L | R | T | 32);
    b.box(x0 - 0.3, 0, zf - 0.4, x0 + 0.5, H + 1.2, zf + 0.9, ALL);
    b.box(x1 - 0.5, 0, zf - 0.4, x1 + 0.3, H + 1.2, zf + 0.9, ALL);
    flatRoof(k, x0, zb, x1, zf, H, hex, "old");
    neonRim(k, x0, zb, x1, zf, H + 0.55, neonA, 0.18, 1);
    // its name on the roof, and a canopy with lamps over the door
    const ref = k.shop();
    const sw = Math.min(w - 2, 9);
    b.ink(DARK).tex(LAY.plain).box(-sw / 2, H, zf - 0.7, -sw / 2 + 0.15, H + 2, zf - 0.55);
    b.box(sw / 2 - 0.15, H, zf - 0.7, sw / 2, H + 2, zf - 0.55);
    nameBoard(k, ref, 0, H + 1.2, zf - 0.7, sw, 1.2);
    b.ink(0xffffff).tex(LAY.plain).box(-3.2, 3.5, zf, 3.2, 3.8, zf + 2.6, ALL | 32);
    bulbs(k, -3.1, zf + 2.55, 3.1, zf + 2.55, 3.45, 0xffe2a0, 0.7);
    k.solid(x0, zb, x1, zf, H);
    return;
  }
  // a diner, an arcade or a row of shops: low, bright, with a big sign on the roof
  const floors = climb ? 1 : 1 + Math.floor(rng() * 1.6);
  const gH = 4.2;
  const H = gH + (floors - 1) * 3.2;
  const all = { ...p, left: true, right: true, back: true };
  b.ao(0.85).light(seed, 0.95);
  shell(k, all, x0, 0, zb, x1, gH, zf, LAY.diner, 6, gH * 2, LAY.plain, hex, hex);
  if (floors > 1) {
    b.light(seed, 0.5);
    shell(k, all, x0, gH, zb, x1, H, zf, LAY.hotelWin, w / Math.max(2, Math.round(w / 3.4)), 3.2, LAY.plain, hex, hex);
  }
  // a curved-looking brow of chrome, and two tubes of neon under it
  b.ao(1).light(0, 0).ink(0xe8ecf2).tex(LAY.corrugated, 0.6, 4).box(x0 - 0.3, H, zb - 0.1, x1 + 0.3, H + 0.7, zf + 0.6, ALL | 32);
  b.ink(neonA).tex(LAY.plain).glow(glowSteady(1.2)).box(x0 - 0.3, H + 0.1, zf + 0.6, x1 + 0.3, H + 0.24, zf + 0.72, ALL | 32);
  b.ink(neonB).box(x0 - 0.3, H + 0.42, zf + 0.6, x1 + 0.3, H + 0.56, zf + 0.72, ALL | 32);
  b.glow(0);
  if (rng() < 0.6) awning(k, x0 + 0.3, x1 - 0.3, gH - 0.6, zf + 0.02, 1.5, pickOf(rng, AWNINGS));
  b.ink(0x7d828c).tex(LAY.gravel, 4, 4).box(x0, H + 0.6, zb, x1, H + 0.7, zf, T);
  // the sign: on a frame on the roof, lit from within
  const ref = k.shop();
  const sw = Math.min(w - 1, 8);
  const sy = H + 0.7;
  if (!climb) {
    b.ink(DARK).tex(LAY.plain);
    b.box(-sw * 0.4, sy, zf - 0.5, -sw * 0.4 + 0.14, sy + 1.2, zf - 0.36);
    b.box(sw * 0.4 - 0.14, sy, zf - 0.5, sw * 0.4, sy + 1.2, zf - 0.36);
    nameBoard(k, ref, 0, sy + 1, zf - 0.5, sw, 1.3);
    neonRim(k, -sw / 2 - 0.12, zf - 0.5, sw / 2 + 0.12, zf - 0.34, sy + 1 + sw / ref.aspect + 0.12, neonB, 0.1, 1.2);
    if (rng() < 0.35 && w > 8) bigCone(k, x0 + 2, sy, zb + 3);
    else clutter(k, x0 + 1, zb + 1, x1 - 1, zf - 2, sy, "old");
  } else {
    nameBoard(k, ref, 0, gH - 0.2, zf + 0.62, Math.min(sw, 5), 1.3);
  }
  k.solid(x0, zb, x1, zf, H + 0.7);
  if (climb) {
    stairs(k, x1 + 0.5, x1 + 1.9, zf - 0.6, -1, H + 0.7, 0, 0xff2d95);
    k.roof((x0 + x1) / 2, H + 0.7, (zb + zf) / 2, "boardwalk");
  }
};

export const STYLES: Record<string, Style> = { oldtown, downtown, techpark, heights, docks, boardwalk };
