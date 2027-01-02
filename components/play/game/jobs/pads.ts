/**
 * The start pads: a dark disc on the ground with a lit icon, and above it a chamfered sign with the job's name that
 * always faces the viewer. Every icon and sign is drawn once into one picture, so all pads are one draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game } from "../types";
import { clamp01, damp } from "../util";
import { instanced, instancedFrom } from "./rings";

export type PadIcon = "loop" | "leap" | "weave" | "cup" | "climb" | "lift" | "parcel" | "test";
export interface Pad {
  show(on: boolean): void;
  /** The second line of the sign, and the medal beside it (0 none, 1 bronze, 2 silver, 3 gold). */
  write(sub: string, medal: number): void;
}
export interface Pads {
  add(x: number, z: number, icon: PadIcon, title: string): Pad;
  update(dt: number): void;
  dispose(): void;
}

const MOST = 8;
const SIZE = 1024;
const MEDALS = ["", "#e08a4a", "#dfe7ff", "#ffcf3a"];

const VERTEX = /* glsl */ `
attribute float aPart;
attribute vec3 iAt;
/** which pad's pictures, and how much of it shows */
attribute vec2 iLook;
uniform float uTime;
varying vec2 vUv;
varying float vPart;
varying float vShow;
varying vec2 vSpot;
varying float vNear;
#include <fog_pars_vertex>
void main() {
  vPart = aPart;
  vShow = iLook.y;
  vSpot = aPart < 0.5 ? position.xz : position.xy;
  vec4 mvPosition;
  vec2 cell = vec2(mod(iLook.x, 4.0), floor(iLook.x / 4.0));
  if (aPart < 0.5) {
    vUv = vec2((cell.x + uv.x) * 0.25, 1.0 - (cell.y + 1.0 - uv.y) * 0.25);
    mvPosition = viewMatrix * vec4(iAt + position * 3.1, 1.0);
  } else {
    vec2 half_ = vec2(mod(iLook.x, 2.0), floor(iLook.x / 2.0));
    vUv = vec2((half_.x + uv.x) * 0.5, 0.5 - (half_.y + 1.0 - uv.y) * 0.125);
    float away = distance(cameraPosition, iAt);
    float size = clamp(away / 24.0, 1.0, 3.4) * (0.6 + 0.4 * iLook.y);
    vec3 up = iAt + vec3(0.0, 3.1 + size * 0.8 + sin(uTime * 1.7 + iLook.x) * 0.1, 0.0);
    mvPosition = viewMatrix * vec4(up, 1.0);
    mvPosition.xy += position.xy * vec2(4.6, 1.15) * size;
  }
  vNear = smoothstep(0.5, 2.5, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
varying float vPart;
varying float vShow;
varying vec2 vSpot;
varying float vNear;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  vec3 col = t.rgb;
  float lit = max(col.r, max(col.g, col.b));
  // what is painted bright is light: it feeds the bloom, the ink does not
  col *= 1.0 + (vPart < 0.5 ? 1.1 : 0.15) * smoothstep(0.5, 0.9, lit);
  if (vPart < 0.5) {
    float r = length(vSpot);
    float wave = fract(uTime * 0.4 - r * 0.7);
    col += uColor * smoothstep(0.86, 1.0, wave) * 0.5 * smoothstep(0.1, 0.5, r) * step(r, 0.97);
  }
  gl_FragColor = vec4(col, t.a * vShow * vNear);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

type Pen = CanvasRenderingContext2D;
const path = (c: Pen, points: readonly (readonly [number, number])[], close = false) => {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (close) c.closePath();
};
/** Each icon fills a square from -1 to 1. */
const ICONS: Record<PadIcon, (c: Pen) => void> = {
  loop(c) {
    c.beginPath();
    c.arc(0, 0, 0.62, -0.9, Math.PI * 1.35);
    c.stroke();
    path(c, [[0.06, -0.98], [0.62, -0.62], [0.2, -0.12]], true);
    c.fill();
  },
  leap(c) {
    path(c, [[-0.95, 0.72], [-0.1, 0.72], [-0.1, 0.1]], true);
    c.fill();
    c.setLineDash([0.2, 0.2]);
    c.beginPath();
    c.arc(0.22, 0.42, 0.72, Math.PI * 1.18, Math.PI * 1.95);
    c.stroke();
    c.setLineDash([]);
    path(c, [[0.62, 0.72], [0.98, 0.72], [0.98, 0.3]], true);
    c.fill();
  },
  weave(c) {
    c.beginPath();
    c.moveTo(-0.1, 0.95);
    c.bezierCurveTo(1.3, 0.5, -1.3, -0.2, 0.1, -0.75);
    c.stroke();
    path(c, [[-0.25, -0.55], [0.42, -1], [0.36, -0.28]], true);
    c.fill();
    for (const [x, y] of [[-0.62, 0.35], [0.66, -0.2]]) {
      path(c, [[x - 0.24, y + 0.26], [x + 0.24, y + 0.26], [x, y - 0.34]], true);
      c.fill();
    }
  },
  cup(c) {
    path(c, [[-0.5, -0.8], [0.5, -0.8], [0.42, 0], [0, 0.36], [-0.42, 0]], true);
    c.fill();
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(s * 0.56, -0.42, 0.27, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillRect(-0.1, 0.25, 0.2, 0.4);
    c.fillRect(-0.45, 0.62, 0.9, 0.2);
  },
  climb(c) {
    path(c, [[-0.95, 0.8], [-0.95, 0.35], [-0.45, 0.35], [-0.45, -0.1], [0.05, -0.1], [0.05, -0.55], [0.95, -0.55], [0.95, 0.8]], true);
    c.fill();
    path(c, [[-0.72, -0.3], [-0.2, -0.86], [-0.16, -0.44]], false);
    c.stroke();
  },
  lift(c) {
    path(c, [[-0.9, 0.5], [-0.9, 0.05], [-0.55, -0.02], [-0.32, -0.42], [0.36, -0.42], [0.62, -0.02], [0.92, 0.08], [0.92, 0.5]], true);
    c.fill();
    c.fillRect(-0.24, -0.76, 0.48, 0.22);
    for (const x of [-0.5, 0.52]) {
      c.beginPath();
      c.arc(x, 0.55, 0.2, 0, Math.PI * 2);
      c.fill();
    }
  },
  parcel(c) {
    path(c, [[0, -0.85], [0.82, -0.42], [0.82, 0.45], [0, 0.88], [-0.82, 0.45], [-0.82, -0.42]], true);
    c.stroke();
    path(c, [[-0.82, -0.42], [0, 0], [0.82, -0.42]]);
    c.stroke();
    path(c, [[0, 0], [0, 0.88]]);
    c.stroke();
  },
  test(c) {
    path(c, [[-0.17, -0.85], [0.17, -0.85], [0.6, 0.6], [-0.6, 0.6]], true);
    c.fill();
    c.fillRect(-0.85, 0.66, 1.7, 0.2);
    c.globalCompositeOperation = "destination-out";
    c.fillRect(-0.9, -0.35, 1.8, 0.2);
    c.fillRect(-0.9, 0.12, 1.8, 0.2);
    c.globalCompositeOperation = "source-over";
  },
};

const icon = (c: Pen, name: PadIcon, x: number, y: number, r: number, color: string) => {
  // on its own sheet first: an icon that cuts holes must not cut them into what lies under it
  const [sheet, s] = canvas2d(Math.ceil(r * 2.4), Math.ceil(r * 2.4));
  s.translate(sheet.width / 2, sheet.height / 2);
  s.scale(r, r);
  s.fillStyle = s.strokeStyle = color;
  s.lineWidth = 0.2;
  s.lineJoin = s.lineCap = "round";
  ICONS[name](s);
  c.drawImage(sheet, x - sheet.width / 2, y - sheet.height / 2);
};

interface Item {
  x: number;
  y: number;
  z: number;
  cell: number;
  shown: number;
  want: number;
}

export function createPads(g: Game, fonts: { display: string; text: string }): Pads {
  const [canvas, c] = canvas2d(SIZE, SIZE);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const flat = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const sign = new THREE.PlaneGeometry(1, 1);
  for (const [geo, part] of [[flat, 0], [sign, 1]] as const) {
    geo.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count).fill(part), 1));
    geo.deleteAttribute("normal");
  }
  const geo = instancedFrom(mergeGeometries([flat, sign]));
  flat.dispose();
  sign.dispose();
  const at = instanced(geo, "iAt", 3, MOST);
  const look = instanced(geo, "iLook", 2, MOST);
  const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uMap: { value: map }, uTime: { value: 0 }, uColor: { value: new THREE.Color(PALETTE.sun) } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "job pads";
  mesh.frustumCulled = false;
  mesh.renderOrder = 28;
  mesh.visible = false;
  g.scene.add(mesh);
  const items: Item[] = [];

  const disc = (cell: number, name: PadIcon) => {
    const x = (cell % 4) * 256 + 128;
    const y = Math.floor(cell / 4) * 256 + 128;
    c.fillStyle = "rgba(10,13,28,0.86)";
    c.beginPath();
    c.arc(x, y, 124, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = PALETTE.sun;
    c.lineWidth = 9;
    c.beginPath();
    c.arc(x, y, 118, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 4;
    c.setLineDash([22, 11.5]);
    c.beginPath();
    c.arc(x, y, 99, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    icon(c, name, x, y, 62, PALETTE.sun);
  };
  const plate = (cell: number, name: PadIcon, title: string, sub: string, medal: number) => {
    const x = (cell % 2) * 512;
    const y = 512 + Math.floor(cell / 2) * 128;
    c.clearRect(x, y, 512, 128);
    c.save();
    c.translate(x + 6, y + 6);
    const w = 500;
    const h = 116;
    const k = 24;
    path(c, [[k, 0], [w, 0], [w, h - k], [w - k, h], [0, h], [0, k]], true);
    c.fillStyle = "rgba(10,13,28,0.94)";
    c.fill();
    c.strokeStyle = PALETTE.sun;
    c.lineWidth = 5;
    c.stroke();
    path(c, [[k, 0], [110, 0], [110, h], [0, h], [0, k]], true);
    c.fillStyle = PALETTE.sun;
    c.fill();
    icon(c, name, 56, 58, 36, PALETTE.ink);
    const room = medal ? 290 : 360;
    c.textBaseline = "middle";
    c.fillStyle = PALETTE.paper;
    c.font = `800 43px ${fonts.display}`;
    c.fillText(title, 128, 42, room);
    c.fillStyle = "#b9c0e6";
    c.font = `700 30px ${fonts.text}`;
    c.fillText(sub, 128, 85, room);
    if (medal) {
      c.fillStyle = MEDALS[medal];
      path(c, [[436, 6], [458, 6], [462, 40], [440, 40]], true);
      c.fill();
      c.beginPath();
      c.arc(451, 64, 27, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(10,13,28,0.5)";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(451, 64, 18, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
    map.needsUpdate = true;
  };

  return {
    add(x, z, name, title) {
      const cell = items.length;
      if (cell >= MOST) throw new Error("no room for another pad");
      const item: Item = { x, y: g.world.ground(x, z) + 0.17, z, cell, shown: 0, want: 1 };
      items.push(item);
      disc(cell, name);
      plate(cell, name, title, "", 0);
      let last = "";
      return {
        show(on) {
          item.want = on ? 1 : 0;
        },
        write(sub, medal) {
          const key = `${sub}|${medal}`;
          if (key === last) return;
          last = key;
          plate(cell, name, title, sub, medal);
        },
      };
    },
    update(dt) {
      uniforms.uTime.value += dt;
      let n = 0;
      const eye = g.camera.position;
      for (const q of items) {
        q.shown = Math.abs(q.shown - q.want) < 0.01 ? q.want : damp(q.shown, q.want, 8, dt);
        const d = Math.hypot(q.x - eye.x, q.z - eye.z);
        const near = clamp01((330 - d) / 60);
        if (q.shown * near < 0.01) continue;
        at.setXYZ(n, q.x, q.y, q.z);
        look.setXY(n, q.cell, q.shown * near);
        n++;
      }
      geo.instanceCount = n;
      mesh.visible = n > 0;
      if (n) at.needsUpdate = look.needsUpdate = true;
    },
    dispose() {
      g.scene.remove(mesh);
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}
