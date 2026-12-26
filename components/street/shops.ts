import * as THREE from "three";
import { shopColor, type ShopKey } from "@/lib/street";
import { G, Kit, M, at, rnd, pick, textPlane, type Mat } from "./kit";

type WinStyle = { trim?: string; arch?: boolean; shutter?: string; flower?: string; box?: string };
type Front = { wx: number; ww: number; dx: number };
type Moving = [THREE.Object3D, (t: number) => void];
export type ShopSpec = {
  key: ShopKey;
  w: number;
  h: number;
  d?: number;
  /** wall, trim, awning stripes, interior, door */
  c: string;
  t?: string;
  a: string[];
  i?: string;
  door?: string;
  sign: string;
  font: string;
  signBg?: string;
  signFg?: string;
  /** which side the door is on, and how many windows sit in a row upstairs */
  side?: 1 | -1;
  cols?: number;
  win?: WinStyle;
  /** adds the window display and rooftop object; returns a moving part if there is one */
  make: (k: Kit, p: Front) => Moving | void;
};

const PI = Math.PI,
  F = 3.4;
const white = "#fff8ee",
  ink = "#262a55",
  gold = "#ffc23d",
  wood = "#c98a4f";

export function win(k: Kit, x: number, y: number, z: number, w: number, h: number, o: WinStyle = {}) {
  const t = o.trim || white;
  k.box(w + 0.32, h + 0.32, 0.16, t, x, y, z + 0.04);
  k.add("glass", G.box(w, h, 0.1, 0.03), "#8fd4f5", x, y, z + 0.1);
  k.box(0.09, h, 0.06, t, x, y, z + 0.16);
  if (h > 1.3) k.box(w, 0.09, 0.06, t, x, y + h * 0.12, z + 0.16);
  k.box(w + 0.55, 0.16, 0.4, t, x, y - h / 2 - 0.2, z + 0.16);
  if (o.arch) {
    k.add("solid", G.cyl((w + 0.32) / 2, (w + 0.32) / 2, 0.16, 24), t, x, y + h / 2 + 0.05, z + 0.04, PI / 2);
    k.add("glass", G.cyl(w / 2, w / 2, 0.1, 24), "#8fd4f5", x, y + h / 2 + 0.04, z + 0.1, PI / 2);
  }
  if (o.shutter)
    for (const s of [-1, 1]) {
      k.box(w * 0.42, h + 0.1, 0.12, o.shutter, x + s * (w * 0.5 + 0.18 + w * 0.21), y, z + 0.08);
    }
  if (o.flower) {
    k.box(w + 0.3, 0.34, 0.42, o.box || wood, x, y - h / 2 - 0.02, z + 0.38);
    for (let i = 0; i < 6; i++) {
      const fx = x - w / 2 + ((i + 0.5) * w) / 6;
      k.add("solid", G.sph(0.17, 8), "#3fae5a", fx, y - h / 2 + 0.2, z + 0.4);
      k.add("solid", G.sph(0.12, 8), i % 2 ? o.flower : "#fff", fx + 0.05, y - h / 2 + 0.36, z + 0.5);
    }
  }
}
function shell(k: Kit, o: ShopSpec): Front {
  const { w, h, d = 6.4, c, t = white, a, i: inside = "#ffe2a8", door = ink, signBg = ink, side = 1 } = o;
  k.box(w, h - F, d, c, 0, F + (h - F) / 2, -d / 2, 0, 0, 0, 0.12);
  k.box(w, F + 0.2, d - 2.6, c, 0, F / 2, -(d - 2.6) / 2 - 2.6);
  for (const s of [-1, 1]) k.box(0.55, F + 0.1, 2.7, c, s * (w / 2 - 0.275), F / 2, -1.35);
  k.box(w + 0.3, 0.34, d + 0.4, t, 0, 0.17, -d / 2 + 0.1);
  const dw = 1.7,
    dx = side * (w / 2 - 0.6 - dw / 2),
    ww = w - 1.1 - dw - 0.35,
    wx = -side * (w / 2 - 0.55 - ww / 2);
  k.add("lit", G.box(w - 1, F, 0.1), inside, 0, F / 2, -2.55);
  k.add("lit", G.box(w - 1, 0.08, 2.5), "#fff1cf", 0, F - 0.12, -1.3);
  k.box(0.35, F, 0.5, t, dx - side * (dw / 2 + 0.17), F / 2, -0.25);
  k.box(ww, 0.62, 0.34, c, wx, 0.6, -0.2);
  k.box(ww + 0.05, 0.14, 0.5, t, wx, 0.95, -0.16);
  k.box(0.1, F - 1, 0.1, t, wx, 2, -0.15);
  k.box(ww, 0.12, 0.12, t, wx, 2.5, -0.15);
  k.box(ww, 0.75, 1.9, t, wx, 0.6, -1.4);
  k.box(dw, 2.75, 0.16, door, dx, 1.65, -0.3);
  k.add("glass", G.box(dw - 0.55, 1.6, 0.08), "#9fdcf7", dx, 1.95, -0.2);
  k.add("metal", G.sph(0.1, 10), gold, dx - side * (dw / 2 - 0.2), 1.35, -0.12);
  k.box(dw + 0.5, 0.2, 0.9, t, dx, 0.12, 0.35);
  // striped awning with scalloped edge
  const n = Math.round(w / 0.72),
    sw = (w - 0.1) / n;
  for (let j = 0; j < n; j++) {
    const x = -w / 2 + 0.05 + (j + 0.5) * sw,
      cc = a[j % a.length];
    k.box(sw, 0.12, 1.4, cc, x, F - 0.02, 0.62, 0.3, 0, 0, 0.03);
    k.add("solid", G.cyl(sw / 2, sw / 2, 0.1, 16), cc, x, F - 0.28, 1.28, PI / 2);
  }
  // sign board
  k.box(w - 0.2, 1.24, 0.34, signBg, 0, F + 0.72, 0.12);
  k.box(w + 0.1, 0.16, 0.5, t, 0, F + 1.4, 0.14);
  const ur = Math.floor((h - F - 1.6) / 2.25),
    cols = o.cols || Math.max(2, Math.round((w - 0.6) / 2.4));
  for (let r = 0; r < ur; r++)
    for (let j = 0; j < cols; j++)
      win(k, -w / 2 + ((j + 0.5) * w) / cols, F + 2.85 + r * 2.3, 0, 1.05, 1.3, { trim: t, ...o.win });
  {
    k.box(w + 0.5, 0.34, d + 0.5, t, 0, h + 0.1, -d / 2, 0, 0, 0, 0.1);
    k.box(w + 0.15, 0.5, 0.3, c, 0, h + 0.45, 0.02);
    k.box(w + 0.3, 0.14, 0.45, t, 0, h + 0.75, 0.02);
  }
  // side windows, seen as the street goes by
  for (let r = 0; r < Math.max(1, ur); r++)
    for (const s of [-1, 1]) {
      k.box(0.14, 1.6, 1.3, t, (s * w) / 2, F + 2.6 + r * 2.3, -d / 2);
      k.add("glass", G.box(0.1, 1.3, 1), "#8fd4f5", s * (w / 2 + 0.05), F + 2.6 + r * 2.3, -d / 2);
    }
  return { wx, ww, dx };
}
const sign = (o: ShopSpec, w: number) =>
  at(
    textPlane(w - 0.5, 1.02, o.sign, { bg: o.signBg || ink, fg: o.signFg || white, font: o.font, pad: 0.12 }),
    0,
    F + 0.72,
    0.31,
  );

