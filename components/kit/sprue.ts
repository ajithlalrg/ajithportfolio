import * as THREE from "three";
import { G } from "../street/kit";
import { Model, Piece, glyph, merge } from "./parts";

/** A part cut from the frame: its shape, where its middle sits in the model, and where it hangs on the frame. */
export type Cut = {
  piece: Piece;
  geo: THREE.BufferGeometry;
  mid: THREE.Vector3;
  size: THREE.Vector3;
  seat: { p: THREE.Vector3; q: THREE.Quaternion; s: number };
};
export type Tab = { text: string; x: number; y: number };
export type Sprue = { cuts: Cut[]; runners: THREE.BufferGeometry; tabs: Tab[] };

const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);
const RUNNER = 0.09;

/** The outer frame: a rounded rectangle tube. */
function ring(p: Piece, w: number, h: number) {
  const outline = (hw: number, hh: number, r: number, path: THREE.Path) => {
    path.moveTo(-hw + r, -hh);
    path.lineTo(hw - r, -hh);
    path.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
    path.lineTo(hw, hh - r);
    path.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
    path.lineTo(-hw + r, hh);
    path.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
    path.lineTo(-hw, -hh + r);
    path.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
  };
  const s = new THREE.Shape();
  outline(w / 2 + 0.06, h / 2 + 0.06, 0.45, s);
  const hole = new THREE.Path();
  outline(w / 2 - 0.06, h / 2 - 0.06, 0.33, hole);
  s.holes.push(hole);
  p.add("matte", G.ext(s, 0.1, 0.05, 8), "#fff");
}
const across = (p: Piece, x: number, y: number, w: number) =>
  p.add("matte", G.cyl(RUNNER, RUNNER, w, 10), "#fff", x, y, 0, 0, 0, Math.PI / 2);
const down = (p: Piece, x: number, a: number, b: number, r = RUNNER) =>
  Math.abs(a - b) > 0.01 && p.add("matte", G.cyl(r, r, Math.abs(a - b), 8), "#fff", x, (a + b) / 2, 0);

type Flat = { cut: Cut; w: number; h: number };
/** Lays a part flat, thinnest side towards the viewer. */
function flatten(piece: Piece): Flat {
  const { geo, size, mid } = merge(piece.shapes);
  const q = new THREE.Quaternion();
  let w = size.x,
    h = size.y;
  if (size.x < size.y && size.x < size.z * 0.8) {
    q.setFromAxisAngle(Y, Math.PI / 2);
    w = size.z;
  } else if (size.y < size.x && size.y < size.z * 0.8) {
    q.setFromAxisAngle(X, Math.PI / 2);
    h = size.z;
  }
  return { cut: { piece, geo, mid, size, seat: { p: new THREE.Vector3(), q, s: 1 } }, w, h };
}

type Placed = Flat & { turned: boolean };
type Row = { items: Placed[]; w: number; h: number };
const GAP = 0.3;
function pack(list: Flat[], width: number, s: number): Row[] | null {
  const rows: Row[] = [];
  let row: Row = { items: [], w: GAP, h: 0 };
  for (const f of list) {
    const turned = f.w * s > width - 2 * GAP;
    const w = (turned ? f.h : f.w) * s,
      h = (turned ? f.w : f.h) * s;
    if (w > width - 2 * GAP + 1e-6) return null;
    if (row.items.length && row.w + w + GAP > width) {
      rows.push(row);
      row = { items: [], w: GAP, h: 0 };
    }
    row.items.push({ ...f, turned });
    row.w += w + GAP;
    row.h = Math.max(row.h, h);
  }
  if (row.items.length) rows.push(row);
  return rows;
}

