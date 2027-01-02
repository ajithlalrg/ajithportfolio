/**
 * The pictures the buildings are dressed in, drawn on canvases and stacked in two array textures:
 * wall and window patterns that repeat (one layer each), and signs (text, drawn once each).
 *
 * A wall layer is drawn twice over: its colours, and a mask that says what each texel is
 * (white: wall, which takes the building's colour; grey: trim, which keeps its own; black: glass).
 * Window layers hold two windows across and two up, so that neighbours differ a little.
 */
import * as THREE from "three";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Rng } from "../types";
import { seeded } from "../util";
import { BOARDS, EXTRA, FREIGHT, SHOPS } from "./words";

export const LAY = {
  plain: 0,
  brick: 1,
  concrete: 2,
  panel: 3,
  corrugated: 4,
  container: 5,
  roller: 6,
  wood: 7,
  tiles: 8,
  gravel: 9,
  stripes: 10,
  hazard: 11,
  checker: 12,
  hedge: 13,
  splash: 14,
  seats: 15,
  solar: 16,
  oldWin: 17,
  archWin: 18,
  brickWin: 19,
  shop: 20,
  houseWin: 21,
  hotelWin: 22,
  officeWin: 23,
  factoryWin: 24,
  diner: 25,
  // from here on the glass takes the building's colour
  curtain: 26,
  ribbon: 27,
  fins: 28,
  techGlass: 29,
  atrium: 30,
} as const;
export const TINT_FROM = LAY.curtain;
const LAYERS = 31;

const WALL = "#ffffff";
const TRIM = "#808080";
const GLASS = "#000000";
const S = 512;
const C = 256;

type Ctx = CanvasRenderingContext2D;

/** Draws on the colours and on the mask at once. */
class Painter {
  constructor(
    readonly c: Ctx,
    readonly m: Ctx,
    readonly rng: Rng,
  ) {}
  begin(color: string, mask = WALL) {
    this.c.globalAlpha = 1;
    this.r(0, 0, S, S, color, mask);
  }
  r(x: number, y: number, w: number, h: number, color: string, mask = WALL) {
    this.c.fillStyle = color;
    this.c.fillRect(x, y, w, h);
    this.m.fillStyle = mask;
    this.m.fillRect(x, y, w, h);
  }
  /** Darkens (or, with a light colour, brightens) the colours only. */
  tone(x: number, y: number, w: number, h: number, alpha: number, color = "#000") {
    this.c.globalAlpha = alpha;
    this.c.fillStyle = color;
    this.c.fillRect(x, y, w, h);
    this.c.globalAlpha = 1;
  }
  speckle(count: number, alpha: number, size: number, color = "#000") {
    this.c.fillStyle = color;
    this.c.globalAlpha = alpha;
    for (let i = 0; i < count; i++) {
      const s = 1 + this.rng() * size;
      this.c.fillRect(this.rng() * S, this.rng() * S, s, s);
    }
    this.c.globalAlpha = 1;
  }
  /** A pane of glass. tinted: pale, to be coloured by the building; otherwise dark blue. */
  glass(x: number, y: number, w: number, h: number, tinted = false) {
    const g = this.c.createLinearGradient(0, y, 0, y + h);
    if (tinted) {
      g.addColorStop(0, "#f4f8fb");
      g.addColorStop(0.18, "#d5dde4");
      g.addColorStop(1, "#98a4b0");
    } else {
      g.addColorStop(0, "#54708f");
      g.addColorStop(0.2, "#35485f");
      g.addColorStop(1, "#1b2635");
    }
    this.c.fillStyle = g;
    this.c.fillRect(x, y, w, h);
    this.m.fillStyle = GLASS;
    this.m.fillRect(x, y, w, h);
    // a streak of light across it
    this.c.save();
    this.c.beginPath();
    this.c.rect(x, y, w, h);
    this.c.clip();
    this.c.globalAlpha = tinted ? 0.16 : 0.1;
    this.c.fillStyle = "#fff";
    this.c.beginPath();
    this.c.moveTo(x + w * 0.15, y + h);
    this.c.lineTo(x + w * 0.7, y);
    this.c.lineTo(x + w * 0.95, y);
    this.c.lineTo(x + w * 0.4, y + h);
    this.c.fill();
    this.c.restore();
    this.c.globalAlpha = 1;
  }
  /** Something pale behind the glass: it shows when the light is on. */
  inside(x: number, y: number, w: number, h: number, color: string, alpha = 0.55) {
    this.tone(x, y, w, h, alpha, color);
  }
  /** A window with its frame, bars and sill. kind picks what hangs behind it. */
  window(x: number, y: number, w: number, h: number, frame: string, opts: { cols?: number; rows?: number; sill?: boolean; kind?: number; tinted?: boolean; f?: number } = {}) {
    const f = opts.f ?? 7;
    this.tone(x - f + 3, y - f + 4, w + f * 2, h + f * 2 + 4, 0.18);
    this.r(x - f, y - f, w + f * 2, h + f * 2, frame, TRIM);
    this.glass(x, y, w, h, opts.tinted);
    const kind = opts.kind ?? 0;
    if (kind === 1) {
      // curtains drawn back
      this.inside(x, y, w * 0.22, h, "#d9c9b0");
      this.inside(x + w * 0.78, y, w * 0.22, h, "#d9c9b0");
    } else if (kind === 2) {
      // a blind half down
      this.inside(x, y, w, h * 0.45, "#c9ced6");
      for (let k = 1; k < 5; k++) this.tone(x, y + ((h * 0.45) / 5) * k, w, 2, 0.25);
    } else if (kind === 3) {
      // a lamp and a plant on the sill
      this.inside(x + w * 0.6, y + h * 0.55, w * 0.22, h * 0.45, "#7fb08a", 0.7);
      this.inside(x + w * 0.12, y + h * 0.35, w * 0.2, h * 0.16, "#ffe2a0", 0.8);
    }
    const cols = opts.cols ?? 2;
    const rows = opts.rows ?? 2;
    for (let k = 1; k < cols; k++) this.r(x + (w / cols) * k - 2, y, 4, h, frame, TRIM);
    for (let k = 1; k < rows; k++) this.r(x, y + (h / rows) * k - 2, w, 4, frame, TRIM);
    if (opts.sill !== false) {
      this.r(x - f - 5, y + h + f, w + f * 2 + 10, 9, "#efeae0", TRIM);
      this.tone(x - f, y + h + f + 9, w + f * 2, 6, 0.22);
    }
  }
  bricks(x0: number, y0: number, w: number, h: number) {
    const bw = 64;
    const bh = 32;
    for (let y = y0; y < y0 + h; y += bh) {
      const shift = ((y / bh) & 1) * (bw / 2);
      for (let x = x0 - bw; x < x0 + w; x += bw) {
        const v = 0.86 + this.rng() * 0.14;
        const tone = Math.round(v * 255);
        this.c.fillStyle = `rgb(${tone},${tone},${tone})`;
        const bx = Math.max(x0, x + shift);
        const bx1 = Math.min(x0 + w, x + shift + bw);
        if (bx1 > bx) this.c.fillRect(bx, y, bx1 - bx, bh);
      }
    }
    // mortar: its own pale colour
    for (let y = y0; y < y0 + h; y += bh) {
      this.r(x0, y, w, 3, "#cdc4b6", TRIM);
      const shift = ((y / bh) & 1) * (bw / 2);
      for (let x = x0 + shift; x < x0 + w; x += bw) this.r(x, y, 3, bh, "#cdc4b6", TRIM);
    }
  }
}

