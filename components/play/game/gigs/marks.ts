/**
 * Everything this part draws besides vehicles, in four draw calls: the light and the signs (one batch of quads, put
 * there again every frame), the speed cameras, and the arrows that turn above the hidden vehicles.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game } from "../types";
import { clamp01, TAU } from "../util";

const MOST = 96;
const GRID = 4;
const CELL = 256;

/** The drawings in the sheet. Panels are white on ink and take the colour they are given; decals are white on nothing. The targets of the speed cameras follow. */
export const ART = { wrench: 0, spray: 1, garage: 2, ticks: 3, bay: 4, booth: 5, chevrons: 6, slot: 7, speed: 8 } as const;

export interface Marks {
  halo(x: number, y: number, z: number, size: number, color: THREE.Color, strength: number): void;
  ring(x: number, z: number, radius: number, color: THREE.Color, strength: number): void;
  beam(x: number, z: number, width: number, height: number, color: THREE.Color, strength: number): void;
  /** A drawing on the ground: w across and d along the heading. */
  decal(x: number, z: number, w: number, d: number, heading: number, art: number, color: THREE.Color, strength: number): void;
  /** A panel that always faces the viewer. */
  sign(x: number, y: number, z: number, size: number, art: number, color: THREE.Color, alpha: number): void;
  /** A panel that hangs in the world, its face turned to the heading. */
  panel(x: number, y: number, z: number, size: number, heading: number, art: number, color: THREE.Color): void;
  arrow(x: number, y: number, z: number, turn: number): void;
  begin(): void;
  end(): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
attribute vec4 iPlace; // x, y, z, width
attribute vec4 iLight; // colour, strength
attribute vec4 iKind;  // kind, height, heading, drawing
varying vec2 vUv;
varying vec2 vCell;
varying vec4 vLight;
varying float vKind;
varying float vNear;
#include <fog_pars_vertex>
void main() {
  vUv = uv * 2.0 - 1.0;
  vLight = iLight;
  vKind = iKind.x;
  vCell = (vec2(mod(iKind.w, ${GRID}.0), ${GRID - 1}.0 - floor(iKind.w / ${GRID}.0)) + uv) / ${GRID}.0;
  vec2 ahead = vec2(sin(iKind.z), cos(iKind.z));
  vec2 left = vec2(ahead.y, -ahead.x);
  vec4 mvPosition;
  vNear = 1.0;
  if (iKind.x < 0.5) {
    mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
    mvPosition.xy += position.xy * iPlace.w * clamp(-mvPosition.z / 30.0, 1.0, 3.0);
  } else if (iKind.x < 1.5 || (iKind.x > 2.5 && iKind.x < 3.5)) {
    // flat on the ground: the top of the drawing lies ahead
    vec2 at = iPlace.xz - left * position.x * iPlace.w + ahead * position.y * iKind.y;
    mvPosition = viewMatrix * vec4(at.x, iPlace.y, at.y, 1.0);
  } else if (iKind.x < 2.5) {
    vec3 eye = cameraPosition - iPlace.xyz;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x) + vec3(0.0001, 0.0, 0.0));
    float far = clamp(length(eye) / 30.0, 1.0, 6.0);
    mvPosition = viewMatrix * vec4(iPlace.xyz + side * position.x * iPlace.w * far + vec3(0.0, uv.y * iKind.y, 0.0), 1.0);
    vNear = smoothstep(2.0, 12.0, -mvPosition.z);
  } else if (iKind.x < 4.5) {
    mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
    mvPosition.xy += position.xy * iPlace.w * clamp(-mvPosition.z / 26.0, 1.0, 2.4);
    vNear = smoothstep(2.0, 6.0, -mvPosition.z);
  } else {
    mvPosition = viewMatrix * vec4(iPlace.xyz + vec3(left.x, 0.0, left.y) * position.x * iPlace.w + vec3(0.0, position.y * iPlace.w, 0.0), 1.0);
  }
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uSheet;
uniform float uSolid;
uniform vec3 uInk;
varying vec2 vUv;
varying vec2 vCell;
varying vec4 vLight;
varying float vKind;
varying float vNear;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec3 light = vLight.rgb;
  float a;
  float solid = uSolid;
  if (vKind < 0.5) a = pow(max(0.0, 1.0 - length(vUv)), 2.4);
  else if (vKind < 1.5) {
    float r = length(vUv);
    float edge = 1.0 - r;
    a = smoothstep(0.0, 0.03, edge) * (1.0 - smoothstep(0.08, 0.13, edge)) + step(0.0, edge) * pow(r, 3.0) * 0.18;
  } else if (vKind < 2.5) a = pow(max(0.0, 1.0 - abs(vUv.x)), 2.2) * pow(1.0 - (vUv.y * 0.5 + 0.5), 1.5);
  else {
    vec4 art = texture2D(uSheet, vCell);
    a = art.a;
    if (vKind > 3.5) {
      // the drawing glows in the colour it was given; its panel stays dark, and so does the back of it
      float lit = gl_FrontFacing || vKind < 4.5 ? smoothstep(0.1, 0.75, art.r / max(0.01, art.a)) : 0.0;
      light = mix(uInk, light, lit);
      solid = 1.0;
    }
  }
  a *= vLight.a * vNear;
  #ifdef USE_FOG
    float veil = smoothstep(fogNear, fogFar, vFogDepth);
    if (vKind > 3.5) light = mix(light, fogColor, veil);
    else a *= 1.0 - veil * 0.85;
  #endif
  if (a < 0.004) discard;
  gl_FragColor = vec4(light * a, min(1.0, a * solid));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ------------------------------------------------------------- the drawings */

