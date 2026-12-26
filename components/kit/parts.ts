import * as THREE from "three";
import { Font, type FontData } from "three/examples/jsm/loaders/FontLoader.js";
import letters from "./letters.json";

/** How a part looks once it is painted: roughness, metalness, and how much it lights up. */
const finishes = {
  matte: [0.55, 0, 0],
  satin: [0.4, 0, 0],
  gloss: [0.16, 0, 0],
  metal: [0.2, 0.85, 0],
  glow: [0.5, 0, 1],
  gem: [0.04, 0.1, 0.35],
  clear: [0.04, 0, 0.1],
} as const;
type Finish = keyof typeof finishes;
type Shape = { geo: THREE.BufferGeometry; at: THREE.Matrix4; color: THREE.Color; finish: Finish };

const q = new THREE.Quaternion(),
  e = new THREE.Euler(),
  p = new THREE.Vector3(),
  s3 = new THREE.Vector3();

/** One plastic part. It can be made of several shapes, but it comes off the frame and clicks into place as one. */
export class Piece {
  shapes: Shape[] = [];
  constructor(
    readonly step: number,
    readonly id: string,
  ) {}
  add(
    finish: Finish,
    geo: THREE.BufferGeometry,
    color: string,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    s: number | [number, number, number] = 1,
  ) {
    if (Array.isArray(s)) s3.set(...s);
    else s3.setScalar(s);
    const at = new THREE.Matrix4().compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s3);
    this.shapes.push({ geo, at, color: new THREE.Color(color), finish });
    return this;
  }
  get clear() {
    return this.shapes.some((s) => s.finish === "clear");
  }
}

/** What a finished model may do with its parts, in the model's own units. */
export type Live = {
  t: number;
  /** how far the building has got, measured like the scrolling, and the point at which each step is complete */
  q: number;
  ends: number[];
  /** 0 to 1: rises after the last part clicks in */
  on: number;
  move(id: string, x: number, y: number, z: number): void;
  turn(id: string, pivot: [number, number, number], axis: "x" | "y" | "z", angle: number): void;
};
export class Model {
  pieces: Piece[] = [];
  live?: (l: Live) => void;
  /** resting angles of the finished model */
  pose: [number, number] = [0.12, -0.45];
  piece(step: number, id: string) {
    const x = new Piece(step, id);
    this.pieces.push(x);
    return x;
  }
}

const nm = new THREE.Matrix3(),
  v = new THREE.Vector3(),
  n = new THREE.Vector3();
/** Merges shapes into one geometry that carries each shape's colour and finish. */
export function merge(shapes: Shape[], center = true) {
  let vertices = 0,
    indices = 0;
  for (const { geo } of shapes) {
    vertices += geo.attributes.position.count;
    indices += geo.index?.count ?? geo.attributes.position.count;
  }
  const pos = new Float32Array(vertices * 3),
    nor = new Float32Array(vertices * 3),
    rgb = new Float32Array(vertices * 3),
    fin = new Float32Array(vertices * 4),
    idx = new Uint32Array(indices);
  let i = 0,
    k = 0;
  for (const { geo, at, color, finish } of shapes) {
    const from = i,
      P = geo.attributes.position,
      N = geo.attributes.normal;
    nm.getNormalMatrix(at);
    for (let j = 0; j < P.count; j++, i++) {
      v.fromBufferAttribute(P, j)
        .applyMatrix4(at)
        .toArray(pos, i * 3);
      n.fromBufferAttribute(N, j)
        .applyMatrix3(nm)
        .normalize()
        .toArray(nor, i * 3);
      color.toArray(rgb, i * 3);
      fin.set(finishes[finish], i * 4);
    }
    if (geo.index) for (const x of geo.index.array) idx[k++] = from + x;
    else for (let j = 0; j < P.count; j++) idx[k++] = from + j;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  g.setAttribute("fin", new THREE.BufferAttribute(fin, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  const b = g.boundingBox!,
    size = b.getSize(new THREE.Vector3()),
    mid = b.getCenter(new THREE.Vector3());
  // paint climbs each part from its lowest point to its highest
  for (let j = 0; j < vertices; j++) fin[j * 4 + 3] = (pos[j * 3 + 1] - b.min.y) / (size.y || 1);
  if (center) g.translate(-mid.x, -mid.y, -mid.z);
  return { geo: g, size, mid };
}

/** Bare plastic that can be painted: `paint` runs from 0 to 1, `light` switches on lamps. */
export function plastic(color: string, clear = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: clear });
  const u = { paint: { value: 0 }, light: { value: 0 }, bare: { value: new THREE.Color(color) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPaint: u.paint, uLight: u.light, uBare: u.bare });
    s.vertexShader = s.vertexShader
      .replace("void main() {", "attribute vec4 fin;\nvarying vec4 vFin;\nvoid main() {\nvFin = fin;")
      .trim();
    s.fragmentShader = s.fragmentShader
      .replace(
        "void main() {",
        "uniform float uPaint;\nuniform float uLight;\nuniform vec3 uBare;\nvarying vec4 vFin;\nvoid main() {\nfloat wet = smoothstep(vFin.w - 0.04, vFin.w + 0.04, uPaint * 1.1 - 0.05);",
      )
      .replace("#include <color_fragment>", "diffuseColor.rgb = mix(uBare, vColor.rgb, wet);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.44, vFin.x, wet);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFin.y * wet;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vFin.z * uLight * wet;")
      // The room is mirrored strongly in metal and plainly in gloss paint. Plain plastic mirrors it only along its
      // edges, where the surface turns away from the eye, so a painted face keeps the full colour of its paint.
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\nfloat rim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 3.0 );\nreflectedLight.indirectSpecular *= mix( mix( mix( 0.03, 0.6, rim ), 1.0, smoothstep( 0.35, 0.15, roughnessFactor ) ), 2.2, metalnessFactor );",
      );
  };
  return { m, u };
}

const font = new Font(letters as unknown as FontData);
const glyphs = new Map<string, THREE.BufferGeometry>();
/** Solid letters or numbers, `size` units per em, centred on their own middle. */
export function glyph(char: string, size: number, depth: number, bevel = 0.05) {
  const key = [char, size, depth, bevel].join();
  let g = glyphs.get(key);
  if (!g) {
    g = new THREE.ExtrudeGeometry(font.generateShapes(char, size), {
      depth,
      bevelEnabled: bevel > 0,
      bevelSize: bevel * 0.7,
      bevelThickness: bevel,
      bevelSegments: 3,
      curveSegments: 10,
    });
    g.center();
    glyphs.set(key, g);
  }
  return g;
}

export const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
