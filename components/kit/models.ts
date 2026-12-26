import * as THREE from "three";
import type { KitKey } from "@/lib/kit";
import { G } from "../street/kit";
import { Model, clamp, glyph, type Piece } from "./parts";

const PI = Math.PI;
const tomato = "#ff4a2e",
  cobalt = "#2b3bff",
  sun = "#ffb800",
  green = "#00a86f",
  pink = "#ff8ccb",
  ink = "#1b1748",
  white = "#ffffff",
  cream = "#fff1d6",
  steel = "#dde3f2",
  gold = "#ffbf3a";

type Pt = [number, number];
/** Two digits, so that "bead1" is never mistaken for the start of "bead12". */
const nn = (i: number) => String(i).padStart(2, "0");
const shape = (pts: Pt[]) => new THREE.Shape(pts.map((p) => new THREE.Vector2(...p)));
const box = (p: Piece, w: number, h: number, d: number, c: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, r = 0.08) =>
  p.add("matte", G.box(w, h, d, r, 3), c, x, y, z, rx, ry, rz);
/** Soft rounded outline used for the spectacle rims. */
const lensShape = (rx: number, ry: number, side: number) => {
  const pts: Pt[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * PI * 2,
      c = Math.cos(a),
      s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** 0.72 * rx,
      y = Math.sign(s) * Math.abs(s) ** 0.72 * ry;
    pts.push([x, y + (y > 0 ? (x * side * 0.13 * y) / ry : 0)]);
  }
  return shape(pts);
};

function westside(m: Model) {
  const cloth = cobalt;
  const body = new THREE.Shape();
  body.moveTo(-0.55, 1.5);
  body.quadraticCurveTo(0, 0.95, 0.55, 1.5);
  body.lineTo(1.05, 1.42);
  body.lineTo(0.98, 0.3);
  body.lineTo(1.08, -1.7);
  body.quadraticCurveTo(0, -1.88, -1.08, -1.7);
  body.lineTo(-0.98, 0.3);
  body.lineTo(-1.05, 1.42);
  body.closePath();
  m.piece(0, "body").add("matte", G.ext(body, 0.5, 0.12, 14), cloth);
  for (const s of [-1, 1]) {
    const sleeve = shape([
      [s * 1.02, 1.4],
      [s * 1.95, 0.55],
      [s * 1.35, -0.05],
      [s * 0.95, 0.35],
    ]);
    m.piece(0, `sleeve${s}`).add("matte", G.ext(sleeve, 0.46, 0.12), cloth);
    box(m.piece(1, `cuff${s}`), 1.02, 0.24, 0.8, white, s * 1.66, 0.24, 0, 0, 0, (s * PI) / 4);
  }
  box(m.piece(1, "stripe1"), 2.38, 0.34, 0.82, white, 0, -0.3);
  box(m.piece(1, "stripe2"), 2.42, 0.34, 0.82, sun, 0, -0.86);
  m.piece(1, "collar").add("matte", G.tor(0.6, 0.11, PI * 0.78, 24), white, 0, 1.68, 0.06, 0, 0, PI * 1.11, [1, 0.95, 2.4]);
  box(m.piece(1, "pocket"), 0.52, 0.56, 0.14, pink, 0.5, 0.55, 0.36);
  for (const s of [-1, 1])
    m.piece(2, `hanger${s}`).add("metal", G.cyl(0.075, 0.075, 1.34, 12), steel, s * 0.58, 1.9, 0, 0, 0, s * 1.2);
  m.piece(2, "hook")
    .add("metal", G.tor(0.3, 0.07, PI * 1.35, 22), steel, 0, 2.72, 0, 0, 0, -PI * 0.42)
    .add("metal", G.cyl(0.07, 0.07, 0.36, 10), steel, 0, 2.26, 0);
  const tag = m.piece(2, "tag");
  box(tag, 0.44, 0.68, 0.08, sun, 1.42, -0.55, 0.42, 0, 0, 0.12);
  tag
    .add("metal", G.tor(0.07, 0.025, PI * 2, 14), steel, 1.46, -0.3, 0.47)
    .add("matte", G.cyl(0.018, 0.018, 0.55, 6), white, 1.52, -0.02, 0.42);
  m.pose = [0.08, -0.42];
  m.live = ({ t, on, turn }) => {
    turn("", [0, 3, 0], "z", Math.sin(t * 1.9) * 0.1 * on);
    turn("tag", [1.5, 0.2, 0.4], "z", Math.sin(t * 1.9 - 0.9) * 0.3 * on);
  };
}

