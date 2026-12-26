import * as THREE from "three";
import { Font } from "three/examples/jsm/loaders/FontLoader.js";
import { G, Kit, at, rnd, pick, pause, textPlane } from "./kit";
import { win } from "./shops";
import letters from "./letters.json";

const font = new Font(letters as unknown as ConstructorParameters<typeof Font>[0]);
const PI = Math.PI,
  white = "#fff8ee",
  ink = "#262a55";
const bright = ["#ff5a4e", "#ffc21f", "#1fb8c4", "#2f62ff", "#ff7ab6", "#19b58a", "#9c6bff", "#ff8a3d", "#fff4d9", "#6bcf8e"];

function tree(k: Kit, x: number, z: number, s: number, kind: string) {
  const g =
    kind === "pink"
      ? ["#ff9ac4", "#ff7ab6", "#ffc0da"]
      : kind === "gold"
        ? ["#ffc21f", "#ff9f2e", "#ffd95c"]
        : ["#35ad5c", "#55c873", "#2a954d"];
  k.add("solid", G.cyl(0.16, 0.26, 2.2, 10), "#8a5a3a", x, 1.1 * s, z, 0, 0, 0, s);
  for (const [dx, dy, dz, r, c] of [
    [0, 3, 0, 1.15, 0],
    [-0.75, 2.5, 0.25, 0.8, 1],
    [0.8, 2.6, 0.1, 0.85, 2],
    [0.15, 3.8, -0.1, 0.8, 1],
    [0.1, 2.6, 0.75, 0.72, 2],
  ])
    k.add("solid", G.sph(r, 14), g[c], x + dx * s, dy * s, z + dz * s, 0, 0, 0, s);
}
function lamp(k: Kit, x: number, z: number) {
  k.add("solid", G.cyl(0.09, 0.14, 4.6, 10), ink, x, 2.3, z);
  k.add("solid", G.cyl(0.26, 0.3, 0.3, 12), ink, x, 0.15, z);
  k.box(1.1, 0.1, 0.1, ink, x + 0.45, 4.55, z);
  k.add("solid", G.cone(0.42, 0.36, 16), ink, x + 0.9, 4.42, z);
  k.add("lit", G.sph(0.24, 12), "#ffe9a8", x + 0.9, 4.2, z);
}
// Mixes a colour towards the sky, so buildings further back look further back.
const haze = (c: string, f: number) => "#" + new THREE.Color(c).lerp(new THREE.Color("#cfe6f7"), f).getHexString();
function filler(k: Kit, x: number, z: number, w: number, h: number, d: number, c: string, t: string) {
  k.box(w, h, d, c, x, h / 2, z - d / 2, 0, 0, 0, 0.12);
  k.box(w + 0.4, 0.35, d + 0.4, t, x, h, z - d / 2);
  const cols = Math.max(2, Math.round(w / 2)),
    rows = Math.max(2, Math.floor((h - 1.2) / 2.2));
  for (let r = 0; r < rows; r++)
    for (let j = 0; j < cols; j++) {
      const wx = x - w / 2 + ((j + 0.5) * w) / cols,
        wy = h - 1.7 - r * 2.2;
      k.box(1.25, 1.55, 0.14, t, wx, wy, z + 0.02);
      k.add("glass", G.box(0.98, 1.28, 0.1, 0.03), "#8fd4f5", wx, wy, z + 0.08);
    }
  const r = rnd();
  if (r < 0.2) {
    k.add("solid", G.cyl(0.9, 0.9, 1.5, 18), haze("#ff8a3d", 0.35), x + w * 0.2, h + 1.5, z - d / 2);
    k.add("solid", G.cone(1.1, 0.7, 18), t, x + w * 0.2, h + 2.6, z - d / 2);
    for (const s of [-0.5, 0.5]) k.box(0.12, 0.9, 0.12, ink, x + w * 0.2 + s, h + 0.5, z - d / 2 + 0.4);
  } else if (r < 0.7) k.box(w * 0.5, 1.6, d * 0.5, t, x - w * 0.1, h + 0.8, z - d / 2);
}

