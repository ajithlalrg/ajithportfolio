/**
 * The gates of a Dash: two dark pylons that rise out of the ground with strips of light on them, a bar across the
 * top where chevrons run down ("through here"), a thin veil of light between them and a bright line on the road.
 * They are projected, not solid: a wheel that clips a pylon goes through it. Two draw calls for all of them.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import type { Game } from "../types";
import { clamp01, damp } from "../util";
import { instanced, instancedFrom } from "./rings";

export interface Gate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly half: number;
  /** the next one shines; the one after it waits, dimmer */
  next(on: boolean): void;
  /** passed: it turns teal, flares and sinks */
  pass(): void;
  remove(): void;
}
export interface GateOptions {
  /** half the way between the pylons, in metres */
  half: number;
  height?: number;
  y?: number;
  /** the last one: a chequered bar */
  finish?: boolean;
}
export interface Gates {
  add(x: number, z: number, heading: number, opts: GateOptions): Gate;
  update(dt: number): void;
  clear(): void;
  dispose(): void;
}

const MOST = 8;

const PLACE = /* glsl */ `
attribute float aPart;
attribute float aSide;
attribute vec3 iAt;
/** sine and cosine of the heading, half the width, the height */
attribute vec4 iForm;
attribute vec3 iColor;
/** how far it has risen, how bright it is, how far it has gone, and whether it is the last */
attribute vec4 iLook;
varying float vPart;
varying vec3 vSpot;
varying vec3 vNorm;
varying vec3 vColor;
varying vec4 vLook;
varying vec2 vForm;
#include <fog_pars_vertex>

vec3 place(vec3 p) {
  float rise = iLook.x * (1.0 - iLook.z);
  p.y *= rise;
  return vec3(iAt.x + p.x * iForm.y + p.z * iForm.x, iAt.y + p.y, iAt.z - p.x * iForm.x + p.z * iForm.y);
}
`;
const SOLID_VERTEX = /* glsl */ `
${PLACE}
void main() {
  vPart = aPart;
  vColor = iColor;
  vLook = iLook;
  vForm = iForm.zw;
  vec3 p = position;
  if (aPart < 1.5) {
    p.y *= iForm.w;
    p.x += aSide * iForm.z;
  } else {
    p.x *= iForm.z;
  }
  vSpot = p;
  if (aPart > 1.5) {
    // far down the road the bar is thicker, so that the next gate can be told from the street lamps
    p.y = p.y * clamp(distance(cameraPosition, iAt) / 38.0, 1.0, 2.6) + iForm.w - 0.55;
  }
  vNorm = vec3(normal.x * iForm.y + normal.z * iForm.x, normal.y, -normal.x * iForm.x + normal.z * iForm.y);
  vec4 mvPosition = viewMatrix * vec4(place(p), 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const SOLID_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform vec3 uInk;
varying float vPart;
varying vec3 vSpot;
varying vec3 vNorm;
varying vec3 vColor;
varying vec4 vLook;
varying vec2 vForm;
#include <fog_pars_fragment>
void main() {
  float shade = 0.55 + 0.45 * clamp(dot(normalize(vNorm), normalize(vec3(0.4, 0.8, 0.45))), 0.0, 1.0);
  vec3 ink = uInk * shade * mix(5.0, 2.2, uNight);
  vec3 col = ink;
  float flare = 1.0 + vLook.z * 3.0;
  if (vPart > 0.5 && vPart < 1.5) {
    // light climbs the strips
    float run = 0.72 + 0.28 * sin(vSpot.y * 2.4 - uTime * 5.0);
    col = vColor * 2.4 * run * vLook.y * flare;
  } else if (vPart > 1.5) {
    float face = step(0.5, abs(vNorm.y) < 0.5 ? 1.0 : 0.0);
    if (vLook.w > 0.5) {
      float check = mod(floor(vSpot.x / 0.42) + floor((vSpot.y + 2.0) / 0.42), 2.0);
      col = mix(ink, vec3(1.4) * vLook.y * flare, check * face);
    } else {
      float fx = abs(fract(vSpot.x / 1.1) - 0.5);
      float band = fract(vSpot.y * 1.15 - fx * 1.5 + uTime * 0.9);
      float mark = smoothstep(0.0, 0.08, band) * (1.0 - smoothstep(0.42, 0.5, band));
      float edge = step(0.36, abs(vSpot.y));
      col = mix(ink, vColor * 1.6 * vLook.y * flare, max(mark * 0.85, edge) * face);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;
const VEIL_VERTEX = /* glsl */ `
${PLACE}
void main() {
  vPart = aPart;
  vColor = iColor;
  vLook = iLook;
  vForm = iForm.zw;
  vec3 p = position;
  p.x *= iForm.z;
  if (aPart < 0.5) p.y *= iForm.w - 1.0;
  vSpot = position;
  vNorm = normal;
  vec4 mvPosition = viewMatrix * vec4(place(p), 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const VEIL_FRAGMENT = /* glsl */ `
uniform float uTime;
varying float vPart;
varying vec3 vSpot;
varying vec3 vNorm;
varying vec3 vColor;
varying vec4 vLook;
varying vec2 vForm;
void main() {
  float a;
  if (vPart < 0.5) {
    float h = vSpot.y;
    float side = pow(abs(vSpot.x), 6.0);
    float scan = 0.7 + 0.3 * sin(h * vForm.y * 9.0 - uTime * 4.0);
    a = (0.1 + 0.26 * pow(1.0 - h, 3.0) + 0.34 * side + 0.12 * pow(h, 8.0)) * scan;
    a += vLook.z * (1.0 - vLook.z) * 1.6;
  } else {
    float d = abs(vSpot.z) / 0.7;
    a = (1.0 - smoothstep(0.1, 0.24, d)) * 0.95 + exp(-d * 3.0) * 0.3;
  }
  a = clamp(a, 0.0, 1.0) * vLook.x * vLook.y * (1.0 - vLook.z * vLook.z);
  gl_FragColor = vec4(vColor * (1.0 + step(0.5, vPart) * 1.2) * a, a * 0.3);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const tagged = (geo: THREE.BufferGeometry, part: number, side: number) => {
  const plain = geo.index ? geo.toNonIndexed() : geo;
  if (plain !== geo) geo.dispose();
  const n = plain.getAttribute("position").count;
  plain.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  plain.setAttribute("aSide", new THREE.BufferAttribute(new Float32Array(n).fill(side), 1));
  plain.deleteAttribute("uv");
  return plain;
};
const merge = (parts: THREE.BufferGeometry[]) => {
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
};

interface Item {
  x: number;
  y: number;
  z: number;
  heading: number;
  half: number;
  height: number;
  finish: boolean;
  color: THREE.Color;
  rise: number;
  bright: number;
  want: number;
  /** -1 while it stands, then 0..1 as it goes */
  going: number;
}

export function createGates(g: Game): Gates {
  const body = instancedFrom(
    merge([
      tagged(new THREE.CylinderGeometry(0.3, 0.46, 1, 6).translate(0, 0.5, 0), 0, 1),
      tagged(new THREE.CylinderGeometry(0.3, 0.46, 1, 6).translate(0, 0.5, 0), 0, -1),
      tagged(new THREE.BoxGeometry(0.13, 0.84, 0.86).translate(-0.06, 0.47, 0), 1, 1),
      tagged(new THREE.BoxGeometry(0.13, 0.84, 0.86).translate(0.06, 0.47, 0), 1, -1),
      tagged(new THREE.BoxGeometry(2, 0.9, 0.42), 2, 0),
    ]),
  );
  const veil = instancedFrom(
    merge([tagged(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), 0, 0), tagged(new THREE.PlaneGeometry(2, 1.4).rotateX(-Math.PI / 2).translate(0, 0.02, 0), 1, 0)]),
  );
  const at = instanced(body, "iAt", 3, MOST);
  const form = instanced(body, "iForm", 4, MOST);
  const tone = instanced(body, "iColor", 3, MOST);
  const look = instanced(body, "iLook", 4, MOST);
  // both meshes read the same numbers
  for (const [name, attr] of [["iAt", at], ["iForm", form], ["iColor", tone], ["iLook", look]] as const) veil.setAttribute(name, attr);

  const uTime = { value: 0 };
  const uNight = { value: 1 };
  const solidMat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime, uNight, uInk: { value: new THREE.Color(PALETTE.ink) } },
    vertexShader: SOLID_VERTEX,
    fragmentShader: SOLID_FRAGMENT,
    fog: true,
  });
  const veilMat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime },
    vertexShader: VEIL_VERTEX,
    fragmentShader: VEIL_FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const solidMesh = new THREE.Mesh(body, solidMat);
  const veilMesh = new THREE.Mesh(veil, veilMat);
  solidMesh.name = "job gates";
  veilMesh.name = "job gate light";
  solidMesh.frustumCulled = veilMesh.frustumCulled = false;
  solidMesh.visible = veilMesh.visible = false;
  veilMesh.renderOrder = 29;
  g.scene.add(solidMesh, veilMesh);
  const items: Item[] = [];
  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.cyan);

  return {
    add(x, z, heading, opts) {
      const item: Item = {
        x,
        y: (opts.y ?? g.world.ground(x, z)) + 0.06,
        z,
        heading,
        half: opts.half,
        height: opts.height ?? 6,
        finish: Boolean(opts.finish),
        color: amber.clone(),
        rise: 0,
        bright: 0.3,
        want: 0.3,
        going: -1,
      };
      if (items.length >= MOST) items.shift();
      items.push(item);
      return {
        x,
        y: item.y,
        z,
        heading,
        half: opts.half,
        next(on) {
          item.want = on ? 1 : 0.3;
        },
        pass() {
          item.color.copy(teal);
          item.bright = 1;
          if (item.going < 0) item.going = 0;
        },
        remove() {
          const i = items.indexOf(item);
          if (i >= 0) items.splice(i, 1);
        },
      };
    },
    update(dt) {
      if (!items.length) {
        solidMesh.visible = veilMesh.visible = false;
        return;
      }
      uTime.value += g.realDt;
      uNight.value = clamp01(g.env.night);
      let n = 0;
      for (let i = items.length - 1; i >= 0; i--) {
        const q = items[i];
        q.rise = damp(q.rise, 1, 7, dt);
        q.bright = damp(q.bright, q.want, 9, dt);
        if (q.going >= 0) q.going += dt / 0.55;
        if (q.going >= 1) {
          items.splice(i, 1);
          continue;
        }
        at.setXYZ(n, q.x, q.y, q.z);
        form.setXYZW(n, Math.sin(q.heading), Math.cos(q.heading), q.half, q.height);
        tone.setXYZ(n, q.color.r, q.color.g, q.color.b);
        look.setXYZW(n, q.rise, q.bright, Math.max(0, q.going) ** 2, q.finish ? 1 : 0);
        n++;
      }
      body.instanceCount = veil.instanceCount = n;
      solidMesh.visible = veilMesh.visible = n > 0;
      at.needsUpdate = form.needsUpdate = tone.needsUpdate = look.needsUpdate = true;
    },
    clear() {
      items.length = 0;
      solidMesh.visible = veilMesh.visible = false;
    },
    dispose() {
      g.scene.remove(solidMesh, veilMesh);
      items.length = 0;
      body.dispose();
      veil.dispose();
      solidMat.dispose();
      veilMat.dispose();
    },
  };
}
