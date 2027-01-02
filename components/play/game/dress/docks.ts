/**
 * The quays: blocks of shipping containers with driving lanes between them, the gantry cranes, and flood lights.
 * Everything here is placed in world coordinates (the builder's frame is the world's).
 */
import type { Lot, Poi } from "../types";
import { ALL, beacon, type Kit, mulHex, pickOf, SIDES, STEEL } from "./kit";
import { glowSteady } from "./mesh";
import { LAY } from "./textures";

const BOX_L = 12.2;
const BOX_W = 2.44;
const BOX_H = 2.59;
const LANE = 7.5;
const PAINTS = [0xe2472e, 0x2b5bd6, 0xf5b400, 0x1f9f6a, 0xe9e9e9, 0xf07a1a, 0x1ca3a3, 0x8a2a3a, 0x3a4a6a, 0xd94a90];

/** One stack of containers, its long side along X (or along Z). */
function stackAt(k: Kit, x: number, z: number, alongX: boolean, high: number) {
  const { b, rng } = k;
  const hx = (alongX ? BOX_L : BOX_W) / 2;
  const hz = (alongX ? BOX_W : BOX_L) / 2;
  for (let i = 0; i < high; i++) {
    const hex = pickOf(rng, PAINTS);
    const y0 = i * BOX_H;
    b.glow(0).light(0, 0).ao(i === 0 ? 0.82 : 1).ink(hex).tex(LAY.container, BOX_L / 4, BOX_H).cap(LAY.corrugated, mulHex(hex, 0.8));
    b.box(x - hx + 0.02, y0, z - hz + 0.02, x + hx - 0.02, y0 + BOX_H - 0.03, z + hz - 0.02, i === high - 1 ? ALL : SIDES);
    if (rng() < 0.22) {
      // the shipping line's name, stencilled on both long sides
      const ref = pickOf(rng, k.signs.freight);
      const w = 5.4;
      const h = w / ref.aspect;
      const ym = y0 + BOX_H / 2 - h / 2;
      if (alongX) {
        b.sign(ref.layer, ref.v0, ref.v1, x - w / 2, z + hz, x + w / 2, z + hz, ym, ym + h, 0.05);
        b.sign(ref.layer, ref.v0, ref.v1, x + w / 2, z - hz, x - w / 2, z - hz, ym, ym + h, 0.05);
      } else {
        b.sign(ref.layer, ref.v0, ref.v1, x + hx, z + w / 2, x + hx, z - w / 2, ym, ym + h, 0.05);
        b.sign(ref.layer, ref.v0, ref.v1, x - hx, z - w / 2, x - hx, z + w / 2, ym, ym + h, 0.05);
      }
    }
  }
  b.cap().ao(1);
  k.solid(x - hx, z - hz, x + hx, z + hz, high * BOX_H, "container");
}

