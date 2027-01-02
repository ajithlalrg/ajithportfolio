/**
 * The painters: each draws one 16 m tile of ground from above, in metres, north up.
 * Streets are drawn running north to south (the ground turns them as needed), and an "approach" has its junction at the top.
 */
import type { Rng } from "../types";
import { EDGE, type Ctx, type Painter, type Pen } from "./atlas";

const A = -EDGE;
const L = 16 + EDGE * 2;
const full = (c: Ctx) => c.fillRect(A, A, L, L);
const TAU = Math.PI * 2;

const LINE = "#ece9df";
const YELLOW = "#f3c12e";

function tiled(p: Pen, tile: keyof Pen["tiles"], metres: number, alpha: number, mode: GlobalCompositeOperation = "overlay") {
  const { c } = p;
  const image = p.tiles[tile];
  const pattern = c.createPattern(image, "repeat");
  if (!pattern) return;
  pattern.setTransform(new DOMMatrix().scaleSelf(metres / image.width));
  c.save();
  c.globalAlpha = alpha;
  c.globalCompositeOperation = mode;
  c.fillStyle = pattern;
  full(c);
  c.restore();
}

/** A plain colour with the stock mottling over it. */
function ground(p: Pen, color: string, clouds = 0.45, grain = 0.5, cloudSize = 16, grainSize = 2) {
  p.c.fillStyle = color;
  full(p.c);
  if (clouds > 0) tiled(p, "clouds", cloudSize, clouds);
  if (grain > 0) tiled(p, "grain", grainSize, grain);
}

/** Lighter or darker by a random touch: for one stone, one board, one slab among many. */
function touch(c: Ctx, rng: Rng, amount: number) {
  const v = rng() * 2 - 1;
  c.fillStyle = v > 0 ? `rgba(255,255,255,${(v * amount).toFixed(3)})` : `rgba(0,0,0,${(-v * amount).toFixed(3)})`;
}

/* ------------------------------------------------------------------ streets */

/** The outline of the carriageway of a tile whose open sides are the bits of mask: 1 north, 2 east, 4 south, 8 west. */
function roadShape(mask: number, half: number, rIn: number, rOut: number): Path2D {
  const lo = 8 - half;
  const hi = 8 + half;
  const near = -8;
  const far = 24;
  const open = (d: number) => (mask & (1 << d)) !== 0;
  const pts: [number, number, number][] = [];
  // a corner of the middle square: the tip of a pavement when both its arms are open, a bend of the kerb when both are shut
  const corner = (x: number, z: number, a: boolean, b: boolean) => pts.push([x, z, a && b ? rIn : !a && !b ? rOut : 0]);
  corner(lo, lo, open(3), open(0));
  if (open(0)) pts.push([lo, near, 0], [hi, near, 0]);
  corner(hi, lo, open(0), open(1));
  if (open(1)) pts.push([far, lo, 0], [far, hi, 0]);
  corner(hi, hi, open(1), open(2));
  if (open(2)) pts.push([hi, far, 0], [lo, far, 0]);
  corner(lo, hi, open(2), open(3));
  if (open(3)) pts.push([near, hi, 0], [near, lo, 0]);
  const path = new Path2D();
  const n = pts.length;
  path.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
  for (let k = 0; k < n; k++) {
    const [x, z, r] = pts[k];
    const next = pts[(k + 1) % n];
    if (r > 0) path.arcTo(x, z, next[0], next[1], r);
    else path.lineTo(x, z);
  }
  path.closePath();
  return path;
}
function outsideOf(shape: Path2D) {
  const out = new Path2D();
  out.rect(-9, -9, 34, 34);
  out.addPath(shape);
  return out;
}

function slabs(p: Pen) {
  const { c, rng } = p;
  ground(p, "#a39d94", 0.2, 0.4);
  for (let row = -2; row < 22; row++) {
    const z = row * 0.8;
    const shift = row % 2 ? 0.8 : 0;
    for (let x = -3.2 + shift; x < 18; x += 1.6) {
      touch(c, rng, 0.07);
      c.fillRect(x, z, 1.6, 0.8);
    }
  }
  c.fillStyle = "rgba(52,48,44,0.42)";
  for (let row = -2; row < 22; row++) {
    const z = row * 0.8;
    c.fillRect(A, z - 0.025, L, 0.05);
    const shift = row % 2 ? 0.8 : 0;
    for (let x = -3.2 + shift; x < 18; x += 1.6) c.fillRect(x - 0.025, z, 0.05, 0.8);
  }
}

function cracks(p: Pen, count: number, x0 = 3.5, x1 = 12.5) {
  const { c, rng } = p;
  c.save();
  c.lineWidth = 0.045;
  c.lineJoin = "round";
  c.strokeStyle = "rgba(14,15,20,0.55)";
  for (let k = 0; k < count; k++) {
    let x = x0 + rng() * (x1 - x0);
    let z = 1 + rng() * 14;
    let dir = rng() * TAU;
    c.beginPath();
    c.moveTo(x, z);
    const steps = 4 + Math.floor(rng() * 6);
    for (let s = 0; s < steps; s++) {
      dir += (rng() - 0.5) * 1.3;
      x = Math.min(x1, Math.max(x0, x + Math.sin(dir) * 0.5));
      z = Math.min(15.4, Math.max(0.6, z + Math.cos(dir) * 0.5));
      c.lineTo(x, z);
    }
    c.stroke();
  }
  c.restore();
}