// ---------- things that go on roofs and in windows ----------
const tshirt = () => {
  const s = new THREE.Shape();
  s.moveTo(-0.5, 1.5);
  s.quadraticCurveTo(0, 1.05, 0.5, 1.5);
  s.lineTo(1.05, 1.42);
  s.lineTo(1.95, 0.55);
  s.lineTo(1.3, -0.02);
  s.lineTo(0.98, 0.3);
  s.lineTo(1.05, -1.7);
  s.lineTo(-1.05, -1.7);
  s.lineTo(-0.98, 0.3);
  s.lineTo(-1.3, -0.02);
  s.lineTo(-1.95, 0.55);
  s.lineTo(-1.05, 1.42);
  s.closePath();
  return s;
};
const tyre = (k: Kit, x: number, y: number, z: number, s: number, flat: boolean, c = "#34375f") => {
  const r = flat ? PI / 2 : 0;
  k.add("solid", G.tor(1, 0.42, PI * 2, 36), c, x, y, z, r, 0, 0, s);
  k.add("metal", G.cyl(0.68, 0.68, 0.36, 24), "#dfe6f5", x, y, z, flat ? 0 : PI / 2, 0, 0, s);
  if (!flat)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      k.add("solid", G.cyl(0.13, 0.13, 0.42, 10), c, x + Math.cos(a) * 0.38 * s, y + Math.sin(a) * 0.38 * s, z, PI / 2, 0, 0, s);
    }
};
function motorbike(k: Kit, x: number, y: number, z: number, s: number, c = "#c8203a") {
  const sub = new Kit(),
    a = sub.add.bind(sub);
  for (const wx of [-1.45, 1.5]) {
    a("solid", G.tor(0.72, 0.17), "#2c2f55", wx, 0.88, 0);
    a("metal", G.tor(0.55, 0.05), "#e8edf8", wx, 0.88, 0);
    a("metal", G.cyl(0.14, 0.14, 0.4, 14), "#e8edf8", wx, 0.88, 0, PI / 2);
    for (let i = 0; i < 6; i++) a("metal", G.cyl(0.02, 0.02, 1.1, 5), "#e8edf8", wx, 0.88, 0, 0, 0, (i / 6) * PI);
    a("gloss", G.tor(0.95, 0.1, PI * 0.72), c, wx, 0.9, 0, 0, 0, wx < 0 ? PI * 0.2 : PI * 0.1, [1, 1, 2]);
  }
  a("metal", G.box(0.95, 0.7, 0.5, 0.12), "#aeb8d2", 0, 0.9, 0);
  a("metal", G.cyl(0.3, 0.34, 0.75, 16), "#d9e0f0", 0.12, 1.4, 0, 0, 0, -0.25);
  for (let i = 0; i < 4; i++)
    a("metal", G.cyl(0.42, 0.42, 0.05, 16), "#c3cbe0", 0.06 + i * 0.035, 1.2 + i * 0.15, 0, 0, 0, -0.25);
  a("gloss", G.sph(0.62, 20), c, 0.42, 1.95, 0, 0, 0, 0.08, [1.25, 0.62, 0.62]);
  a("metal", G.cyl(0.12, 0.12, 0.08, 14), "#fff", 0.5, 2.34, 0);
  a("solid", G.box(1.35, 0.24, 0.55, 0.12), "#5a3320", -0.72, 1.86, 0, 0, 0, 0.05);
  a("metal", G.cyl(0.08, 0.08, 1.75, 10), "#e8edf8", 1.22, 1.62, 0.2, 0, 0, 0.36);
  a("metal", G.cyl(0.08, 0.08, 1.75, 10), "#e8edf8", 1.22, 1.62, -0.2, 0, 0, 0.36);
  a("metal", G.cyl(0.05, 0.05, 1.3, 10), "#e8edf8", 0.92, 2.5, 0, PI / 2);
  for (const zz of [-0.62, 0.62]) a("solid", G.cyl(0.08, 0.08, 0.3, 10), "#2c2f55", 0.92, 2.5, zz, PI / 2);
  a("metal", G.sph(0.3, 16), "#e8edf8", 1.2, 2.2, 0);
  a("lit", G.cyl(0.25, 0.25, 0.08, 18), "#fff3c4", 1.46, 2.2, 0, 0, 0, PI / 2);
  a("metal", G.cyl(0.1, 0.13, 2, 12), "#e8edf8", -0.75, 0.62, 0.34, 0, 0, PI / 2 - 0.05);
  a("solid", G.box(2.2, 0.12, 0.2), "#2c2f55", -0.2, 0.62, 0);
  a("solid", G.cyl(0.06, 0.06, 1.9, 8), "#2c2f55", -0.75, 1.35, 0, 0, 0, -1.05);
  k.addKit(sub, x, y, z, s);
}
const plant = (k: Kit, x: number, y: number, z: number, s = 1, pot = "#ff7a59") => {
  k.add("solid", G.cyl(0.3, 0.22, 0.45, 14), pot, x, y + 0.22 * s, z, 0, 0, 0, s);
  for (let i = 0; i < 6; i++)
    k.add(
      "solid",
      G.cone(0.13, 0.95, 8),
      i % 2 ? "#2f9e58" : "#4cc06f",
      x + Math.cos(i) * 0.14 * s,
      y + 0.8 * s,
      z + Math.sin(i) * 0.14 * s,
      Math.sin(i) * 0.45,
      0,
      -Math.cos(i) * 0.45,
      s,
    );
};
const crate = (k: Kit, x: number, y: number, z: number, c: string) => {
  k.box(0.95, 0.5, 0.75, wood, x, y, z);
  k.box(0.99, 0.08, 0.79, "#e0a868", x, y + 0.12, z);
  for (let i = 0; i < 9; i++)
    k.add("gloss", G.sph(0.16, 10), c, x - 0.3 + (i % 3) * 0.3, y + 0.3, z - 0.22 + Math.floor(i / 3) * 0.22);
};
const chair = (k: Kit, x: number, y: number, z: number, c: string, s = 1) => {
  const b = (w: number, h: number, d: number, dx: number, dy: number, dz: number) =>
    k.add("solid", G.box(w, h, d, 0.14), c, x + dx * s, y + dy * s, z + dz * s, 0, 0, 0, s);
  b(1.3, 0.4, 1, 0, 0.45, 0);
  b(1.3, 1.1, 0.32, 0, 0.95, -0.42);
  b(0.28, 0.72, 1, -0.62, 0.6, 0);
  b(0.28, 0.72, 1, 0.62, 0.6, 0);
};
const shelf = (k: Kit, x: number, w: number, y0: number, cols: string[], z = -2.2) => {
  for (let r = 0; r < 3; r++) {
    k.box(w, 0.08, 0.5, white, x, y0 + r * 0.72, z);
    const n = Math.floor(w / 0.36);
    for (let i = 0; i < n; i++) {
      const h = 0.32 + rnd() * 0.2;
      k.box(0.26, h, 0.26, pick(cols), x - w / 2 + ((i + 0.5) * w) / n, y0 + 0.05 + h / 2 + r * 0.72, z + 0.05);
    }
  }
};
const specs = (k: Kit, m: Mat, x: number, y: number, z: number, s: number, c: string) => {
  for (const d of [-1, 1]) k.add(m, G.tor(1.12, 0.2, PI * 2, 36), c, x + d * 1.38 * s, y, z, 0, 0, 0, [s, s * 0.92, s]);
  k.add(m, G.tor(0.36, 0.16, PI, 14), c, x, y + 0.12 * s, z, 0, 0, 0, s);
  for (const d of [-1, 1]) k.add(m, G.box(0.22, 0.24, 3, 0.1), c, x + d * 2.55 * s, y + 0.3 * s, z - 1.5 * s, 0, 0, 0, s);
};