function sheet(display: string, targets: readonly number[]) {
  const [canvas, c] = canvas2d(CELL * GRID, CELL * GRID);
  const at = (cell: number, draw: () => void) => {
    c.save();
    c.translate((cell % GRID) * CELL + CELL / 2, Math.floor(cell / GRID) * CELL + CELL / 2);
    c.lineJoin = c.lineCap = "round";
    c.fillStyle = c.strokeStyle = "#fff";
    draw();
    c.restore();
  };
  const poly = (...p: number[]) => {
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.closePath();
  };
  /** The game's plate: a square with two corners cut. */
  const plate = (w: number, h: number, cut: number) => poly(-w + cut, -h, w, -h, w, h - cut, w - cut, h, -w, h, -w, -h + cut);
  const panel = (cell: number, draw: () => void) =>
    at(cell, () => {
      plate(112, 112, 34);
      c.fillStyle = "#000";
      c.fill();
      c.lineWidth = 11;
      c.stroke();
      c.fillStyle = "#fff";
      draw();
    });
  const wrench = (s: number) => {
    c.save();
    c.rotate(Math.PI / 4);
    c.scale(s, s);
    c.lineCap = "butt";
    c.lineWidth = 24;
    c.beginPath();
    c.moveTo(0, -26);
    c.lineTo(0, 62);
    c.stroke();
    c.beginPath();
    c.arc(0, 62, 12, 0, TAU);
    c.fill();
    // the open jaw
    c.lineWidth = 21;
    c.beginPath();
    c.arc(0, -46, 25, -Math.PI / 2 + 0.72, Math.PI * 1.5 - 0.72);
    c.stroke();
    c.restore();
  };
  const can = (s: number) => {
    c.save();
    c.scale(s, s);
    c.beginPath();
    c.roundRect(-14, -22, 56, 88, 9);
    c.fill();
    c.beginPath();
    c.roundRect(-4, -42, 36, 16, 5);
    c.fill();
    c.fillRect(5, -60, 18, 14);
    for (const [x, y, r] of [
      [-18, -54, 7],
      [-38, -66, 8],
      [-40, -44, 8],
      [-62, -78, 9],
      [-64, -54, 9],
      [-62, -30, 9],
    ]) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
    c.restore();
  };
  panel(ART.wrench, () => wrench(0.98));
  panel(ART.spray, () => can(0.98));
  panel(ART.garage, () => {
    // a car seen from the front
    poly(-44, -12, -30, -54, 30, -54, 44, -12);
    c.fill();
    c.beginPath();
    c.roundRect(-66, -14, 132, 50, 12);
    c.fill();
    c.fillRect(-58, 32, 26, 26);
    c.fillRect(32, 32, 26, 26);
    c.fillStyle = "#000";
    poly(-32, -16, -23, -43, 23, -43, 32, -16);
    c.fill();
    for (const x of [-46, 46]) {
      c.beginPath();
      c.arc(x, 10, 10, 0, TAU);
      c.fill();
    }
    c.fillRect(-22, 6, 44, 9);
  });
  // the marks on the road before a speed camera
  at(ART.ticks, () => {
    for (let i = 0; i < 9; i++) {
      c.globalAlpha = 1 - i * 0.085;
      c.fillRect(-112, -118 + i * 27, i % 3 === 0 ? 224 : 46, 9);
      if (i % 3) c.fillRect(66, -118 + i * 27, 46, 9);
    }
  });
  const frame = (w: number, h: number, cut: number) => {
    c.globalAlpha = 0.1;
    plate(w, h, cut);
    c.fill();
    c.globalAlpha = 1;
    c.lineWidth = 9;
    c.stroke();
  };
  at(ART.bay, () => {
    frame(114, 114, 26);
    c.globalAlpha = 0.85;
    wrench(0.9);
    c.globalAlpha = 0.5;
    for (const y of [-96, 84]) for (let x = -84; x <= 74; x += 26) {
      poly(x, y + 12, x + 12, y, x + 22, y, x + 10, y + 12);
      c.fill();
    }
  });
  const chevron = (y: number, w: number, h: number, t: number) => {
    poly(-w, y + h, 0, y, w, y + h, w, y + h + t, 0, y + t, -w, y + h + t);
    c.fill();
  };
  at(ART.booth, () => {
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = 1 - i * 0.28;
      chevron(-112 + i * 48, 92, 46, 26);
    }
    c.globalAlpha = 0.9;
    c.translate(8, 66);
    can(0.55);
  });
  at(ART.chevrons, () => {
    for (let i = 0; i < 4; i++) {
      c.globalAlpha = 1 - i * 0.22;
      chevron(-118 + i * 56, 100, 42, 24);
    }
  });
  at(ART.slot, () => {
    c.globalAlpha = 0.08;
    plate(112, 116, 20);
    c.fill();
    c.globalAlpha = 0.9;
    c.lineWidth = 7;
    // corners only, so that a row of slots does not turn into a cage
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      c.beginPath();
      c.moveTo(sx * 110, sy * 66);
      c.lineTo(sx * 110, sy * 114);
      c.lineTo(sx * 48, sy * 114);
      c.stroke();
    }
  });
  targets.forEach((kmh, i) =>
    panel(ART.speed + i, () => {
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `900 96px ${display}`;
      c.fillText(String(kmh), 0, -14, 184);
      c.font = `800 38px ${display}`;
      c.fillText("KM/H", 0, 62, 150);
    }),
  );
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/* ------------------------------------------------------------- the shapes */