function manhole(c: Ctx, x: number, z: number, r = 0.42) {
  c.save();
  c.fillStyle = "#1d1f25";
  c.beginPath();
  c.arc(x, z, r + 0.07, 0, TAU);
  c.fill();
  c.fillStyle = "#4b4e57";
  c.beginPath();
  c.arc(x, z, r, 0, TAU);
  c.fill();
  c.strokeStyle = "#24262c";
  c.lineWidth = 0.05;
  for (let k = 1; k <= 2; k++) {
    c.beginPath();
    c.arc(x, z, (r * k) / 3, 0, TAU);
    c.stroke();
  }
  for (let k = 0; k < 6; k++) {
    c.beginPath();
    c.moveTo(x + Math.cos(k * 1.047) * r * 0.33, z + Math.sin(k * 1.047) * r * 0.33);
    c.lineTo(x + Math.cos(k * 1.047) * r, z + Math.sin(k * 1.047) * r);
    c.stroke();
  }
  c.restore();
}

function stain(c: Ctx, x: number, z: number, r: number, alpha: number, color = "8,9,12") {
  const glow = c.createRadialGradient(x, z, 0, x, z, r);
  glow.addColorStop(0, `rgba(${color},${alpha})`);
  glow.addColorStop(1, `rgba(${color},0)`);
  c.fillStyle = glow;
  c.fillRect(x - r, z - r, r * 2, r * 2);
}

/** Tarmac inside a shape, with its gutter, then the kerb stones just outside it. */
function carriageway(p: Pen, shape: Path2D, color: string, inside: (c: Ctx) => void, kerb = "#c9c4ba") {
  const { c } = p;
  c.save();
  c.clip(shape);
  c.fillStyle = color;
  full(c);
  tiled(p, "clouds", 16, 0.32);
  tiled(p, "grain", 2, 0.6);
  tiled(p, "clouds", 5.333, 0.16);
  inside(c);
  // the gutter: dirt gathers along the kerb
  c.lineWidth = 1.1;
  c.strokeStyle = "rgba(10,10,14,0.16)";
  c.stroke(shape);
  c.lineWidth = 0.42;
  c.strokeStyle = "rgba(8,8,12,0.42)";
  c.stroke(shape);
  c.restore();
  c.save();
  c.clip(outsideOf(shape), "evenodd");
  c.lineWidth = 0.62;
  c.strokeStyle = kerb;
  c.stroke(shape);
  // the joints between the kerb stones, a metre apart
  c.strokeStyle = "rgba(40,36,32,0.5)";
  c.setLineDash([0.04, 0.96]);
  c.stroke(shape);
  c.setLineDash([]);
  c.restore();
}

/** Where tyres run, the road is polished darker. Lanes run north-south at x = 5.5 and 10.5. */
function tracks(c: Ctx, z0 = A, z1 = 16 + EDGE) {
  for (const lane of [5.5, 10.5]) {
    for (const side of [-0.85, 0.85]) {
      const x = lane + side;
      const band = c.createLinearGradient(x - 0.55, 0, x + 0.55, 0);
      band.addColorStop(0, "rgba(12,12,16,0)");
      band.addColorStop(0.5, "rgba(12,12,16,0.2)");
      band.addColorStop(1, "rgba(12,12,16,0)");
      c.fillStyle = band;
      c.fillRect(x - 0.55, z0, 1.1, z1 - z0);
    }
  }
}

function arrow(c: Ctx, x: number, z: number, south: boolean) {
  c.save();
  c.translate(x, z);
  if (south) c.rotate(Math.PI);
  c.beginPath();
  c.moveTo(0, -2.1);
  c.lineTo(-0.6, -0.7);
  c.lineTo(-0.16, -0.7);
  c.lineTo(-0.16, 2);
  c.lineTo(0.16, 2);
  c.lineTo(0.16, -0.7);
  c.lineTo(0.6, -0.7);
  c.closePath();
  c.fill();
  c.restore();
}

export interface StreetLook {
  /** the ring road: two solid lines down the middle */
  fast?: boolean;
  /** a junction at the top: crossing, stop line */
  approach?: boolean;
  arrows?: boolean;
  /** repairs, a manhole, a drain */
  worn?: boolean;
  /** a bridge deck: paler, with steel joints */
  bridge?: boolean;
}