const paints: ((p: Painter) => void)[] = [];
const paint = (layer: number, fn: (p: Painter) => void) => {
  paints[layer] = fn;
};
/** Calls fn for each of the four windows of a window layer: its corner, and which of the four it is. */
const cells = (fn: (x: number, y: number, k: number) => void) => {
  for (let k = 0; k < 4; k++) fn((k & 1) * C, (k >> 1) * C, k);
};

paint(LAY.plain, (p) => {
  p.begin("#fbfbfb");
  p.speckle(1400, 0.03, 5);
  for (let i = 0; i < 6; i++) p.tone(p.rng() * S, 0, 6 + p.rng() * 18, S, 0.02);
});
paint(LAY.brick, (p) => {
  p.begin("#fff");
  p.bricks(0, 0, S, S);
  p.speckle(900, 0.05, 4);
});
paint(LAY.concrete, (p) => {
  p.begin("#f3f3f3");
  p.speckle(2600, 0.035, 4);
  for (let i = 0; i < 10; i++) p.tone(p.rng() * S, 0, 4 + p.rng() * 14, S * (0.3 + p.rng() * 0.7), 0.035);
  for (let k = 0; k < 2; k++) {
    p.tone(0, k * C, S, 3, 0.22);
    p.tone(0, k * C + 3, S, 2, 0.25, "#fff");
    p.tone(k * C, 0, 3, S, 0.22);
    for (let j = 0; j < 2; j++) {
      p.tone(k * C + 40, j * C + 40, 7, 7, 0.25);
      p.tone(k * C + C - 47, j * C + 40, 7, 7, 0.25);
      p.tone(k * C + 40, j * C + C - 47, 7, 7, 0.25);
      p.tone(k * C + C - 47, j * C + C - 47, 7, 7, 0.25);
    }
  }
});
paint(LAY.panel, (p) => {
  p.begin("#fdfdfd");
  for (let y = 0; y < S; y += 128) {
    p.tone(0, y, S, 3, 0.2);
    p.tone(0, y + 3, S, 3, 0.5, "#fff");
    p.tone(0, y + 100, S, 28, 0.03);
  }
  for (let x = 0; x < S; x += C) p.tone(x, 0, 3, S, 0.2);
  p.speckle(500, 0.02, 4);
});
paint(LAY.corrugated, (p) => {
  p.begin("#f4f4f4");
  for (let x = 0; x < S; x += 32) {
    p.tone(x, 0, 6, S, 0.1, "#fff");
    p.tone(x + 14, 0, 6, S, 0.1);
    p.tone(x + 20, 0, 8, S, 0.24);
    p.tone(x + 28, 0, 4, S, 0.1);
  }
  p.tone(0, 0, S, 4, 0.25);
  p.speckle(500, 0.04, 6);
  for (let i = 0; i < 7; i++) p.tone(p.rng() * S, p.rng() * S, 10 + p.rng() * 14, 60 + p.rng() * 160, 0.05, "#5a2a10");
});
paint(LAY.container, (p) => {
  p.begin("#f6f6f6");
  for (let x = 0; x < S; x += 64) {
    p.tone(x + 6, 40, 12, S - 80, 0.1, "#fff");
    p.tone(x + 30, 40, 14, S - 80, 0.12);
    p.tone(x + 44, 40, 14, S - 80, 0.26);
    p.tone(x + 58, 40, 6, S - 80, 0.1);
  }
  // the rails along the top and the bottom
  p.tone(0, 0, S, 40, 0.28);
  p.tone(0, 8, S, 6, 0.3, "#fff");
  p.tone(0, S - 40, S, 40, 0.34);
  p.tone(0, S - 34, S, 5, 0.25, "#fff");
  p.speckle(300, 0.06, 7);
  for (let i = 0; i < 5; i++) p.tone(p.rng() * S, 40 + p.rng() * 200, 8 + p.rng() * 10, 80 + p.rng() * 160, 0.06, "#5a2a10");
});
paint(LAY.roller, (p) => {
  p.begin("#f2f2f2");
  for (let y = 0; y < S; y += 32) {
    p.tone(0, y, S, 5, 0.35, "#fff");
    p.tone(0, y + 20, S, 8, 0.14);
    p.tone(0, y + 28, S, 4, 0.34);
  }
  p.tone(0, 0, 8, S, 0.3);
  p.tone(S - 8, 0, 8, S, 0.3);
});
paint(LAY.wood, (p) => {
  p.begin("#f1f1f1");
  for (let x = 0; x < S; x += 64) {
    p.tone(x, 0, 64, S, p.rng() * 0.14);
    p.tone(x, 0, 4, S, 0.4);
    for (let i = 0; i < 5; i++) p.tone(x + 8 + p.rng() * 48, p.rng() * S, 2, 40 + p.rng() * 120, 0.1);
  }
});
paint(LAY.tiles, (p) => {
  p.begin("#f6f6f6");
  for (let y = 0; y < S; y += 64) {
    const shift = ((y / 64) & 1) * 32;
    for (let x = -64; x < S; x += 64) {
      p.tone(x + shift, y, 64, 64, p.rng() * 0.16);
      p.tone(x + shift, y, 4, 64, 0.22);
      p.tone(x + shift + 4, y, 6, 64, 0.16, "#fff");
    }
    p.tone(0, y + 50, S, 14, 0.3);
    p.tone(0, y, S, 6, 0.2, "#fff");
  }
});
paint(LAY.gravel, (p) => {
  p.begin("#e9e9e9");
  p.speckle(5000, 0.08, 4);
  p.speckle(2500, 0.1, 3, "#fff");
  for (let i = 0; i < 4; i++) p.tone(p.rng() * S, p.rng() * S, 60 + p.rng() * 120, 50 + p.rng() * 100, 0.04);
});
paint(LAY.stripes, (p) => {
  p.begin("#fff");
  for (let x = 0; x < S; x += 128) p.r(x + 64, 0, 64, S, "#fbf4e4", TRIM);
  p.tone(0, S - 40, S, 40, 0.06);
});
paint(LAY.hazard, (p) => {
  p.begin("#ffc21a", TRIM);
  p.c.fillStyle = "#1b1b22";
  for (let x = -S; x < S * 2; x += 128) {
    p.c.beginPath();
    p.c.moveTo(x, S);
    p.c.lineTo(x + 64, S);
    p.c.lineTo(x + 64 + S, 0);
    p.c.lineTo(x + S, 0);
    p.c.fill();
  }
});
paint(LAY.checker, (p) => {
  p.begin("#f4f4f4", TRIM);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) & 1) p.r(x * 64, y * 64, 64, 64, "#15151c", TRIM);
});
paint(LAY.hedge, (p) => {
  p.begin("#d8d8d8");
  for (let i = 0; i < 1800; i++) {
    const light = p.rng() < 0.45;
    p.c.globalAlpha = 0.1 + p.rng() * 0.1;
    p.c.fillStyle = light ? "#fff" : "#000";
    p.c.beginPath();
    p.c.arc(p.rng() * S, p.rng() * S, 3 + p.rng() * 9, 0, 7);
    p.c.fill();
  }
  p.c.globalAlpha = 1;
});
paint(LAY.splash, (p) => {
  p.begin("#fafafa");
  p.speckle(600, 0.03, 4);
  const colors = [PALETTE.tomato, PALETTE.cobalt, PALETTE.sun, PALETTE.green, PALETTE.pink, PALETTE.cyan, PALETTE.violet];
  const blob = (x: number, y: number, r: number, color: string) => {
    for (const ctx of [p.c, p.m]) {
      ctx.fillStyle = ctx === p.c ? color : TRIM;
      // wrapped round the edges, so that the picture repeats without a seam
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, 7);
          ctx.fill();
        }
      }
    }
  };
  for (let i = 0; i < 16; i++) {
    const x = p.rng() * S;
    const y = p.rng() * S;
    const r = 26 + p.rng() * 44;
    const color = colors[i % colors.length];
    blob(x, y, r, color);
    for (let k = 0; k < 9; k++) {
      const a = p.rng() * 7;
      const d = r * (0.8 + p.rng() * 1.1);
      blob(x + Math.cos(a) * d, y + Math.sin(a) * d, 4 + p.rng() * 12, color);
    }
    // a run down the wall
    for (let k = 0; k < 2; k++) {
      const dx = (p.rng() - 0.5) * r;
      const len = r + p.rng() * 110;
      for (let t = 0; t < len; t += 6) blob(x + dx, y + t, 5 - (t / len) * 2, color);
    }
  }
});
paint(LAY.seats, (p) => {
  p.begin("#8d919c", TRIM);
  const colors = [PALETTE.cobalt, PALETTE.cobalt, PALETTE.sun, PALETTE.tomato, PALETTE.tomato, PALETTE.paper, PALETTE.cobalt, PALETTE.cobalt];
  for (let y = 0; y < S; y += 64) {
    p.tone(0, y + 50, S, 14, 0.3);
    for (let x = 0; x < S; x += 32) {
      const color = colors[(Math.floor(x / 64) + (p.rng() < 0.08 ? 1 : 0)) % colors.length];
      p.r(x + 4, y + 8, 24, 34, color, TRIM);
      p.tone(x + 4, y + 30, 24, 12, 0.2);
    }
  }
});
paint(LAY.solar, (p) => {
  p.begin("#d9dde2", TRIM);
  for (let y = 0; y < S; y += C) {
    for (let x = 0; x < S; x += C) {
      const g = p.c.createLinearGradient(x, y, x + C, y + C);
      g.addColorStop(0, "#1d3a78");
      g.addColorStop(1, "#0f1f44");
      p.c.fillStyle = g;
      p.c.fillRect(x + 8, y + 8, C - 16, C - 16);
      p.m.fillStyle = GLASS;
      p.m.fillRect(x + 8, y + 8, C - 16, C - 16);
      for (let k = 1; k < 4; k++) {
        p.tone(x + 8 + ((C - 16) / 4) * k - 1, y + 8, 2, C - 16, 0.35, "#7fa0e0");
        p.tone(x + 8, y + 8 + ((C - 16) / 4) * k - 1, C - 16, 2, 0.35, "#7fa0e0");
      }
    }
  }
});