/** A box in one colour, for a mesh coloured by vertex. */
function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, turn = 0) {
  return paint(new THREE.BoxGeometry(w, h, d).rotateX(turn).translate(x, y, z), color);
}
const tint = new THREE.Color();
function paint(geo: THREE.BufferGeometry, color: string) {
  tint.set(color);
  const n = geo.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tint.toArray(a, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo;
}
function joined(parts: THREE.BufferGeometry[]) {
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return geo;
}

/** Just in front of the lens of a camera, in its own space: the arm reaches over the lane, which lies to the right of the post. */
export const LENS = { x: -3.3, y: 5.05, z: -0.74 };
/** Where its panel hangs, and how big it is. */
export const PLATE = { x: -1.35, y: 6.55, z: -0.16, size: 1.9 };

/** A speed camera: a post on the pavement, an arm over the lane, a white head that looks at who is coming (-Z). */
function cameraShape() {
  const dark = "#232a44";
  const pale = "#eef0f8";
  const parts = [
    box(0, 0.16, 0, 0.62, 0.32, 0.62, "#3a4260"),
    box(0, 2.85, 0, 0.2, 5.7, 0.2, dark),
    box(0, 1.15, 0, 0.23, 0.34, 0.23, PALETTE.sun),
    box(0, 1.62, 0, 0.23, 0.16, 0.23, PALETTE.sun),
    box(-1.72, 5.62, 0, 3.6, 0.16, 0.18, dark),
    box(-0.55, 5.25, 0, 0.1, 0.95, 0.1, dark),
    // the two stays of the panel
    box(PLATE.x - 0.5, 5.8, 0, 0.07, 0.5, 0.07, dark),
    box(PLATE.x + 0.5, 5.8, 0, 0.07, 0.5, 0.07, dark),
    box(PLATE.x, PLATE.y, -0.02, 1.7, 1.66, 0.14, dark),
    // the head, its hood and its collar
    box(LENS.x, 5.32, 0, 0.16, 0.5, 0.16, dark),
    box(LENS.x, LENS.y, 0.02, 0.72, 0.56, 1.02, pale),
    box(LENS.x, LENS.y + 0.34, -0.14, 0.86, 0.08, 1.36, PALETTE.sun),
    box(LENS.x, LENS.y - 0.02, 0.56, 0.5, 0.34, 0.1, dark),
    paint(new THREE.CylinderGeometry(0.24, 0.27, 0.22, 16).rotateX(Math.PI / 2).translate(LENS.x, LENS.y, -0.56), dark),
    // the flash beside it
    box(LENS.x + 0.66, LENS.y, -0.2, 0.5, 0.42, 0.34, dark),
    box(LENS.x + 0.66, LENS.y, -0.39, 0.42, 0.34, 0.05, pale),
  ];
  return joined(parts);
}

/** A fat arrow that points down. */
function arrowShape() {
  const outline = [0, -0.75, 0.72, 0.05, 0.3, 0.05, 0.3, 0.75, -0.3, 0.75, -0.3, 0.05, -0.72, 0.05];
  const points: THREE.Vector2[] = [];
  for (let i = 0; i < outline.length; i += 2) points.push(new THREE.Vector2(outline[i], outline[i + 1]));
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: 0.26, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 2 }).translate(0, 0, -0.13);
}