/** Fills a rectangle with blocks of stacks, lanes between them, leaving the named places clear. */
function yard(k: Kit, x0: number, z0: number, x1: number, z1: number, clear: Poi[], stepsLeft: { n: number }) {
  const { b, rng } = k;
  const alongX = x1 - x0 >= z1 - z0;
  const lenAxis = alongX ? x1 - x0 : z1 - z0;
  const widAxis = alongX ? z1 - z0 : x1 - x0;
  // a block: up to two containers end to end and up to four side by side
  const ends = lenAxis > 42 ? 2 : 1;
  const blockL = ends * BOX_L + (ends - 1) * 0.4;
  const perL = Math.max(1, Math.floor((lenAxis + LANE) / (blockL + LANE)));
  const sides = widAxis < 14 ? 2 : widAxis < 24 ? 3 : 4;
  const blockW = sides * BOX_W + (sides - 1) * 0.12;
  const perW = Math.max(1, Math.floor((widAxis + LANE) / (blockW + LANE)));
  const padL = (lenAxis - (perL * blockL + (perL - 1) * LANE)) / 2;
  const padW = (widAxis - (perW * blockW + (perW - 1) * LANE)) / 2;
  for (let i = 0; i < perL; i++) {
    for (let j = 0; j < perW; j++) {
      if (rng() < 0.12) continue;
      const l0 = padL + i * (blockL + LANE);
      const w0 = padW + j * (blockW + LANE);
      // the middle of the block, to test it against the places to keep clear
      const mx = alongX ? x0 + l0 + blockL / 2 : x0 + w0 + blockW / 2;
      const mz = alongX ? z0 + w0 + blockW / 2 : z0 + l0 + blockL / 2;
      if (clear.some((p) => Math.abs(p.x - mx) < (alongX ? blockL : blockW) / 2 + 12 && Math.abs(p.z - mz) < (alongX ? blockW : blockL) / 2 + 12)) continue;
      const tallest = 1 + Math.floor(rng() * 4);
      for (let e = 0; e < ends; e++) {
        for (let s = 0; s < sides; s++) {
          const high = Math.max(1, tallest - Math.floor(rng() * 2.2));
          const l = l0 + e * (BOX_L + 0.4) + BOX_L / 2;
          const w = w0 + s * (BOX_W + 0.12) + BOX_W / 2;
          b.target(mx, mz);
          stackAt(k, alongX ? x0 + l : x0 + w, alongX ? z0 + w : z0 + l, alongX, high);
        }
      }
      // crates at the end of a low block make it a way up: two hops, then a step onto the container's roof
      if (stepsLeft.n > 0 && tallest === 1) {
        stepsLeft.n--;
        const ex = alongX ? x0 + l0 : x0 + w0 + BOX_W / 2;
        const ez = alongX ? z0 + w0 + BOX_W / 2 : z0 + l0;
        b.ink(0xd9a05a).tex(LAY.wood, 1.2, 1.2).ao(0.85);
        for (let c = 0; c < 2; c++) {
          const off = 0.65 + (1 - c) * 1.25;
          const cx = alongX ? ex - off : ex;
          const cz = alongX ? ez : ez - off;
          b.box(cx - 0.6, 0, cz - 0.6, cx + 0.6, 1.2 * (c + 1), cz + 0.6);
          k.solid(cx - 0.6, cz - 0.6, cx + 0.6, cz + 0.6, 1.2 * (c + 1), "crate");
        }
        b.ao(1);
        k.roof(alongX ? x0 + l0 + BOX_L / 2 : ex, BOX_H, alongX ? ez : z0 + l0 + BOX_L / 2, "docks");
      }
    }
  }
}

/** A flood light on a tall pole. */
function floodLight(k: Kit, x: number, z: number, h = 22) {
  const b = k.b;
  b.target(x, z).glow(0).light(0, 0).ao(1).cap().ink(STEEL).tex(LAY.plain);
  b.box(x - 0.2, 0, z - 0.2, x + 0.2, h, z + 0.2, SIDES);
  b.box(x - 1.6, h, z - 0.3, x + 1.6, h + 0.9, z + 0.3);
  b.ink(0xfff2d0).glow(glowSteady(1.5));
  b.box(x - 1.5, h + 0.1, z + 0.3, x + 1.5, h + 0.8, z + 0.36);
  b.box(x - 1.5, h + 0.1, z - 0.36, x + 1.5, h + 0.8, z - 0.3);
  b.glow(0);
  k.post(x, z, 0.35, h, "post");
}

/**
 * A ship-to-shore crane: a portal on four legs with a boom that reaches out over the water.
 * (x, z) is the middle of the portal; dir is +1 when the water is towards +Z, -1 towards -Z.
 */