export const street =
  (o: StreetLook): Painter =>
  (p) => {
    const { c, rng } = p;
    slabs(p);
    const shape = roadShape(0b0101, 5, 0, 0);
    carriageway(p, shape, o.bridge ? "#4b4d55" : "#3b3e48", (cc) => {
      tracks(cc);
      if (o.worn) {
        for (let k = 0; k < 3; k++) {
          const w = 1 + rng() * 2.4;
          const h = 1 + rng() * 3;
          const x = 3.6 + rng() * (8.8 - w);
          const z = 1 + rng() * (14 - h);
          cc.fillStyle = rng() < 0.5 ? "rgba(16,17,22,0.26)" : "rgba(120,122,130,0.12)";
          cc.fillRect(x, z, w, h);
          cc.strokeStyle = "rgba(10,10,14,0.4)";
          cc.lineWidth = 0.05;
          cc.strokeRect(x, z, w, h);
        }
        stain(cc, 5.5, 3 + rng() * 10, 1.1, 0.35);
        stain(cc, 10.5, 3 + rng() * 10, 0.9, 0.3);
      }
      if (o.bridge) {
        cc.fillStyle = "#23252b";
        cc.fillRect(A, -0.09, L, 0.18);
        cc.fillRect(A, 15.91, L, 0.18);
        cc.fillStyle = "rgba(170,175,185,0.5)";
        cc.fillRect(A, -0.03, L, 0.06);
        cc.fillRect(A, 15.97, L, 0.06);
      }
    });
    if (!o.bridge) cracks(p, o.worn ? 5 : 2);
    if (o.worn) {
      manhole(c, 9.6, 4 + rng() * 8);
      // a drain in the gutter
      c.fillStyle = "#17181d";
      c.fillRect(3.05, 11, 0.32, 0.6);
      c.fillStyle = "#555861";
      for (let k = 0; k < 4; k++) c.fillRect(3.09, 11.06 + k * 0.14, 0.24, 0.05);
    }
    const from = o.approach ? 5.3 : A;
    p.layer(
      (cc) => {
        cc.fillStyle = LINE;
        cc.fillRect(3.5, from, 0.12, 16 + EDGE - from);
        cc.fillRect(12.38, from, 0.12, 16 + EDGE - from);
        if (o.fast) {
          cc.fillStyle = YELLOW;
          cc.fillRect(7.7, from, 0.15, 16 + EDGE - from);
          cc.fillRect(8.15, from, 0.15, 16 + EDGE - from);
        } else if (o.approach) {
          cc.fillRect(7.92, from, 0.16, 6.7);
          cc.fillRect(7.92, 13, 0.16, 3);
        } else {
          for (let z = -8; z < 24; z += 8) cc.fillRect(7.92, z + 1, 0.16, 3);
        }
        if (o.approach) {
          cc.fillStyle = LINE;
          for (let x = 3.55; x < 12.2; x += 1) cc.fillRect(x, 1.2, 0.56, 3.2);
          cc.fillRect(3.5, 5.3, 4.42, 0.45);
        }
        if (o.arrows) {
          cc.fillStyle = LINE;
          arrow(cc, 5.5, 8, false);
          arrow(cc, 10.5, 8, true);
        }
      },
      o.approach ? 0.6 : 0.75,
    );
  };

/** A junction, a bend or a dead end. */
export const junction =
  (mask: number, fast: boolean): Painter =>
  (p) => {
    const { c, rng } = p;
    slabs(p);
    const ways = [1, 2, 4, 8].filter((b) => mask & b).length;
    const shape = roadShape(mask, 5, 2.2, 2.6);
    carriageway(p, shape, "#3b3e48", (cc) => {
      // tyres sweep round the corners
      cc.strokeStyle = "rgba(12,12,16,0.1)";
      cc.lineWidth = 0.9;
      for (const [x, z] of [
        [0, 0],
        [16, 0],
        [16, 16],
        [0, 16],
      ]) {
        for (const r of [4.6, 6.4, 9.6, 11.4]) {
          cc.beginPath();
          cc.arc(x, z, r, 0, TAU);
          cc.stroke();
        }
      }
      stain(cc, 8, 8, 3.5, 0.18);
    });
    cracks(p, 3, 4, 12);
    manhole(c, 6.5 + rng() * 3, 6.5 + rng() * 3);
    p.layer((cc) => {
      if (ways === 2) {
        // the middle line follows the bend, round the corner the two open sides share
        const cx = mask & 2 ? 16 : 0;
        const cz = mask & 4 ? 16 : 0;
        cc.strokeStyle = fast ? YELLOW : LINE;
        cc.lineWidth = fast ? 0.15 : 0.16;
        if (!fast) cc.setLineDash([3, 3.28]);
        for (const r of fast ? [7.78, 8.22] : [8]) {
          cc.beginPath();
          cc.arc(cx, cz, r, 0, TAU);
          cc.stroke();
        }
      } else if (ways === 4) {
        // a hatched box: keep the junction clear
        cc.strokeStyle = YELLOW;
        cc.lineWidth = 0.12;
        cc.beginPath();
        cc.rect(4.1, 4.1, 7.8, 7.8);
        cc.save();
        cc.clip();
        for (let k = -8; k < 24; k += 1.3) {
          cc.moveTo(k, 0);
          cc.lineTo(k + 16, 16);
          cc.moveTo(k + 16, 0);
          cc.lineTo(k, 16);
        }
        cc.stroke();
        cc.restore();
        cc.lineWidth = 0.16;
        cc.strokeRect(4.1, 4.1, 7.8, 7.8);
      }
    }, 0.85);
  };

/* ---------------------------------------------------------------- the track */