export async function buildStreet(scene: THREE.Scene, x0: number, x1: number, gaps: number[]) {
  const g = new THREE.Group();
  scene.add(g);
  const plane = (w: number, d: number, c: string, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    m.position.set(x, y - 0.15, z);
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const L = x1 - x0 + 260,
    cx = (x0 + x1) / 2;
  plane(L, 260, "#79bf5c", cx, -0.12, -125);
  plane(L, 17, "#ffe2c4", cx, 0, -3.6);
  plane(L, 4.4, "#5a608f", cx, -0.22, 7);
  plane(L, 1.9, "#ffe9d2", cx, 0, 10.05);
  const S = 40;
  for (let a = x0 - 80; a < x1 + 80; a += S) {
    const k = new Kit();
    for (let x = a; x < a + S; x += 2) {
      k.box(1.94, 0.34, 0.42, (x / 2) % 2 ? white : "#ffb3a1", x + 1, -0.1, 4.95);
      k.box(1.94, 0.34, 0.3, "#f0f2ff", x + 1, -0.1, 9.15);
      // the quay wall, down into the river
      k.box(1.96, 0.2, 0.5, white, x + 1, 0.02, 10.95, 0, 0, 0, 0.05);
      for (let r = 0; r < 2; r++)
        k.box(
          1.9,
          0.5,
          0.3,
          ["#e6b896", "#efc7a6", "#d9a987"][Math.abs(x / 2 + r) % 3],
          x + 1 + r,
          -0.32 - r * 0.52,
          10.9,
          0,
          0,
          0,
          0.05,
        );
    }
    for (let x = a; x < a + S; x += 2.5) {
      k.box(0.06, 0.02, 4.8, "#f3cda8", x, 0.005, 2.4);
    }
    k.box(S, 0.02, 0.06, "#f3cda8", a + S / 2, 0.005, 2.4);
    k.box(S, 0.03, 0.12, "#fff", a + S / 2, -0.21, 8.7);
    k.box(S, 1.6, 0.2, "#c48f6c", a + S / 2, -0.85, 10.78); // mortar behind the quay stones
    // second row of town, far enough back to soften into the haze
    let x = a;
    while (x < a + S - 3) {
      await pause();
      const w = 5 + rnd() * 4,
        open = (x > -44 && x < 33) || x > x1 - 66,
        h = open ? 4.6 + rnd() * 4.4 : 7 + rnd() * 6.5;
      filler(k, x + w / 2, -14 - rnd() * 3, Math.min(w, a + S - x), h, 6, haze(pick(bright), 0.26), "#f4f6fb");
      x += w + 0.6;
    }
    x = a;
    while (x < a + S - 3) {
      await pause();
      const w = 6 + rnd() * 5,
        open = (x > -52 && x < 40) || x > x1 - 72,
        h = open ? 6 + rnd() * 3 : 12 + rnd() * 9;
      filler(k, x + w / 2, -32 - rnd() * 8, w, h, 7, haze(pick(bright), 0.5), "#f4f6fb");
      x += w + 3;
    }
    // flowers along the quay, with a low light between every two planters
    for (let x = a; x < a + S - 0.1; x += 3.4) {
      const c = pick(["#ff5a4e", "#ffd21f", "#ff7ab6", "#ffffff", "#9c6bff", "#ff8a3d"]);
      k.box(2.3, 0.42, 0.56, "#2f62ff", x + 1.7, 0.2, 10.25, 0, 0, 0, 0.08);
      k.box(2.4, 0.1, 0.66, white, x + 1.7, 0.4, 10.25);
      for (let i = 0; i < 6; i++)
        k.add("solid", G.sph(0.24, 8), pick(["#35ad5c", "#55c873", "#4cc06f"]), x + 0.8 + i * 0.36, 0.48, 10.25 + (i % 2) * 0.1);
      for (let i = 0; i < 9; i++)
        k.add("solid", G.sph(0.13, 7), i % 4 ? c : "#fff4d9", x + 0.7 + i * 0.25, 0.66 + rnd() * 0.12, 10.12 + rnd() * 0.34);
    }
    g.add(k.build());
    await pause();
  }
  const k2: THREE.Group[] = [];
  gaps.forEach((x, i) => {
    const k = new Kit();
    tree(k, x, -1, 1.15 + rnd() * 0.3, ["green", "pink", "green", "gold"][i % 4]);
    tree(k, x + 0.4, -5.5, 1.5, "green");
    lamp(k, x - 0.7, 4.1);
    k.box(1.9, 0.14, 0.6, "#c98a4f", x + 0.1, 0.55, 1.4);
    k.box(1.9, 0.5, 0.1, "#c98a4f", x + 0.1, 0.95, 1.1, -0.15);
    for (const s of [-0.7, 0.7]) k.box(0.12, 0.55, 0.5, ink, x + 0.1 + s, 0.27, 1.4);
    k2.push(k.build());
  });
  g.add(...k2);
  {
    const k = new Kit();
    [-30, -23.5, -15, -8, 1.5, 9, 18, 24.5].forEach((x, i) =>
      tree(k, x, -8.5 - (i % 3), 1.25 + (i % 2) * 0.3, ["green", "pink", "green", "gold"][i % 4]),
    );
    g.add(k.build());
  }
  // Far to near: blue mountains, then green hills with trees on them.
  const hills = new Kit();
  for (let x = x0 - 170; x < x1 + 170; x += 19) {
    const r = 15 + rnd() * 11;
    hills.add(
      "solid",
      G.cone(1, 1, 7),
      pick(["#6f9be8", "#86aef0", "#5f8be0"]),
      x,
      r * 0.32,
      -150 - rnd() * 24,
      0,
      rnd() * 3,
      0,
      [r * 1.35, r, r],
    );
  }
  for (let x = x0 - 110; x < x1 + 110; x += 13) {
    const r = 8 + rnd() * 7,
      z = -66 - rnd() * 26,
      c = pick(["#45b566", "#38a25f", "#63c662", "#2f9a68"]);
    hills.add("solid", G.sph(1, 28), c, x, -3, z, 0, 0, 0, [r * 1.9, r, r]);
    for (let i = 0; i < 9; i++) {
      const u = (rnd() - 0.5) * 1.5,
        v = rnd() * 0.55,
        y = Math.sqrt(Math.max(0, 1 - u * u - v * v));
      hills.add(
        "solid",
        G.sph(0.95, 7),
        pick(["#1f8a55", "#2aa35c", "#ff9ac4", "#ffc94a"]),
        x + u * r * 1.9,
        -2.5 + y * r,
        z + v * r,
      );
    }
  }
  g.add(hills.build(false));
  const clouds = new THREE.Group();
  const cm = new THREE.MeshStandardMaterial({
    color: "#fff",
    roughness: 1,
    emissive: "#fff",
    emissiveIntensity: 0.4,
    fog: false,
  });
  for (let x = x0 - 90; x < x1 + 110; x += 17) {
    const c = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(G.sph(1, 18), cm);
      const s = 1.7 + rnd() * 1.6;
      m.scale.set(s * 1.35, s * 0.85, s);
      m.position.set((i - 2) * 1.9, rnd() * 1.1, rnd());
      c.add(m);
    }
    const px = x + rnd() * 10;
    c.position.set(px, (px > -75 && px < 62 ? 41 : 27) + rnd() * 13, -42 - rnd() * 14);
    clouds.add(c);
  }
  g.add(clouds);
  return { g, clouds, cm };
}