function starquik(m: Model) {
  const paper = "#e2a868",
    side = "#cf9150";
  const teeth: Pt[] = [
    [-1.4, -1.5],
    [1.4, -1.5],
    [1.4, 1.2],
  ];
  for (let i = 0; i <= 14; i++) teeth.push([1.4 - (i * 2.8) / 14, i % 2 ? 1.42 : 1.2]);
  const panel = shape(teeth);
  m.piece(0, "front").add("matte", G.ext(panel, 0.08, 0.04), paper, 0, 0, 0.9);
  m.piece(0, "rear").add("matte", G.ext(panel, 0.08, 0.04), side, 0, 0, -0.9);
  for (const s of [-1, 1]) box(m.piece(0, `side${s}`), 0.12, 2.7, 1.72, side, s * 1.38, -0.15, 0);
  box(m.piece(0, "base"), 2.7, 0.14, 1.72, side, 0, -1.46, 0);
  const loaf = m.piece(1, "loaf").add("matte", G.cap(0.36, 2.7), "#e8963c", -0.86, 1.15, -0.2, 0, 0, 0.2);
  for (let i = 0; i < 4; i++) box(loaf, 0.5, 0.08, 0.16, "#ffd592", -1.02 - i * 0.085, 1.2 + i * 0.42, 0.14, 0, 0, 0.65);
  const milk = m.piece(1, "milk");
  box(milk, 0.95, 1.9, 0.85, cobalt, 0.78, 1.05, -0.38);
  box(milk, 0.97, 0.5, 0.87, white, 0.78, 1.2, -0.38);
  milk.add(
    "matte",
    G.ext(
      shape([
        [-0.44, 0],
        [0.44, 0],
        [0.06, 0.5],
        [-0.06, 0.5],
      ]),
      0.8,
      0.02,
    ),
    white,
    0.78,
    2,
    -0.38,
    0,
    PI / 2,
  );
  milk.add("matte", G.box(0.86, 0.2, 0.08, 0.02), white, 0.78, 2.55, -0.38);
  const leek = m.piece(1, "leek");
  for (let i = 0; i < 5; i++)
    leek.add("matte", G.cone(0.17, 2.1, 8), i % 2 ? "#2f9e58" : "#7ddc7a", -0.16 + i * 0.12, 2.15, -0.35, 0, 0, 0.26 - i * 0.14);
  leek.add("matte", G.cyl(0.24, 0.24, 1.2, 14), cream, 0.06, 0.8, -0.35);
  m.piece(2, "tomato")
    .add("gloss", G.sph(0.62, 28), tomato, 0.68, 1.28, 0.36, 0, 0, 0, [1, 0.9, 1])
    .add("matte", G.cone(0.2, 0.18, 5), "#2f9e58", 0.68, 1.84, 0.36, PI);
  m.piece(2, "orange")
    .add("gloss", G.sph(0.52, 28), "#ff8a1f", -0.36, 1.3, 0.38)
    .add("matte", G.cyl(0.05, 0.05, 0.12, 8), "#2f9e58", -0.36, 1.84, 0.38);
  m.piece(2, "badge").add("matte", G.cyl(0.84, 0.84, 0.14, 40), "#0c7d55", 0, -0.32, 1.04, PI / 2);
  m.piece(2, "bolt").add(
    "gloss",
    G.ext(
      shape([
        [0.14, 0.6],
        [-0.36, -0.08],
        [-0.04, -0.08],
        [-0.14, -0.6],
        [0.36, 0.1],
        [0.04, 0.1],
      ]),
      0.12,
      0.04,
    ),
    sun,
    0,
    -0.32,
    1.2,
  );
  m.pose = [0.2, -0.42];
  m.live = ({ t, on, move, turn }) => {
    ["loaf", "leek", "milk", "orange", "tomato"].forEach((id, i) =>
      move(id, 0, Math.max(0, Math.sin(t * 3.2 - i * 0.9)) ** 2 * 0.5 * on, 0),
    );
    turn("bolt", [0, -0.32, 1.2], "z", Math.sin(t * 6) * 0.14 * on);
  };
}

function gkb(m: Model) {
  const c = cobalt;
  for (const s of [-1, 1]) {
    const rim = lensShape(1.3, 1.08, s);
    rim.holes.push(lensShape(1.02, 0.82, s));
    m.piece(0, `rim${s}`).add("gloss", G.ext(rim, 0.2, 0.08, 10), c, s * 1.55, 0, 0);
    m.piece(1, `lens${s}`).add("clear", G.ext(lensShape(1.04, 0.84, s), 0.04, 0.02), "#ff5a8a", s * 1.55, 0, 0);
    m.piece(1, `hinge${s}`)
      .add("metal", G.box(0.3, 0.26, 0.3, 0.05, 2), gold, s * 2.86, 0.5, -0.06)
      .add("metal", G.sph(0.07, 10), gold, s * 2.62, 0.62, 0.2);
    m.piece(2, `arm${s}`)
      .add("gloss", G.box(0.16, 0.26, 2.7, 0.07, 3), c, s * 2.92, 0.5, -1.5)
      .add("gloss", G.box(0.16, 0.26, 0.95, 0.07, 3), c, s * 2.92, 0.22, -3.14, -0.62);
    m.piece(2, `pad${s}`).add("clear", G.sph(0.17, 14), white, s * 0.34, -0.36, -0.24, 0, 0, 0, [0.5, 1, 0.7]);
  }
  m.piece(0, "bridge").add("gloss", G.tor(0.34, 0.13, PI, 20), c, 0, 0.16, 0, 0, 0, 0, [1, 0.8, 1.2]);
  m.pose = [0.16, -0.5];
  m.live = ({ t, on, turn }) => {
    // the arms fold shut and open again; opening outwards instead, they would sweep across the words beside the model
    const f = Math.max(0, Math.sin(t * 1.1)) ** 3 * 0.9 * on;
    turn("arm-1", [-2.86, 0.5, -0.2], "y", -f);
    turn("arm1", [2.86, 0.5, -0.2], "y", f * 0.9);
    turn("", [0, 0, 0], "x", Math.sin(t * 1.4) * 0.07 * on);
  };
}