paint(LAY.oldWin, (p) => {
  p.begin("#ededed");
  p.speckle(1600, 0.03, 5);
  cells((x, y, k) => {
    // the string course at each floor
    p.tone(x, y + C - 16, C, 12, 0.6, "#fff");
    p.tone(x, y + C - 4, C, 4, 0.25);
    const wx = x + 80;
    const wy = y + 44;
    if (k !== 2) {
      // shutters, folded back against the wall
      for (const sx of [wx - 50, wx + 96 + 8]) {
        p.tone(sx + 3, wy + 2, 42, 150, 0.18);
        p.r(sx, wy - 2, 42, 150, "#2f7566", TRIM);
        for (let j = 0; j < 9; j++) p.tone(sx + 5, wy + 6 + j * 16, 32, 5, 0.25);
      }
    }
    p.window(wx, wy, 96, 146, "#f6f1e6", { cols: 2, rows: 3, kind: [1, 2, 3, 0][k] });
    if (k === 2) {
      // a window box in flower
      p.r(wx - 14, wy + 146 + 12, 124, 18, "#7a4a2a", TRIM);
      const petals = ["#ff4a6e", "#ffd23a", "#ff7ab8", "#fff"];
      for (let j = 0; j < 14; j++) {
        p.c.fillStyle = j % 3 === 0 ? "#3f9a4f" : petals[j % 4];
        p.c.beginPath();
        p.c.arc(wx - 8 + j * 8.6, wy + 146 + 8 + (j % 2) * 4, 7, 0, 7);
        p.c.fill();
        p.m.fillStyle = TRIM;
        p.m.beginPath();
        p.m.arc(wx - 8 + j * 8.6, wy + 146 + 8 + (j % 2) * 4, 7, 0, 7);
        p.m.fill();
      }
    }
  });
});
paint(LAY.archWin, (p) => {
  p.begin("#f0f0f0");
  p.speckle(1600, 0.03, 5);
  cells((x, y, k) => {
    p.tone(x, y + C - 14, C, 10, 0.5, "#fff");
    p.tone(x, y + C - 4, C, 4, 0.25);
    const wx = x + 74;
    const wy = y + 70;
    const w = 108;
    const h = 136;
    // the arch: a pale surround, then the glass
    for (const ctx of [p.c, p.m]) {
      ctx.fillStyle = ctx === p.c ? "#f8f3e8" : TRIM;
      ctx.beginPath();
      ctx.arc(wx + w / 2, wy, w / 2 + 9, Math.PI, 0);
      ctx.fill();
    }
    p.r(wx - 9, wy, w + 18, h + 9, "#f8f3e8", TRIM);
    p.glass(wx, wy - w / 2, w, h + w / 2);
    // cut the corners of the glass back to the arch
    for (const ctx of [p.c, p.m]) {
      ctx.fillStyle = ctx === p.c ? "#f8f3e8" : TRIM;
      ctx.beginPath();
      ctx.moveTo(wx - 1, wy - w / 2 - 1);
      ctx.lineTo(wx + w + 1, wy - w / 2 - 1);
      ctx.lineTo(wx + w + 1, wy);
      ctx.arc(wx + w / 2, wy, w / 2, 0, Math.PI, true);
      ctx.lineTo(wx - 1, wy - w / 2 - 1);
      ctx.fill();
    }
    if (k === 1 || k === 2) p.inside(wx, wy - 20, w, 50, "#d9c9b0", 0.5);
    p.r(wx + w / 2 - 2, wy - w / 2, 4, h + w / 2, "#f8f3e8", TRIM);
    p.r(wx, wy + 40, w, 4, "#f8f3e8", TRIM);
    // a little iron balcony
    if (k === 0 || k === 3) {
      p.r(wx - 22, wy + h - 4, w + 44, 10, "#d9d4ca", TRIM);
      p.r(wx - 20, wy + h - 58, w + 40, 5, "#24242c", TRIM);
      for (let j = 0; j <= 10; j++) p.r(wx - 20 + j * ((w + 36) / 10), wy + h - 58, 4, 56, "#24242c", TRIM);
    } else {
      p.r(wx - 14, wy + h + 9, w + 28, 9, "#efeae0", TRIM);
      p.tone(wx - 9, wy + h + 18, w + 18, 6, 0.22);
    }
  });
});
paint(LAY.brickWin, (p) => {
  p.begin("#fff");
  p.bricks(0, 0, S, S);
  cells((x, y, k) => {
    const wx = x + 78;
    const wy = y + 56;
    p.r(wx - 18, wy - 30, 136, 24, "#e2dbcd", TRIM);
    p.tone(wx - 18, wy - 8, 136, 4, 0.2);
    p.window(wx, wy, 100, 150, "#f4efe4", { cols: 2, rows: 2, kind: [0, 1, 2, 1][k] });
  });
});
paint(LAY.shop, (p) => {
  p.begin("#e9e9e9");
  p.speckle(900, 0.03, 5);
  // above the shop: the fascia, with a moulding over it
  p.tone(0, 0, S, 14, 0.5, "#fff");
  p.tone(0, 14, S, 5, 0.25);
  p.tone(0, C - 26, S, 14, 0.45, "#fff");
  p.tone(0, C - 12, S, 12, 0.3);
  for (let k = 0; k < 2; k++) {
    const x = k * C;
    const y = C;
    p.tone(x, y, 18, C, 0.12);
    p.tone(x + C - 18, y, 18, C, 0.12);
    p.r(x + 18, y + 6, C - 36, C - 6, "#23262f", TRIM);
    if (k === 0) {
      p.glass(x + 28, y + 16, C - 56, 176);
      // what is on show
      p.inside(x + 40, y + 130, 44, 60, "#ffe2a0", 0.7);
      p.inside(x + 96, y + 110, 36, 80, "#ffb8d0", 0.6);
      p.inside(x + 146, y + 140, 58, 50, "#b8e8ff", 0.6);
      p.r(x + 28, y + 192, C - 56, 8, "#23262f", TRIM);
      p.r(x + 28, y + 200, C - 56, 50, "#d6d6d6");
      p.tone(x + 36, y + 208, C - 72, 34, 0.12);
    } else {
      p.glass(x + 28, y + 16, 112, 176);
      p.inside(x + 40, y + 120, 84, 70, "#ffe2a0", 0.6);
      p.r(x + 28, y + 192, 112, 8, "#23262f", TRIM);
      p.r(x + 28, y + 200, 112, 50, "#d6d6d6");
      // the door
      p.glass(x + 152, y + 16, 76, 228);
      p.r(x + 152, y + 60, 76, 5, "#23262f", TRIM);
      p.r(x + 216, y + 130, 6, 30, "#d9b25a", TRIM);
    }
  }
});
paint(LAY.houseWin, (p) => {
  p.begin("#f2f2f2");
  for (let y = 0; y < S; y += 32) {
    p.tone(0, y, S, 4, 0.16);
    p.tone(0, y + 4, S, 3, 0.35, "#fff");
  }
  cells((x, y, k) => {
    const wx = x + 68;
    const wy = y + 60;
    p.window(wx, wy, 120, 124, "#ffffff", { cols: 2, rows: 2, kind: [1, 3, 0, 2][k], f: 10 });
  });
});
paint(LAY.hotelWin, (p) => {
  p.begin("#f3f3f3");
  p.speckle(900, 0.025, 5);
  cells((x, y, k) => {
    const wx = x + 40;
    const wy = y + 40;
    p.window(wx, wy, 176, 190, "#ffffff", { cols: 2, rows: 1, sill: false, kind: [1, 0, 2, 1][k], f: 8 });
    // the balcony: a slab and a white rail across the foot of the glass
    p.r(x + 14, y + C - 22, C - 28, 16, "#fbfbfb", TRIM);
    p.tone(x + 14, y + C - 6, C - 28, 6, 0.28);
    p.r(x + 18, wy + 110, C - 36, 7, "#ffffff", TRIM);
    for (let j = 0; j <= 14; j++) p.r(x + 18 + j * ((C - 40) / 14), wy + 110, 4, 86, "#ffffff", TRIM);
  });
});
paint(LAY.officeWin, (p) => {
  p.begin("#f1f1f1");
  p.speckle(1200, 0.03, 5);
  cells((x, y, k) => {
    p.tone(x, y + C - 8, C, 8, 0.12);
    p.tone(x, y, 4, C, 0.1);
    p.window(x + 50, y + 44, 156, 160, "#2b2f3a", { cols: 2, rows: 1, kind: [2, 0, 0, 2][k], f: 6 });
  });
});
paint(LAY.factoryWin, (p) => {
  p.begin("#f0f0f0");
  for (let y = 0; y < S; y += 64) p.tone(0, y, S, 3, 0.12);
  p.speckle(1200, 0.04, 6);
  cells((x, y) => {
    p.window(x + 28, y + 50, 200, 150, "#30343c", { cols: 5, rows: 4, f: 6 });
    p.tone(x, y + C - 6, C, 6, 0.15);
  });
});
paint(LAY.diner, (p) => {
  p.begin("#f4f4f4");
  for (let k = 0; k < 2; k++) {
    const y = k * C;
    // a band under the roof, the long window, then chrome and a panel below
    p.tone(0, y, S, 30, 0.08);
    p.r(0, y + 30, S, 8, "#e8ecf2", TRIM);
    p.r(0, y + 38, S, 152, "#cfd6e0", TRIM);
    for (let x = 0; x < S; x += 128) {
      p.glass(x + 8, y + 46, 112, 136);
      p.inside(x + 20, y + 130, 40, 52, "#ffd9a0", 0.6);
      p.inside(x + 70, y + 136, 34, 46, "#ffb0a0", 0.5);
    }
    for (let j = 0; j < 4; j++) p.r(0, y + 190 + j * 7, S, 4, j % 2 ? "#aab4c2" : "#f2f6fb", TRIM);
    p.tone(0, y + 218, S, 38, 0.1);
  }
});