type Letter = {
  h: THREE.Group;
  m: THREE.Mesh;
  w: number;
  H: number;
  word: number;
  x: number;
  y: number;
  v: number;
  base: number;
  delay: number;
  tilt: number;
  spin: number;
};
export function buildName(cols: string[]) {
  const size = 5.6,
    out: Letter[] = [],
    root = new THREE.Group();
  [..."AJITH LAL R"].forEach((ch, i) => {
    if (ch === " ") return;
    const geo = new THREE.ExtrudeGeometry(font.generateShapes(ch, size), {
      depth: 1.5,
      bevelEnabled: true,
      bevelSize: 0.13,
      bevelThickness: 0.16,
      bevelSegments: 4,
      curveSegments: 14,
    });
    geo.computeBoundingBox();
    const b = geo.boundingBox!,
      w = b.max.x - b.min.x;
    geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -0.75);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: cols[out.length % cols.length], roughness: 0.34 }));
    m.castShadow = m.receiveShadow = true;
    const h = new THREE.Group();
    h.add(m);
    root.add(h);
    out.push({
      h,
      m,
      w,
      H: b.max.y - b.min.y,
      word: i < 5 ? 0 : i < 9 ? 1 : 2,
      x: 0,
      y: 30,
      v: 0,
      base: 0,
      delay: 0.25 + out.length * 0.09,
      tilt: (rnd() - 0.5) * 0.06,
      spin: 0,
    });
  });
  // one line on wide screens, stacked like toy blocks on tall ones
  const layout = (tall: boolean) => {
    const gap = 0.42,
      sp = 2;
    const rows = tall ? [out.filter((l) => l.word === 0), out.filter((l) => l.word > 0)] : [out];
    let W = 0;
    rows.forEach((r, ri) => {
      let x = 0;
      r.forEach((l, i) => {
        if (i) x += gap + (l.word !== r[i - 1].word ? sp : 0);
        l.x = x + l.w / 2;
        x += l.w;
      });
      W = Math.max(W, x);
      r.forEach((l) => {
        l.x -= x / 2;
        l.base = (rows.length - 1 - ri) * (l.H + 0.05);
      });
    });
    return W;
  };
  return { root, letters: out, layout };
}

