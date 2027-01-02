/**
 * The light that marks what can be found, and the signs over heads: two draw calls for all of it.
 * Glow: soft halos, rings and discs on the ground, short beams. Signs: small ink panels that face the viewer.
 * Whoever wants something shown puts it there again every frame.
 */
import * as THREE from "three";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game } from "../types";
import { clamp01, TAU } from "../util";

const GLOWS = 220;
const SIGNS = 48;
const COLUMNS = 4;
const ROWS = 2;
const CELL = 128;

export const SIGN = { ask: 0, tick: 1, battery: 2, eye: 3, note: 4, noteDone: 5, eyeDone: 6, charging: 7 } as const;

export interface Glow {
  halo(x: number, y: number, z: number, size: number, color: THREE.Color, strength: number): void;
  ring(x: number, y: number, z: number, radius: number, color: THREE.Color, strength: number): void;
  disc(x: number, y: number, z: number, radius: number, color: THREE.Color, strength: number): void;
  beam(x: number, y: number, z: number, width: number, height: number, color: THREE.Color, strength: number): void;
  sign(x: number, y: number, z: number, size: number, cell: number, alpha?: number): void;
  begin(): void;
  end(): void;
  dispose(): void;
}

const GLOW_VERTEX = /* glsl */ `
attribute vec4 iPlace; // x, y, z, size
attribute vec4 iLight; // colour, strength
attribute vec2 iKind;  // kind, height
varying vec2 vUv;
varying vec4 vLight;
varying float vKind;
varying float vNear;
#include <fog_pars_vertex>
void main() {
  vUv = uv * 2.0 - 1.0;
  vLight = iLight;
  vKind = iKind.x;
  vec4 mvPosition;
  vNear = 1.0;
  if (iKind.x < 0.5) {
    mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
    // from far off it stays a few pixels wide, or it would be lost
    float far = clamp(-mvPosition.z / 24.0, 1.0, 4.5);
    mvPosition.xy += position.xy * 2.0 * iPlace.w * far;
  } else if (iKind.x < 2.5) {
    mvPosition = viewMatrix * vec4(iPlace.x + position.x * 2.0 * iPlace.w, iPlace.y, iPlace.z + position.y * 2.0 * iPlace.w, 1.0);
  } else {
    vec3 eye = cameraPosition - iPlace.xyz;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x) + vec3(0.0001, 0.0, 0.0));
    float far = clamp(length(eye) / 24.0, 1.0, 7.0);
    vec3 at = iPlace.xyz + side * position.x * 2.0 * iPlace.w * far + vec3(0.0, uv.y * iKind.y, 0.0);
    mvPosition = viewMatrix * vec4(at, 1.0);
    vNear = smoothstep(1.5, 6.0, -mvPosition.z);
  }
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec4 vLight;
varying float vKind;
varying float vNear;
uniform float uSolid;
#include <common>
#include <fog_pars_fragment>
void main() {
  float r = length(vUv);
  float a;
  if (vKind < 0.5) a = pow(max(0.0, 1.0 - r), 2.4);
  else if (vKind < 1.5) {
    float edge = 1.0 - r;
    a = smoothstep(0.0, 0.03, edge) * (1.0 - smoothstep(0.07, 0.13, edge)) + smoothstep(0.0, 0.03, edge) * pow(r, 3.0) * 0.16;
  } else if (vKind < 2.5) a = pow(max(0.0, 1.0 - r), 1.4) + smoothstep(0.06, 0.0, abs(r - 0.72)) * 0.35;
  else a = pow(max(0.0, 1.0 - abs(vUv.x)), 2.2) * pow(1.0 - (vUv.y * 0.5 + 0.5), 1.6);
  a *= vLight.a * vNear;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vLight.rgb * a, min(1.0, a * uSolid));
  #ifdef USE_FOG
    gl_FragColor *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth) * 0.8;
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SIGN_VERTEX = /* glsl */ `
attribute vec4 iPlace;
attribute vec2 iSign; // cell, alpha
varying vec2 vUv;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  vUv = (vec2(mod(iSign.x, ${COLUMNS}.0), ${ROWS - 1}.0 - floor(iSign.x / ${COLUMNS}.0)) + uv) / vec2(${COLUMNS}.0, ${ROWS}.0);
  vAlpha = iSign.y;
  vec4 mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
  mvPosition.xy += (position.xy + vec2(0.0, 0.5)) * iPlace.w * clamp(-mvPosition.z / 22.0, 1.0, 2.4);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const SIGN_FRAGMENT = /* glsl */ `
uniform sampler2D uSheet;
varying vec2 vUv;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = texture2D(uSheet, vUv);
  gl_FragColor.a *= vAlpha;
  if (gl_FragColor.a < 0.02) discard;
  // the drawing glows, its dark panel does not
  gl_FragColor.rgb *= 1.0 + 1.3 * smoothstep(0.15, 0.6, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** The signs, drawn once into one sheet. */
function sheet(display: string) {
  const [canvas, c] = canvas2d(CELL * COLUMNS, CELL * ROWS);
  const panel = (cell: number, ink: string, draw: () => void) => {
    c.save();
    c.translate((cell % COLUMNS) * CELL + CELL / 2, Math.floor(cell / COLUMNS) * CELL + CELL / 2);
    c.beginPath();
    // two corners cut, and a tail that points down at whoever it belongs to
    for (const [x, y] of [
      [-36, -54],
      [54, -54],
      [54, 22],
      [38, 38],
      [13, 38],
      [0, 56],
      [-13, 38],
      [-54, 38],
      [-54, -36],
    ])
      c.lineTo(x, y);
    c.closePath();
    c.lineJoin = "round";
    c.fillStyle = PALETTE.ink;
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = 6;
    c.stroke();
    c.translate(0, -8);
    c.fillStyle = c.strokeStyle = ink;
    c.lineCap = "round";
    c.lineWidth = 10;
    draw();
    c.restore();
  };
  const note = () => {
    c.beginPath();
    c.moveTo(-12, 20);
    c.lineTo(-12, -24);
    c.lineTo(22, -30);
    c.lineTo(22, 12);
    c.stroke();
    c.beginPath();
    c.ellipse(-21, 20, 12, 9, -0.3, 0, TAU);
    c.ellipse(13, 13, 12, 9, -0.3, 0, TAU);
    c.fill();
  };
  const eye = () => {
    c.lineWidth = 8;
    c.beginPath();
    c.moveTo(-36, 0);
    c.quadraticCurveTo(0, -42, 36, 0);
    c.quadraticCurveTo(0, 42, -36, 0);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.arc(0, 0, 11, 0, TAU);
    c.fill();
  };
  const cell = (full: number) => {
    c.lineWidth = 7;
    c.strokeRect(-34, -19, 60, 38);
    c.fillRect(30, -9, 8, 18);
    for (let i = 0; i < full; i++) c.fillRect(-27 + i * 17, -12, 12, 24);
  };
  const done = "#35e8a6";
  panel(SIGN.ask, PALETTE.sun, () => {
    c.font = `800 74px ${display}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("?", 0, 3);
  });
  panel(SIGN.tick, done, () => {
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(-25, 0);
    c.lineTo(-7, 18);
    c.lineTo(27, -20);
    c.stroke();
  });
  panel(SIGN.battery, PALETTE.pink, () => cell(1));
  panel(SIGN.charging, done, () => cell(3));
  panel(SIGN.eye, PALETTE.sun, eye);
  panel(SIGN.eyeDone, done, eye);
  panel(SIGN.note, PALETTE.sun, note);
  panel(SIGN.noteDone, done, note);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}