function royal(m: Model) {
  const c = tomato;
  const wheel = (id: string, x: number) => {
    const w = m
      .piece(0, id)
      .add("matte", G.tor(0.76, 0.19, PI * 2, 44), "#23204f", x, 0.95, 0)
      .add("metal", G.tor(0.58, 0.05, PI * 2, 36), steel, x, 0.95, 0)
      .add("metal", G.cyl(0.16, 0.16, 0.4, 16), steel, x, 0.95, 0, PI / 2);
    for (let i = 0; i < 9; i++) w.add("metal", G.cyl(0.018, 0.018, 1.16, 5), steel, x, 0.95, 0, 0, 0, (i / 9) * PI);
  };
  wheel("wheelb", -1.5);
  wheel("wheelf", 1.62);
  m.piece(0, "frame")
    .add("matte", G.box(2.3, 0.13, 0.22, 0.05, 2), "#23204f", -0.2, 0.68, 0)
    .add("matte", G.cyl(0.07, 0.07, 2.1, 10), "#23204f", -0.72, 1.42, 0.16, 0, 0, -1.02)
    .add("matte", G.cyl(0.07, 0.07, 2.1, 10), "#23204f", -0.72, 1.42, -0.16, 0, 0, -1.02)
    .add("matte", G.cyl(0.07, 0.07, 1.5, 10), "#23204f", 0.72, 1.35, 0, 0, 0, 0.42);
  const engine = m
    .piece(0, "engine")
    .add("metal", G.box(1, 0.72, 0.56, 0.14, 3), "#b7c0d8", 0, 0.96, 0)
    .add("metal", G.cyl(0.26, 0.26, 0.62, 20), steel, -0.22, 0.98, 0, PI / 2)
    .add("metal", G.cyl(0.3, 0.34, 0.74, 18), "#d9e0f0", 0.14, 1.5, 0, 0, 0, -0.22);
  for (let i = 0; i < 5; i++)
    engine.add("metal", G.cyl(0.44, 0.44, 0.05, 20), "#c3cbe0", 0.07 + i * 0.03, 1.26 + i * 0.13, 0, 0, 0, -0.22);
  m.piece(1, "tank")
    .add("gloss", G.sph(0.66, 32), c, 0.44, 2.05, 0, 0, 0, 0.08, [1.28, 0.62, 0.64])
    .add("gloss", G.tor(0.4, 0.035, PI * 2, 30), cream, 0.44, 2.05, 0, 0, 0, 0.08, [1.32, 0.66, 11])
    .add("metal", G.cyl(0.12, 0.12, 0.1, 16), steel, 0.52, 2.46, 0);
  m.piece(1, "seat").add("matte", G.box(1.42, 0.28, 0.6, 0.13, 4), "#7a3f22", -0.76, 1.98, 0, 0, 0, 0.06);
  for (const [id, x, a] of [
    ["guardb", -1.5, 0.22],
    ["guardf", 1.62, 0.12],
  ] as const)
    m.piece(1, id).add("gloss", G.tor(1.02, 0.085, PI * 0.7, 30), c, x, 0.97, 0, 0, 0, PI * a, [1, 1, 2.6]);
  m.piece(1, "pipe")
    .add("metal", G.cyl(0.11, 0.17, 1.9, 16), steel, -0.95, 0.64, 0.38, 0, 0, PI / 2 - 0.06)
    .add("metal", G.tor(0.42, 0.075, PI * 0.5, 16), steel, 0.05, 1.07, 0.38, 0, 0, -PI / 2);
  m.piece(1, "toolbox").add("gloss", G.box(0.6, 0.52, 0.66, 0.1, 3), c, -0.78, 1.42, 0);
  for (const s of [-1, 1])
    m.piece(2, `fork${s}`)
      .add("metal", G.cyl(0.075, 0.075, 1.8, 12), steel, 1.31, 1.72, s * 0.24, 0, 0, 0.36)
      .add("matte", G.cyl(0.1, 0.1, 0.6, 12), "#23204f", 1.2, 2.02, s * 0.24, 0, 0, 0.36);
  const bar = m.piece(2, "bar").add("metal", G.cyl(0.05, 0.05, 1.4, 12), steel, 0.94, 2.66, 0, PI / 2);
  for (const s of [-1, 1]) bar.add("matte", G.cyl(0.085, 0.085, 0.34, 12), "#23204f", 0.94, 2.66, s * 0.68, PI / 2);
  for (const s of [-1, 1])
    m.piece(2, `mirror${s}`)
      .add("metal", G.cyl(0.025, 0.025, 0.5, 8), steel, 0.9, 2.9, s * 0.5, 0, 0, 0.1)
      .add("metal", G.cyl(0.17, 0.17, 0.05, 20), steel, 0.87, 3.2, s * 0.5, 0, 0, PI / 2);
  m.piece(2, "lamp")
    .add("metal", G.sph(0.33, 22), steel, 1.24, 2.36, 0)
    .add("glow", G.cyl(0.27, 0.27, 0.08, 24), "#fff0b8", 1.52, 2.36, 0, 0, 0, PI / 2);
  m.pose = [0.1, -0.38];
  m.live = ({ t, on, turn, move }) => {
    turn("wheelb", [-1.5, 0.95, 0], "z", -t * 9 * on);
    turn("wheelf", [1.62, 0.95, 0], "z", -t * 9 * on);
    const up = Math.max(0, Math.sin(t * 0.9)) ** 6 * 0.42 * on;
    turn("", [-1.5, 0.95, 0], "z", up);
    move("", 0, Math.abs(Math.sin(t * 13)) * 0.025 * on, 0);
  };
}