export function buildScooter(parcelCols: string[]) {
  const g = new THREE.Group(),
    lean = new THREE.Group();
  g.add(lean);
  const k = new Kit(),
    c = "#ff4a3d";
  k.add("gloss", G.box(1.5, 0.62, 0.72, 0.28, 3), c, -0.62, 0.95, 0);
  k.box(1.25, 0.24, 0.62, "#30335e", -0.6, 1.36, 0, 0, 0, 0, 0.12);
  k.add("gloss", G.box(1, 0.16, 0.66, 0.08, 2), c, 0.38, 0.58, 0);
  k.add("gloss", G.box(0.2, 1.35, 0.78, 0.1, 2), c, 0.96, 1.12, 0, 0, 0, 0.2);
  k.add("gloss", G.tor(0.45, 0.13, PI, 18), c, 1.12, 0.45, 0, 0, 0, -0.1, [1, 1, 1.5]);
  k.add("metal", G.cyl(0.06, 0.06, 0.9, 10), "#e8edf8", 0.8, 1.95, 0, 0, 0, 0.2);
  k.add("metal", G.cyl(0.05, 0.05, 1.05, 10), "#e8edf8", 0.7, 2.3, 0, PI / 2);
  for (const s of [-0.5, 0.5]) k.add("solid", G.cyl(0.075, 0.075, 0.26, 10), "#30335e", 0.7, 2.3, s, PI / 2);
  k.add("metal", G.sph(0.24, 16), "#e8edf8", 0.92, 2.12, 0);
  k.add("lit", G.cyl(0.2, 0.2, 0.06, 16), "#fff3c4", 1.12, 2.12, 0, 0, 0, PI / 2);
  k.box(0.1, 0.14, 0.4, "#ffc21f", -1.4, 1.05, 0);
  // rider
  const skin = "#b9774a",
    shirt = "#2f62ff",
    jeans = "#30335e";
  k.add("solid", G.cap(0.31, 0.62), shirt, -0.28, 2.12, 0, 0, 0, -0.1);
  for (const s of [-1, 1]) {
    k.add("solid", G.cap(0.11, 0.62), shirt, 0.08, 2.32, s * 0.36, 0, 0, 1.15);
    k.add("solid", G.sph(0.11, 10), skin, 0.55, 2.34, s * 0.44);
    k.add("solid", G.cap(0.15, 0.5), jeans, 0.05, 1.56, s * 0.2, 0, 0, PI / 2 - 0.1);
    k.add("solid", G.cap(0.13, 0.6), jeans, 0.4, 1.1, s * 0.2);
    k.box(0.42, 0.18, 0.22, white, 0.48, 0.74, s * 0.2);
  }
  k.add("solid", G.sph(0.31, 18), skin, -0.2, 2.94, 0);
  k.add("gloss", G.sph(0.4, 22), "#ffc21f", -0.24, 3.05, 0, 0, 0, 0.1, [1.05, 0.95, 1]);
  k.add("gloss", G.sph(0.33, 18), "#30335e", -0.06, 2.98, 0, 0, 0, 0, [0.95, 0.5, 0.92]);
  k.box(0.86, 0.09, 0.84, "#30335e", -1.32, 1.52, 0);
  lean.add(k.build());
  const wheels = [-0.95, 1.18].map((x) => {
    const w = new Kit();
    w.add("solid", G.tor(0.32, 0.13, PI * 2, 24), "#30335e", 0, 0, 0);
    w.add("metal", G.cyl(0.22, 0.22, 0.16, 18), "#f3f6ff", 0, 0, 0, PI / 2);
    w.box(0.4, 0.07, 0.2, "#9aa4c4", 0, 0, 0);
    w.box(0.07, 0.4, 0.2, "#9aa4c4", 0, 0, 0);
    const h = w.build();
    h.position.set(x, 0.45, 0);
    g.add(h);
    return h;
  });
  const parcels = parcelCols.map((c, i) => {
    const p = new Kit(),
      w = 0.98 - (i % 4) * 0.09,
      h = 0.3 + (i % 3) * 0.07;
    p.add("solid", G.box(w, h, w * 0.92, 0.05), c, 0, 0, 0);
    p.add("solid", G.box(w + 0.02, h + 0.02, 0.16, 0.02), white, 0, 0, 0);
    p.add("solid", G.box(0.3, 0.02, 0.24, 0.01), white, 0.2, h / 2 + 0.01, 0.24);
    const m = p.build();
    m.userData = { h, ry: (rnd() - 0.5) * 0.3 };
    return m;
  });
  // headlight beam for the night stretch
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(1.5, 6.5, 28, 1, true),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { a: { value: 0 } },
      vertexShader: "varying float v;void main(){v=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform float a;varying float v;void main(){gl_FragColor=vec4(1.,.86,.5,pow(v,2.2)*a);}",
    }),
  );
  beam.rotation.z = PI / 2 - 0.13;
  beam.position.set(4.4, 1.7, 0);
  lean.add(beam);
  return { g, lean, wheels, parcels, beam: beam.material, beamMesh: beam };
}