const TRACK = "#2c2e36";
function trackBase(p: Pen, shape: Path2D) {
  const { c } = p;
  // the run-off: painted green, bright against the sand
  ground(p, "#1c9a5c", 0.4, 0.5);
  c.save();
  c.clip(shape);
  c.fillStyle = TRACK;
  full(c);
  tiled(p, "clouds", 16, 0.4);
  tiled(p, "grain", 2, 0.45);
  // rubber laid down on the racing line
  c.strokeStyle = "rgba(6,6,9,0.2)";
  c.lineWidth = 2.2;
  c.stroke(shape);
  c.lineWidth = 0.3;
  c.strokeStyle = "#f1efe8";
  c.stroke(shape);
  c.restore();
  // red and white kerbs outside the white line
  c.save();
  c.clip(outsideOf(shape), "evenodd");
  c.lineWidth = 2.2;
  c.strokeStyle = "#f1efe8";
  c.stroke(shape);
  c.strokeStyle = "#e23a2c";
  c.setLineDash([1.6, 1.6]);
  c.stroke(shape);
  c.setLineDash([]);
  c.restore();
}
export const trackStraight =
  (grid: 0 | 1 | 2): Painter =>
  (p) => {
    const shape = roadShape(0b0101, 6, 0, 0);
    trackBase(p, shape);
    const c = p.c;
    c.save();
    c.clip(shape);
    tracks(c);
    c.restore();
    p.layer((cc) => {
      if (grid === 1) {
        // the line: two rows of squares
        for (let k = 0; k < 24; k++) {
          for (let row = 0; row < 2; row++) {
            cc.fillStyle = (k + row) % 2 ? "#f4f2ea" : "#14151a";
            cc.fillRect(2.3 + k * 0.475, 7.5 + row * 0.5, 0.475, 0.5);
          }
        }
      }
      if (grid) {
        cc.strokeStyle = LINE;
        cc.lineWidth = 0.16;
        // grid boxes, staggered: open towards the way the race runs (up)
        for (const [x, z] of [
          [5, grid === 1 ? 10 : 2],
          [11, grid === 1 ? 13.5 : 5.5],
          [5, grid === 1 ? 99 : 9],
          [11, grid === 1 ? 99 : 12.5],
        ]) {
          cc.beginPath();
          cc.moveTo(x - 1.3, z + 1.2);
          cc.lineTo(x - 1.3, z);
          cc.lineTo(x + 1.3, z);
          cc.lineTo(x + 1.3, z + 1.2);
          cc.stroke();
        }
      }
    }, 0.45);
  };
export const trackJunction =
  (mask: number): Painter =>
  (p) => {
    trackBase(p, roadShape(mask, 6, 3, 7));
  };

/* ------------------------------------------------------------- open ground */

/** Small setts, warm and uneven: the Old Quarter. */
export const setts: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#5f554c", 0.2, 0.4);
  const tones = ["#a39382", "#968574", "#ad9c8a", "#8c7c6c", "#9f8d78", "#b3a592"];
  for (let row = -3; row < 36; row++) {
    const z = row * 0.5;
    const shift = row % 2 ? 0.32 : 0;
    for (let x = -1.28 + shift; x < 17.6; x += 0.64) {
      c.fillStyle = tones[Math.floor(rng() * tones.length)];
      c.fillRect(x + 0.03, z + 0.03, 0.58, 0.44);
    }
  }
  tiled(p, "clouds", 8, 0.15);
  tiled(p, "grain", 2, 0.35);
};
/** Big cool slabs: Downtown. */
export const flags: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#9198a3", 0.2, 0.4);
  for (let row = -1; row < 9; row++) {
    for (let col = -1; col < 9; col++) {
      touch(c, rng, 0.08);
      c.fillRect(col * 2, row * 2, 2, 2);
    }
  }
  c.fillStyle = "rgba(30,34,44,0.5)";
  for (let k = -1; k < 10; k++) {
    c.fillRect(A, k * 2 - 0.035, L, 0.07);
    c.fillRect(k * 2 - 0.035, A, 0.07, L);
  }
  // a band of darker stone every eight metres
  c.fillStyle = "rgba(40,46,62,0.28)";
  c.fillRect(A, 7.6, L, 0.8);
  c.fillRect(7.6, A, 0.8, L);
  c.fillRect(A, -0.4, L, 0.8);
  c.fillRect(-0.4, A, 0.8, L);
  c.fillRect(A, 15.6, L, 0.8);
  c.fillRect(15.6, A, 0.8, L);
};
/** Light pavers in two tones: Tech Park and the newer parts. */
export const pavers: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#b4b0a6", 0.18, 0.4);
  for (let row = -3; row < 35; row++) {
    const z = row * 0.5;
    const shift = row % 2 ? 0.5 : 0;
    for (let x = -2 + shift; x < 18; x += 1) {
      touch(c, rng, 0.09);
      c.fillRect(x, z, 1, 0.5);
    }
  }
  c.fillStyle = "rgba(60,58,52,0.3)";
  for (let row = -3; row < 35; row++) {
    const z = row * 0.5;
    c.fillRect(A, z - 0.02, L, 0.04);
    const shift = row % 2 ? 0.5 : 0;
    for (let x = -2 + shift; x < 18; x += 1) c.fillRect(x - 0.02, z, 0.04, 0.5);
  }
};