function abj(m: Model) {
  m.piece(0, "bandl").add("metal", G.tor(1.6, 0.2, PI, 40), gold, 0, 0, 0, 0, 0, PI / 2, [1, 1, 1.5]);
  m.piece(0, "bandr").add("metal", G.tor(1.6, 0.2, PI, 40), gold, 0, 0, 0, 0, 0, -PI / 2, [1, 1, 1.5]);
  m.piece(0, "cup")
    .add("metal", G.cyl(0.62, 0.26, 0.42, 24), gold, 0, 1.92, 0)
    .add("metal", G.tor(0.66, 0.07, PI * 2, 28), gold, 0, 2.14, 0, PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    m.piece(1, `prong${i}`)
      .add(
        "metal",
        G.cyl(0.06, 0.07, 0.9, 10),
        gold,
        Math.cos(a) * 0.86,
        2.55,
        Math.sin(a) * 0.86,
        Math.sin(a) * 0.36,
        0,
        -Math.cos(a) * 0.36,
      )
      .add("metal", G.sph(0.1, 12), gold, Math.cos(a) * 0.98, 2.98, Math.sin(a) * 0.98);
  }
  const flat = (g: THREE.BufferGeometry) => {
    const f = g.toNonIndexed();
    f.computeVertexNormals();
    return f;
  };
  m.piece(2, "gemlow").add("gem", flat(new THREE.ConeGeometry(1.02, 1.05, 10)), "#7fd4ff", 0, 2.42, 0, PI);
  m.piece(2, "gemtop").add("gem", flat(new THREE.CylinderGeometry(0.62, 1.02, 0.42, 10)), "#b5ecff", 0, 3.155, 0);
  for (const s of [-1, 1])
    for (const [i, a] of [0.42, 0.72].entries())
      m.piece(2, `side${s}${i}`)
        .add("metal", G.cyl(0.24 - i * 0.05, 0.17, 0.16, 16), gold, s * Math.sin(a) * 1.8, Math.cos(a) * 1.8, 0, 0, 0, -s * a)
        .add(
          "gem",
          flat(new THREE.OctahedronGeometry(0.22 - i * 0.05)),
          "#e4f8ff",
          s * Math.sin(a) * 1.92,
          Math.cos(a) * 1.92,
          0,
          0,
          0,
          -s * a,
        );
  m.pose = [0.2, -0.5];
  m.live = ({ t, on, turn, move }) => {
    turn("", [0, 0, 0], "y", t * 0.8 * on);
    const lift = (Math.sin(t * 1.6) * 0.5 + 0.5) * 0.34 * on;
    move("gem", 0, lift, 0);
    turn("gem", [0, 0, 0], "y", t * 1.2 * on);
  };
}

function vareli(m: Model) {
  const colors = [cobalt, sun, pink, green, "#8b5cf6", tomato];
  const at: Pt[] = [
    [-1.8, 0],
    [0, 0],
    [1.8, 0],
    [-0.9, 1.56],
    [0.9, 1.56],
    [0, 3.12],
  ];
  at.forEach(([x, y], i) => {
    const r = m
      .piece(i < 3 ? 0 : i < 5 ? 1 : 2, `roll${i}`)
      .add("matte", G.cyl(0.88, 0.88, 3.4, 44), colors[i], x, y, 0, PI / 2)
      .add("matte", G.cyl(0.24, 0.24, 3.8, 20), "#e8c79a", x, y, 0, PI / 2);
    for (const rr of [0.4, 0.56, 0.72]) r.add("matte", G.tor(rr, 0.03, PI * 2, 32), white, x, y, 1.7);
    // a printed pattern, so the turning shows
    for (let j = 0; j < 7; j++) {
      const a = (j / 7) * PI * 2;
      for (const z of [-1.1, 0, 1.1])
        r.add(
          "matte",
          G.cyl(0.17, 0.17, 0.04, 14),
          white,
          x + Math.cos(a + z) * 0.88,
          y + Math.sin(a + z) * 0.88,
          z,
          0,
          0,
          a + z - PI / 2,
        );
    }
  });
  const path = new THREE.CatmullRomCurve3(
    [
      [0, 4.04],
      [0.66, 3.78],
      [1.02, 3.1],
      [1.75, 2.3],
      [2.02, 1.4],
      [2.68, 0.7],
      [2.86, -0.2],
      [3.2, -0.86],
      [4, -0.9],
      [4.7, -0.78],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
  ).getPoints(60);
  const top: Pt[] = [],
    under: Pt[] = [];
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)],
      l = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (-(b.y - a.y) / l) * 0.05,
      ny = ((b.x - a.x) / l) * 0.05;
    top.push([p.x + nx, p.y + ny]);
    under.unshift([p.x - nx, p.y - ny]);
  });
  m.piece(1, "cloth")
    .add("matte", G.ext(shape([...top, ...under]), 2.9, 0.01), tomato)
    .add("matte", G.ext(shape([...top, ...under]), 0.3, 0.03), white, 0, 0, 0.8)
    .add("matte", G.ext(shape([...top, ...under]), 0.3, 0.03), white, 0, 0, -0.8);
  const flower = m.piece(2, "flower").add("gloss", G.sph(0.24, 18), sun, 4.1, -0.44, 1.1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    flower.add("matte", G.sph(0.25, 16), pink, 4.1 + Math.cos(a) * 0.38, -0.44 + Math.sin(a) * 0.38, 1.04, 0, 0, 0, [1, 1, 0.4]);
  }
  m.pose = [0.18, -0.5];
  m.live = ({ t, on, turn }) => {
    at.forEach(([x, y], i) => turn(`roll${i}`, [x, y, 0], "z", -t * (i === 5 ? 1.4 : 0.5) * (i % 2 ? -1 : 1) * on));
    turn("flower", [4.1, -0.44, 1.1], "z", t * 1.2 * on);
  };
}