paint(LAY.curtain, (p) => {
  p.begin("#20242c", TRIM);
  cells((x, y, k) => {
    for (let j = 0; j < 2; j++) {
      const px = x + j * 128;
      p.glass(px + 4, y + 4, 120, 196, true);
      p.tone(px + 4, y + 4, 120, 196, ((k * 2 + j) % 3) * 0.04);
      // the ceiling lights, seen through the top of the pane
      p.inside(px + 14, y + 10, 100, 12, "#ffffff", 0.5);
      // the band that hides the floor slab: darker glass
      p.glass(px + 4, y + 204, 120, 48, true);
      p.tone(px + 4, y + 204, 120, 48, 0.45);
    }
  });
});
paint(LAY.ribbon, (p) => {
  p.begin("#dedbd4", TRIM);
  p.speckle(800, 0.03, 5);
  cells((x, y, k) => {
    p.tone(x, y + C - 8, C, 8, 0.14);
    p.r(x, y + 26, C, 148, "#262a33", TRIM);
    for (let j = 0; j < 4; j++) {
      p.glass(x + j * 64 + 3, y + 30, 58, 140, true);
      if ((j + k) % 3 === 0) p.inside(x + j * 64 + 3, y + 30, 58, 50, "#f2f2f2", 0.45);
    }
  });
});
paint(LAY.fins, (p) => {
  p.begin("#e6e3dc", TRIM);
  cells((x, y, k) => {
    for (let j = 0; j < 2; j++) {
      const px = x + j * 128;
      p.glass(px + 26, y, 76, C, true);
      p.tone(px + 26, y, 76, C, ((k + j) % 2) * 0.05);
      p.r(px + 26, y + C - 40, 76, 40, "#3a3f4a", TRIM);
      p.tone(px + 102, y, 6, C, 0.2);
      p.inside(px + 34, y + 8, 60, 10, "#ffffff", 0.5);
    }
  });
});
paint(LAY.techGlass, (p) => {
  p.begin("#f6f8fa", TRIM);
  cells((x, y, k) => {
    for (let j = 0; j < 2; j++) {
      p.glass(x + j * 128 + 6, y + 6, 116, C - 12, true);
      if ((j + k) % 4 === 1) p.inside(x + j * 128 + 6, y + 6, 116, 70, "#eef2f6", 0.4);
    }
    p.r(x, y + 170, C, 6, "#f6f8fa", TRIM);
  });
});
paint(LAY.atrium, (p) => {
  p.begin("#dfe5ea", TRIM);
  cells((x, y) => {
    p.glass(x + 4, y + 4, C - 8, C - 8, true);
    p.c.globalAlpha = 0.12;
    p.c.fillStyle = "#fff";
    p.c.beginPath();
    p.c.moveTo(x + 4, y + C - 4);
    p.c.lineTo(x + 100, y + 4);
    p.c.lineTo(x + 130, y + 4);
    p.c.lineTo(x + 34, y + C - 4);
    p.c.fill();
    p.c.globalAlpha = 1;
  });
});

