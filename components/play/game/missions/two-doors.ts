/**
 * Ticket 4, "Two Doors, One Year": the market opens at dawn and the signs over its two halls are dark. The switches
 * are on the roofs and there are no stairs: up the crates, over the awnings of two kiosks, along a ledge and up the
 * scaffolding to the first sign; across a plank to the other hall; up more scaffolding to the second. A fall costs
 * the climb from the last ledge and nothing more. The ticket puts up the halls and everything on them, and they stand,
 * lit, until Kit has left the square.
 */
import * as THREE from "three";
import { PALETTE, WORDS } from "../config";
import { canvas2d, typefaces } from "../draw";
import type { Game, MissionDef } from "../types";
import { clamp01, seeded } from "../util";
import { hint, holdSwitch, scenery, standOn } from "./lib";

const GIVER = WORDS.giver;
/** The ledges a fall or a failure puts Kit back on, in the order they come. */
const STAGES = ["awning", "ledge", "roof", "lit", "across"];
const AWNING = 0;
const ROOFTOP = 2;
const LIT = 3;
const ACROSS = 4;

/** Everything is laid out in metres east (x) and south (z) of the middle of the gap between the two halls. */
type Box = readonly [x0: number, x1: number, z0: number, z1: number, top: number];
const ROOF = 7;
const TOWER = 11;
const LEDGE = 4.3;
const HALL_A: Box = [-12.5, -3.5, -4, 4, ROOF];
/** the ground floor of the first hall stands out to the north: its top is the ledge */
const STEP_A: Box = [-12.5, -3.5, -5.1, -4, LEDGE];
const HALL_B: Box = [3.5, 12.5, -4, 4, ROOF];
const TOWER_B: Box = [7, 12.5, -4, 4, TOWER];
const TERRACE: Box = [3.5, 7, -4, 4, ROOF];
const CRATES: Box[] = [
  [-16.2, -15, 1.6, 2.8, 1],
  [-16.2, -15, 0.4, 1.6, 2],
  [14, 15.2, 3, 4.2, 1],
  [15.2, 16.4, 3.2, 4.4, 2],
];
const KIOSKS: Box[] = [
  [-17.6, -13.6, -3, 0.4, 3.1],
  [-13, -9, -8.5, -5.1, 3.1],
  [13.8, 17.8, -1.6, 1.8, 3.1],
];
const DECKS: Box[] = [
  [-7.7, -5.6, -7.3, -5.1, 5.5],
  [-5.6, -3.5, -7.3, -5.1, 6.7],
  [3.5, 6.4, -6.2, -4, 8.2],
  [8, 10.25, -6.2, -4, 9.3],
  [10.25, 12.5, -6.2, -4, 10.4],
];
const PLANK: Box = [-3.9, 3.9, -0.45, 0.45, ROOF];
/** the signs stand along the south edge of their roofs, and face the square */
const SIGN_Z = 3.6;
const SWITCH_Z = 2.5;
const SIGNS = [
  { x0: -12.2, x1: -3.8, y0: ROOF + 0.6, y1: ROOF + 3.2, floor: ROOF, word: "MARKET", main: PALETTE.cyan, accent: PALETTE.pink },
  { x0: 7.3, x1: 12.2, y0: TOWER + 0.6, y1: TOWER + 3, floor: TOWER, word: "OPEN", main: PALETTE.pink, accent: PALETTE.sun },
];
const POLE_H = 5.4;
const POLES: [number, number][] = [
  [-15, 14],
  [-5, 14],
  [5, 14],
  [15, 14],
];
/** Where Kit is put back after a fall, for each ledge reached: x, height, z and the way to face. */
const SPOTS: [number, number, number, number][] = [
  [-15.6, 3.1, -1.6, Math.PI],
  [-10.5, LEDGE, -4.55, Math.PI / 2],
  [-8, ROOF, 0, 0],
  [-5.6, ROOF, 0, Math.PI / 2],
  [5.2, ROOF, 0, Math.PI],
];
/** how bright a lit sign is: well past white, so that it glows */
const FULL = 3;

/* ------------------------------------------------------------------ the set */

/** The cells of the one picture that every wall, crate and awning is cut from: four by four. */
const WIN_A = 0;
const SHOP_A = 1;
const DOOR_A = 2;
const SLATE = 3;
const WIN_B = 4;
const SHOP_B = 5;
const DOOR_B = 6;
const STRIPE_A = 7;
const CRATE = 8;
const WOOD = 9;
const INK = 10;
const TARP = 11;
const SHUTTER = 12;
const STRIPE_B = 13;
const CREAM = 14;
const STEEL = 15;
const CELL = 256;
const TRIM = "#fff1d6";