/** Brick in a basket weave: the market square. */
export const weave: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#b8694a", 0.4, 0.45);
  const tones = ["#c27250", "#a95a40", "#cf8a62", "#b86347", "#9c5038"];
  for (let row = -2; row < 22; row++) {
    for (let col = -2; col < 22; col++) {
      const x = col * 0.8;
      const z = row * 0.8;
      for (let k = 0; k < 2; k++) {
        c.fillStyle = tones[Math.floor(rng() * tones.length)];
        if ((row + col) % 2) c.fillRect(x + 0.02, z + k * 0.4 + 0.02, 0.76, 0.36);
        else c.fillRect(x + k * 0.4 + 0.02, z + 0.02, 0.36, 0.76);
      }
    }
  }
  tiled(p, "clouds", 16, 0.2);
  tiled(p, "grain", 2, 0.4);
};
/** A harlequin of cream and slate. */
export const harlequin: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#d8cfbd", 0.3, 0.4);
  for (let row = -1; row <= 8; row++) {
    for (let col = -1; col <= 8; col++) {
      for (const [ox, oz] of [
        [0, 0],
        [1, 1],
      ]) {
        const x = col * 2 + ox;
        const z = row * 2 + oz;
        c.fillStyle = rng() < 0.5 ? "#6f7890" : "#667089";
        c.beginPath();
        c.moveTo(x, z - 0.96);
        c.lineTo(x + 0.96, z);
        c.lineTo(x, z + 0.96);
        c.lineTo(x - 0.96, z);
        c.closePath();
        c.fill();
      }
    }
  }
  tiled(p, "clouds", 16, 0.18);
  tiled(p, "grain", 2, 0.4);
};
/** Cobbles laid in fans: the canal banks. */
export const fans: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#8f8a84", 0.22, 0.45);
  c.lineWidth = 0.05;
  for (let row = -2; row < 18; row++) {
    for (let col = -1; col < 9; col++) {
      const x = col * 2 + (row % 2 ? 1 : 0);
      const z = row + 1;
      c.fillStyle = `rgba(${rng() < 0.5 ? "255,240,220" : "20,20,30"},${(0.04 + rng() * 0.07).toFixed(3)})`;
      c.beginPath();
      c.arc(x, z, 1, Math.PI, TAU);
      c.fill();
      c.strokeStyle = "rgba(40,38,40,0.5)";
      for (let r = 0.25; r <= 1.01; r += 0.25) {
        c.beginPath();
        c.arc(x, z, r, Math.PI, TAU);
        c.stroke();
      }
    }
  }
};
/** Wide pale stone with dark keys at the corners: the lighthouse rock. */
export const sandstone: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#cbbb9d", 0.2, 0.4);
  for (let row = -1; row < 9; row++) {
    for (let col = -1; col < 5; col++) {
      touch(c, rng, 0.08);
      c.fillRect(col * 4 + (row % 2 ? 2 : 0), row * 2, 4, 2);
    }
  }
  c.fillStyle = "rgba(70,56,40,0.45)";
  for (let row = -1; row < 10; row++) {
    c.fillRect(A, row * 2 - 0.035, L, 0.07);
    for (let col = -1; col < 6; col++) c.fillRect(col * 4 + (row % 2 ? 2 : 0) - 0.035, row * 2, 0.07, 2);
  }
};
/** The paddock: a concrete apron with painted bays. */
export const apron: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#a4a7ae", 0.22, 0.4);
  c.fillStyle = "rgba(40,44,52,0.45)";
  for (let k = 0; k <= 2; k++) {
    c.fillRect(A, k * 8 - 0.04, L, 0.08);
    c.fillRect(k * 8 - 0.04, A, 0.08, L);
  }
  // rubber: someone has been turning circles
  c.strokeStyle = "rgba(10,10,14,0.22)";
  c.lineWidth = 0.28;
  for (let k = 0; k < 3; k++) {
    c.beginPath();
    c.arc(2 + rng() * 12, 2 + rng() * 12, 2 + rng() * 3, rng() * TAU, rng() * TAU + 3);
    c.stroke();
  }
  p.layer((cc) => {
    cc.fillStyle = "#2b3bff";
    cc.fillRect(A, 1.5, L, 0.5);
    cc.fillStyle = YELLOW;
    cc.fillRect(A, 2.3, L, 0.22);
    cc.fillStyle = LINE;
    for (let x = 0; x < 16; x += 4) cc.fillRect(x + 1.9, 4, 0.16, 8);
    cc.fillRect(A, 12, L, 0.16);
  }, 0.6);
};
/** The boards of the pier, running east to west. */
export const planks: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#a87648", 0.2, 0.4);
  for (let row = -5; row < 60; row++) {
    const z = row * 0.32;
    touch(c, rng, 0.16);
    c.fillRect(A, z, L, 0.32);
    c.fillStyle = "rgba(38,22,10,0.6)";
    c.fillRect(A, z - 0.02, L, 0.04);
    // where one board ends and the next begins, with its nails
    const end = ((row * 5.3) % 4) + (row % 3) * 4;
    for (let x = end - 8; x < 18; x += 8) {
      c.fillStyle = "rgba(38,22,10,0.6)";
      c.fillRect(x - 0.02, z, 0.04, 0.32);
      c.fillStyle = "rgba(20,14,10,0.7)";
      c.fillRect(x - 0.14, z + 0.13, 0.06, 0.06);
      c.fillRect(x + 0.08, z + 0.13, 0.06, 0.06);
    }
  }
  tiled(p, "clouds", 16, 0.15);
};

export const grass =
  (mown: boolean): Painter =>
  (p) => {
    const { c, rng } = p;
    ground(p, mown ? "#58a83f" : "#4f9b3c", 0.3, 0.55);
    if (mown) {
      // the mower's stripes
      for (let k = -1; k < 5; k++) {
        c.fillStyle = "rgba(220,255,170,0.09)";
        c.fillRect(k * 4, A, 2, L);
        c.fillStyle = "rgba(0,40,10,0.07)";
        c.fillRect(k * 4 + 2, A, 2, L);
      }
    } else {
      for (let k = 0; k < 26; k++) stain(c, rng() * 16, rng() * 16, 1 + rng() * 2.4, 0.16, rng() < 0.5 ? "20,70,20" : "190,200,80");
    }
    c.lineWidth = 0.05;
    for (let k = 0; k < 1400; k++) {
      const x = rng() * 16;
      const z = rng() * 16;
      c.strokeStyle = rng() < 0.5 ? "rgba(30,90,30,0.4)" : "rgba(170,220,110,0.32)";
      c.beginPath();
      c.moveTo(x, z);
      c.lineTo(x + (rng() - 0.5) * 0.2, z - 0.1 - rng() * 0.16);
      c.stroke();
    }
    if (!mown) {
      for (let k = 0; k < 70; k++) {
        c.fillStyle = ["#fff6d8", "#ffd84a", "#ff8fc0", "#ffffff"][Math.floor(rng() * 4)];
        c.fillRect(0.3 + rng() * 15.4, 0.3 + rng() * 15.4, 0.09, 0.09);
      }
    }
  };