function firststop(m: Model) {
  const lathe = (pts: Pt[], n = 64) =>
    new THREE.LatheGeometry(
      pts.map((p) => new THREE.Vector2(...p)),
      n,
    );
  const rubber = "#262255";
  const profile: Pt[] = [
    [1.24, -0.52],
    [1.45, -0.64],
    [1.8, -0.66],
    [2.06, -0.54],
    [2.14, -0.3],
    [2.14, 0.3],
    [2.06, 0.54],
    [1.8, 0.66],
    [1.45, 0.64],
    [1.24, 0.52],
    [1.24, -0.52],
  ];
  m.piece(0, "tyre")
    .add("matte", lathe(profile), rubber, 0, 0, 0, PI / 2)
    .add("matte", G.tor(1.66, 0.035, PI * 2, 56), white, 0, 0, 0.67, 0, 0, 0, [1, 1, 1.6]);
  for (const s of [-1, 1]) {
    const tread = m.piece(0, `tread${s}`);
    for (let i = 0; i < 26; i++) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / 26) * PI * 2;
      tread.add("matte", G.box(0.2, 0.36, 0.52, 0.05), rubber, Math.cos(a) * 2.16, Math.sin(a) * 2.16, s * 0.33, 0, 0, a);
    }
  }
  m.piece(1, "disc")
    .add("metal", G.cyl(0.95, 0.95, 0.08, 40), "#aab3cb", 0, 0, -0.1, PI / 2)
    .add("gloss", G.box(0.42, 0.86, 0.3, 0.1, 3), sun, 0.86, 0.1, -0.1);
  m.piece(1, "rim").add(
    "metal",
    lathe([
      [1.24, -0.5],
      [1.32, -0.54],
      [1.32, 0.54],
      [1.24, 0.5],
      [1.1, 0.3],
      [1.1, -0.3],
      [1.24, -0.5],
    ]),
    steel,
    0,
    0,
    0,
    PI / 2,
  );
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2 + PI / 2,
      at: Pt = [Math.cos(a), Math.sin(a)];
    m.piece(1, `spoke${i}`).add("metal", G.box(0.94, 0.34, 0.2, 0.08, 3), steel, at[0] * 0.72, at[1] * 0.72, 0.24, 0, 0, a);
    const b = a + PI / 5;
    m.piece(2, `nut${i}`).add("metal", G.cyl(0.09, 0.09, 0.2, 6), gold, Math.cos(b) * 0.34, Math.sin(b) * 0.34, 0.42, PI / 2);
  }
  m.piece(1, "hub").add("metal", G.cyl(0.46, 0.5, 0.26, 32), steel, 0, 0, 0.26, PI / 2);
  m.piece(2, "cap")
    .add("gloss", G.cyl(0.2, 0.22, 0.2, 24), tomato, 0, 0, 0.46, PI / 2)
    .add("gloss", G.sph(0.1, 14), white, 0, 0, 0.54, 0, 0, 0, [1, 1, 0.5]);
  m.piece(2, "valve").add("gloss", G.cyl(0.05, 0.05, 0.28, 10), sun, 0, -1.02, 0.42, 0.5);
  m.pose = [0.1, -0.62];
  m.live = ({ t, on, turn, move }) => {
    const x = Math.sin(t * 0.9) * 0.55 * on;
    for (const id of ["tyre", "tread", "rim", "spoke", "hub", "nut", "cap", "valve"])
      turn(id, [0, 0, 0], "z", (-x * 2.4) / 1 - t * 0.6 * on);
    move("", x, 0, 0);
  };
}

function bekaert(m: Model) {
  const y = sun;
  const mast = (id: string, from: number, n: number) => {
    const p = m.piece(0, id);
    for (const [a, b] of [
      [-0.4, -0.4],
      [0.4, -0.4],
      [-0.4, 0.4],
      [0.4, 0.4],
    ])
      p.add("matte", G.box(0.13, n * 0.8, 0.13, 0.03), y, a, from + n * 0.4, b);
    for (let i = 0; i < n; i++) {
      const h = from + 0.4 + i * 0.8,
        r = i % 2 ? 0.78 : -0.78;
      for (const s of [-1, 1]) {
        p.add("matte", G.box(1.08, 0.08, 0.08, 0.02), y, 0, h, s * 0.4, 0, 0, r);
        p.add("matte", G.box(0.08, 0.08, 1.08, 0.02), y, s * 0.4, h, 0, r);
      }
      p.add("matte", G.box(0.92, 0.09, 0.92, 0.02), y, 0, h + 0.4, 0);
    }
  };
  box(m.piece(0, "foot"), 2.4, 0.5, 2.2, "#c3c9dc", 0, 0.25, 0, 0, 0, 0, 0.1);
  mast("masta", 0.5, 4);
  mast("mastb", 3.7, 3);
  m.piece(1, "deck").add("matte", G.cyl(0.66, 0.6, 0.24, 28), "#c3c9dc", 0, 6.22, 0);
  m.piece(1, "cab")
    .add("matte", G.box(0.9, 1, 0.9, 0.12, 3), tomato, 0.1, 6.85, 0.2)
    .add("gloss", G.box(0.5, 0.5, 0.94, 0.06, 2), "#cfeaff", 0.36, 6.95, 0.2);
  const jib = m.piece(1, "top-jib");
  for (const z of [-0.22, 0.22]) jib.add("matte", G.box(6, 0.11, 0.11, 0.03), y, 3.1, 7.45, z);
  jib.add("matte", G.box(5.6, 0.11, 0.11, 0.03), y, 2.9, 7.95, 0);
  for (let i = 0; i < 11; i++)
    jib.add("matte", G.box(0.72, 0.07, 0.07, 0.02), y, 0.42 + i * 0.52, 7.7, 0.1, 0, 0, i % 2 ? 0.76 : -0.76);
  const rear = m.piece(1, "top-rear");
  for (const z of [-0.22, 0.22]) rear.add("matte", G.box(2.5, 0.11, 0.11, 0.03), y, -1.35, 7.45, z);
  box(m.piece(1, "top-weight"), 0.9, 1.1, 0.8, "#c3c9dc", -2.2, 7.05, 0);
  m.piece(1, "top-peak")
    .add("matte", G.cone(0.42, 1.5, 4), y, 0, 8.3, 0, 0, PI / 4)
    .add("gloss", G.sph(0.13, 12), tomato, 0, 9.1, 0);
  m.piece(2, "top-tiea").add("metal", G.cyl(0.03, 0.03, 4.15, 6), steel, 1.98, 8.45, 0, 0, 0, PI / 2 - 0.26);
  m.piece(2, "top-tieb").add("metal", G.cyl(0.03, 0.03, 2.4, 6), steel, -1.05, 8.3, 0, 0, 0, -PI / 2 + 0.66);
  m.piece(2, "top-trolley").add("matte", G.box(0.62, 0.24, 0.66, 0.06, 2), tomato, 4.6, 7.28, 0);
  m.piece(2, "top-load-line")
    .add("metal", G.cyl(0.028, 0.028, 2.9, 6), steel, 4.6, 5.75, 0)
    .add("metal", G.tor(0.16, 0.05, PI * 1.5, 16), steel, 4.6, 4.2, 0, 0, 0, PI * 0.9);
  const load = m.piece(2, "top-load-slab");
  box(load, 1.7, 0.85, 1.1, "#c3c9dc", 4.6, 3.55, 0, 0, 0, 0, 0.06);
  // steel fibres, the thing Dramix sells
  for (let i = 0; i < 12; i++)
    load.add("metal", G.cyl(0.03, 0.03, 0.42, 6), white, 4 + (i % 4) * 0.4, 3.3 + Math.floor(i / 4) * 0.24, 0.57, 0, 0, i * 1.3);
  m.pose = [0.06, -0.4];
  m.live = ({ t, on, turn }) => {
    turn("top-load", [4.6, 7.2, 0], "z", Math.sin(t * 1.7) * 0.12 * on);
    const a = Math.sin(t * 0.45) * 0.7 * on;
    turn("top", [0, 0, 0], "y", a);
    turn("cab", [0, 0, 0], "y", a);
  };
}

