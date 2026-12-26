import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

type Geo = THREE.BufferGeometry;
const cache = new Map<string, Geo>();
const memo = (k: string, f: () => Geo): Geo => {
  let g = cache.get(k);
  if (!g) cache.set(k, (g = f()));
  return g;
};

// Rounded boxes of every size share one template: each vertex sits at a corner, pushed out along its normal by the radius.
const templates = new Map<number, { corner: Float32Array; normal: Float32Array }>();
function roundedBox(w: number, h: number, d: number, segments: number, radius: number) {
  let t = templates.get(segments);
  if (!t) {
    const g = new RoundedBoxGeometry(1, 1, 1, segments, 0.25);
    const normal = g.attributes.normal.array as Float32Array;
    t = { normal, corner: g.attributes.position.array.map((v, i) => Math.sign(v - normal[i] * 0.25)) as Float32Array };
    templates.set(segments, t);
  }
  const inner = [w / 2 - radius, h / 2 - radius, d / 2 - radius];
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(
      t.corner.map((c, i) => c * inner[i % 3] + t.normal[i] * radius),
      3,
    ),
  );
  g.setAttribute("normal", new THREE.BufferAttribute(t.normal, 3));
  return g;
}

// Shape helpers. Sizes are in metres, roughly.
export const G = {
  box: (w: number, h: number, d: number, r = 0.07, s = 1) => {
    const m = Math.min(w, h, d) * 0.49;
    return memo(`b${[w, h, d, r, s].map((n) => +n.toFixed(3))}`, () => roundedBox(w, h, d, s, Math.min(r, m)));
  },
  cyl: (a: number, b: number, h: number, n = 20, open = false) =>
    memo(`c${[a, b, h, n, open]}`, () => new THREE.CylinderGeometry(a, b, h, n, 1, open)),
  sph: (r: number, n = 16) => memo(`s${r},${n}`, () => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7))),
  tor: (r: number, t: number, a = Math.PI * 2, n = 32) => memo(`t${[r, t, a, n]}`, () => new THREE.TorusGeometry(r, t, 10, n, a)),
  cap: (r: number, h: number) => memo(`p${r},${h}`, () => new THREE.CapsuleGeometry(r, h, 6, 14)),
  cone: (r: number, h: number, n = 18) => memo(`o${[r, h, n]}`, () => new THREE.ConeGeometry(r, h, n)),
  ext: (pts: THREE.Shape | [number, number][], depth: number, bevel = 0.08, curve = 8): Geo => {
    const s = pts instanceof THREE.Shape ? pts : new THREE.Shape(pts.map((p) => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 3,
      curveSegments: curve,
    });
    g.translate(0, 0, -depth / 2);
    return g;
  },
};

// Shared materials. `glow` rises from day to night, so windows, lamps and shop interiors switch on together.
export const glow = { value: 0 };
const lit = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
lit.onBeforeCompile = (s) => {
  s.uniforms.uGlow = glow;
  s.fragmentShader = s.fragmentShader
    .replace("void main() {", "uniform float uGlow;\nvoid main() {")
    .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * uGlow * 0.62;");
};
const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.1 });
glass.onBeforeCompile = (s) => {
  s.uniforms.uGlow = glow;
  s.fragmentShader = s.fragmentShader
    .replace("void main() {", "uniform float uGlow;\nvoid main() {")
    .replace(
      "#include <emissivemap_fragment>",
      "float on = step(0.5, fract(vColor.r * 91.7 + vColor.g * 37.3));\ntotalEmissiveRadiance += vec3(1.0,0.66,0.24) * uGlow * (0.1 + 0.62 * on);\ndiffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, clamp(uGlow, 0.0, 1.0));",
    );
};
export type Mat = "solid" | "gloss" | "metal" | "lit" | "glass" | "lens" | "gem";
export const M: Record<Mat, THREE.MeshStandardMaterial> = {
  solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 }),
  gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.15 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.75 }),
  lit,
  glass,
  lens: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.55 }),
  gem: new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.05,
    metalness: 0.2,
    flatShading: true,
    emissive: "#2a9dff",
    emissiveIntensity: 0.35,
  }),
};
const col = new THREE.Color(),
  q = new THREE.Quaternion(),
  eu = new THREE.Euler(),
  v1 = new THREE.Vector3(),
  v2 = new THREE.Vector3();

// Seeded, so the town looks the same on every visit.
let seed = 1;
export const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
export const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
let rested = 0;
/** Lets the browser handle input between building steps, so loading never blocks scrolling. */
export const pause = async () => {
  if (performance.now() - rested < 6) return;
  await new Promise<void>((r) => setTimeout(r, 0));
  rested = performance.now();
};