function paintAtlas(): { map: THREE.CanvasTexture; lights: THREE.CanvasTexture } {
  const [canvas, c] = canvas2d(CELL * 4, CELL * 4);
  const [glow, e] = canvas2d(CELL * 4, CELL * 4);
  e.fillStyle = "#000";
  e.fillRect(0, 0, CELL * 4, CELL * 4);
  const rng = seeded(7741);
  const fill = (cell: number, color: string): [number, number] => {
    const x = (cell % 4) * CELL;
    const y = (cell >> 2) * CELL;
    c.fillStyle = color;
    c.fillRect(x, y, CELL, CELL);
    return [x, y];
  };
  const grain = (x: number, y: number, count: number, dark: string, light: string) => {
    for (let i = 0; i < count; i++) {
      c.fillStyle = rng() < 0.5 ? dark : light;
      c.fillRect(x + rng() * 250, y + rng() * 252, 2 + rng() * 4, 2);
    }
  };
  const bay = (cell: number, wall: string, kind: "window" | "shop" | "door", door: string) => {
    const [x, y] = fill(cell, wall);
    c.fillStyle = "rgba(10,13,28,0.09)";
    for (let i = 26; i < CELL; i += 18) c.fillRect(x, y + i, CELL, 2);
    grain(x, y, 50, "rgba(10,13,28,0.07)", "rgba(255,255,255,0.08)");
    // a cornice along the top of every storey
    c.fillStyle = TRIM;
    c.fillRect(x, y, CELL, 16);
    c.fillStyle = "rgba(10,13,28,0.28)";
    c.fillRect(x, y + 16, CELL, 3);
    if (kind === "window") {
      c.fillStyle = TRIM;
      c.fillRect(x + 72, y + 62, 112, 150);
      c.fillRect(x + 62, y + 208, 132, 12);
      c.fillStyle = "#2a3468";
      c.fillRect(x + 82, y + 72, 92, 130);
      e.fillStyle = "#ffbf6a";
      e.fillRect(x + 82, y + 72, 92, 130);
      // a blind, half down
      c.fillStyle = "rgba(255,241,214,0.5)";
      c.fillRect(x + 82, y + 72, 92, 44);
      e.fillStyle = "rgba(0,0,0,0.4)";
      e.fillRect(x + 82, y + 72, 92, 44);
      c.fillStyle = TRIM;
      e.fillStyle = "#000";
      for (const ctx of [c, e]) {
        ctx.fillRect(x + 126, y + 72, 5, 130);
        ctx.fillRect(x + 82, y + 134, 92, 5);
      }
      return;
    }
    // the ground floor: a name board, a plinth, and a shop window or the door
    c.fillStyle = "#171a30";
    c.fillRect(x + 18, y + 28, 220, 24);
    c.fillStyle = "rgba(10,13,28,0.5)";
    c.fillRect(x, y + 226, CELL, 30);
    if (kind === "shop") {
      c.fillStyle = TRIM;
      c.fillRect(x + 22, y + 64, 212, 152);
      c.fillStyle = "#2a3468";
      c.fillRect(x + 32, y + 74, 192, 132);
      e.fillStyle = "#ffd08a";
      e.fillRect(x + 32, y + 74, 192, 132);
      // what is on the shelves, against the light
      for (let i = 0; i < 6; i++) {
        const w = 18 + rng() * 14;
        const h = 22 + rng() * 40;
        for (const ctx of [c, e]) {
          ctx.fillStyle = ctx === c ? "#1b2148" : "rgba(0,0,0,0.62)";
          ctx.fillRect(x + 40 + i * 30, y + 206 - h, w, h);
        }
      }
      c.fillStyle = TRIM;
      c.fillRect(x + 126, y + 74, 5, 132);
      e.fillStyle = "#000";
      e.fillRect(x + 126, y + 74, 5, 132);
      return;
    }
    c.fillStyle = TRIM;
    c.fillRect(x + 52, y + 56, 152, 200);
    c.fillStyle = door;
    c.fillRect(x + 64, y + 100, 128, 156);
    c.fillStyle = "rgba(10,13,28,0.45)";
    c.fillRect(x + 126, y + 100, 4, 156);
    c.strokeStyle = "rgba(255,255,255,0.22)";
    c.lineWidth = 3;
    c.strokeRect(x + 74, y + 112, 44, 60);
    c.strokeRect(x + 138, y + 112, 44, 60);
    c.fillStyle = PALETTE.sun;
    c.fillRect(x + 116, y + 182, 6, 16);
    c.fillRect(x + 134, y + 182, 6, 16);
    // the light over the door, and the lamp above it
    for (const ctx of [c, e]) {
      ctx.fillStyle = "#ffe2a0";
      ctx.fillRect(x + 64, y + 66, 128, 26);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x + 128, y + 40, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const stripes = (cell: number, color: string) => {
    const [x, y] = fill(cell, TRIM);
    c.fillStyle = color;
    for (let i = 0; i < 8; i += 2) c.fillRect(x + i * 32, y, 32, CELL);
    c.fillStyle = "rgba(10,13,28,0.12)";
    c.fillRect(x, y + CELL - 26, CELL, 26);
  };

  bay(WIN_A, "#e8694b", "window", "");
  bay(SHOP_A, "#e8694b", "shop", "");
  bay(DOOR_A, "#e8694b", "door", "#5a2ea6");
  bay(WIN_B, "#2b9f99", "window", "");
  bay(SHOP_B, "#2b9f99", "shop", "");
  bay(DOOR_B, "#2b9f99", "door", "#c2371f");
  stripes(STRIPE_A, PALETTE.tomato);
  stripes(STRIPE_B, "#1f8fd6");

  // a flat roof: dark felt, gravel, and a pale kerb round the edge
  {
    const [x, y] = fill(SLATE, "#565d86");
    grain(x, y, 360, "rgba(10,13,28,0.3)", "rgba(255,255,255,0.16)");
    c.strokeStyle = "#aab1d2";
    c.lineWidth = 12;
    c.strokeRect(x + 6, y + 6, CELL - 12, CELL - 12);
  }
  // a crate, drawn pale so that each crate's own colour tints it
  {
    const [x, y] = fill(CRATE, "#f3efe6");
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.2)";
      c.fillRect(x, y + i * 43, CELL, 41);
      c.fillStyle = "rgba(0,0,0,0.22)";
      c.fillRect(x, y + i * 43 + 41, CELL, 2);
    }
    c.strokeStyle = "rgba(20,16,30,0.5)";
    c.lineWidth = 26;
    c.strokeRect(x + 13, y + 13, 230, 230);
    c.lineWidth = 20;
    c.beginPath();
    c.moveTo(x + 26, y + 230);
    c.lineTo(x + 230, y + 26);
    c.stroke();
  }
  // boards, for the decks and the plank
  {
    const [x, y] = fill(WOOD, "#c79a5b");
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)";
      c.fillRect(x, y + i * 43, CELL, 40);
      c.fillStyle = "rgba(40,22,8,0.5)";
      c.fillRect(x, y + i * 43 + 40, CELL, 3);
    }
    grain(x, y, 90, "rgba(40,22,8,0.25)", "rgba(255,255,255,0.12)");
  }
  {
    const [x, y] = fill(INK, "#1d2138");
    grain(x, y, 60, "rgba(0,0,0,0.25)", "rgba(255,255,255,0.05)");
  }
  // a sheet: pale, with folds, tinted by whoever hangs it
  {
    const [x, y] = fill(TARP, "#f4f1ea");
    for (let i = 0; i < 6; i++) {
      const fold = c.createLinearGradient(x + i * 43, 0, x + i * 43 + 43, 0);
      fold.addColorStop(0, "rgba(0,0,0,0.16)");
      fold.addColorStop(0.5, "rgba(255,255,255,0.1)");
      fold.addColorStop(1, "rgba(0,0,0,0.1)");
      c.fillStyle = fold;
      c.fillRect(x + i * 43, y, 43, CELL);
    }
  }
  // the front of a kiosk, shut for the night
  {
    const [x, y] = fill(SHUTTER, "#eee2c6");
    c.fillStyle = "#8d96b8";
    c.fillRect(x + 22, y + 34, 212, 150);
    c.fillStyle = "rgba(10,13,28,0.28)";
    for (let i = 0; i < 12; i++) c.fillRect(x + 22, y + 34 + i * 12.5, 212, 3);
    c.fillStyle = "#171a30";
    c.fillRect(x, y + 184, CELL, 14);
    c.fillStyle = "rgba(10,13,28,0.2)";
    c.fillRect(x, y + 198, CELL, 58);
  }
  fill(CREAM, TRIM);
  fill(STEEL, "#ffffff");

  const map = new THREE.CanvasTexture(canvas);
  const lights = new THREE.CanvasTexture(glow);
  for (const t of [map, lights]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
  }
  return { map, lights };
}