export const person = (k: Kit, x: number, y: number, z: number, c: string, s = 1, up = false) => {
  k.add("solid", G.cap(0.2, 0.42), c, x, y + 0.72 * s, z, 0, 0, 0, s);
  k.add("solid", G.cap(0.15, 0.3), ink, x, y + 0.28 * s, z, 0, 0, 0, s);
  k.add("solid", G.sph(0.19, 12), pick(["#b9774a", "#8f5a34", "#d49a6a", "#c98a5c"]), x, y + 1.32 * s, z, 0, 0, 0, s);
  k.add("solid", G.sph(0.2, 12), pick(["#2a1c18", "#1d1a2b", "#4a2f22"]), x, y + 1.38 * s, z - 0.03, 0, 0, 0, [s, s * 0.9, s]);
  if (up) for (const d of [-1, 1]) k.add("solid", G.cap(0.07, 0.42), c, x + d * 0.3 * s, y + 1.2 * s, z, 0, 0, -d * 0.5, s);
};
/** Height of one tower floor. */
export const FH = 3.5;
export type Floor = { y: string; t: string; c: string; fg?: string; i: string; n: number };
export function buildTower(x: number, floors: Floor[]) {
  const g = new THREE.Group(),
    w = 11,
    d = 7,
    k = new Kit();
  k.box(w + 1, 0.4, d + 1.4, white, 0, 0.2, -d / 2);
  floors.forEach((f, i) => {
    const y = 0.4 + i * FH;
    k.box(w, FH, d - 2.2, f.c, 0, y + FH / 2, -d / 2 - 1.1);
    for (const s of [-1, 1]) k.box(0.7, FH, 2.4, f.c, s * (w / 2 - 0.35), y + FH / 2, -1.2);
    k.box(w + 0.5, 0.4, d + 0.7, white, 0, y + FH - 0.05, -d / 2 + 0.1);
    k.box(w, 0.95, 0.3, f.c, 0, y + FH - 0.72, -0.1);
    k.add("lit", G.box(w - 1.4, FH, 0.1), f.i, 0, y + FH / 2, -2.15);
    k.add("lit", G.box(w - 1.4, 0.06, 1.9), "#fff1cf", 0, y + FH - 1.2, -1.1);
    for (let j = 0; j < 4; j++) {
      const dx = -3.6 + j * 2.4;
      k.box(1.5, 0.1, 0.7, white, dx, y + 1, -1.2);
      for (const s of [-0.6, 0.6]) k.box(0.08, 0.9, 0.5, ink, dx + s, y + 0.55, -1.2);
      k.box(0.66, 0.46, 0.06, ink, dx + 0.38, y + 1.36, -1.05);
      if (j < f.n) person(k, dx - 0.3, y + 0.35, -1.75, pick(bright), 0.98);
    }
    for (let j = 0; j <= 10; j++) k.box(0.07, 0.75, 0.07, white, -w / 2 + 0.5 + j, y + 0.5, 0.32);
    k.box(w, 0.1, 0.12, white, 0, y + 0.9, 0.32);
    g.add(
      at(
        textPlane(w - 0.6, 0.84, `${f.y}  ${f.t}`, { bg: f.c, fg: f.fg || "#ffffff", font: "Unbounded", pad: 0.06, emit: 0.4 }),
        0,
        y + FH - 0.72,
        0.07,
      ),
    );
  });
  const top = 0.4 + floors.length * FH;
  const sh = ["#ff5a4e", "#ffc21f", "#19b58a", "#ff7ab6", "#9c6bff", "#ffffff", "#ff8a3d", "#1fb8c4"];
  k.box(w + 0.3, 0.7, 0.25, "#2f62ff", 0, top + 0.35, 0.3);
  k.box(w + 0.5, 0.14, 0.4, white, 0, top + 0.74, 0.3);
  k.box(3, 1.7, 2, "#ffc21f", 3.2, top + 0.9, -5.6);
  k.add("solid", G.cyl(0.09, 0.09, 5, 8), white, -4.6, top + 2.5, -5.4);
  k.box(2.1, 1.25, 0.08, "#ff5a4e", -3.5, top + 4.3, -5.4, 0, 0.15);
  g.add(k.build());
  const crew: { m: THREE.Group; y: number; ph: number }[] = [];
  for (let i = 0; i < 20; i++) {
    const p = new Kit();
    person(p, 0, 0, 0, sh[i % 8], 1.12, true);
    const m = p.build();
    const r = Math.floor(i / 7);
    m.position.set(-4.5 + (i % 7) * 1.5 + (r % 2) * 0.4, top + 0.12 + r * 0.35, -0.7 - r * 1.35);
    g.add(m);
    crew.push({ m, y: m.position.y, ph: rnd() * 6 });
  }
  const kk = new Kit();
  kk.box(w - 0.8, 0.35, 1.3, white, 0, top + 0.2, -2.05);
  kk.box(w - 0.8, 0.7, 1.3, white, 0, top + 0.35, -3.4);
  g.add(kk.build());
  g.position.x = x;
  return { g, crew, top };
}

