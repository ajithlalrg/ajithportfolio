/**
 * Cuts a lot into plots: a ring of them round the edge, fronting the streets, with a yard in the middle,
 * or one or two rows when the lot is too small for a yard.
 */
import type { Lot, Rng } from "../types";

export type Side = "n" | "s" | "e" | "w";
/** What lies beyond one side of a lot: a street, open ground (park, square, water), or the next lot's buildings. */
export type Beyond = "street" | "open" | "wall";

export interface Plot {
  /** the middle of the plot, and its size: w across its front, d deep */
  cx: number;
  cz: number;
  w: number;
  d: number;
  /** the way its front looks: local +Z is turned to this heading */
  heading: number;
  face: Side;
  /** what can be seen of it besides the front */
  left: boolean;
  right: boolean;
  back: boolean;
  /** its front is on a real street (not on a park or the water) */
  street: boolean;
  lot: Lot;
}

export interface CutRules {
  /** how deep a plot is, and how wide its front may be */
  depth: number;
  minW: number;
  maxW: number;
  /** kept clear along the streets, and between neighbours */
  inset: number;
  gap: number;
}

const HEADING: Record<Side, number> = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

/** Cuts a length into pieces between min and max wide. */
function pieces(rng: Rng, length: number, min: number, max: number): number[] {
  const mean = (min + max) / 2;
  const n = Math.max(1, Math.round(length / mean));
  const parts: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = min + rng() * (max - min);
    parts.push(p);
    sum += p;
  }
  return parts.map((p) => (p / sum) * length);
}

export function cutLot(lot: Lot, rng: Rng, rules: CutRules, beyond: Record<Side, Beyond>): Plot[] {
  const plots: Plot[] = [];
  const inset = (s: Side) => (beyond[s] === "wall" ? 0 : rules.inset);
  const x0 = lot.x0 + inset("w");
  const x1 = lot.x1 - inset("e");
  const z0 = lot.z0 + inset("n");
  const z1 = lot.z1 - inset("s");
  const W = x1 - x0;
  const Dp = z1 - z0;
  if (W < 5 || Dp < 5) return plots;
  const seen = (s: Side) => beyond[s] !== "wall";
  const gap = rules.gap;

  /** A row of plots along X (faces n or s) or along Z (faces e or w) inside a rectangle. */
  const row = (rx0: number, rz0: number, rx1: number, rz1: number, face: Side, backSeen: boolean) => {
    const alongX = face === "n" || face === "s";
    const length = alongX ? rx1 - rx0 : rz1 - rz0;
    const depth = alongX ? rz1 - rz0 : rx1 - rx0;
    if (length < 4 || depth < 4) return;
    const parts = pieces(rng, length, rules.minW, rules.maxW);
    let at = alongX ? rx0 : rz0;
    parts.forEach((p, i) => {
      const a = at + (i === 0 ? 0 : gap / 2);
      const bEnd = at + p - (i === parts.length - 1 ? 0 : gap / 2);
      at += p;
      const first = i === 0;
      const last = i === parts.length - 1;
      // the ends of a row can be seen when the lot's own edge is there and something open lies beyond it
      const lowSeen = first && (alongX ? Math.abs(rx0 - x0) < 0.01 && seen("w") : Math.abs(rz0 - z0) < 0.01 && seen("n"));
      const highSeen = last && (alongX ? Math.abs(rx1 - x1) < 0.01 && seen("e") : Math.abs(rz1 - z1) < 0.01 && seen("s"));
      const sideSeen = gap > 0.5;
      // which end is the plot's left: see the note on headings in plots of each face
      let left: boolean;
      let right: boolean;
      if (face === "s") {
        left = lowSeen;
        right = highSeen;
      } else if (face === "n") {
        left = highSeen;
        right = lowSeen;
      } else if (face === "e") {
        right = lowSeen;
        left = highSeen;
      } else {
        left = lowSeen;
        right = highSeen;
      }
      plots.push({
        cx: alongX ? (a + bEnd) / 2 : (rx0 + rx1) / 2,
        cz: alongX ? (rz0 + rz1) / 2 : (a + bEnd) / 2,
        w: bEnd - a,
        d: depth,
        heading: HEADING[face],
        face,
        left: left || sideSeen,
        right: right || sideSeen,
        back: backSeen,
        street: beyond[face] === "street",
        lot,
      });
    });
  };

  const dp = rules.depth;
  const ring = W > dp * 2 + 8 && Dp > dp * 2 + 8;
  if (ring) {
    // rows on the sides that can be seen; the ones along X take the corners
    const n = seen("n");
    const s = seen("s");
    const w = seen("w");
    const e = seen("e");
    if (n) row(x0, z0, x1, z0 + dp, "n", true);
    if (s) row(x0, z1 - dp, x1, z1, "s", true);
    const za = n ? z0 + dp + gap : z0;
    const zb = s ? z1 - dp - gap : z1;
    if (w) row(x0, za, x0 + dp, zb, "w", true);
    if (e) row(x1 - dp, za, x1, zb, "e", true);
    return plots;
  }
  // too small for a yard: rows across the short way
  const acrossZ = Dp <= W;
  const a: Side = acrossZ ? "n" : "w";
  const b: Side = acrossZ ? "s" : "e";
  const span = acrossZ ? Dp : W;
  const rank = (side: Side) => (beyond[side] === "street" ? 2 : beyond[side] === "open" ? 1 : 0);
  if (rank(a) > 0 && rank(b) > 0 && span >= dp * 1.5) {
    // two rows, back to back
    const midLine = (acrossZ ? z0 + z1 : x0 + x1) / 2;
    if (acrossZ) {
      row(x0, z0, x1, midLine - gap / 2, "n", gap > 0.5);
      row(x0, midLine + gap / 2, x1, z1, "s", gap > 0.5);
    } else {
      row(x0, z0, midLine - gap / 2, z1, "w", gap > 0.5);
      row(midLine + gap / 2, z0, x1, z1, "e", gap > 0.5);
    }
    return plots;
  }
  // one row, fronting the better side: but when neither of those sides can be seen, front an end that can
  let face: Side = rank(a) >= rank(b) ? a : b;
  if (rank(a) === 0 && rank(b) === 0) {
    const c: Side = acrossZ ? "w" : "n";
    const d: Side = acrossZ ? "e" : "s";
    if (rank(c) > 0 || rank(d) > 0) {
      face = rank(c) >= rank(d) ? c : d;
      // a single deep plot fronting that end
      plots.push({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: face === "n" || face === "s" ? W : Dp, d: face === "n" || face === "s" ? Dp : W, heading: HEADING[face], face, left: false, right: false, back: false, street: beyond[face] === "street", lot });
      return plots;
    }
  }
  const other: Side = face === a ? b : a;
  row(x0, z0, x1, z1, face, seen(other));
  return plots;
}