/** Arranges a model's parts on one frame, a column for each step, as large as they will go. */
export function cutSprue(model: Model, W: number, H: number): Sprue {
  const steps = Math.max(...model.pieces.map((p) => p.step)) + 1;
  const groups = Array.from({ length: steps }, (_, i) =>
    model.pieces
      .filter((p) => p.step === i)
      .map(flatten)
      .sort((a, b) => b.h - a.h),
  );
  const area = groups.map((g) => g.reduce((n, f) => n + (f.w + 0.4) * (f.h + 0.4), 0) ** 0.7);
  const total = area.reduce((a, b) => a + b, 0);
  const widths = area.map((a) => (W * (a / total + 0.5 / steps)) / 1.5);
  let lo = 0.02,
    hi = 3,
    best: Row[][] = [];
  for (let i = 0; i < 22; i++) {
    const s = (lo + hi) / 2;
    const tries = groups.map((g, j) => pack(g, widths[j], s));
    const fits = tries.every((r) => r && r.reduce((n, x) => n + x.h + GAP * 1.6, 0) <= H);
    if (fits) {
      lo = s;
      best = tries as Row[][];
    } else hi = s;
  }
  const s = lo,
    p = new Piece(0, "runners"),
    tabs: Tab[] = [],
    cuts: Cut[] = [];
  ring(p, W, H);
  let left = -W / 2;
  best.forEach((rows, c) => {
    const width = widths[c],
      spare = (H - rows.reduce((n, r) => n + r.h, 0)) / rows.length;
    tabs.push({ text: String(c + 1), x: left + width / 2, y: H / 2 + 0.42 });
    let top = H / 2;
    rows.forEach((r, i) => {
      const bottom = i === rows.length - 1 ? -H / 2 : top - r.h - spare,
        y = (top + bottom) / 2,
        used = r.items.reduce((n, f) => n + (f.turned ? f.h : f.w) * s, 0),
        gap = (width - used) / (r.items.length + 1);
      let x = left + gap;
      for (const f of r.items) {
        const w = (f.turned ? f.h : f.w) * s,
          h = (f.turned ? f.w : f.h) * s,
          { seat } = f.cut;
        if (f.turned) seat.q.premultiply(new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2));
        seat.p.set(x + w / 2, y, 0);
        seat.s = s;
        down(p, x + w / 2, top, y + h / 2 - 0.04, 0.04);
        down(p, x + w / 2, y - h / 2 + 0.04, bottom, 0.04);
        cuts.push(f.cut);
        x += w + gap;
      }
      if (i < rows.length - 1) across(p, left + width / 2, bottom, width);
      top = bottom;
    });
    left += width;
    if (c < steps - 1) down(p, left, -H / 2, H / 2);
  });
  for (const t of tabs) {
    p.add("matte", G.box(0.72, 0.62, 0.14, 0.06, 2), "#fff", t.x, t.y, 0);
    down(p, t.x, H / 2, t.y, 0.06);
  }
  return { cuts, runners: merge(p.shapes, false).geo, tabs };
}

/** A frame whose parts are letters. A space in a row holds the `filler` model. */
export function wordSprue(rows: string[], W: number, H: number, colors: string[], filler?: (m: Model) => void): Sprue {
  const p = new Piece(0, "runners"),
    cuts: Cut[] = [];
  ring(p, W, H);
  const rowH = H / rows.length,
    EM = 1;
  const flats = rows.map((row, i) =>
    [...row].map((ch, j) => {
      const id = `${i}-${j}`;
      if (ch === " " && filler) {
        const m = new Model();
        filler(m);
        return flatten(Object.assign(m.pieces[0], { id }));
      }
      return flatten(new Piece(0, id).add("satin", glyph(ch, EM, 0.16, 0.035), colors[(i * 5 + j) % colors.length]));
    }),
  );
  const letterH = Math.max(...flats.flat().map((f) => (f.cut.piece.shapes.length > 1 ? 0 : f.h)));
  const tall = (rowH - 0.55) / letterH;
  const s = Math.min(
    tall,
    ...flats.map((r) => (W - 0.22 * (r.length + 1)) / r.reduce((n, f) => n + (f.cut.piece.shapes.length > 1 ? 0.62 : f.w), 0)),
  );
  flats.forEach((r, i) => {
    const top = H / 2 - i * rowH,
      bottom = top - rowH,
      y = (top + bottom) / 2;
    const scale = (f: Flat) => (f.cut.piece.shapes.length > 1 ? (letterH * s) / f.h : s);
    const gap = (W - r.reduce((n, f) => n + f.w * scale(f), 0)) / (r.length + 1);
    let x = -W / 2 + gap;
    for (const f of r) {
      const k = scale(f),
        w = f.w * k,
        h = f.h * k;
      f.cut.seat.q.identity();
      f.cut.seat.p.set(x + w / 2, y, 0);
      f.cut.seat.s = k;
      const at = w > 1 ? [x + w * 0.24, x + w * 0.76] : [x + w / 2];
      for (const gx of at) {
        down(p, gx, top, y + h / 2 - 0.12 * k, 0.05);
        down(p, gx, y - h / 2 + 0.12 * k, bottom, 0.05);
      }
      cuts.push(f.cut);
      x += w + gap;
    }
    if (i < rows.length - 1) across(p, 0, bottom, W);
  });
  return { cuts, runners: merge(p.shapes, false).geo, tabs: [] };
}