/* ---------------------------------------------------------------- the batch */

export function createMarks(g: Game, display: string, cameras: readonly { x: number; z: number; heading: number; target: number }[], arrows: number): Marks {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position);
  geo.setAttribute("uv", quad.attributes.uv);
  const attribute = (name: string) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  };
  const place = attribute("iPlace");
  const light = attribute("iLight");
  const kind = attribute("iKind");
  geo.instanceCount = 0;
  const texture = sheet(
    display,
    cameras.map((c) => c.target),
  );
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSolid: { value: 0.3 }, uSheet: { value: null }, uInk: { value: new THREE.Color(PALETTE.ink) } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.uniforms.uSheet.value = texture;
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "gigs marks";
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;

  const shape = cameraShape();
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 });
  const posts = new THREE.InstancedMesh(shape, metal, Math.max(1, cameras.length));
  posts.name = "gigs cameras";
  posts.castShadow = g.quality.shadows;
  posts.receiveShadow = true;
  const m = new THREE.Matrix4();
  cameras.forEach((c, i) => posts.setMatrixAt(i, m.makeRotationY(c.heading).setPosition(c.x, 0, c.z)));
  posts.count = cameras.length;
  posts.computeBoundingSphere();

  const arrowGeo = arrowShape();
  const arrowMat = new THREE.MeshStandardMaterial({ color: "#7a4a00", emissive: PALETTE.sun, emissiveIntensity: 1.5, roughness: 0.35, metalness: 0.1 });
  const turning = new THREE.InstancedMesh(arrowGeo, arrowMat, arrows);
  turning.name = "gigs arrows";
  turning.frustumCulled = false;
  turning.count = 0;
  turning.visible = false;
  g.scene.add(mesh, posts, turning);

  let n = 0;
  let pointers = 0;
  const put = (k: number, x: number, y: number, z: number, w: number, h: number, heading: number, art: number, color: THREE.Color, strength: number) => {
    if (n >= MOST || strength <= 0.004) return;
    place.setXYZW(n, x, y, z, w);
    light.setXYZW(n, color.r, color.g, color.b, strength);
    kind.setXYZW(n, k, h, heading, art);
    n++;
  };
  return {
    halo: (x, y, z, size, color, strength) => put(0, x, y, z, size, 0, 0, 0, color, strength),
    ring: (x, z, radius, color, strength) => put(1, x, 0.05, z, radius, radius, 0, 0, color, strength),
    beam: (x, z, width, height, color, strength) => put(2, x, 0.05, z, width, height, 0, 0, color, strength),
    decal: (x, z, w, d, heading, art, color, strength) => put(3, x, 0.045, z, w / 2, d / 2, heading, art, color, strength),
    sign: (x, y, z, size, art, color, alpha) => put(4, x, y, z, size / 2, 0, 0, art, color, alpha),
    panel: (x, y, z, size, heading, art, color) => put(5, x, y, z, size / 2, 0, heading, art, color, 1),
    arrow(x, y, z, turn) {
      if (pointers >= arrows) return;
      turning.setMatrixAt(pointers++, m.makeRotationY(turn).setPosition(x, y, z));
    },
    begin() {
      n = pointers = 0;
    },
    end() {
      material.uniforms.uSolid.value = 0.85 - 0.65 * clamp01(g.env.night);
      geo.instanceCount = n;
      mesh.visible = n > 0;
      if (n) place.needsUpdate = light.needsUpdate = kind.needsUpdate = true;
      turning.count = pointers;
      turning.visible = pointers > 0;
      if (pointers) turning.instanceMatrix.needsUpdate = true;
      posts.castShadow = g.quality.shadows;
    },
    dispose() {
      g.scene.remove(mesh, posts, turning);
      posts.dispose();
      turning.dispose();
      for (const d of [quad, geo, material, texture, shape, metal, arrowGeo, arrowMat]) d.dispose();
    },
  };
}