export function buildDepot(x: number, items: (string | string[])[]) {
  const g = new THREE.Group(),
    k = new Kit(),
    w = 13,
    h = 8.4,
    d = 7;
  k.box(w, h, 0.4, "#ff8a3d", 0, h / 2, -d);
  for (const s of [-1, 1]) k.box(0.5, h, d, "#ff8a3d", s * (w / 2), h / 2, -d / 2);
  k.box(w + 0.6, 0.5, d + 0.6, white, 0, h + 0.1, -d / 2);
  k.box(w + 0.5, 1.45, 0.4, "#2f62ff", 0, h - 0.92, 0.12);
  k.add("lit", G.box(w - 0.6, h - 1.4, 0.1), "#ffe0b0", 0, (h - 1.4) / 2, -d + 0.4);
  k.add("lit", G.box(w - 1, 0.1, d - 1), "#fff1cf", 0, h - 1.5, -d / 2);
  k.add(
    "solid",
    G.ext(
      [
        [-w / 2, 0],
        [w / 2, 0],
        [0, 2.5],
      ],
      d - 0.6,
      0.05,
    ),
    "#ffc21f",
    0,
    h + 0.3,
    -d / 2,
  );
  for (const s of [-1, 1])
    k.box(
      Math.hypot(w / 2 + 0.5, 2.7),
      0.34,
      d + 0.7,
      "#ff5a4e",
      s * (w / 4 + 0.1),
      h + 1.72,
      -d / 2,
      0,
      0,
      -s * Math.atan2(2.5, w / 2),
    );
  k.add("lit", G.cyl(0.62, 0.62, 0.2, 28), "#ffe08a", 0, h + 1.25, -0.28, PI / 2);
  const cs = ["#ffc21f", "#ff7ab6", "#1fb8c4", "#6bcf8e", "#9c6bff", "#ff5a4e"];
  for (let r = 0; r < 3; r++) {
    k.box(w - 1.4, 0.16, 2, white, 0, 0.35 + r * 2, -2.6);
    for (const s of [-5.85, 5.85]) k.box(0.16, 6, 0.16, ink, s, 3, -1.7);
  }
  items.forEach((t, i) => {
    const r = Math.floor(i / 5),
      j = i % 5,
      bw = 2.05,
      bh = 1.45,
      bx = -4.6 + j * 2.3,
      by = 0.45 + (2 - r) * 2 + bh / 2;
    const c = cs[(i * 2 + r) % 6];
    k.box(bw, bh, 1.5, c, bx, by, -2.45);
    k.box(0.3, bh + 0.02, 1.52, white, bx - 0.72, by, -2.45);
    g.add(
      at(
        textPlane(1.42, 0.8, t, { bg: "#fff8ee", fg: "#262a55", font: "Onest", pad: Array.isArray(t) ? 0.1 : 0.26, emit: 0.25 }),
        bx + 0.22,
        by,
        -1.68,
      ),
    );
  });
  k.box(0.9, 0.9, 0.9, "#d9a066", -7.6, 0.45, 1.6);
  k.box(0.7, 0.7, 0.7, "#ff7ab6", -7.6, 1.25, 1.6, 0, 0.4);
  k.box(1.1, 0.8, 0.9, "#d9a066", 7.7, 0.4, 1.4);
  g.add(k.build());
  g.add(
    at(
      textPlane(w - 1, 1.15, "What I build with", { bg: "#2f62ff", fg: "#ffffff", font: "Unbounded", pad: 0.1 }),
      0,
      h - 0.92,
      0.35,
    ),
  );
  g.position.x = x;
  return g;
}