type Part = { geo: Geo; at: THREE.Matrix4; r: number; g: number; b: number };
// Collects many small shapes and merges them into one mesh per material, so a whole shop costs a handful of draw calls.
export class Kit {
  private parts: Partial<Record<Mat, Part[]>> = {};
  add(mat: Mat, geo: Geo, color: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) {
    if (Array.isArray(s)) v2.set(...s);
    else v2.setScalar(s);
    col.set(color);
    if (mat === "glass") col.offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    const at = new THREE.Matrix4().compose(v1.set(x, y, z), q.setFromEuler(eu.set(rx, ry, rz)), v2);
    (this.parts[mat] ||= []).push({ geo, at, r: col.r, g: col.g, b: col.b });
    return this;
  }
  box(w: number, h: number, d: number, c: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, r?: number) {
    return this.add("solid", G.box(w, h, d, r), c, x, y, z, rx, ry, rz);
  }
  /** Places everything from another kit, as one piece. */
  addKit(other: Kit, x: number, y: number, z: number, s = 1) {
    const move = new THREE.Matrix4().makeTranslation(x, y, z).scale(v2.setScalar(s));
    for (const [m, list] of Object.entries(other.parts) as [Mat, Part[]][])
      (this.parts[m] ||= []).push(...list.map((p) => ({ ...p, at: p.at.premultiply(move) })));
  }
  build(shadow = true) {
    const g = new THREE.Group();
    for (const [m, list] of Object.entries(this.parts) as [Mat, Part[]][]) {
      const mesh = new THREE.Mesh(merge(list, m === "solid"), M[m]);
      mesh.castShadow = shadow && m !== "lens";
      mesh.receiveShadow = m !== "lens";
      g.add(mesh);
    }
    this.parts = {};
    return g;
  }
}

const turn = new THREE.Matrix3();
/** One geometry from many parts. `ground` darkens the lowest metre a little, like soft contact shadow. */
function merge(list: Part[], ground: boolean) {
  let vertices = 0,
    indices = 0;
  for (const { geo } of list) {
    vertices += geo.attributes.position.count;
    indices += geo.index?.count ?? geo.attributes.position.count;
  }
  const pos = new Float32Array(vertices * 3),
    nor = new Float32Array(vertices * 3),
    rgb = new Float32Array(vertices * 3),
    idx = new Uint32Array(indices);
  let v = 0,
    n = 0;
  for (const { geo, at, r, g, b } of list) {
    const p = geo.attributes.position.array,
      o = geo.attributes.normal.array,
      e = at.elements,
      t = turn.getNormalMatrix(at).elements,
      first = v / 3;
    for (let i = 0; i < p.length; i += 3, v += 3) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2],
        a = o[i],
        c = o[i + 1],
        d = o[i + 2];
      pos[v] = e[0] * x + e[4] * y + e[8] * z + e[12];
      const up = (pos[v + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]);
      pos[v + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = t[0] * a + t[3] * c + t[6] * d,
        ny = t[1] * a + t[4] * c + t[7] * d,
        nz = t[2] * a + t[5] * c + t[8] * d,
        l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      nor[v] = nx * l;
      nor[v + 1] = ny * l;
      nor[v + 2] = nz * l;
      const k = ground && up < 1.3 ? 0.8 + (0.2 * Math.max(0, up)) / 1.3 : 1;
      rgb[v] = r * k;
      rgb[v + 1] = g * k;
      rgb[v + 2] = b * k;
    }
    if (geo.index) for (const i of geo.index.array) idx[n++] = first + i;
    else for (let i = 0; i < p.length / 3; i++) idx[n++] = first + i;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export const at = <T extends THREE.Object3D>(g: T, x = 0, y = 0, z = 0): T => {
  g.position.set(x, y, z);
  return g;
};

type TextStyle = { bg: string; fg: string; font: string; pad?: number; emit?: number };
/** Canvas font names; the scene replaces the two site fonts with the names next/font gives them. */
export const family: Record<string, string> = {};
const signs: THREE.MeshStandardMaterial[] = [];
export const lightSigns = (g: number) =>
  signs.forEach((m) => {
    m.emissiveIntensity = g * 0.5 * m.userData.emit;
  });
export const resetKit = () => {
  seed = 1;
  signs.length = 0;
};

export function textPlane(w: number, h: number, text: string | string[], { bg, fg, font, pad = 0.1, emit = 1 }: TextStyle) {
  const W = 1024,
    H = Math.round((W * h) / w),
    c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d")!,
    lines = Array.isArray(text) ? text : [text],
    face = family[font] ?? `"${font}"`,
    lh = (H * (1 - 2 * pad)) / lines.length;
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  x.fillStyle = fg;
  x.textAlign = "center";
  x.textBaseline = "middle";
  lines.forEach((l, i) => {
    let fs = lh * 0.98;
    x.font = `800 ${fs}px ${face}`;
    const tw = x.measureText(l).width;
    if (tw > W * 0.9) {
      fs *= (W * 0.9) / tw;
      x.font = `800 ${fs}px ${face}`;
    }
    x.fillText(l, W / 2, H * pad + lh * (i + 0.5) + fs * 0.04);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: "#fff", emissiveIntensity: 0, roughness: 0.6 });
  m.userData.emit = emit;
  signs.push(m);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.receiveShadow = true;
  return mesh;
}