/** The neon of one sign: its own colours on black, so the same picture is both what it looks like and what glows. */
function paintSign(wide: number, high: number, word: string, main: string, accent: string, display: string): THREE.CanvasTexture {
  const h = 320;
  const w = Math.round((h * wide) / high);
  const [canvas, c] = canvas2d(w, h);
  c.fillStyle = "#05060c";
  c.fillRect(0, 0, w, h);
  c.lineJoin = "round";
  c.lineCap = "round";
  const tube = (color: string, width: number, draw: () => void) => {
    // a soft halo first, then the tube, then its hot core
    c.shadowColor = color;
    c.shadowBlur = 26;
    c.strokeStyle = color;
    c.lineWidth = width;
    draw();
    c.shadowBlur = 0;
    c.strokeStyle = "rgba(255,255,255,0.8)";
    c.lineWidth = width * 0.3;
    draw();
  };
  tube(accent, 9, () => {
    c.beginPath();
    c.roundRect(22, 22, w - 44, h - 44, 34);
    c.stroke();
  });
  c.font = `800 ${Math.round(h * 0.5)}px ${display}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  // the word is fitted to the board, whatever the typeface turns out to be
  const fit = Math.min(1, (w - 120) / Math.max(1, c.measureText(word).width));
  c.save();
  c.translate(w / 2, h / 2 + 8);
  c.scale(fit, 1);
  tube(main, 11, () => c.strokeText(word, 0, 0));
  c.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

interface MarketSet {
  /** 0..1 while a switch is held: the tubes stutter as the power comes */
  charge(sign: number, k: number): void;
  /** instant: already lit when the ticket is picked up again */
  light(sign: number, instant?: boolean): void;
  /** The strings of bulbs over the square come on, one after another. */
  festoon(): void;
  update(dt: number): void;
  dispose(): void;
}

function buildSet(g: Game, ox: number, oz: number): MarketSet {
  const rng = seeded(8817);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const tint = new THREE.Color();
  const pad = 3 / (CELL * 4);

  /** One four-sided face: its corners (x, y, z each) go round anticlockwise as seen from its front, from the bottom left. */
  const quad = (p: number[], cell: number, color = "#ffffff", both = false) => {
    const base = pos.length / 3;
    const ux = p[3] - p[0];
    const uy = p[4] - p[1];
    const uz = p[5] - p[2];
    const vx = p[9] - p[0];
    const vy = p[10] - p[1];
    const vz = p[11] - p[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const u0 = (cell % 4) / 4 + pad;
    const u1 = u0 + 0.25 - pad * 2;
    const v0 = 1 - ((cell >> 2) + 1) / 4 + pad;
    const v1 = v0 + 0.25 - pad * 2;
    tint.set(color);
    for (let i = 0; i < 4; i++) {
      pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      nor.push(nx / len, ny / len, nz / len);
      col.push(tint.r, tint.g, tint.b);
    }
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (both) idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  /** An upright face from (ax, az) to (bx, bz), left to right as seen from outside, cut into one bay for each cell given. */
  const wall = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, cells: number[], color?: string) => {
    const n = cells.length;
    for (let i = 0; i < n; i++) {
      const x0 = ax + ((bx - ax) * i) / n;
      const z0 = az + ((bz - az) * i) / n;
      const x1 = ax + ((bx - ax) * (i + 1)) / n;
      const z1 = az + ((bz - az) * (i + 1)) / n;
      quad([x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0], cells[i], color);
    }
  };
  /** A block: its four sides (south, east, north, west: one cell for all, or the bays of each) and its lid. */
  const block = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, sides: number | number[][], lid: number, color?: string) => {
    const faces = typeof sides === "number" ? [[sides], [sides], [sides], [sides]] : sides;
    wall(x0, z1, x1, z1, y0, y1, faces[0], color);
    wall(x1, z1, x1, z0, y0, y1, faces[1], color);
    wall(x1, z0, x0, z0, y0, y1, faces[2], color);
    wall(x0, z0, x0, z1, y0, y1, faces[3], color);
    quad([x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], lid, color);
  };
  const under = (x0: number, x1: number, z0: number, z1: number, y: number, cell: number, color?: string) => quad([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], cell, color);
  /** A flat bar from a to b, seen from both sides: rails, braces, struts. */
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, color: string, cell = STEEL) =>
    quad([ax, ay, az, bx, by, bz, bx, by + width, bz, ax, ay + width, az], cell, color, true);
  const post = (x: number, z: number, y0: number, y1: number, width: number, color: string) => block(x - width / 2, x + width / 2, z - width / 2, z + width / 2, y0, y1, STEEL, STEEL, color);

  // the two halls: a ground floor of shop windows with the door in the middle of the front, and windows above
  const hall = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, front: number[], other: number, bays: number, lid: number) => {
    const row = Array.from({ length: bays }, () => other);
    block(x0, x1, z0, z1, y0, y1, [front, row, row, row], lid);
  };
  hall(HALL_A[0], HALL_A[1], STEP_A[2], HALL_A[3], 0, LEDGE, [SHOP_A, DOOR_A, SHOP_A], SHOP_A, 3, CREAM);
  hall(HALL_A[0], HALL_A[1], HALL_A[2], HALL_A[3], LEDGE, ROOF, [WIN_A, WIN_A, WIN_A], WIN_A, 3, SLATE);
  hall(HALL_B[0], HALL_B[1], HALL_B[2], HALL_B[3], 0, LEDGE, [SHOP_B, DOOR_B, SHOP_B], SHOP_B, 3, CREAM);
  hall(HALL_B[0], HALL_B[1], HALL_B[2], HALL_B[3], LEDGE, ROOF, [WIN_B, WIN_B, WIN_B], WIN_B, 3, SLATE);
  hall(TOWER_B[0], TOWER_B[1], TOWER_B[2], TOWER_B[3], ROOF, TOWER, [WIN_B, WIN_B], WIN_B, 2, SLATE);

  const crateTints = [PALETTE.sun, "#f1e7d0", PALETTE.tomato, "#4f7bff", "#f1e7d0"];
  for (const [x0, x1, z0, z1, top] of CRATES) {
    for (let y = 0; y < top; y++) {
      const j = y === 0 ? 0 : 0.04 + rng() * 0.05;
      block(x0 + j, x1 - j, z0 + j, z1 - j, y, Math.min(top, y + 1), CRATE, CRATE, crateTints[Math.floor(rng() * crateTints.length)]);
    }
  }
  KIOSKS.forEach(([x0, x1, z0, z1, top], i) => {
    const eave = top - 0.55;
    block(x0 + 0.18, x1 - 0.18, z0 + 0.18, z1 - 0.18, 0, eave, SHUTTER, INK);
    block(x0 - 0.08, x1 + 0.08, z0 - 0.08, z1 + 0.08, eave, top, i === 1 ? STRIPE_B : STRIPE_A, i === 1 ? STRIPE_B : STRIPE_A);
    under(x0 - 0.08, x1 + 0.08, z0 - 0.08, z1 + 0.08, eave, INK);
  });
  // scaffolding: four poles, rails every two metres, a deck of boards on top, and sheets hung on the sides that face out
  const sheets = [PALETTE.sun, "#3f6bff", PALETTE.tomato, PALETTE.sun, "#3f6bff"];
  const steel = "#9aa3c7";
  DECKS.forEach(([x0, x1, z0, z1, top], i) => {
    for (const [x, z] of [
      [x0 + 0.06, z0 + 0.06],
      [x1 - 0.06, z0 + 0.06],
      [x0 + 0.06, z1 - 0.06],
      [x1 - 0.06, z1 - 0.06],
    ])
      post(x, z, 0, top + 0.02, 0.1, steel);
    for (let y = 1.9; y < top - 0.6; y += 1.9) {
      bar(x0, y, z0, x1, y, z0, 0.08, steel);
      bar(x0, y, z1, x1, y, z1, 0.08, steel);
      bar(x0, y, z0, x0, y, z1, 0.08, steel);
      bar(x1, y, z0, x1, y, z1, 0.08, steel);
    }
    bar(x0, 0.3, z1, x0, Math.min(top - 0.4, 3.6), z0, 0.08, steel);
    bar(x1, 0.3, z0, x1, Math.min(top - 0.4, 3.6), z1, 0.08, steel);
    block(x0, x1, z0, z1, top - 0.14, top, WOOD, WOOD);
    under(x0, x1, z0, z1, top - 0.14, INK);
    // the sheet hangs on the north side, away from the hall, with its top a little below the deck
    quad([x1 - 0.1, 0.5, z0 - 0.03, x0 + 0.1, 0.5, z0 - 0.03, x0 + 0.1, top - 0.35, z0 - 0.03, x1 - 0.1, top - 0.35, z0 - 0.03], TARP, sheets[i], true);
  });
  // the plank, on a beam of its own
  block(PLANK[0], PLANK[1], PLANK[2], PLANK[3], ROOF - 0.12, ROOF + 0.01, WOOD, WOOD);
  under(PLANK[0], PLANK[1], PLANK[2], PLANK[3], ROOF - 0.12, WOOD);
  block(PLANK[0] + 0.1, PLANK[1] - 0.1, -0.12, 0.12, ROOF - 0.5, ROOF - 0.12, INK, INK);
  under(PLANK[0] + 0.1, PLANK[1] - 0.1, -0.12, 0.12, ROOF - 0.5, INK);
  // each sign: a dark board on two legs, propped from behind, with the switch on a post at its back
  for (const s of SIGNS) {
    block(s.x0, s.x1, SIGN_Z - 0.12, SIGN_Z + 0.1, s.y0, s.y1, INK, INK);
    under(s.x0, s.x1, SIGN_Z - 0.12, SIGN_Z + 0.1, s.y0, INK);
    for (const x of [s.x0 + 0.5, s.x1 - 0.5]) {
      post(x, SIGN_Z, s.floor, s.y0, 0.16, "#3a4066");
      bar(x, s.y0 + 1.2, SIGN_Z - 0.12, x, s.floor, SIGN_Z - 1.9, 0.12, "#3a4066");
    }
    // the back of the board, as Kit sees it from the roof: a frame of steel, not a black wall
    const back = SIGN_Z - 0.13;
    const rib = (x0: number, x1: number, y0: number, y1: number) => quad([x1, y0, back, x0, y0, back, x0, y1, back, x1, y1, back], STEEL, "#4a5282");
    rib(s.x0, s.x1, s.y0, s.y0 + 0.14);
    rib(s.x0, s.x1, s.y1 - 0.14, s.y1);
    rib(s.x0, s.x1, (s.y0 + s.y1) / 2 - 0.06, (s.y0 + s.y1) / 2 + 0.06);
    const ribs = Math.round((s.x1 - s.x0) / 1.4);
    for (let i = 0; i <= ribs; i++) {
      const x = s.x0 + 0.07 + ((s.x1 - s.x0 - 0.14) * i) / ribs;
      rib(x - 0.07, x + 0.07, s.y0, s.y1);
    }
    const sx = (s.x0 + s.x1) / 2;
    post(sx, SIGN_Z - 0.45, s.floor, s.floor + 1.05, 0.2, "#3a4066");
  }
  for (const [x, z] of POLES) {
    post(x, z, 0, POLE_H, 0.14, "#3a4066");
    block(x - 0.28, x + 0.28, z - 0.28, z + 0.28, 0, 0.3, STEEL, STEEL, "#3a4066");
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  const atlas = paintAtlas();
  const material = new THREE.MeshStandardMaterial({ map: atlas.map, emissiveMap: atlas.lights, emissive: "#ffffff", emissiveIntensity: 1.25, vertexColors: true, roughness: 0.82, metalness: 0.02 });
  const group = new THREE.Group();
  group.name = "two-doors";
  group.position.set(ox, 0, oz);
  const body = new THREE.Mesh(geometry, material);
  body.castShadow = body.receiveShadow = true;
  group.add(body);

  // the signs themselves: dark until their switch is thrown
  const disposables: { dispose(): void }[] = [geometry, material, atlas.map, atlas.lights];
  let gone = false;
  const signs = SIGNS.map((s) => {
    const wide = s.x1 - s.x0 - 0.2;
    const high = s.y1 - s.y0 - 0.2;
    const face = new THREE.MeshStandardMaterial({ color: "#8d96b8", emissive: "#ffffff", emissiveIntensity: 0, roughness: 0.5, metalness: 0 });
    const plane = new THREE.PlaneGeometry(wide, high);
    const mesh = new THREE.Mesh(plane, face);
    mesh.position.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, SIGN_Z + 0.13);
    group.add(mesh);
    // the switch: amber while it waits, teal once thrown
    const knob = new THREE.MeshStandardMaterial({ color: "#2a2233", emissive: PALETTE.sun, emissiveIntensity: 2.4, roughness: 0.4 });
    const box = new THREE.BoxGeometry(0.36, 0.3, 0.2);
    const button = new THREE.Mesh(box, knob);
    button.position.set((s.x0 + s.x1) / 2, s.floor + 1.12, SIGN_Z - 0.45);
    group.add(button);
    // the light it throws on the square: no real lamp, a pool of its colour on the paving
    const pool = new THREE.MeshBasicMaterial({ color: s.main, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const spread = new THREE.PlaneGeometry(s.x1 - s.x0 + 9, 13).rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(spread, pool);
    floor.position.set((s.x0 + s.x1) / 2, g.world.ground(ox, oz + 10) + 0.07, 10.5);
    floor.renderOrder = 2;
    floor.visible = false;
    group.add(floor);
    disposables.push(face, plane, knob, box, pool, spread);
    return { face, knob, pool, floor, lit: false, t: 0, charge: 0, wide, high, word: s.word, main: s.main, accent: s.accent };
  });
  // the pools share one soft round picture
  {
    const [canvas, c] = canvas2d(128, 128);
    const soft = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    soft.addColorStop(0, "rgba(255,255,255,1)");
    soft.addColorStop(0.55, "rgba(255,255,255,0.35)");
    soft.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = soft;
    c.fillRect(0, 0, 128, 128);
    const round = new THREE.CanvasTexture(canvas);
    disposables.push(round);
    for (const s of signs) s.pool.map = round;
  }
  void typefaces(g.canvas).then((fonts) => {
    if (gone) return;
    for (const s of signs) {
      const neon = paintSign(s.wide, s.high, s.word, s.main, s.accent, fonts.display);
      disposables.push(neon);
      s.face.map = s.face.emissiveMap = neon;
      s.face.needsUpdate = true;
    }
  });

  // strings of bulbs from the roofs to the poles and from pole to pole: dark until the market is open
  const strings: [number, number, number, number, number, number][] = [
    [HALL_A[0], ROOF + 0.25, HALL_A[3], POLES[0][0], POLE_H, POLES[0][1]],
    [HALL_A[1], ROOF + 0.25, HALL_A[3], POLES[1][0], POLE_H, POLES[1][1]],
    [HALL_B[0], ROOF + 0.25, HALL_B[3], POLES[2][0], POLE_H, POLES[2][1]],
    [TOWER_B[1], TOWER + 0.25, TOWER_B[3], POLES[3][0], POLE_H, POLES[3][1]],
    [HALL_A[1], ROOF + 0.25, HALL_A[3], HALL_B[0], ROOF + 0.25, HALL_B[3]],
    [POLES[0][0], POLE_H, POLES[0][1], POLES[1][0], POLE_H, POLES[1][1]],
    [POLES[1][0], POLE_H, POLES[1][1], POLES[2][0], POLE_H, POLES[2][1]],
    [POLES[2][0], POLE_H, POLES[2][1], POLES[3][0], POLE_H, POLES[3][1]],
  ];
  const PER = 10;
  const bulbGeo = new THREE.IcosahedronGeometry(0.11, 0);
  const bulbMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, strings.length * PER);
  const wire: number[] = [];
  const m4 = new THREE.Matrix4();
  const off = new THREE.Color(0.05, 0.05, 0.07);
  const glowing = [PALETTE.sun, PALETTE.pink, PALETTE.cyan, "#fff1d6"].map((hex) => new THREE.Color(hex).multiplyScalar(2.6));
  strings.forEach(([ax, ay, az, bx, by, bz], s) => {
    const sag = Math.hypot(bx - ax, bz - az) * 0.09;
    const at = (t: number): [number, number, number] => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
    for (let i = 0; i <= PER; i++) {
      if (i < PER) wire.push(...at(i / PER), ...at((i + 1) / PER));
      if (i === PER) break;
      const [x, y, z] = at((i + 0.5) / PER);
      m4.makeTranslation(x, y - 0.13, z);
      bulbs.setMatrixAt(s * PER + i, m4);
      bulbs.setColorAt(s * PER + i, off);
    }
  });
  bulbs.instanceMatrix.needsUpdate = true;
  bulbs.computeBoundingSphere();
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: "#141726" });
  group.add(bulbs, new THREE.LineSegments(wireGeo, wireMat));
  disposables.push(bulbGeo, bulbMat, bulbs, wireGeo, wireMat);
  g.scene.add(group);

  // what is solid: every block up to its top
  const solids: number[] = [];
  const solid = ([x0, x1, z0, z1, top]: Box, tag: string) => solids.push(g.physics.addBox(ox + x0, oz + z0, ox + x1, oz + z1, top, tag));
  for (const b of [HALL_A, STEP_A, HALL_B, TOWER_B]) solid(b, "wall");
  for (const b of CRATES) solid(b, "crate");
  for (const b of KIOSKS) solid(b, "wall");
  for (const b of DECKS) solid(b, "scaffold");
  for (const s of SIGNS) solid([s.x0, s.x1, SIGN_Z - 0.15, SIGN_Z + 0.15, s.y1], "wall");
  for (const [x, z] of POLES) solids.push(g.physics.addCircle(ox + x, oz + z, 0.14, POLE_H, "post"));
  /**
   * The plank is only solid while Kit is up at its height. A solid thing here reaches all the way to the ground, and
   * down there it would be a wall nobody can see, across the way between the two halls.
   */
  let plank = 0;

  /** -1 while the bulbs are dark, then how many seconds the wave has run */
  let wave = -1;
  let shownBulbs = 0;
  let clock = 0;

  return {
    charge(i, k) {
      signs[i].charge = k;
    },
    light(i, instant = false) {
      const s = signs[i];
      if (s.lit) return;
      s.lit = true;
      s.t = instant ? 10 : 0;
      s.knob.emissive.set(PALETTE.green);
    },
    festoon() {
      if (wave < 0) wave = 0;
    },
    update(dt) {
      clock += dt;
      const high = g.player.mode === "foot" && g.player.pos.y > 5.2;
      if (high && !plank) plank = g.physics.addBox(ox + PLANK[0], oz + PLANK[2], ox + PLANK[1], oz + PLANK[3], PLANK[4], "plank");
      else if (!high && plank) {
        g.physics.remove(plank);
        plank = 0;
      }
      for (const s of signs) {
        let level = 0;
        if (s.lit) {
          s.t += dt;
          // it catches twice before it holds, as tubes do
          level = s.t < 0.08 ? 1 : s.t < 0.22 ? 0.04 : s.t < 0.32 ? 0.8 : s.t < 0.46 ? 0.08 : 1 + 0.04 * Math.sin(s.t * 2.7);
        } else if (s.charge > 0) {
          const stutter = Math.sin(clock * 47) + Math.sin(clock * 31.3) > 0.2 ? 1 : 0.3;
          level = s.charge * 0.4 * stutter;
          s.knob.emissiveIntensity = 2.4 + s.charge * 2;
        } else s.knob.emissiveIntensity = 2.1 + 0.9 * Math.sin(clock * 5);
        s.face.emissiveIntensity = level * FULL;
        const shine = clamp01(level) * 0.4;
        s.pool.opacity = shine;
        s.floor.visible = shine > 0.01;
      }
      if (wave >= 0 && shownBulbs < bulbs.count) {
        wave += dt;
        const upTo = Math.min(bulbs.count, Math.floor(wave / 0.022));
        for (; shownBulbs < upTo; shownBulbs++) bulbs.setColorAt(shownBulbs, glowing[shownBulbs % glowing.length]);
        if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      if (gone) return;
      gone = true;
      g.scene.remove(group);
      for (const id of solids) g.physics.remove(id);
      if (plank) g.physics.remove(plank);
      for (const d of disposables) d.dispose();
    },
  };
}

/* --------------------------------------------------------------- the ticket */

const twoDoors: MissionDef = {
  id: "two-doors",
  title: "Two Doors, One Year",
  kind: "climb",
  giver: GIVER,
  brief: "The market opens at dawn and both signs are dark. Switches are on the roofs. No stairs.",
  at: "market",
  needs: ["clean-tables"],
  reward: 175,
  notes: ["job3", "job4"],
  async run(m) {
    const g = m.g;
    const at = g.world.poi("market");
    const ox = at.x;
    const oz = at.z - 21;
    const from = STAGES.indexOf(m.lastCheckpoint ?? "");

    // built before anything is waited for: after a failure Kit is put back on a ledge that has to be there already
    const set = buildSet(g, ox, oz);
    scenery(m, () => set.dispose(), set.update);
    if (from >= LIT) set.light(0, true);

    // a quiet job: nobody is pulled over in the square tonight
    const policed = g.heat.enabled;
    g.heat.enabled = false;
    m.onEnd(() => {
      g.heat.enabled = policed;
    });

    const p = g.player.pos;
    const on = (b: Box) => g.player.mode === "foot" && g.player.grounded && Math.abs(p.y - b[4]) < 0.25 && p.x > ox + b[0] && p.x < ox + b[1] && p.z > oz + b[2] && p.z < oz + b[3];
    let reached = from;
    const take = (stage: number, line?: string) => {
      reached = stage;
      m.checkpoint(STAGES[stage]);
      g.audio.sfx("checkpoint");
      if (line) void m.say(GIVER, line);
    };
    // each ledge counts once, and only on the way up
    m.each(() => {
      if (reached < AWNING && on(KIOSKS[0])) take(AWNING, "That's the idea. Awnings hold more than you'd think.");
      else if (reached < 1 && on(STEP_A)) take(1, "Narrow ledge. The scaffolding at the far end goes up.");
      else if (reached < ROOFTOP && on(HALL_A)) take(ROOFTOP);
      else if (reached === LIT && on(TERRACE)) take(ACROSS);
    });
    // a fall to the paving costs the climb from the last ledge, and nothing else: Kit is put straight back on it
    let fallen = 0;
    let falls = 0;
    let lift = true;
    m.each((dt) => {
      const low = lift && reached >= AWNING && g.player.mode === "foot" && g.player.grounded && p.y < 0.6 && !g.cam.inCutscene;
      fallen = low ? fallen + dt : 0;
      if (fallen < 0.3) return;
      fallen = 0;
      const [x, y, z, heading] = SPOTS[reached];
      g.fx.burst(p.x, p.y + 1, p.z, PALETTE.cyan, 14);
      standOn(g, ox + x, y, oz + z, heading);
      // a body that cannot be stood on a ledge (a stand-in for Kit) is left where it fell, and climbs again
      if (p.y < y - 0.5) lift = false;
      g.fx.burst(ox + x, y + 1, oz + z, PALETTE.cyan, 14);
      g.post.flash(PALETTE.cyan, 0.3, 0.3);
      g.audio.sfx("zap", { volume: 0.6 });
      if (falls++ === 0) void m.say(GIVER, "Gravity still works. Back up you go.");
    });

    m.progress("Signs", from >= LIT ? 1 : 0, 2);
    if (from < 0) {
      // the cut to the first shot is also what hides the halls being put up
      const scene = m.cutscene([
        { from: [ox + 3, 2, oz + 31], to: [ox - 2, 4.4, oz + 25], look: [ox, 7.6, oz + 2], seconds: 2.8, fov: 52 },
        { from: [ox - 25, 2.2, oz + 9], to: [ox - 21, 8.6, oz + 5], look: [ox - 9, 5.4, oz - 1], seconds: 2.4, fov: 50 },
      ]);
      if (g.player.mode === "foot") g.player.heading = Math.PI;
      void m.say(GIVER, "Market opens at dawn and both its signs are dark. The switches are on the roofs.", 4.4);
      await scene;
      void m.say(GIVER, "No stairs, I'm afraid. Crates, awnings, scaffolding. Think vertical.");
    }

    if (from < ROOFTOP) {
      m.objective("Climb to the first sign", `${hint(g, "jump")} · ${hint(g, "run")}`);
      const way = from < 0 ? m.marker(ox - 15.6, oz + 4.4, { radius: 1.6, color: PALETTE.sun, label: "The way up" }) : null;
      if (way) {
        await m.until(() => p.y > 0.8 || reached >= AWNING);
        way.remove();
      }
      await m.until(() => reached >= ROOFTOP);
    }

    const throwSwitch = async (i: number, first: string) => {
      const s = SIGNS[i];
      const x = ox + (s.x0 + s.x1) / 2;
      const z = oz + SWITCH_Z;
      const pad = m.marker(x, z, { radius: 1.5, color: PALETTE.sun, label: "The switch" });
      const roof: Box = i === 0 ? HALL_A : TOWER_B;
      // until Kit stands on that roof, the way up is the thing to say; then the switch
      const tell = m.each(() => {
        if (on(roof)) m.objective(`Switch on the ${first} sign`, hint(g, "hold"));
      });
      await holdSwitch(m, "Switch on the sign", x, z, { y: s.floor, radius: 1.7, seconds: 1.2, onCharge: (k) => set.charge(i, k) });
      tell();
      pad.remove();
      set.charge(i, 0);
      set.light(i);
      g.audio.sfx("zap", { x, z });
      g.post.flash(s.main, 0.32, 0.45);
      g.fx.sparks(x, s.y0 + 0.4, oz + SIGN_Z + 0.4, 0, 1, 14);
      g.fx.burst(x, s.y1 - 0.6, oz + SIGN_Z + 0.5, s.main, 22);
      m.progress("Signs", i + 1, 2);
    };

    if (from < LIT) {
      m.objective("Find the switch behind the first sign");
      void m.say(GIVER, "First roof. The switch is behind the sign. Hold it down.");
      await throwSwitch(0, "first");
      m.objective("One sign lit");
      void m.say(GIVER, "There it goes. Look at that.", 2.4);
      // seen from the square, where it is meant to be seen from
      await m.cutscene([{ from: [ox - 11.5, 1.5, oz + 18], to: [ox - 9.8, 2.5, oz + 14], look: [ox - 8, 8.6, oz + SIGN_Z], seconds: 2.6, fov: 46 }]);
      take(LIT);
    }

    if (reached < ACROSS) {
      m.objective("Cross the plank to the other roof", "A steady walk does it");
      void m.say(GIVER, "One door open. The other is across the plank. Don't look down.");
      const far = m.marker(ox + 5.2, oz, { radius: 1.5, color: PALETTE.sun, label: "The other roof" });
      await m.until(() => reached >= ACROSS);
      far.remove();
      void m.say(GIVER, "Told you. Now the scaffolding behind the tower, up to the last switch.");
    } else void m.say(GIVER, "Back on the roof. The scaffolding behind the tower goes up.");

    m.objective("Climb to the second sign", "Up the scaffolding behind the tower");
    await throwSwitch(1, "second");

    // the market is open: the bulbs come on across the square, and the robots of the quarter come to dance under them
    set.festoon();
    m.objective("The market is open");
    const party = g.peds.gather?.(ox, oz + 12, { mood: "dance", count: 8, radius: 5 });
    if (party) scenery(m, party);
    const pan = m.cutscene([
      // from over Kit's shoulder: the square lighting up below
      { from: [ox + 16, 16.5, oz - 7], to: [ox + 13, 15.2, oz - 6], look: [ox - 1, 3, oz + 15], seconds: 3.2, fov: 55 },
      // and from the square: a slow walk past both signs, with the towers of Downtown behind them
      { from: [ox - 20, 1.8, oz + 29], to: [ox + 14, 3.4, oz + 26], look: [ox, 7.8, oz + 2], seconds: 5.4, fov: 48 },
    ]);
    await m.race(pan, m.wait(2.8));
    void m.say(GIVER, "Both doors open. Take a second, Kit. You earned the view.", 4.6);
    await pan;
  },
};

export default twoDoors;