export const sand =
  (rippled: boolean): Painter =>
  (p) => {
    const { c, rng } = p;
    ground(p, "#ead59c", 0.16, 0.5);
    c.lineWidth = 0.07;
    const rows = rippled ? 40 : 14;
    for (let k = 0; k < rows; k++) {
      const z0 = (k / rows) * 16;
      const phase = rng() * 6;
      const from = rippled ? A : rng() * 10;
      const to = rippled ? 16 + EDGE : from + 3 + rng() * 5;
      for (const [dz, color] of [
        [0, "rgba(150,118,62,0.26)"],
        [0.09, "rgba(255,248,220,0.3)"],
      ] as const) {
        c.strokeStyle = color;
        c.beginPath();
        for (let x = from; x <= to; x += 0.4) {
          // whole turns across the tile, so the ripples run on into the next one
          const z = z0 + dz + Math.sin((x / 16) * TAU * 3 + phase) * 0.16 + Math.sin((x / 16) * TAU * 7 + phase * 2) * 0.05;
          if (x === from) c.moveTo(x, z);
          else c.lineTo(x, z);
        }
        c.stroke();
      }
    }
    for (let k = 0; k < 160; k++) {
      c.fillStyle = rng() < 0.6 ? "rgba(120,96,60,0.5)" : "rgba(255,252,240,0.7)";
      c.fillRect(0.2 + rng() * 15.6, 0.2 + rng() * 15.6, 0.07, 0.07);
    }
  };

export const dock =
  (kind: 0 | 1 | 2): Painter =>
  (p) => {
    const { c, rng } = p;
    ground(p, "#8d9097", 0.25, 0.45);
    for (let row = -1; row < 5; row++) {
      for (let col = -1; col < 5; col++) {
        touch(c, rng, 0.06);
        c.fillRect(col * 4, row * 4, 4, 4);
      }
    }
    c.fillStyle = "rgba(30,32,38,0.5)";
    for (let k = -1; k < 6; k++) {
      c.fillRect(A, k * 4 - 0.04, L, 0.08);
      c.fillRect(k * 4 - 0.04, A, 0.08, L);
    }
    for (let k = 0; k < 5; k++) stain(c, 1 + rng() * 14, 1 + rng() * 14, 0.8 + rng() * 1.6, 0.22, rng() < 0.5 ? "90,50,24" : "12,12,16");
    cracks(p, 3, 0.5, 15.5);
    if (!kind) return;
    p.layer((cc) => {
      cc.strokeStyle = YELLOW;
      cc.lineWidth = 0.14;
      if (kind === 1) {
        // bays for stacked boxes
        for (let x = 1.4; x < 14; x += 3.3) cc.strokeRect(x, 1.5, 2.9, 6.2);
        for (let x = 1.4; x < 14; x += 3.3) cc.strokeRect(x, 8.5, 2.9, 6.2);
      } else {
        // keep clear: a hatched square
        cc.beginPath();
        cc.rect(2, 2, 12, 12);
        cc.save();
        cc.clip();
        cc.lineWidth = 0.4;
        for (let k = -16; k < 32; k += 1.6) {
          cc.moveTo(k, 0);
          cc.lineTo(k + 16, 16);
        }
        cc.stroke();
        cc.restore();
        cc.lineWidth = 0.3;
        cc.strokeRect(2, 2, 12, 12);
      }
    }, 0.8);
  };

/* ---------------------------------------------------- walls and structures */