// ---------- the 13 shops ----------
export const shops: ShopSpec[] = [
  {
    key: "westside",
    w: 9,
    h: 8.2,
    c: shopColor.westside,
    a: ["#ffffff", "#ff5a4e"],
    signBg: "#fff8ee",
    signFg: "#d62f2a",
    sign: "Westside",
    font: "Unbounded",
    i: "#ffd3c4",
    door: "#262a55",
    win: { arch: true },
    make(k, p) {
      k.add("gloss", G.ext(tshirt(), 0.5, 0.12), "#2f62ff", 0, 11, -1.8, 0, 0, 0, 1.15);
      k.box(2.3, 0.34, 0.62, white, 0, 10.6, -1.72);
      k.box(2.3, 0.34, 0.62, gold, 0, 10, -1.72);
      k.add("metal", G.cyl(0.07, 0.07, 1.7, 8), "#e8edf8", -0.72, 12.95, -1.8, 0, 0, -1.25);
      k.add("metal", G.cyl(0.07, 0.07, 1.7, 8), "#e8edf8", 0.72, 12.95, -1.8, 0, 0, 1.25);
      k.add("metal", G.tor(0.32, 0.07, PI * 1.4, 18), "#e8edf8", 0, 13.6, -1.8, 0, 0, -PI * 0.45);
      const m = ["#2f62ff", "#ffb51f", "#19b58a"];
      for (let i = 0; i < 3; i++) {
        const x = p.wx - 1.7 + i * 1.7;
        k.add("solid", G.cone(0.52, 1.1, 18), m[i], x, 1.55, -1.3);
        k.add("solid", G.cap(0.24, 0.45), m[i], x, 2.05, -1.3);
        k.add("solid", G.sph(0.21, 14), "#f3d9c0", x, 2.62, -1.3);
      }
      // clothes rail outside
      k.add("metal", G.cyl(0.05, 0.05, 2.4, 8), "#dfe6f5", -6, 1.9, 2.4, 0, 0, PI / 2);
      for (const s of [-1.15, 1.15]) k.add("metal", G.cyl(0.05, 0.05, 1.9, 8), "#dfe6f5", -6 + s, 0.95, 2.4);
      ["#ff7ab6", "#ffb51f", "#2f62ff", "#19b58a", "#9c6bff"].forEach((c, i) =>
        k.box(0.16, 1.05, 0.75, c, -6.8 + i * 0.4, 1.3, 2.4),
      );
    },
  },
  {
    key: "starquik",
    w: 8.4,
    h: 7.5,
    c: shopColor.starquik,
    a: ["#ffffff", "#19a866"],
    signBg: "#117a4b",
    signFg: "#ffffff",
    sign: "Starquik",
    font: "Righteous",
    i: "#d9ffd2",
    door: "#117a4b",
    side: -1,
    win: { flower: "#ff5a4e" },
    make(k, p) {
      const y = 8,
        z = -2.4;
      k.box(3.2, 3.4, 2, "#d9a066", 0, y + 1.7, z, 0, 0.12, 0, 0.06);
      for (let i = 0; i < 7; i++)
        k.add("solid", G.cone(0.32, 0.45, 4), "#d9a066", -1.38 + i * 0.46, y + 3.5, z + 0.95, 0, 0, 0, [1, 1, 0.25]);
      k.add("solid", G.cap(0.34, 2.3), "#e8a04a", -0.95, y + 4.1, z, 0, 0, 0.25);
      for (let i = 0; i < 3; i++) k.box(0.5, 0.07, 0.2, "#ffd08a", -1.25 + i * 0.1 + 0.05, y + 4.2 + i * 0.5, z + 0.3, 0, 0, 0.6);
      for (let i = 0; i < 6; i++)
        k.add(
          "solid",
          G.cone(0.22, 2.1, 8),
          i % 2 ? "#2f9e58" : "#5fd07f",
          0.2 + i * 0.16,
          y + 4.4,
          z - 0.2,
          0,
          0,
          0.3 - i * 0.12,
        );
      k.add("gloss", G.sph(0.62, 18), "#ff4a3d", 1, y + 3.7, z + 0.35);
      k.add("gloss", G.sph(0.52, 18), "#ff8a1f", 0.2, y + 3.65, z + 0.55);
      k.box(0.75, 1.5, 0.7, "#7fd0ff", 1.25, y + 4, z - 0.45);
      ["#ff4a3d", "#ff8a1f", "#5fd07f", "#9c6bff"].forEach((c, i) => crate(k, p.wx - 1.7 + i * 1.15, 1.25, -1.2, c));
      shelf(k, p.wx, p.ww - 0.4, 1.6, ["#ff5a4e", "#ffc21f", "#2f62ff", "#19b58a", "#ff7ab6"], -2.3);
      ["#ff4a3d", "#ffd21f", "#5fd07f"].forEach((c, i) => crate(k, 0.6 + i * 1.1, 0.75, 1.9, c));
      k.box(3.5, 0.5, 0.9, "#a86b38", 1.7, 0.25, 1.9);
    },
  },
  {
    key: "gkb",
    w: 9.4,
    h: 8,
    c: shopColor.gkb,
    a: ["#ffffff", "#12808f"],
    signBg: "#0d4f63",
    signFg: "#ffffff",
    sign: "GKB Opticals",
    font: "Righteous",
    i: "#d5f6ff",
    door: "#ff5a4e",
    win: { shutter: "#12808f" },
    make(k, p) {
      specs(k, "gloss", 0, 10.6, -0.7, 1.45, "#ff4f79");
      for (const d of [-1, 1])
        k.add("lens", G.cyl(1.05, 1.05, 0.08, 32), "#ffd34d", d * 2, 10.6, -0.7, PI / 2, 0, 0, [1.45, 1.45, 1.33]);
      for (let r = 0; r < 3; r++) {
        k.box(p.ww - 0.5, 0.07, 0.4, white, p.wx, 1.35 + r * 0.55, -2.2);
        for (let i = 0; i < 6; i++)
          specs(
            k,
            "gloss",
            p.wx - p.ww / 2 + 0.75 + (i * (p.ww - 1.5)) / 5,
            1.55 + r * 0.55,
            -2.1,
            0.11,
            ["#262a55", "#ff4f79", "#2f62ff", "#ff8a1f"][(i + r) % 4],
          );
      }
      k.add("solid", G.sph(0.34, 18), "#ffd9b8", p.wx - 0.6, 1.75, -1);
      k.add("solid", G.cyl(0.16, 0.24, 0.5, 14), "#ffd9b8", p.wx - 0.6, 1.25, -1);
      specs(k, "gloss", p.wx - 0.6, 1.8, -0.66, 0.13, "#262a55");
      plant(k, -4, 0, 1, 1.5, "#ff4f79");
      plant(k, 1.9, 0, 1, 1.5, "#ff4f79");
    },
  },
  {
    key: "royal",
    w: 9.6,
    h: 7.5,
    c: shopColor.royal,
    t: "#ffe9bf",
    a: ["#ffe9bf", "#c8203a"],
    signBg: "#c8203a",
    signFg: "#ffe9bf",
    sign: "Royal Enfield",
    font: "Alfa Slab One",
    i: "#ffd9a0",
    door: "#c8203a",
    side: -1,
    cols: 4,
    win: {},
    make(k, p) {
      k.box(5.6, 0.5, 2.2, "#ffe9bf", 0, 8.2, -1.9);
      motorbike(k, 0, 8.4, -1.7, 1.28, "#c8203a");
      motorbike(k, p.wx, 0.95, -1.3, 0.72, "#19a866");
      tyre(k, 5.9, 0.95, 2.1, 0.62, false);
      k.box(1.1, 0.9, 0.7, "#c8203a", -5.8, 0.45, 2);
    },
  },
  {
    key: "abj",
    w: 7.8,
    h: 9.6,
    c: shopColor.abj,
    t: "#ffffff",
    a: ["#ffffff", "#c64f94"],
    signBg: "#7a1f5c",
    signFg: "#ffe08a",
    sign: "Aditya Birla Jewellery",
    font: "Limelight",
    i: "#ffe6f2",
    door: "#7a1f5c",
    win: { arch: true },
    make(k, p) {
      for (let i = 0; i < 4; i++) {
        const x = p.wx - 1.5 + i;
        k.add("solid", G.cyl(0.26, 0.3, 0.6 + (i % 2) * 0.4, 18), "#7a1f5c", x, 1.25 + (i % 2) * 0.2, -1.2);
        k.add("metal", G.tor(0.2, 0.05, PI * 2, 20), gold, x, 1.78 + (i % 2) * 0.4, -1.2);
        k.add("gem", new THREE.OctahedronGeometry(0.14), "#8fe6ff", x, 2.03 + (i % 2) * 0.4, -1.2);
      }
      const r = new Kit();
      r.add("metal", G.tor(1.45, 0.24, PI * 2, 48), gold, 0, 1.7, 0);
      r.add("metal", G.cyl(0.5, 0.3, 0.35, 8), gold, 0, 3.25, 0);
      r.add("gem", new THREE.CylinderGeometry(0.62, 0.95, 0.42, 8), "#a5ecff", 0, 4.12, 0);
      r.add("gem", new THREE.ConeGeometry(0.95, 1.05, 8), "#7fdcff", 0, 3.4, 0, PI);
      const g = at(r.build(), 0, 9.9, -2.2);
      return [
        g,
        (t) => {
          g.rotation.y = t * 0.6;
        },
      ];
    },
  },
  {
    key: "vareli",
    w: 8.8,
    h: 7.6,
    c: shopColor.vareli,
    a: ["#ffffff", "#ff5f9e"],
    signBg: "#fff4d9",
    signFg: "#d6337c",
    sign: "Garden Vareli",
    font: "Oleo Script",
    i: "#ffe9f2",
    door: "#19a99a",
    win: { flower: "#ff5f9e", trim: "#fff4d9" },
    side: -1,
    make(k, p) {
      const cs = ["#ff5f9e", "#2f62ff", "#19b58a", "#ffd21f", "#9c6bff", "#ff4a3d"];
      let n = 0;
      for (const [r, m] of [
        [0, 3],
        [1, 2],
        [2, 1],
      ])
        for (let i = 0; i < m; i++) {
          const x = (i - (m - 1) / 2) * 1.75,
            y = 9 + r * 1.5,
            c = cs[n++];
          k.add("solid", G.cyl(0.85, 0.85, 4, 28), c, x, y, -2.2, PI / 2);
          k.add("solid", G.cyl(0.26, 0.26, 4.2, 14), "#e8c79a", x, y, -2.2, PI / 2);
          k.add("solid", G.tor(0.55, 0.035, PI * 2, 24), white, x, y, -0.18);
        }
      cs.forEach((c, i) =>
        k.add("solid", G.cyl(0.24, 0.24, 1.75, 16), c, p.wx - 1.9 + i * 0.75, 1.85, -1.5, -0.1, 0, i % 2 ? 0.05 : -0.05),
      );
      // cloth hung down the front
      for (const [x, c, l] of [
        [-3.3, "#2f62ff", 3.4],
        [3.3, "#19b58a", 3.4],
      ] as const)
        for (let j = 0; j < 4; j++)
          k.box(0.36, l, 0.12, j % 2 ? white : c, x - 0.54 + j * 0.36, 7.9 - l / 2 + 0.3, 0.45 + (j % 2) * 0.05);
    },
  },
  {
    key: "firststop",
    w: 9.6,
    h: 7.5,
    c: shopColor.firststop,
    t: "#ffffff",
    a: ["#ffffff", "#262a55"],
    signBg: "#262a55",
    signFg: "#ffffff",
    sign: "Firststop",
    font: "Bungee",
    i: "#e3e9ff",
    door: "#262a55",
    win: {},
    make(k, p) {
      tyre(k, 0, 10.1, -1.6, 1.55, false);
      for (let i = 0; i < 3; i++) {
        tyre(k, -3.5, 8.3 + i * 0.72, -2.4, 0.85, true);
        tyre(k, 3.5, 8.3 + i * 0.72, -2.4, 0.85, true);
      }
      for (let i = 0; i < 4; i++) tyre(k, p.wx - 2 + i * 1.3, 1.65, -1.2, 0.46, false);
      for (let i = 0; i < 3; i++) tyre(k, -6, 0.3 + i * 0.5, 2, 0.62, true);
    },
  },
  {
    key: "bekaert",
    w: 8.6,
    h: 7.5,
    c: shopColor.bekaert,
    t: "#eef1fb",
    a: ["#ffb51f", "#30335e"],
    signBg: "#ffb51f",
    signFg: "#262a55",
    sign: "Bekaert Dramix",
    font: "Bungee",
    i: "#fff0cc",
    door: "#ffb51f",
    side: -1,
    win: { trim: "#eef1fb" },
    make(k, p) {
      const y = "#ffb51f";
      for (const [a, b] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ])
        k.box(0.16, 8, 0.16, y, 1.6 + a, 11, -2.6 + b);
      for (let i = 0; i < 8; i++) {
        k.box(1.35, 0.1, 0.1, y, 1.6, 7.6 + i, -2.1, 0, 0, i % 2 ? 0.7 : -0.7);
        k.box(0.1, 0.1, 1.35, y, 1.1, 7.6 + i, -2.6, i % 2 ? 0.7 : -0.7);
      }
      for (let i = 0; i < 3; i++) {
        const x = p.wx - 1.5 + i * 1.5;
        k.add("metal", G.cyl(0.42, 0.42, 0.7, 20), "#c9d2e8", x, 1.4, -1.2, PI / 2);
        for (const s of [-0.38, 0.38]) k.add("solid", G.cyl(0.6, 0.6, 0.09, 20), wood, x, 1.55, -1.2 + s, PI / 2);
      }
      k.box(1.5, 0.9, 1.1, "#c4cadb", 5.6, 0.45, 2);
      k.box(1.1, 0.8, 0.9, "#d8dcea", 5.7, 1.3, 2, 0, 0.3);
      k.box(2.2, 1.2, 1.6, "#c4cadb", -2.3, 8.4, -2.2);
      const j = new Kit();
      j.box(8.6, 0.24, 0.5, y, 2.1, 0, 0);
      for (let i = 0; i < 12; i++) j.box(0.75, 0.08, 0.08, y, -1.8 + i * 0.68, 0.36, 0, 0, 0, i % 2 ? 0.8 : -0.8);
      j.box(8, 0.12, 0.12, y, 2, 0.66, 0);
      j.box(1.3, 0.9, 0.9, "#c4cadb", -2.4, -0.2, 0);
      j.box(1.1, 1.1, 1.1, "#ff5a4e", 0, 0.5, 0.2);
      j.add("metal", G.cyl(0.03, 0.03, 2.4, 6), "#30335e", 4.8, -1.2, 0);
      j.box(1.5, 0.8, 0.8, "#d8dcea", 4.8, -2.7, 0);
      const g = at(j.build(), 1.6, 15.2, -2.6);
      return [
        g,
        (t) => {
          g.rotation.y = Math.sin(t * 0.22) * 0.7 - 0.25;
        },
      ];
    },
  },
  {
    key: "omaliving",
    w: 8.8,
    h: 8,
    c: shopColor.omaliving,
    a: ["#ffffff", "#ff8a5c"],
    signBg: "#fff8ee",
    signFg: "#1c7d56",
    sign: "OMA Living",
    font: "Righteous",
    i: "#ffe9c9",
    door: "#ff8a5c",
    win: { shutter: "#1c7d56" },
    make(k, p) {
      k.add("solid", G.cyl(1.05, 1.25, 0.4, 28), "#ff5f9e", 0, 8.9, -2);
      k.add("metal", G.cyl(0.14, 0.14, 2.6, 12), gold, 0, 10.2, -2);
      k.add("lit", new THREE.CylinderGeometry(1.05, 2, 2, 32, 1), "#ffe08a", 0, 12.1, -2);
      k.add("solid", G.tor(2, 0.09, PI * 2, 40), "#ff5f9e", 0, 11.1, -2, PI / 2);
      k.add("solid", G.tor(1.05, 0.08, PI * 2, 32), "#ff5f9e", 0, 13.1, -2, PI / 2);
      chair(k, p.wx - 1.3, 0.95, -1.3, "#9c6bff", 0.95);
      chair(k, p.wx + 1.1, 0.95, -1.3, "#ff5f9e", 0.95);
      plant(k, p.wx - 0.1, 0.95, -1.7, 1.1);
      plant(k, 4.9, 0, 1.3, 1.7, "#2f62ff");
    },
  },
  {
    key: "reddys",
    w: 8.8,
    h: 7.5,
    c: shopColor.reddys,
    t: "#dfe9ff",
    a: ["#ffffff", "#8a5cf0"],
    signBg: "#5b35c9",
    signFg: "#ffffff",
    sign: "Dr. Reddy's",
    font: "Unbounded",
    i: "#e8dcff",
    door: "#5b35c9",
    side: -1,
    win: { trim: "#8a5cf0" },
    make(k, p) {
      const a = 0.6,
        cx = Math.cos(a),
        sx = Math.sin(a);
      for (const [d, c] of [
        [-1, "#ff4a5e"],
        [1, "#ffffff"],
      ] as const) {
        k.add("gloss", G.sph(1.15, 28), c, d * 1.35 * cx, 10.2 + d * 1.35 * sx, -1.8);
        k.add(
          "gloss",
          G.cyl(d < 0 ? 1.15 : 1.1, d < 0 ? 1.15 : 1.1, 1.5, 32),
          c,
          d * 0.68 * cx,
          10.2 + d * 0.68 * sx,
          -1.8,
          0,
          0,
          a - PI / 2,
        );
      }
      k.box(2.4, 0.5, 1.8, "#8a5cf0", -0.7, 8.2, -1.8);
      shelf(k, p.wx, p.ww - 0.4, 1.15, ["#ff4a5e", "#5b35c9", "#19b58a", "#ffc21f", "#2f62ff", "#fff"]);
      for (let i = 0; i < 4; i++) {
        k.add("gloss", G.cyl(0.2, 0.2, 0.6, 14), ["#ff9a3d", "#19b58a", "#ff4a5e", "#2f62ff"][i], p.wx - 1.5 + i, 1.3, -1);
        k.add("solid", G.cyl(0.22, 0.22, 0.16, 14), white, p.wx - 1.5 + i, 1.68, -1);
      }
      k.add("lit", G.box(0.34, 1.3, 0.42), "#19c37a", 4.9, 5.6, 0.7);
      k.add("lit", G.box(0.34, 0.42, 1.3), "#19c37a", 4.9, 5.6, 0.7);
      k.box(0.7, 0.12, 0.12, "#dfe9ff", 4.55, 5.6, 0.2);
    },
  },
  {
    key: "casa",
    w: 8.2,
    h: 8.8,
    c: shopColor.casa,
    t: "#ffe9d2",
    a: ["#ffe9d2", "#8f2546"],
    signBg: "#8f2546",
    signFg: "#ffe9d2",
    sign: "CASA OMA",
    font: "Limelight",
    i: "#ffd9c2",
    door: "#8f2546",
    win: { arch: true, trim: "#ffe9d2" },
    make(k, p) {
      k.box(4.6, 4.2, 0.6, white, 0, 11.3, -1.4, 0, 0, 0, 0.14);
      k.box(4.6, 1.1, 0.7, "#ff4a3d", 0, 12.9, -1.4);
      for (const s of [-1.2, 0, 1.2]) k.add("metal", G.tor(0.24, 0.08, PI * 2, 16), "#e8edf8", s, 13.5, -1.4, 0, PI / 2);
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 5; i++) {
          const on = r === 1 && i === 3;
          k.box(0.56, 0.62, 0.16, on ? "#19b58a" : ["#ffd9c2", "#ffe9d2"][(r + i) % 2], -1.6 + i * 0.8, 11.8 - r * 0.88, -1.06);
          if (on) {
            k.box(0.12, 0.26, 0.1, white, 0.68, 10.86, -0.94, 0, 0, 0.7);
            k.box(0.12, 0.46, 0.1, white, 0.88, 10.94, -0.94, 0, 0, -0.6);
          }
        }
      chair(k, p.wx - 0.9, 0.95, -1.4, "#2f62ff");
      k.add("solid", G.cyl(0.5, 0.5, 0.1, 22), wood, p.wx + 0.6, 1.6, -1.2);
      k.add("solid", G.cyl(0.08, 0.08, 0.6, 8), wood, p.wx + 0.6, 1.3, -1.2);
      plant(k, p.wx + 1.5, 0.95, -1.6, 1.1, "#ffc23d");
      plant(k, -4.8, 0, 1.2, 1.6, "#8f2546");
    },
  },
  {
    key: "itc",
    w: 9.2,
    h: 7.6,
    c: shopColor.itc,
    a: ["#ffffff", "#ffb51f"],
    signBg: "#ffd21f",
    signFg: "#4a24a8",
    sign: "ITC Brands",
    font: "Bungee",
    i: "#fff0b8",
    door: "#ff5f9e",
    side: -1,
    win: { trim: "#ffd21f" },
    make(k, p) {
      shelf(k, p.wx, p.ww - 0.4, 1.15, ["#ff4a3d", "#ffd21f", "#ff8a1f", "#19b58a", "#5a2f1c"]);
      k.box(0.95, 1.7, 0.85, "#2f62ff", p.wx - 1.3, 1.85, -1.1);
      k.add("lit", G.box(0.7, 0.55, 0.1), "#7ff5c8", p.wx - 1.3, 2.2, -0.68, -0.2);
      k.box(0.85, 0.12, 0.4, "#ff5f9e", p.wx - 1.3, 1.75, -0.55);
      k.box(0.95, 1.7, 0.85, "#ff5f9e", p.wx + 0.2, 1.85, -1.1);
      k.add("lit", G.box(0.7, 0.55, 0.1), "#ffe27a", p.wx + 0.2, 2.2, -0.68, -0.2);
      const c = new Kit();
      for (const [z, col] of [
        [-0.42, "#7a4526"],
        [0.42, "#7a4526"],
      ] as const)
        c.add("solid", G.cyl(2.1, 2.1, 0.5, 40), col, 0, 0, z, PI / 2);
      c.add("gloss", G.cyl(1.95, 1.95, 0.5, 40), "#fff0d0", 0, 0, 0, PI / 2);
      for (const s of [-1, 1])
        for (let i = 0; i < 13; i++) {
          const r = i < 4 ? 0.62 : 1.5,
            a = i < 4 ? (i * PI) / 2 + 0.4 : ((i - 4) * PI * 2) / 9;
          c.add("gloss", G.sph(0.21, 10), "#3b1d10", Math.cos(a) * r, Math.sin(a) * r, s * 0.68, 0, 0, 0, [1, 1, 0.6]);
        }
      const g = at(c.build(), 0, 10.3, -1.9);
      return [
        g,
        (t) => {
          g.rotation.set(0, Math.sin(t * 0.7) * 0.55, t * 0.25);
        },
      ];
    },
  },
  {
    key: "butterfly",
    w: 8.4,
    h: 7.6,
    c: shopColor.butterfly,
    a: ["#ffffff", "#ff7ab6"],
    signBg: "#ff4f94",
    signFg: "#ffffff",
    sign: "Butterfly",
    font: "Oleo Script",
    i: "#ffe0f0",
    door: "#ffd21f",
    win: { flower: "#ffd21f" },
    make(k, p) {
      ["#ff5a4e", "#ffc21f", "#19b58a", "#9c6bff", "#ff7ab6"].forEach((c, i) => {
        const h = 0.7 + (i % 3) * 0.35;
        k.box(0.75, h, 0.75, c, p.wx - 1.8 + i * 0.9, 0.98 + h / 2, -1.3);
        k.box(0.79, 0.1, 0.79, white, p.wx - 1.8 + i * 0.9, 0.98 + h * 0.6, -1.3);
      });
      const root = new THREE.Group();
      const b = new Kit();
      b.add("solid", G.cap(0.24, 2), "#262a55", 0, 0, 0);
      b.add("solid", G.sph(0.34, 14), "#262a55", 0, 1.4, 0);
      for (const s of [-1, 1]) {
        b.add("solid", G.cyl(0.04, 0.04, 1.1, 6), "#262a55", s * 0.3, 2, 0, 0, 0, -s * 0.5);
        b.add("solid", G.sph(0.11, 8), "#ffd21f", s * 0.56, 2.5, 0);
      }
      root.add(b.build());
      const wing = new THREE.Shape();
      wing.moveTo(0, 0.1);
      wing.bezierCurveTo(0.6, 2.4, 2.6, 2.7, 2.9, 1.7);
      wing.bezierCurveTo(3.1, 0.7, 1.7, 0.15, 0.9, 0);
      wing.bezierCurveTo(2.2, -0.1, 2.5, -1.2, 1.8, -1.7);
      wing.bezierCurveTo(1, -2.1, 0.2, -1.1, 0, -0.3);
      const ws = [1, -1].map((s) => {
        const w = new Kit();
        w.add("gloss", G.ext(wing, 0.12, 0.06, 14), "#ff7ab6", 0, 0, 0);
        w.add("solid", G.sph(0.55, 18), "#ffd21f", 2.05, 1.5, 0, 0, 0, 0, [1, 1, 0.24]);
        w.add("solid", G.sph(0.36, 16), "#ffffff", 1.55, -1, 0, 0, 0, 0, [1, 1, 0.32]);
        w.add("solid", G.sph(0.24, 12), "#ffffff", 1.1, 0.9, 0, 0, 0, 0, [1, 1, 0.45]);
        const g = w.build(),
          h = new THREE.Group();
        h.add(g);
        h.scale.x = s;
        root.add(h);
        return h;
      });
      at(root, 0, 10.9, -1.6);
      return [
        root,
        (t) => {
          const f = Math.sin(t * 3.2) * 0.42 + 0.28;
          ws[0].rotation.y = -f;
          ws[1].rotation.y = f;
          root.position.y = 10.9 + Math.sin(t * 1.6) * 0.18;
        },
      ];
    },
  },
];
// The butterfly's second wing is mirrored, which flips its faces, so both sides are drawn.
M.gloss.side = THREE.DoubleSide;

export function buildShop(o: ShopSpec, x: number) {
  const g = new THREE.Group(),
    k = new Kit(),
    p = shell(k, o),
    mv = o.make(k, p);
  g.add(k.build());
  g.add(sign(o, o.w));
  if (mv) g.add(mv[0]);
  g.position.x = x;
  return { g, tick: mv ? mv[1] : undefined, door: x + p.dx };
}
