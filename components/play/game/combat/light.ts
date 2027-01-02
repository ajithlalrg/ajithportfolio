/**
 * The light of a fight, in two draw calls. Boxes: bolts, beams and the squares that bugs fall apart into.
 * The glow sheet: soft halos, rings on the ground, pools of light under what flies, and the sight on a target.
 */
import * as THREE from "three";
import type { Game } from "../types";
import { clamp01 } from "../util";

const BITS = 420;
const BOXES = BITS + 120;
const GLOWS = 320;

const VERTEX = /* glsl */ `
attribute vec4 iPlace;  // x, y, z, size
attribute vec4 iLight;  // colour, strength
attribute vec4 iKind;   // kind, a number of its own, dark (0 light only .. 1 covers), turn
attribute vec3 iDir;
varying vec2 vUv;
varying vec4 vLight;
varying vec3 vKind;
#include <fog_pars_vertex>
void main() {
  vUv = uv * 2.0 - 1.0;
  vLight = iLight;
  vKind = iKind.xyz;
  float kind = iKind.x;
  vec4 mvPosition;
  if (kind < 0.5 || (kind > 2.5 && kind < 3.5)) {
    // faces the viewer
    mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
    float c = cos(iKind.w), s = sin(iKind.w);
    vec2 q = position.xy * 2.0 * iPlace.w;
    mvPosition.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    // a halo sits just in front of what it belongs to, or its own body would cut it
    if (kind < 0.5) mvPosition.xyz *= 1.0 - 0.3 / max(1.0, -mvPosition.z);
  } else if (kind < 2.5) {
    // lies on the ground
    mvPosition = viewMatrix * vec4(iPlace.x + position.x * 2.0 * iPlace.w, iPlace.y, iPlace.z + position.y * 2.0 * iPlace.w, 1.0);
  } else {
    // a streak: along iDir, its flat side to the viewer
    vec3 along = iDir * iKind.y * 0.5;
    vec3 eye = cameraPosition - iPlace.xyz;
    vec3 side = normalize(cross(iDir, eye) + vec3(0.0, 0.0001, 0.0)) * iPlace.w;
    mvPosition = viewMatrix * vec4(iPlace.xyz + along * vUv.x + side * vUv.y, 1.0);
  }
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec4 vLight;
varying vec3 vKind;
uniform float uSolid;
#include <common>
#include <fog_pars_fragment>
float box2(vec2 p, float r) { return max(abs(p.x), abs(p.y)) - r; }
void main() {
  float kind = vKind.x;
  float r = length(vUv);
  float a = 0.0;
  if (kind < 0.5) {
    a = pow(max(0.0, 1.0 - r), 2.2);
  } else if (kind < 1.5) {
    // a ring: its own number is how wide the band is, as a share of the radius
    float w = vKind.y;
    float edge = 1.0 - r;
    a = smoothstep(0.0, w * 0.18, edge) * (1.0 - smoothstep(w * 0.3, w, edge));
    a += smoothstep(0.0, 0.02, edge) * (1.0 - smoothstep(0.0, 1.0, edge)) * 0.1;
  } else if (kind < 2.5) {
    a = pow(max(0.0, 1.0 - r), 1.5);
  } else if (kind < 3.5) {
    // the sight: four corners
    float line = 1.0 - smoothstep(0.05, 0.09, abs(box2(vUv, 0.84)));
    a = line * smoothstep(0.42, 0.5, min(abs(vUv.x), abs(vUv.y)));
  } else {
    float ends = smoothstep(1.0, 0.94, abs(vUv.x));
    a = pow(max(0.0, 1.0 - abs(vUv.y)), 2.0) * ends;
  }
  a *= vLight.a;
  if (a < 0.003) discard;
  float cover = vKind.z > 0.5 ? a : a * uSolid;
  gl_FragColor = vec4(vLight.rgb * a, min(1.0, cover));
  #ifdef USE_FOG
    // light thins out in the haze instead of turning into it
    gl_FragColor *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth) * 0.85;
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Light {
  /** A burst of squares. power: how fast they fly; they fall, bounce once and shrink away. */
  bits(x: number, y: number, z: number, color: string, count: number, power?: number, size?: number, dx?: number, dz?: number): void;
  /** One box along a line, for this frame. */
  bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number, color: string, glow: number): void;
  halo(x: number, y: number, z: number, size: number, color: string, strength: number): void;
  ring(x: number, y: number, z: number, radius: number, band: number, color: string, strength: number): void;
  pool(x: number, y: number, z: number, radius: number, color: string, strength: number): void;
  shade(x: number, y: number, z: number, radius: number, strength: number): void;
  streak(ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, color: string, strength: number): void;
  sight(x: number, y: number, z: number, size: number, turn: number, color: string, strength: number): void;
  /** A ring that opens by itself and fades: blasts, landings, things taken. */
  wave(x: number, y: number, z: number, from: number, to: number, seconds: number, color: string, strength: number): void;
  /** A halo that flares and dies. */
  flare(x: number, y: number, z: number, size: number, seconds: number, color: string, strength: number): void;
  begin(): void;
  /** Moves the squares, draws the waves, and sends the frame's light off. */
  end(dt: number): void;
  clear(): void;
  dispose(): void;
}

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  age: number;
  life: number;
  size: number;
  r: number;
  g: number;
  b: number;
  floor: number;
}
interface Wave {
  x: number;
  y: number;
  z: number;
  from: number;
  to: number;
  age: number;
  life: number;
  color: string;
  strength: number;
  flare: boolean;
}

export function createLight(g: Game): Light {
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: "#ffffff" }), BOXES);
  boxes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BOXES * 3), 3).setUsage(THREE.DynamicDrawUsage);
  boxes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  boxes.name = "combat bolts";
  const sheet = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  sheet.index = plane.index;
  sheet.setAttribute("position", plane.getAttribute("position"));
  sheet.setAttribute("uv", plane.getAttribute("uv"));
  const attr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(GLOWS * n), n).setUsage(THREE.DynamicDrawUsage);
  const place = attr(4);
  const light = attr(4);
  const kinds = attr(4);
  const dirs = attr(3);
  sheet.setAttribute("iPlace", place);
  sheet.setAttribute("iLight", light);
  sheet.setAttribute("iKind", kinds);
  sheet.setAttribute("iDir", dirs);
  const uSolid = { value: 0.2 };
  const glowMaterial = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uSolid },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const glows = new THREE.Mesh(sheet, glowMaterial);
  glows.name = "combat glow";
  glows.renderOrder = 28;
  for (const mesh of [boxes, glows]) {
    mesh.frustumCulled = false;
    mesh.visible = false;
    g.scene.add(mesh);
  }

  const bits: Bit[] = [];
  for (let i = 0; i < BITS; i++) bits.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, age: 1, life: 0, size: 0, r: 0, g: 0, b: 0, floor: 0 });
  let nextBit = 0;
  const waves: Wave[] = [];
  for (let i = 0; i < 40; i++) waves.push({ x: 0, y: 0, z: 0, from: 0, to: 0, age: 1, life: 0, color: "#fff", strength: 0, flare: false });
  let nextWave = 0;
  let nBox = 0;
  let nGlow = 0;
  const palette = new Map<string, THREE.Color>();
  const color = (name: string) => {
    let c = palette.get(name);
    if (!c) palette.set(name, (c = new THREE.Color(name)));
    return c;
  };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "YXZ");
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const rnd = () => Math.random();

  const box = (r: number, gr: number, b: number) => {
    boxes.setMatrixAt(nBox, m);
    boxes.instanceColor?.setXYZ(nBox, r, gr, b);
    nBox++;
  };
  const glow = (kind: number, x: number, y: number, z: number, size: number, name: string, strength: number, own: number, turn: number, dx = 0, dy = 0, dz = 0) => {
    if (nGlow >= GLOWS || strength <= 0.004) return;
    const c = color(name);
    place.setXYZW(nGlow, x, y, z, size);
    light.setXYZW(nGlow, c.r, c.g, c.b, strength);
    kinds.setXYZW(nGlow, kind, own, 0, turn);
    dirs.setXYZ(nGlow, dx, dy, dz);
    nGlow++;
  };

  const api: Light = {
    bits(x, y, z, name, count, power = 5, size = 0.16, dx = 0, dz = 0) {
      const c = color(name);
      const n = Math.max(2, Math.round(count * (0.4 + 0.6 * g.quality.particles)));
      const floor = g.world.ground(x, z);
      for (let i = 0; i < n; i++) {
        const b = bits[nextBit];
        nextBit = (nextBit + 1) % BITS;
        const a = rnd() * Math.PI * 2;
        const up = rnd() * 1.5 - 0.4;
        const v = power * (0.35 + rnd() * 0.8);
        b.x = x + (rnd() - 0.5) * size * 4;
        b.y = y + (rnd() - 0.5) * size * 4;
        b.z = z + (rnd() - 0.5) * size * 4;
        b.vx = Math.sin(a) * v + dx;
        b.vy = up * v + 1.5;
        b.vz = Math.cos(a) * v + dz;
        b.spin = (rnd() - 0.5) * 16;
        b.age = 0;
        b.life = 0.45 + rnd() * 0.75;
        b.size = size * (0.5 + rnd());
        // most in the bug's colour, some white-hot, a few burnt out
        const t = rnd();
        const k = t < 0.2 ? 0.25 : 1.9;
        const w = t > 0.78 ? 0.75 : 0;
        b.r = (c.r + (1 - c.r) * w) * k;
        b.g = (c.g + (1 - c.g) * w) * k;
        b.b = (c.b + (1 - c.b) * w) * k;
        b.floor = floor + 0.08;
      }
    },
    bar(ax, ay, az, bx, by, bz, thick, name, k) {
      if (nBox >= BOXES) return;
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const flat = Math.hypot(dx, dz);
      m.compose(p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q.setFromEuler(e.set(-Math.atan2(dy, flat), Math.atan2(dx, dz), 0.785)), s.set(thick, thick, Math.max(thick, Math.hypot(flat, dy))));
      const c = color(name);
      box(c.r * k, c.g * k, c.b * k);
    },
    halo: (x, y, z, size, name, k) => glow(0, x, y, z, size, name, k, 0, 0),
    ring: (x, y, z, r, band, name, k) => glow(1, x, y, z, r, name, k, Math.min(1, band / Math.max(0.01, r)), 0),
    pool: (x, y, z, r, name, k) => glow(2, x, y, z, r, name, k, 0, 0),
    shade(x, y, z, r, k) {
      if (nGlow >= GLOWS) return;
      glow(2, x, y, z, r, "#04040c", k, 0, 0);
      // this one takes light away: it covers what is under it
      kinds.setZ(nGlow - 1, 1);
    },
    streak(ax, ay, az, bx, by, bz, width, name, k) {
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.01) return;
      glow(4, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, width, name, k, len, 0, dx / len, dy / len, dz / len);
    },
    sight: (x, y, z, size, turn, name, k) => glow(3, x, y, z, size, name, k, 0, turn),
    wave(x, y, z, from, to, seconds, name, k) {
      const w = waves[nextWave];
      nextWave = (nextWave + 1) % waves.length;
      Object.assign(w, { x, y, z, from, to, age: 0, life: seconds, color: name, strength: k, flare: false });
    },
    flare(x, y, z, size, seconds, name, k) {
      const w = waves[nextWave];
      nextWave = (nextWave + 1) % waves.length;
      Object.assign(w, { x, y, z, from: size, to: size, age: 0, life: seconds, color: name, strength: k, flare: true });
    },
    begin() {
      nBox = 0;
      nGlow = 0;
    },
    end(dt) {
      for (let i = 0; i < BITS; i++) {
        const b = bits[i];
        if (b.age >= b.life) continue;
        b.age += dt;
        const k = b.age / b.life;
        if (k >= 1 || nBox >= BOXES) continue;
        b.vy -= 15 * dt;
        const drag = Math.exp(-1.6 * dt);
        b.vx *= drag;
        b.vz *= drag;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.y < b.floor && b.vy < 0) {
          b.y = b.floor;
          b.vy *= -0.45;
          b.vx *= 0.6;
          b.vz *= 0.6;
        }
        const size = b.size * (1 - k * k);
        const turn = b.spin * b.age;
        m.compose(p.set(b.x, b.y, b.z), q.setFromEuler(e.set(turn, turn * 0.7, 0)), s.set(size, size, size * 0.35));
        // they flicker out one by one, like a picture breaking up
        const on = k > 0.55 && Math.sin(b.age * 60 + i) > 0.3 ? 0.35 : 1;
        box(b.r * on, b.g * on, b.b * on);
      }
      for (const w of waves) {
        if (w.age >= w.life) continue;
        w.age += dt;
        const k = clamp01(w.age / w.life);
        if (w.flare) api.halo(w.x, w.y, w.z, w.from * (0.7 + 0.5 * k), w.color, w.strength * (1 - k) * (1 - k));
        else {
          const r = w.from + (w.to - w.from) * (1 - (1 - k) ** 3);
          api.ring(w.x, w.y, w.z, r, 0.5 + r * 0.16 * (1 - k), w.color, w.strength * (1 - k) * (1 - k * 0.4));
        }
      }
      uSolid.value = 0.75 - 0.6 * clamp01(g.env.night);
      boxes.count = nBox;
      boxes.visible = nBox > 0;
      if (nBox) {
        boxes.instanceMatrix.needsUpdate = true;
        if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
      }
      sheet.instanceCount = nGlow;
      glows.visible = nGlow > 0;
      if (nGlow) place.needsUpdate = light.needsUpdate = kinds.needsUpdate = dirs.needsUpdate = true;
    },
    clear() {
      for (const b of bits) b.age = b.life;
      for (const w of waves) w.age = w.life;
    },
    dispose() {
      boxes.removeFromParent();
      boxes.geometry.dispose();
      (boxes.material as THREE.Material).dispose();
      boxes.dispose();
      glows.removeFromParent();
      sheet.dispose();
      plane.dispose();
      glowMaterial.dispose();
    },
  };
  return api;
}