export function createGlow(g: Game, display: string): Glow {
  const quad = new THREE.PlaneGeometry(1, 1);
  const instanced = () => {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute("position", quad.attributes.position);
    geo.setAttribute("uv", quad.attributes.uv);
    geo.instanceCount = 0;
    return geo;
  };
  const attribute = (geo: THREE.InstancedBufferGeometry, name: string, count: number, size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  };
  const glows = instanced();
  const place = attribute(glows, "iPlace", GLOWS, 4);
  const light = attribute(glows, "iLight", GLOWS, 4);
  const kind = attribute(glows, "iKind", GLOWS, 2);
  const glowMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSolid: { value: 0.3 } }]),
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const signs = instanced();
  const where = attribute(signs, "iPlace", SIGNS, 4);
  const what = attribute(signs, "iSign", SIGNS, 2);
  const texture = sheet(display);
  const signMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSheet: { value: null } }]),
    vertexShader: SIGN_VERTEX,
    fragmentShader: SIGN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  signMaterial.uniforms.uSheet.value = texture;
  const meshes = [new THREE.Mesh(glows, glowMaterial), new THREE.Mesh(signs, signMaterial)];
  meshes.forEach((m, i) => {
    m.name = i ? "finds signs" : "finds glow";
    m.frustumCulled = false;
    m.renderOrder = i ? 7 : 5;
    m.visible = false;
    g.scene.add(m);
  });
  let n = 0;
  let s = 0;
  const put = (k: number, x: number, y: number, z: number, size: number, color: THREE.Color, strength: number, height = 0) => {
    if (n >= GLOWS || strength <= 0.004) return;
    place.setXYZW(n, x, y, z, size);
    light.setXYZW(n, color.r, color.g, color.b, strength);
    kind.setXY(n, k, height);
    n++;
  };
  return {
    halo: (x, y, z, size, color, strength) => put(0, x, y, z, size, color, strength),
    ring: (x, y, z, radius, color, strength) => put(1, x, y, z, radius, color, strength),
    disc: (x, y, z, radius, color, strength) => put(2, x, y, z, radius, color, strength),
    beam: (x, y, z, width, height, color, strength) => put(3, x, y, z, width, color, strength, height),
    sign(x, y, z, size, cell, alpha = 1) {
      if (s >= SIGNS) return;
      where.setXYZW(s, x, y, z, size);
      what.setXY(s, cell, alpha);
      s++;
    },
    begin() {
      n = s = 0;
    },
    end() {
      glowMaterial.uniforms.uSolid.value = 0.8 - 0.65 * clamp01(g.env.night);
      glows.instanceCount = n;
      signs.instanceCount = s;
      meshes[0].visible = n > 0;
      meshes[1].visible = s > 0;
      if (n) place.needsUpdate = light.needsUpdate = kind.needsUpdate = true;
      if (s) where.needsUpdate = what.needsUpdate = true;
    },
    dispose() {
      for (const m of meshes) g.scene.remove(m);
      glows.dispose();
      signs.dispose();
      quad.dispose();
      glowMaterial.dispose();
      signMaterial.dispose();
      texture.dispose();
    },
  };
}