export function buildKiosk(x: number) {
  const g = new THREE.Group(),
    k = new Kit(),
    z = -1.6;
  k.add("solid", G.cyl(3.5, 3.6, 0.35, 40), white, 0, 0.17, z);
  k.add("solid", G.cyl(2.75, 2.75, 1.5, 40), "#19b58a", 0, 1.05, z);
  k.add("solid", G.cyl(3.05, 3.05, 0.22, 40), white, 0, 1.9, z);
  k.add("lit", G.cyl(2.3, 2.3, 0.1, 32), "#ffe7b5", 0, 5.05, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + 0.2;
    k.add("solid", G.cyl(0.1, 0.1, 3.3, 10), white, Math.cos(a) * 2.6, 3.5, z + Math.sin(a) * 2.6);
    k.add(
      "solid",
      G.box(0.9, 1, 0.1),
      ["#ff5a4e", "#ffc21f", "#2f62ff", "#ff7ab6"][i % 4],
      Math.cos(a + 0.4) * 2.72,
      1.05,
      z + Math.sin(a + 0.4) * 2.72,
      0,
      PI / 2 - a - 0.4,
      0,
    );
  }
  const n = 16;
  for (let i = 0; i < n; i++)
    k.add(
      "solid",
      new THREE.ConeGeometry(4, 2.1, 3, 1, false, (i / n) * PI * 2, (PI * 2) / n),
      i % 2 ? white : "#ff5a4e",
      0,
      6.15,
      z,
    );
  k.add("solid", G.cyl(4, 4, 0.16, 40), "#ff5a4e", 0, 5.12, z);
  person(k, -0.9, 1.25, z + 0.6, "#2f62ff", 1.25);
  person(k, 0.9, 1.25, z + 0.5, "#ff7ab6", 1.25);
  k.box(0.7, 0.5, 0.5, "#ffc21f", 1.7, 2.25, z + 1.6, 0, -0.4);
  k.box(0.9, 0.08, 0.6, "#ffffff", -1.4, 2.05, z + 1.9, 0, 0.3);
  g.add(k.build());
  const geo = new THREE.ExtrudeGeometry(font.generateShapes("?", 4.2), {
    depth: 1,
    bevelEnabled: true,
    bevelSize: 0.1,
    bevelThickness: 0.12,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -0.5);
  const mark = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: "#ffc21f", roughness: 0.34, emissive: "#ffb020", emissiveIntensity: 0.25 }),
  );
  mark.castShadow = true;
  at(mark, 0, 7.75, z);
  g.add(mark);
  g.position.x = x;
  return {
    g,
    tick: (t: number) => {
      mark.rotation.y = Math.sin(t * 0.9) * 0.6;
    },
  };
}