/** Copies a canvas into one layer of the stack, bottom row first (a data texture's first row is v = 0). */
function store(into: Uint8Array, layer: number, size: [number, number], color: Ctx, mask: Ctx | null) {
  const [w, h] = size;
  const px = color.getImageData(0, 0, w, h).data;
  const mk = mask ? mask.getImageData(0, 0, w, h).data : null;
  const base = layer * w * h * 4;
  for (let y = 0; y < h; y++) {
    const from = (h - 1 - y) * w * 4;
    const to = base + y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      into[to + x] = px[from + x];
      into[to + x + 1] = px[from + x + 1];
      into[to + x + 2] = px[from + x + 2];
      into[to + x + 3] = mk ? mk[from + x] : 255;
    }
  }
}

function stack(data: Uint8Array, w: number, h: number, depth: number, repeat: boolean, anisotropy: number) {
  const tex = new THREE.DataArrayTexture(data, w, h, depth);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** The wall and window layers. scale: 1 draws them 512 across, 0.5 half that (small screens). */
export function facadeTexture(scale: number, anisotropy: number): THREE.DataArrayTexture {
  const size = Math.round(S * scale);
  const data = new Uint8Array(size * size * 4 * LAYERS);
  const [, c] = canvas2d(size, size, true);
  const [, m] = canvas2d(size, size, true);
  c.scale(scale, scale);
  m.scale(scale, scale);
  for (let layer = 0; layer < LAYERS; layer++) {
    const p = new Painter(c, m, seeded(9000 + layer));
    paints[layer]?.(p);
    store(data, layer, [size, size], c, m);
  }
  return stack(data, size, size, LAYERS, true, anisotropy);
}

/** Where a sign is in the stack of signs: the layer, and the strip of it (v0 at its foot). */
export interface SignRef {
  layer: number;
  v0: number;
  v1: number;
  /** width over height */
  aspect: number;
}
export interface Signs {
  texture: THREE.DataArrayTexture;
  shops: SignRef[];
  boards: SignRef[];
  freight: SignRef[];
  /** landmarks by their place id, and the odd boards of words.ts by theirs */
  named: Map<string, SignRef>;
}

const SW = 512;
const SH = 256;
const STRIP = 64;

/** Shrinks the type until the text fits. */
function fitText(c: Ctx, text: string, weight: number, family: string, size: number, max: number) {
  let px = size;
  do {
    c.font = `${weight} ${px}px ${family}`;
    if (c.measureText(text).width <= max) break;
    px -= 2;
  } while (px > 10);
  return px;
}

/**
 * The signs: four strips to a layer for shop fronts and name boards, a whole layer for an advert.
 * places: the landmarks' names, by id, as the map gives them.
 */
export function signTexture(scale: number, anisotropy: number, fonts: { display: string; text: string }, places: [id: string, label: string][]): Signs {
  type Strip = (c: Ctx) => void;
  const strips: Strip[] = [];
  const shop = (name: string, tag: string, bg: string, fg: string): Strip => {
    return (c) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, SW, STRIP);
      c.strokeStyle = fg;
      c.globalAlpha = 0.55;
      c.lineWidth = 3;
      c.strokeRect(5.5, 5.5, SW - 11, STRIP - 11);
      c.globalAlpha = 1;
      c.fillStyle = fg;
      c.textBaseline = "middle";
      if (tag) {
        c.textAlign = "left";
        fitText(c, name, 800, fonts.display, 38, SW * 0.6);
        const w = c.measureText(name).width;
        c.fillText(name, 22, STRIP / 2 + 2);
        c.globalAlpha = 0.85;
        fitText(c, tag, 700, fonts.text, 20, SW - w - 56);
        c.fillText(tag, 22 + w + 14, STRIP / 2 + 6);
        c.globalAlpha = 1;
      } else {
        c.textAlign = "center";
        fitText(c, name, 800, fonts.display, 42, SW - 40);
        c.fillText(name, SW / 2, STRIP / 2 + 2);
      }
    };
  };
  for (const [name, tag, bg, fg] of SHOPS) strips.push(shop(name, tag, bg, fg));
  const shopCount = strips.length;
  for (const [name, fg] of FREIGHT) {
    strips.push((c) => {
      // stencilled on the side of a container: the ground is the container's own paint
      c.fillStyle = fg === PALETTE.paper ? "#30343c" : "#e9e9e9";
      c.fillRect(0, 0, SW, STRIP);
      c.fillStyle = fg;
      c.textAlign = "center";
      c.textBaseline = "middle";
      fitText(c, name, 800, fonts.display, 44, SW - 30);
      c.fillText(name, SW / 2, STRIP / 2 + 2);
    });
  }
  const names: string[] = [];
  for (const [id, label] of places) {
    names.push(id);
    strips.push(shop(label.toUpperCase(), "", PALETTE.ink, PALETTE.sun));
  }
  for (const [id, text, bg, fg] of EXTRA) {
    names.push(id);
    strips.push(shop(text, "", bg, fg));
  }

  const stripLayers = Math.ceil(strips.length / 4);
  const depth = stripLayers + BOARDS.length;
  const w = Math.round(SW * scale);
  const h = Math.round(SH * scale);
  const data = new Uint8Array(w * h * 4 * depth);
  const [, c] = canvas2d(w, h, true);
  c.scale(scale, scale);
  for (let layer = 0; layer < stripLayers; layer++) {
    c.clearRect(0, 0, SW, SH);
    for (let k = 0; k < 4; k++) {
      const draw = strips[layer * 4 + k];
      if (!draw) continue;
      c.save();
      c.translate(0, k * STRIP);
      c.beginPath();
      c.rect(0, 0, SW, STRIP);
      c.clip();
      draw(c);
      c.restore();
    }
    store(data, layer, [w, h], c, null);
  }
  BOARDS.forEach(([head, sub, bg, fg, accent], i) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, SW, SH);
    // a bold shape behind the words, different on every board
    c.fillStyle = accent;
    c.beginPath();
    if (i % 3 === 0) c.arc(SW - 70, SH - 40, 120, 0, 7);
    else if (i % 3 === 1) {
      c.moveTo(SW, 0);
      c.lineTo(SW, SH);
      c.lineTo(SW - 190, SH);
      c.lineTo(SW - 90, 0);
    } else c.rect(0, SH - 54, SW, 54);
    c.fill();
    c.fillStyle = fg;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    fitText(c, head, 800, fonts.display, 96, SW - 60);
    c.fillText(head, 28, 128);
    fitText(c, sub, 700, fonts.text, 34, SW - 60);
    c.fillStyle = i % 3 === 2 ? bg : fg;
    c.fillText(sub, 30, i % 3 === 2 ? SH - 18 : 186);
    c.strokeStyle = fg;
    c.lineWidth = 6;
    c.strokeRect(3, 3, SW - 6, SH - 6);
    store(data, stripLayers + i, [w, h], c, null);
  });

  const texture = stack(data, w, h, depth, false, anisotropy);
  const ref = (index: number): SignRef => {
    const k = index % 4;
    // a hair inside the strip, so that its neighbour never bleeds in
    return { layer: Math.floor(index / 4), v0: 1 - (k + 1) / 4 + 0.006, v1: 1 - k / 4 - 0.006, aspect: SW / STRIP };
  };
  const shops: SignRef[] = [];
  for (let i = 0; i < shopCount; i++) shops.push(ref(i));
  const freight: SignRef[] = [];
  for (let i = 0; i < FREIGHT.length; i++) freight.push(ref(shopCount + i));
  const named = new Map<string, SignRef>();
  names.forEach((id, i) => named.set(id, ref(shopCount + FREIGHT.length + i)));
  const boards: SignRef[] = BOARDS.map((_, i) => ({ layer: stripLayers + i, v0: 0, v1: 1, aspect: SW / SH }));
  return { texture, shops, boards, freight, named };
}