/** Broken rock, seen from above or from the side: the wild shore. */
export const rock: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#7f7b75", 0.6, 0.55, 8);
  for (let k = 0; k < 220; k++) {
    const x = rng() * 16;
    const z = rng() * 16;
    const r = 0.4 + rng() * 1.3;
    const v = rng();
    c.fillStyle = v < 0.5 ? `rgba(30,30,36,${(0.1 + rng() * 0.2).toFixed(3)})` : `rgba(235,228,214,${(0.06 + rng() * 0.14).toFixed(3)})`;
    c.beginPath();
    const corners = 3 + Math.floor(rng() * 3);
    const turn = rng() * TAU;
    for (let n = 0; n < corners; n++) {
      const a = turn + (n / corners) * TAU;
      const rr = r * (0.6 + rng() * 0.5);
      if (n === 0) c.moveTo(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
      else c.lineTo(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
  }
  cracks(p, 26, 0, 16);
};
/**
 * A quay wall seen from the side: the top of the cell is the top of the wall. Coping stones, courses of block,
 * and a dark wet band where the water stands (1.4 m down).
 */
export const quay: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#8f897e", 0.3, 0.5);
  for (let row = 0; row < 34; row++) {
    const z = 0.4 + row * 0.5;
    const shift = row % 2 ? 0.5 : 0;
    for (let x = -2 + shift; x < 18; x += 1) {
      touch(c, rng, 0.12);
      c.fillRect(x + 0.02, z + 0.02, 0.96, 0.46);
    }
    c.fillStyle = "rgba(30,28,26,0.55)";
    c.fillRect(A, z - 0.025, L, 0.05);
    for (let x = -2 + shift; x < 18; x += 1) c.fillRect(x - 0.02, z, 0.04, 0.5);
  }
  // the coping
  c.fillStyle = "#bdb7ab";
  c.fillRect(A, A, L, EDGE + 0.4);
  c.fillStyle = "rgba(30,28,26,0.5)";
  for (let x = -2; x < 18; x += 2) c.fillRect(x - 0.025, A, 0.05, EDGE + 0.4);
  c.fillRect(A, 0.38, L, 0.06);
  // damp, weed and darkness going down
  const wet = c.createLinearGradient(0, 0.8, 0, 3);
  wet.addColorStop(0, "rgba(24,44,36,0)");
  wet.addColorStop(0.28, "rgba(24,50,38,0.78)");
  wet.addColorStop(1, "rgba(10,22,30,0.88)");
  c.fillStyle = wet;
  c.fillRect(A, 0.8, L, L);
  for (let k = 0; k < 40; k++) {
    const x = rng() * 16;
    c.fillStyle = "rgba(20,30,24,0.3)";
    c.fillRect(x, 0.42, 0.08 + rng() * 0.2, 0.4 + rng() * 1.2);
  }
};
/** Cast concrete with the lines of its moulds and streaks of rain. */
export const concrete: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#a7a9ad", 0.28, 0.45);
  c.fillStyle = "rgba(50,52,58,0.35)";
  for (let k = -1; k < 14; k++) c.fillRect(A, k * 1.25 - 0.025, L, 0.05);
  for (let k = -1; k < 6; k++) c.fillRect(k * 4 - 0.025, A, 0.05, L);
  for (let k = 0; k < 30; k++) {
    const x = rng() * 16;
    const z = rng() * 12;
    const streak = c.createLinearGradient(0, z, 0, z + 3);
    streak.addColorStop(0, "rgba(40,36,30,0.28)");
    streak.addColorStop(1, "rgba(40,36,30,0)");
    c.fillStyle = streak;
    c.fillRect(x, z, 0.1 + rng() * 0.3, 3);
  }
};
/** Painted steel: nearly white, so that the colour given to the mesh shows. */
export const steel: Painter = (p) => {
  const { c } = p;
  ground(p, "#eceae6", 0.25, 0.25);
  c.fillStyle = "rgba(0,0,0,0.16)";
  for (let k = -1; k < 10; k++) c.fillRect(k * 2 - 0.02, A, 0.04, L);
  c.fillStyle = "rgba(0,0,0,0.22)";
  for (let x = 0.25; x < 16; x += 0.5) for (let z = 0.3; z < 16; z += 2) c.fillRect(x - 0.03, z - 0.03, 0.06, 0.06);
};
/** Chevrons pointing up the cell: the face of a jump. */
export const chevrons: Painter = (p) => {
  const { c } = p;
  ground(p, "#ffb800", 0.3, 0.4);
  c.fillStyle = "#15161c";
  for (let k = -1; k < 6; k++) {
    const z = k * 3.2 + 1.2;
    c.beginPath();
    c.moveTo(A, z + 5);
    c.lineTo(8, z);
    c.lineTo(16 + EDGE, z + 5);
    c.lineTo(16 + EDGE, z + 6.5);
    c.lineTo(8, z + 1.5);
    c.lineTo(A, z + 6.5);
    c.closePath();
    c.fill();
  }
  c.fillStyle = "#f6f3ea";
  c.fillRect(A, A, EDGE + 0.5, L);
  c.fillRect(15.5, A, EDGE + 0.5, L);
  tiled(p, "grain", 1, 0.5);
  tiled(p, "clouds", 8, 0.35);
};
/** Slanting stripes of yellow and black. */
export const hazard: Painter = (p) => {
  const { c } = p;
  ground(p, "#ffb800", 0, 0);
  c.fillStyle = "#15161c";
  for (let k = -20; k < 20; k++) {
    c.beginPath();
    c.moveTo(k * 2, A);
    c.lineTo(k * 2 + 1, A);
    c.lineTo(k * 2 + 1 + L, 16 + EDGE);
    c.lineTo(k * 2 + L, 16 + EDGE);
    c.closePath();
    c.fill();
  }
  tiled(p, "clouds", 8, 0.4);
  tiled(p, "grain", 2, 0.4);
};
/** Dark timber, for the piles and the edge of the pier. */
export const timber: Painter = (p) => {
  const { c, rng } = p;
  ground(p, "#6b4a2e", 0.5, 0.5);
  for (let x = -2; x < 18; x += 0.6) {
    touch(c, rng, 0.14);
    c.fillRect(x, A, 0.6, L);
    c.fillStyle = "rgba(20,12,6,0.55)";
    c.fillRect(x - 0.02, A, 0.04, L);
  }
  const wet = c.createLinearGradient(0, 1, 0, 3);
  wet.addColorStop(0, "rgba(16,30,26,0)");
  wet.addColorStop(1, "rgba(12,24,26,0.85)");
  c.fillStyle = wet;
  c.fillRect(A, 1, L, L);
};

/* ------------------------------------------------------------------ decals */