export function quayCrane(k: Kit, x: number, z: number, dir: 1 | -1, hex: number) {
  const b = k.b;
  b.target(x, z).glow(0).light(0, 0).ao(1).cap().ink(hex).tex(LAY.panel, 3, 3);
  const gx = 8.5;
  const gz = 5;
  const legH = 27;
  const Z = (v: number) => z + dir * v;
  for (const sx of [-gx, gx]) {
    for (const sz of [-gz, gz]) {
      b.box(x + sx - 0.6, 0, Z(sz) - 0.6, x + sx + 0.6, legH, Z(sz) + 0.6, SIDES);
      k.post(x + sx, Z(sz), 0.9, legH, "crane");
    }
    // the sill and the brace of each side frame
    b.beam(x + sx, 6, Z(-gz), x + sx, 6, Z(gz), 0.8);
    b.beam(x + sx, 6, Z(-gz), x + sx, legH - 1, Z(gz), 0.45);
  }
  for (const sz of [-gz, gz]) {
    b.beam(x - gx, legH - 0.5, Z(sz), x + gx, legH - 0.5, Z(sz), 1);
    b.beam(x - gx, 14, Z(sz), x + gx, 14, Z(sz), 0.6);
  }
  // the boom: two girders from behind the portal to far out over the water, and the ties between them
  const back = -16;
  const reach = 36;
  const by = legH + 1.5;
  for (const sx of [-2.6, 2.6]) {
    b.beam(x + sx, by, Z(back), x + sx, by, Z(reach), 1.1);
    b.beam(x + sx, by, Z(gz), x + sx, legH - 0.5, Z(gz), 0.8);
    b.beam(x + sx, by, Z(-gz), x + sx, legH - 0.5, Z(-gz), 0.8);
  }
  for (let v = back; v <= reach; v += 6.5) b.beam(x - 2.6, by, Z(v), x + 2.6, by, Z(v), 0.5);
  // the mast over the water-side legs, with stays to both ends of the boom
  const apex = by + 13;
  for (const sx of [-2.6, 2.6]) {
    b.beam(x + sx, by, Z(gz + 2), x, apex, Z(gz), 0.7);
    b.beam(x + sx, by, Z(gz - 3), x, apex, Z(gz), 0.5);
  }
  b.ink(mulHex(hex, 0.75));
  b.beam(x, apex, Z(gz), x, by + 0.6, Z(reach - 1), 0.3);
  b.beam(x, apex, Z(gz), x, by + 0.6, Z(reach * 0.55), 0.3);
  b.beam(x, apex, Z(gz), x, by + 0.6, Z(back + 1), 0.3);
  // the machinery house, the driver's cab, the trolley and a box on the hook
  b.ink(0xf2f2f2).tex(LAY.corrugated, 2, 2).box(x - 3.4, by + 0.6, Math.min(Z(-13), Z(-4)), x + 3.4, by + 4.6, Math.max(Z(-13), Z(-4)), ALL | 32);
  const cab = Z(16);
  b.ink(0xfafafa).tex(LAY.panel, 2, 2).box(x - 1.3, by - 3.4, cab - 1.5, x + 1.3, by - 0.7, cab + 1.5, ALL | 32);
  b.light(0.3, 1).ink(0xbfe6ff).tex(LAY.atrium, 2.6, 2.4, true).box(x - 1.32, by - 2.6, cab - 1.52, x + 1.32, by - 1.3, cab + 1.52, SIDES);
  b.light(0, 0).ink(STEEL).tex(LAY.plain).box(x - 2.2, by - 0.7, Z(24) - 1.6, x + 2.2, by - 0.1, Z(24) + 1.6, ALL | 32);
  for (const sx of [-1.8, 1.8]) for (const sz of [-1.2, 1.2]) b.box(x + sx - 0.04, by - 12, Z(24) + sz - 0.04, x + sx + 0.04, by - 0.7, Z(24) + sz + 0.04, SIDES);
  b.ink(0xf5b400).tex(LAY.container, BOX_L / 4, BOX_H).cap(LAY.corrugated, 0xc49000);
  b.box(x - BOX_W / 2, by - 14.6, Z(24) - 3, x + BOX_W / 2, by - 12, Z(24) + 3, ALL | 32);
  b.cap();
  // work lights along the boom, and red lamps on the mast and the tip
  b.ink(0xfff2d0).tex(LAY.plain).glow(glowSteady(1.4));
  for (let v = -6; v <= reach; v += 10.5) b.box(x - 0.5, by - 0.8, Z(v) - 0.25, x + 0.5, by - 0.55, Z(v) + 0.25, ALL | 32);
  b.glow(0);
  beacon(k, x, apex, Z(gz), 0xff2b2b, 0.7);
  beacon(k, x, by + 0.6, Z(reach), 0xff2b2b, 0.6);
}

/**
 * The big crane: a gantry that straddles the yard, its beam across X, with a box hanging from the trolley.
 * Nothing stands under the middle of it.
 */