function omaliving(m: Model) {
  const c = tomato;
  box(m.piece(0, "seat"), 2.1, 0.6, 1.8, c, 0, 0.95, 0, 0, 0, 0, 0.24);
  box(m.piece(0, "back"), 2.1, 2, 0.6, c, 0, 2, -0.78, -0.12, 0, 0, 0.28);
  for (const s of [-1, 1]) box(m.piece(0, `arm${s}`), 0.56, 1.25, 1.9, c, s * 1.25, 1.2, 0, 0, 0, 0, 0.26);
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      m.piece(1, `leg${x}${z}`).add(
        "matte",
        G.cyl(0.11, 0.07, 0.66, 12),
        "#a8632f",
        x * 1.12,
        0.32,
        z * 0.7,
        z * 0.14,
        0,
        -x * 0.14,
      );
  const pillow = m.piece(1, "pillow").add("matte", G.box(1.05, 1.05, 0.36, 0.17, 4), sun, -0.18, 1.78, -0.22, -0.2, 0, 0.12);
  pillow.add("matte", G.sph(0.09, 10), white, -0.18, 1.8, -0.02);
  m.piece(1, "rug")
    .add("matte", G.cyl(2.9, 2.9, 0.08, 48), white, 0.6, -0.04, 0.2)
    .add("matte", G.tor(2.5, 0.09, PI * 2, 56), pink, 0.6, 0, 0.2, PI / 2, 0, 0, [1, 1, 0.6]);
  m.piece(2, "stand").add("metal", G.cyl(0.58, 0.68, 0.16, 32), gold, 2.55, 0.1, -0.3);
  m.piece(2, "pole").add("metal", G.cyl(0.06, 0.06, 3.6, 12), gold, 2.55, 1.95, -0.3);
  m.piece(2, "bulb").add("glow", G.sph(0.3, 20), "#fff0b0", 2.55, 3.62, -0.3);
  m.piece(2, "shade")
    .add("glow", new THREE.CylinderGeometry(0.62, 1.12, 1.15, 40, 1, true), "#ffc93a", 2.55, 3.95, -0.3)
    .add("matte", G.tor(1.12, 0.06, PI * 2, 44), cobalt, 2.55, 3.38, -0.3, PI / 2)
    .add("matte", G.tor(0.62, 0.06, PI * 2, 32), cobalt, 2.55, 4.52, -0.3, PI / 2)
    .add("matte", G.cyl(0.62, 0.62, 0.04, 32), cobalt, 2.55, 4.52, -0.3);
  m.pose = [0.22, -0.45];
  m.live = ({ t, on, move, turn }) => {
    const hop = Math.abs(Math.sin(t * 2.4)) * on;
    move("pillow", 0, hop * 0.45, 0);
    turn("pillow", [-0.18, 1.78, -0.22], "z", Math.sin(t * 2.4) * 0.16 * on);
  };
}

function reddys(m: Model) {
  const half = (r: number, len: number) => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 14; i++) pts.push([Math.sin((i / 14) * (PI / 2)) * r, -len - Math.cos((i / 14) * (PI / 2)) * r]);
    pts.push([r, 0], [r - 0.09, 0]);
    for (let i = 14; i >= 0; i--)
      pts.push([Math.sin((i / 14) * (PI / 2)) * (r - 0.09), -len - Math.cos((i / 14) * (PI / 2)) * (r - 0.09)]);
    return new THREE.LatheGeometry(
      pts.map((p) => new THREE.Vector2(...p)),
      48,
    );
  };
  m.piece(0, "shell-a").add("gloss", half(1.24, 1.15), cobalt, 0, 0.1, 0);
  m.piece(0, "ring").add("gloss", G.tor(1.26, 0.05, PI * 2, 48), white, 0, 0.02, 0, PI / 2);
  const beads = [tomato, sun, white, green, "#8b5cf6"];
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4,
      r = 0.22 + (i % 4) * 0.17;
    m.piece(1, `bead${nn(i)}`).add("gloss", G.sph(0.25, 18), beads[i % 5], Math.cos(a) * r, -0.75 + i * 0.13, Math.sin(a) * r);
  }
  m.piece(2, "shell-b").add("clear", half(1.17, 1.15), "#ffffff", 0, -0.1, 0, PI);
  const badge = m.piece(2, "badge");
  for (const w of [
    [0.2, 0.6],
    [0.6, 0.2],
  ] as Pt[])
    badge.add("matte", G.box(w[0], w[1], 0.1, 0.04, 2), white, 0, -0.75, 1.27);
  m.pose = [0.25, -0.3];
  m.live = ({ t, on, turn, move }) => {
    const open = (0.5 - Math.cos(t * 1.3) * 0.5) * on;
    move("shell-b", 0, open * 0.95, 0);
    move("shell-a", 0, open * -0.35, 0);
    move("ring", 0, open * -0.35, 0);
    move("badge", 0, open * -0.35, 0);
    turn("bead", [0, 0, 0], "y", t * 1.6 * on);
    for (let i = 0; i < 15; i++) move(`bead${nn(i)}`, 0, Math.sin(t * 2.6 + i) * 0.16 * open, 0);
    turn("", [0, 0, 0], "z", -0.55);
  };
}