export function buildHouse(x: number) {
  const g = new THREE.Group(),
    k = new Kit(),
    w = 8.4,
    h = 5.6,
    d = 6.4;
  k.box(w, h, d, "#ff7ab6", 0, h / 2, -d / 2, 0, 0, 0, 0.12);
  k.box(w + 0.4, 0.4, d + 0.5, white, 0, 0.2, -d / 2);
  const tri: [number, number][] = [
    [-w / 2 - 0.1, 0],
    [w / 2 + 0.1, 0],
    [0, 4],
  ];
  k.add("solid", G.ext(tri, d - 0.2, 0.04), "#ff7ab6", 0, h, -d / 2);
  const sl = Math.hypot(w / 2 + 1, 4.4),
    an = Math.atan2(4.1, w / 2 + 0.35);
  for (const s of [-1, 1]) k.box(sl, 0.4, d + 1.4, "#3b45b8", s * (w / 4 + 0.22), h + 2.02, -d / 2 + 0.2, 0, 0, -s * an);
  k.box(0.95, 2.6, 0.95, "#ff5a4e", 2.6, h + 2.7, -4);
  k.box(1.2, 0.25, 1.2, white, 2.6, h + 4, -4);
  win(k, -2.5, 2.4, 0, 1.7, 1.7, { trim: white, shutter: "#3b45b8", flower: "#ffd21f" });
  win(k, 2.6, 2.4, 0, 1.6, 1.7, { trim: white, shutter: "#3b45b8", flower: "#ffd21f" });
  k.add("solid", G.cyl(0.85, 0.85, 0.2, 28), white, 0, h + 1.35, 0.05, PI / 2);
  k.add("lit", G.cyl(0.66, 0.66, 0.24, 28), "#ffd97a", 0, h + 1.35, 0.06, PI / 2);
  k.box(2.1, 3.3, 0.2, white, 0, 1.95, 0.06);
  k.add("lit", G.box(1.6, 2.9, 0.1), "#ffd98a", 0, 1.8, 0.14); // the warm hallway behind the door
  const leaf = new Kit();
  leaf.box(1.6, 2.9, 0.14, "#ffc21f", 0.8, 0, 0);
  leaf.add("lit", G.box(0.9, 0.8, 0.18), "#ffe9a8", 0.8, 0.7, 0);
  leaf.add("metal", G.sph(0.11, 10), "#fff", 1.35, -0.2, 0.12);
  const door = leaf.build();
  door.position.set(-0.8, 1.8, 0.27);
  g.add(door);
  k.box(2.9, 0.22, 1.5, "#3b45b8", 0, 3.75, 0.7, 0.18);
  k.add("lit", G.sph(0.2, 12), "#ffe9a8", 1.4, 3, 0.35);
  k.box(2.6, 0.24, 1.4, white, 0, 0.12, 0.8);
  k.box(1.15, 0.95, 1.05, "#2f62ff", 1.95, 0.48, 1.5, 0, -0.25);
  k.box(1.18, 0.98, 0.24, "#ffffff", 1.95, 0.48, 1.5, 0, -0.25);
  k.box(0.24, 0.98, 1.08, "#ffffff", 1.95, 0.48, 1.5, 0, -0.25);
  for (const s of [-1, 1]) k.add("solid", G.tor(0.2, 0.07, PI * 2, 18), "#ffc21f", 1.95 + s * 0.18, 1.12, 1.5, 0, -0.25, s * 0.5);
  for (const s of [-1, 1])
    for (let i = 0; i < 6; i++) {
      const px = s * (2 + i * 0.75);
      k.box(0.42, 0.62, 0.14, white, px, 0.33, 3.6);
      k.add("solid", G.cone(0.29, 0.28, 4), white, px, 0.77, 3.6, 0, PI / 4, 0, [1, 1, 0.4]);
      if (i < 5) k.box(0.8, 0.12, 0.08, white, px + s * 0.37, 0.42, 3.52);
    }
  k.box(0.14, 1.3, 0.14, "#8a5a3a", -1.75, 0.65, 4.2);
  k.box(0.9, 0.55, 0.5, "#2f62ff", -1.75, 1.5, 4.2);
  k.box(0.08, 0.5, 0.1, "#ff5a4e", -1.3, 1.85, 4.2);
  tree(k, -6.6, -1, 1.5, "pink");
  tree(k, 6.8, -1.4, 1.6, "green");
  g.add(k.build());
  g.position.x = x;
  return { g, door };
}

export function buildSky() {
  const u = {
    top: { value: new THREE.Color() },
    mid: { value: new THREE.Color() },
    low: { value: new THREE.Color() },
    night: { value: 0 },
    asp: { value: 1.6 },
    sun: { value: new THREE.Vector3(0.8, 0.7, 0.1) },
    sc: { value: new THREE.Color() },
    off: { value: 0 },
  };
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: u,
      vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,1.,1.);}",
      fragmentShader: `uniform vec3 top,mid,low,sun,sc;uniform float night,asp,off;varying vec2 v;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){vec3 c=mix(low,mid,smoothstep(.28,.66,v.y));c=mix(c,top,smoothstep(.58,1.05,v.y));
vec2 p=vec2((v.x-sun.x)*asp,v.y-sun.y);float d=length(p);c+=sc*(exp(-d*5.)*.35);c=mix(c,mix(sc,vec3(1.),.55),1.-smoothstep(sun.z,sun.z+.004,d));
vec2 g=vec2(v.x*asp+off,v.y)*46.;vec2 i=floor(g),f=fract(g)-.5;float s=h(i);vec2 o=vec2(h(i+3.),h(i+7.))*.6-.3;c+=night*smoothstep(.4,.7,v.y)*step(.86,s)*smoothstep(.09,.0,length(f-o))*vec3(1.,.95,.8);
gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = -10;
  return { m, u };
}