export function gantryCrane(k: Kit, x: number, z: number, half: number, hex: number) {
  const b = k.b;
  b.target(x, z).glow(0).light(0, 0).ao(1).cap().ink(hex).tex(LAY.panel, 3, 3);
  const h = 34;
  for (const s of [-1, 1]) {
    const lx = x + s * half;
    // each leg is a pair that spreads along Z towards the ground, on a bogie
    for (const sz of [-7, 7]) {
      b.beam(lx, h, z + sz * 0.25, lx, 1.2, z + sz, 1.4);
      b.ink(0x2a2e38).box(lx - 1.1, 0, z + sz - 2.2, lx + 1.1, 1.3, z + sz + 2.2, ALL);
      b.ink(hex);
      k.solid(lx - 1.1, z + sz - 2.2, lx + 1.1, z + sz + 2.2, h, "crane");
    }
    b.beam(lx, 10, z - 5.3, lx, 10, z + 5.3, 0.8);
    b.beam(lx, 22, z - 3.4, lx, 22, z + 3.4, 0.7);
  }
  // the beam: two box girders with a walkway and stripes
  for (const sz of [-2, 2]) {
    b.tex(LAY.panel, 3, 3).box(x - half - 4, h, z + sz - 0.9, x + half + 4, h + 3, z + sz + 0.9, ALL | 32);
    b.ink(0xffc21a).tex(LAY.hazard, 1.5, 1.5).box(x - half - 4.05, h, z + sz - 0.95, x - half - 2.5, h + 3, z + sz + 0.95, ALL | 32);
    b.box(x + half + 2.5, h, z + sz - 0.95, x + half + 4.05, h + 3, z + sz + 0.95, ALL | 32);
    b.ink(hex);
  }
  // the trolley, its cab, the ropes and the box on the hook
  const tx = x + half * 0.28;
  b.ink(0xf2f2f2).tex(LAY.corrugated, 2, 2).box(tx - 3, h + 3, z - 3.2, tx + 3, h + 5.6, z + 3.2, ALL | 32);
  b.ink(0xfafafa).tex(LAY.panel, 2, 2).box(tx + 3.2, h - 3, z - 1.4, tx + 6, h - 0.2, z + 1.4, ALL | 32);
  b.light(0.6, 1).ink(0xbfe6ff).tex(LAY.atrium, 2.6, 2.4, true).box(tx + 3.18, h - 2.3, z - 1.42, tx + 6.02, h - 1, z + 1.42, SIDES);
  b.light(0, 0).ink(STEEL).tex(LAY.plain);
  for (const sx of [-2.6, 2.6]) for (const sz of [-1, 1]) b.box(tx + sx - 0.05, 19.4, z + sz - 0.05, tx + sx + 0.05, h, z + sz + 0.05, SIDES);
  b.box(tx - 3.2, 19, z - 1.3, tx + 3.2, 19.4, z + 1.3, ALL | 32);
  b.ink(0xe2472e).tex(LAY.container, BOX_L / 4, BOX_H).cap(LAY.corrugated, 0xb03a26);
  b.box(tx - BOX_L / 2, 19 - BOX_H, z - BOX_W / 2, tx + BOX_L / 2, 19, z + BOX_W / 2, ALL | 32);
  b.cap();
  b.ink(0xfff2d0).tex(LAY.plain).glow(glowSteady(1.5));
  for (let v = -half; v <= half; v += half / 2) b.box(x + v - 0.6, h - 0.3, z - 0.3, x + v + 0.6, h, z + 0.3, ALL | 32);
  b.glow(0);
  beacon(k, x - half - 3.5, h + 3, z, 0xff2b2b, 0.7);
  beacon(k, x + half + 3.5, h + 3, z, 0xff2b2b, 0.7);
}

export function dockyard(k: Kit, lots: Lot[]) {
  const { g, b } = k;
  b.frame(0, 0, 0, 0);
  const clear = g.world.pois.filter((p) => ["crane", "quay-north", "quay-south", "port", "warehouse"].includes(p.id));
  const stepsLeft = { n: 2 };
  let lights = 0;
  for (const lot of lots) {
    const w = lot.x1 - lot.x0;
    const d = lot.z1 - lot.z0;
    // the narrow strips are the quaysides themselves: they stay open for driving (and for the cranes)
    if (Math.min(w, d) < 20) continue;
    // keep back from the water and from the streets
    yard(k, lot.x0 + 5, lot.z0 + 5, lot.x1 - 5, lot.z1 - 5, clear, stepsLeft);
    if (lights++ < 6) {
      floodLight(k, lot.x0 + 2, lot.z0 + 2);
      floodLight(k, lot.x1 - 2, lot.z1 - 2);
    }
  }
  const crane = g.world.pois.find((p) => p.id === "crane");
  if (crane) gantryCrane(k, crane.x, crane.z, 21, 0xe2472e);
  // a quay crane on every strip that runs along a basin, its boom over the water
  const colors = [0x2b5bd6, 0xf5b400, 0x1f9f6a];
  let made = 0;
  for (const lot of lots) {
    const w = lot.x1 - lot.x0;
    const d = lot.z1 - lot.z0;
    if (d > 17 || w < 60 || made >= 3) continue;
    const cx = (lot.x0 + lot.x1) / 2 + (made % 2 ? -14 : 12);
    const cz = (lot.z0 + lot.z1) / 2;
    const north = g.world.isWater(cx, lot.z0 - 10);
    const south = g.world.isWater(cx, lot.z1 + 10);
    if (!north && !south) continue;
    quayCrane(k, cx, cz, south && !north ? 1 : -1, colors[made % colors.length]);
    made++;
  }
}