function casa(m: Model) {
  box(m.piece(0, "board"), 4.8, 4.5, 0.4, white, 0, 0, 0, 0, 0, 0, 0.16);
  box(m.piece(0, "header"), 4.8, 1.15, 0.5, tomato, 0, 1.7, 0.03, 0, 0, 0, 0.16);
  for (const s of [-1, 1]) box(m.piece(0, `foot${s}`), 0.3, 4.6, 0.24, "#a8632f", s * 1.5, -0.2, -0.85, 0.32);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 5; c++) {
      if (r === 1 && c === 3) continue;
      box(
        m.piece(1, `day${r}${c}`),
        0.66,
        0.68,
        0.2,
        [pink, "#ffd0ea", "#ffe3f2"][(r + c) % 3],
        -1.72 + c * 0.86,
        0.55 - r * 0.92,
        0.28,
      );
    }
  box(m.piece(2, "pick"), 0.8, 0.82, 0.3, green, 0.86, -0.37, 0.36);
  m.piece(2, "pick-tick")
    .add("gloss", G.box(0.15, 0.32, 0.12, 0.04, 2), white, 0.7, -0.46, 0.56, 0, 0, 0.75)
    .add("gloss", G.box(0.15, 0.58, 0.12, 0.04, 2), white, 0.94, -0.36, 0.56, 0, 0, -0.6);
  for (const x of [-1.5, -0.5, 0.5, 1.5])
    m.piece(2, `ring${x}`).add("metal", G.tor(0.28, 0.07, PI * 2, 24), steel, x, 2.32, 0.03, 0, PI / 2);
  m.pose = [0.12, -0.5];
  m.live = ({ t, on, move, turn }) => {
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 5; c++) move(`day${r}${c}`, 0, 0, Math.max(0, Math.sin(t * 2.4 - (r + c) * 0.55)) ** 2 * 0.42 * on);
    move("pick", 0, 0, (0.35 + Math.sin(t * 2.4) * 0.12) * on);
    turn("pick", [0.86, -0.37, 0.36], "z", Math.sin(t * 2.4) * 0.12 * on);
  };
}

function itc(m: Model) {
  const pts: Pt[] = [];
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * PI * 2,
      r = 2.12 + Math.cos(a * 20) * 0.07;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const wafer = G.ext(shape(pts), 0.34, 0.09),
    brown = "#8f4d25",
    dark = "#7a3d1b";
  const dots = (p: Piece, z: number) => {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * PI * 2;
      p.add("matte", G.sph(0.075, 8), dark, Math.cos(a) * 1.82, Math.sin(a) * 1.82, z);
    }
    return p;
  };
  dots(m.piece(0, "rear"), -1).add("matte", wafer, brown, 0, 0, -0.62);
  m.piece(0, "cream").add("gloss", G.cyl(1.94, 1.94, 0.62, 56), cream, 0, 0, 0, PI / 2);
  dots(m.piece(1, "front"), 0.9).add("matte", wafer, brown, 0, 0, 0.62);
  m.piece(1, "drip")
    .add("gloss", G.sph(0.34, 18), cream, 1.1, -1.72, 0, 0, 0, 0, [1.3, 1, 0.9])
    .add("gloss", G.sph(0.26, 18), cream, -1.5, -1.38, 0, 0, 0, 0, [1.2, 1, 1]);
  const spots: Pt[] = [
    [0.1, 1.15],
    [1.05, 0.65],
    [1.15, -0.5],
    [0.2, -1.2],
    [-0.85, -0.9],
    [-1.25, 0.1],
    [-0.75, 0.95],
    [0.35, 0.1],
    [-0.35, -0.15],
  ];
  spots.forEach(([x, y], i) =>
    m.piece(2, `chip${i}`).add("gloss", G.sph(0.27, 14), "#4a2010", x, y, 0.94, 0.3, 0.2, i, [1, 0.85, 0.6]),
  );
  m.pose = [0.12, -0.55];
  m.live = ({ t, on, move, turn }) => {
    const gap = (0.5 - Math.cos(t * 1.7) * 0.5) * 0.62 * on;
    for (const id of ["front", "chip"]) {
      turn(id, [0, 0, 0], "z", Math.sin(t * 0.85) * 0.7 * on);
      move(id, 0, 0, gap);
    }
    move("rear", 0, 0, -gap);
  };
}