/** Strips that are laid over the ground, in rows across the cell. See STRIPS for where each one is. */
export const STRIPS = {
  cap: [0.5, 1.5],
  hazard: [2.5, 3.5],
  edging: [4.4, 5],
  spill: [6, 9],
  path: [10, 13],
  line: [14.2, 14.6],
} as const;
export const strips: Painter = (p) => {
  const { c, rng } = p;
  // coping stones along a quay
  c.fillStyle = "#c2bcb0";
  c.fillRect(A, 0.5, L, 1);
  for (let x = -2; x < 18; x += 1.6) {
    touch(c, rng, 0.08);
    c.fillRect(x, 0.5, 1.6, 1);
    c.fillStyle = "rgba(40,36,32,0.5)";
    c.fillRect(x - 0.025, 0.5, 0.05, 1);
  }
  c.fillStyle = "rgba(40,36,32,0.55)";
  c.fillRect(A, 1.44, L, 0.06);
  c.fillStyle = "rgba(255,255,255,0.18)";
  c.fillRect(A, 0.5, L, 0.1);
  // yellow and black
  c.save();
  c.beginPath();
  c.rect(A, 2.5, L, 1);
  c.clip();
  c.fillStyle = "#f3c12e";
  c.fillRect(A, 2.5, L, 1);
  c.fillStyle = "#15161c";
  for (let k = -4; k < 20; k++) {
    c.beginPath();
    c.moveTo(k, 2.5);
    c.lineTo(k + 0.5, 2.5);
    c.lineTo(k + 1.5, 3.5);
    c.lineTo(k + 1, 3.5);
    c.closePath();
    c.fill();
  }
  c.restore();
  // a stone edging for lawns
  c.fillStyle = "#b9b2a4";
  c.fillRect(A, 4.4, L, 0.6);
  c.fillStyle = "rgba(40,36,32,0.45)";
  for (let x = -2; x < 18; x += 0.8) c.fillRect(x - 0.02, 4.4, 0.04, 0.6);
  c.fillRect(A, 4.4, L, 0.05);
  c.fillRect(A, 4.95, L, 0.05);
  // sand blown over whatever is next to the beach: solid at the top of the row, gone at the bottom
  for (let x = A; x < 16 + EDGE; x += 0.1) {
    const reach = 1.5 + Math.sin((x / 16) * TAU * 2) * 0.5 + Math.sin((x / 16) * TAU * 5 + 1) * 0.3 + rng() * 0.25;
    const fade = c.createLinearGradient(0, 6, 0, 6 + reach);
    fade.addColorStop(0, "rgba(234,213,156,1)");
    fade.addColorStop(0.45, "rgba(232,210,152,0.8)");
    fade.addColorStop(1, "rgba(230,208,150,0)");
    c.fillStyle = fade;
    c.fillRect(x, 6, 0.11, reach);
  }
  // a gravel path with a soft edge
  const path = c.createLinearGradient(0, 10, 0, 13);
  path.addColorStop(0, "rgba(206,186,140,0)");
  path.addColorStop(0.1, "rgba(150,132,96,0.9)");
  path.addColorStop(0.16, "rgba(214,194,150,1)");
  path.addColorStop(0.84, "rgba(214,194,150,1)");
  path.addColorStop(0.9, "rgba(150,132,96,0.9)");
  path.addColorStop(1, "rgba(206,186,140,0)");
  c.fillStyle = path;
  c.fillRect(A, 10, L, 3);
  for (let k = 0; k < 500; k++) {
    c.fillStyle = rng() < 0.5 ? "rgba(120,100,70,0.5)" : "rgba(250,240,210,0.6)";
    c.fillRect(rng() * 16, 10.5 + rng() * 2, 0.07, 0.07);
  }
  c.fillStyle = LINE;
  c.fillRect(A, 14.2, L, 0.4);
};
/** A round mosaic, 16 m across, clear outside the circle: where paths meet and squares have their middle. */
export const rosette: Painter = (p) => {
  const { c, rng } = p;
  const ring = (r0: number, r1: number, parts: number, colors: string[], turn = 0) => {
    for (let k = 0; k < parts; k++) {
      const a0 = turn + (k / parts) * TAU;
      const a1 = turn + ((k + 1) / parts) * TAU;
      c.fillStyle = colors[k % colors.length];
      c.beginPath();
      c.arc(8, 8, r1, a0, a1);
      c.arc(8, 8, r0, a1, a0, true);
      c.closePath();
      c.fill();
    }
  };
  c.fillStyle = "#d9cfba";
  c.beginPath();
  c.arc(8, 8, 7.9, 0, TAU);
  c.fill();
  ring(7.1, 7.9, 48, ["#6f7890", "#e9e1cf"]);
  ring(6.2, 7, 1, ["#c96f4c"]);
  ring(4.2, 6.1, 32, ["#e9e1cf", "#d8b66a"]);
  ring(3.5, 4.1, 1, ["#6f7890"]);
  // a star of eight points
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const long = k % 2 ? 4.4 : 6.1;
    c.fillStyle = k % 2 ? "#c96f4c" : "#2f3a5e";
    c.beginPath();
    c.moveTo(8 + Math.cos(a) * long, 8 + Math.sin(a) * long);
    c.lineTo(8 + Math.cos(a + 0.42) * 1.5, 8 + Math.sin(a + 0.42) * 1.5);
    c.lineTo(8, 8);
    c.lineTo(8 + Math.cos(a - 0.42) * 1.5, 8 + Math.sin(a - 0.42) * 1.5);
    c.closePath();
    c.fill();
  }
  c.fillStyle = "#ffb800";
  c.beginPath();
  c.arc(8, 8, 0.8, 0, TAU);
  c.fill();
  // grain only where there is stone: the outside stays clear
  c.save();
  c.globalCompositeOperation = "source-atop";
  for (let k = 0; k < 900; k++) {
    touch(c, rng, 0.12);
    c.fillRect(rng() * 16, rng() * 16, 0.3, 0.3);
  }
  c.restore();
};