function butterfly(m: Model) {
  const body = m.piece(0, "body").add("matte", G.cap(0.2, 1.9), ink, 0, -0.1, 0);
  for (let i = 0; i < 4; i++) body.add("matte", G.tor(0.2, 0.05, PI * 2, 18), sun, 0, -0.75 + i * 0.36, 0, PI / 2);
  m.piece(0, "head").add("matte", G.sph(0.32, 20), ink, 0, 1.3, 0);
  for (const s of [-1, 1]) {
    m.piece(0, `feeler${s}`)
      .add("matte", G.cyl(0.035, 0.035, 1.05, 8), ink, s * 0.36, 1.95, 0, 0, 0, -s * 0.48)
      .add("gloss", G.sph(0.11, 12), sun, s * 0.61, 2.44, 0);
    const up = new THREE.Shape();
    up.moveTo(0, 0.1);
    up.bezierCurveTo(s * 0.6, 2.5, s * 2.7, 2.9, s * 3.05, 1.8);
    up.bezierCurveTo(s * 3.2, 0.75, s * 1.6, 0.05, s * 0.05, -0.1);
    const low = new THREE.Shape();
    low.moveTo(s * 0.05, -0.1);
    low.bezierCurveTo(s * 1.6, 0.05, s * 2.7, -0.9, s * 2, -1.8);
    low.bezierCurveTo(s * 1.2, -2.4, s * 0.3, -1.3, 0, -0.5);
    m.piece(1, `wing${s}-top`).add("gloss", G.ext(up, 0.1, 0.06, 18), "#ff6fbd", s * 0.12, 0.1, 0);
    m.piece(1, `wing${s}-low`).add("gloss", G.ext(low, 0.1, 0.06, 18), tomato, s * 0.12, -0.05, 0);
    const spot = (step: number, id: string, x: number, y: number, r: number, c: string) =>
      m.piece(step, `wing${s}-${id}`).add("gloss", G.sph(r, 22), c, s * x, y, 0, 0, 0, 0, [1, 1, 0.32]);
    spot(2, "a", 2.3, 1.72, 0.55, sun);
    spot(2, "b", 1.3, 1.1, 0.34, white);
    spot(2, "c", 1.6, -1.05, 0.46, sun);
    spot(2, "d", 0.85, -0.72, 0.24, white);
  }
  m.pose = [0.3, -0.3];
  m.live = ({ t, on, turn, move }) => {
    const f = (Math.sin(t * 5.2) * 0.5 + 0.28) * on;
    turn("wing-1", [-0.1, 0, 0], "y", f);
    turn("wing1", [0.1, 0, 0], "y", -f);
    move("", 0, Math.sin(t * 1.5) * 0.18 * on, 0);
  };
}

export const models: Record<KitKey, (m: Model) => void> = {
  westside,
  starquik,
  gkb,
  royal,
  abj,
  vareli,
  firststop,
  bekaert,
  omaliving,
  reddys,
  casa,
  itc,
  butterfly,
};

const skins = ["#ffd9b8", "#e8b48a", "#b97a4e", "#8a5432", "#f3c9a5"];
const person = (p: Piece, shirt: string, skin: string, x: number, y: number, z: number, s = 1) => {
  p.add("matte", G.cyl(0.24 * s, 0.32 * s, 0.86 * s, 20), shirt, x, y + 0.43 * s, z);
  p.add("matte", G.sph(0.25 * s, 20), skin, x, y + 1.14 * s, z);
  for (const a of [-1, 1]) {
    p.add("matte", G.cap(0.075 * s, 0.5 * s), shirt, x + a * 0.4 * s, y + 1 * s, z, 0, 0, -a * 0.6);
    p.add("matte", G.sph(0.095 * s, 12), skin, x + a * 0.58 * s, y + 1.28 * s, z);
  }
  return p;
};
/** Where the team stands: in front of the tall blocks and past them, so every year stays readable. */
const crowd = Array.from({ length: 21 }, (_, i) => {
  const row = Math.floor(i / 7),
    j = i % 7;
  return { x: 0.25 + j * 0.84 + (row % 2) * 0.42, z: 1.45 + row * 0.86 };
});
const years = ["2016", "2018", "2019", "2019", "2020"];
const RISE = 0.72,
  STEP = 1.62;

/** The career: five blocks that make a staircase, me climbing it, and the team of 20+ that joins at the top. */
export function team(m: Model) {
  // the page behind is yellow, so nothing here is
  const colors = [white, pink, green, tomato, cobalt];
  years.forEach((year, i) => {
    const h = 0.9 + i * RISE,
      x = (i - 2) * STEP;
    m.piece(i, `block${i}`)
      .add("matte", G.box(1.56, h, 1.56, 0.08, 3), colors[i], x, h / 2, 0)
      .add("matte", glyph(year, 0.4, 0.06, 0.01), i === 4 ? white : ink, x, h - 0.36, 0.8);
  });
  person(m.piece(0, "me"), ink, skins[1], -2 * STEP, 0.9, 0, 1.15).add("gloss", G.sph(0.1, 12), sun, -2 * STEP, 1.62, 0.32);
  crowd.forEach(({ x, z }, i) =>
    person(m.piece(4, `mate${nn(i)}`), [cobalt, pink, green, tomato, white][(i * 2) % 5], skins[(i * 3) % 5], x, 0, z),
  );
  m.pose = [0.24, -0.3];
  m.live = ({ t, on, q, ends, move }) => {
    // one hop for every block, as soon as it has landed
    let x = 0,
      y = 0;
    for (let i = 1; i < years.length; i++) {
      const f = clamp((q - ends[i]) / 0.05);
      x += f * STEP;
      y += f * RISE + Math.sin(f * PI) * 0.7;
    }
    move("me", x, y + Math.abs(Math.sin(t * 4)) * 0.3 * on, 0);
    crowd.forEach((_, j) => move(`mate${nn(j)}`, 0, Math.max(0, Math.sin(t * 5 + j * 1.7)) * 0.32 * on, 0));
  };
}

/** A pot of model paint. The lid is its own part, so it can lift. */
export function pot(m: Model, color: string) {
  m.piece(0, "pot")
    .add("gloss", G.cyl(0.9, 0.82, 1.25, 40), white, 0, 0, 0)
    .add("matte", G.cyl(0.915, 0.87, 0.8, 40), color, 0, -0.02, 0)
    .add("metal", G.tor(0.88, 0.06, PI * 2, 40), steel, 0, 0.62, 0, PI / 2)
    .add("gloss", G.cyl(0.8, 0.8, 0.05, 36), color, 0, 0.61, 0);
  m.piece(0, "lid")
    .add("metal", G.cyl(0.96, 0.96, 0.24, 40), steel, 0, 0.8, 0)
    .add("matte", G.cyl(0.66, 0.66, 0.05, 36), color, 0, 0.94, 0);
}

/** One small figure for the gap in my name. */
export const me = (m: Model) => person(m.piece(0, "me"), ink, skins[1], 0, 0, 0);
