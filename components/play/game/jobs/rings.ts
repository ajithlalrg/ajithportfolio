/**
 * The rings of light of the side jobs: a ring on the ground, a low curtain, a tall soft column and two chevrons that
 * bob above it, the same look as the story's own markers. All of them together are one instanced mesh and one draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game } from "../types";
import { clamp01, damp, lerp } from "../util";

export interface Ring {
  x: number;
  z: number;
  readonly radius: number;
  move(x: number, z: number): void;
  tint(color: string): void;
  /** Goes away. pop: it was reached, so it opens out as it goes, in the colour given. */
  remove(pop?: string): void;
}
export interface RingOptions {
  radius: number;
  color: string;
  /** the column of light */
  tall?: boolean;
  height?: number;
}
export interface Rings {
  add(x: number, z: number, opts: RingOptions): Ring;
  update(dt: number): void;
  /** Takes every ring away at once. */
  clear(): void;
  dispose(): void;
  readonly count: number;
}

const MOST = 24;

const VERTEX = /* glsl */ `
attribute float aPart;
attribute vec3 iAt;
/** radius, height of the curtain, radius of the column, height of the column */
attribute vec4 iSize;
attribute vec3 iColor;
/** how much of it shows, and how far it has opened out as it goes */
attribute vec2 iLook;
uniform float uTime;
varying float vPart;
varying vec3 vLocal;
varying vec2 vFlat;
varying vec3 vWorld;
varying float vNear;
varying vec3 vColor;
varying vec2 vLook;

void main() {
  vPart = aPart;
  vLocal = position;
  vColor = iColor;
  vLook = iLook;
  vec3 p = position;
  float away = distance(cameraPosition, iAt);
  float open = 1.0 + iLook.y * 0.7;
  if (aPart < 0.5) {
    p.xz *= iSize.x * open;
  } else if (aPart < 1.5) {
    p.xz *= iSize.x * open;
    p.y *= iSize.y * (1.0 + iLook.y * 2.0);
  } else if (aPart < 3.5) {
    // a thin column would be a hair from far away: it widens so that it stays a few pixels across
    float wide = (aPart < 2.5 ? iSize.z : iSize.z * 2.8) * clamp(away / 38.0, 1.0, 9.0);
    p.xz *= wide;
    p.y *= iSize.w;
  }
  vec4 world = vec4(p + iAt, 1.0);
  vec4 view = viewMatrix * world;
  if (aPart > 3.5) {
    float size = iSize.x * 0.55 * clamp(away / 26.0, 1.0, 5.0);
    float bob = sin(uTime * 2.6) * 0.22;
    world = vec4(iAt + vec3(0.0, iSize.y + 1.5 + size * 0.5 + bob + iLook.y * 3.0, 0.0), 1.0);
    view = viewMatrix * world;
    view.xy += position.xy * size;
  }
  vWorld = world.xyz;
  vFlat = normalize(vec2(position.x + 0.0001, position.z));
  // nothing of it may cut through the lens when the player stands inside
  vNear = smoothstep(0.4, 2.2, -view.z);
  gl_Position = projectionMatrix * view;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSolid;
uniform float uDay;
varying float vPart;
varying vec3 vLocal;
varying vec2 vFlat;
varying vec3 vWorld;
varying float vNear;
varying vec3 vColor;
varying vec2 vLook;

float chevron(vec2 q, float low) {
  float line = abs(q.y - (low + abs(q.x) * 0.62));
  return (1.0 - smoothstep(0.1, 0.16, line)) * (1.0 - smoothstep(0.7, 0.78, abs(q.x)));
}

void main() {
  float a = 0.0;
  // how far past plain white this bit of light goes: only the lines and the heart of the column feed the bloom
  float hot = 0.0;
  float white = 0.0;
  if (vPart < 0.5) {
    float r = length(vLocal.xz);
    float ang = atan(vLocal.z, vLocal.x);
    float band = smoothstep(0.86, 0.9, r) * (1.0 - smoothstep(0.99, 1.02, r));
    float dash = 0.5 + 0.5 * smoothstep(-0.25, 0.25, sin(ang * 14.0 + uTime * 1.4));
    float halo = step(1.0, r) * exp(-(r - 1.0) * 10.0) * 0.45;
    float wave = fract(r * 1.6 + uTime * 0.45);
    float ripple = smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.05, 0.32, wave)) * smoothstep(0.08, 0.5, r) * (1.0 - step(0.88, r));
    float fill = (1.0 - step(0.88, r)) * (0.06 + 0.1 * r * r);
    a = band * dash + halo + ripple * 0.3 + fill;
    hot = band * dash;
    white = band * dash * 0.4;
  } else if (vPart < 1.5) {
    float h = vLocal.y;
    float ang = atan(vLocal.z, vLocal.x);
    float threads = 0.8 + 0.14 * sin(ang * 34.0 + sin(uTime * 0.7) * 2.0) + 0.06 * sin(ang * 9.0 - uTime * 1.1);
    float foot = 1.0 - smoothstep(0.0, 0.06, h);
    a = pow(1.0 - h, 2.4) * 0.4 * threads + foot * 0.5;
    hot = foot;
    white = foot * 0.35;
  } else if (vPart < 3.5) {
    vec2 eye = normalize(cameraPosition.xz - vWorld.xz + vec2(0.0001));
    float through = abs(dot(vFlat, eye));
    float h = vLocal.y;
    float rise = 1.0 - smoothstep(0.3, 1.0, h);
    if (vPart < 2.5) {
      float pulse = 0.82 + 0.18 * sin(h * 46.0 - uTime * 3.2);
      a = pow(through, 3.5) * rise * pulse * 0.85;
      hot = pow(through, 6.0) * rise;
      white = pow(through, 10.0) * rise * rise * 0.35;
    } else {
      a = pow(through, 3.5) * rise * rise * mix(0.22, 0.6, uDay);
    }
    a *= smoothstep(0.0, 0.012, h);
    // standing in it, the column must not fill the screen
    a *= 0.25 + 0.75 * smoothstep(3.0, 16.0, distance(cameraPosition.xz, vWorld.xz));
  } else {
    vec2 q = vLocal.xy * 2.0;
    float first = chevron(q, -0.8);
    float second = chevron(q, -0.2);
    float beat = fract(uTime * 0.9);
    a = first * (0.55 + 0.45 * smoothstep(0.5, 0.2, abs(beat - 0.55))) + second * (0.55 + 0.45 * smoothstep(0.5, 0.2, abs(beat - 0.25)));
    hot = a;
    white = a * 0.55;
  }
  a = clamp(a, 0.0, 1.0) * vLook.x * (1.0 - vLook.y) * vNear;
  vec3 light = mix(vColor, vec3(1.0), clamp(white, 0.0, 1.0) * mix(1.0, 0.5, uDay)) * (1.0 + 1.4 * clamp(hot, 0.0, 1.0) * mix(1.0, 0.4, uDay));
  // it also covers a little of what is behind it: against a bright day sky pure added light would vanish
  gl_FragColor = vec4(light * a, a * uSolid);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function shape(): THREE.BufferGeometry {
  const tag = (geo: THREE.BufferGeometry, part: number) => {
    geo.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count).fill(part), 1));
    geo.deleteAttribute("normal");
    geo.deleteAttribute("uv");
    return geo;
  };
  const parts = [
    tag(new THREE.CircleGeometry(1.4, 48).rotateX(-Math.PI / 2), 0),
    tag(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0), 1),
    tag(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0), 2),
    tag(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0), 3),
    tag(new THREE.PlaneGeometry(1, 1), 4),
  ];
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

interface Item {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  color: THREE.Color;
  fade: number;
  /** -1 while it stands; 0..1 while it opens out and goes */
  pop: number;
  gone: boolean;
}

/** An instanced attribute that is rewritten as things come and go. */
export function instanced(geo: THREE.InstancedBufferGeometry, name: string, size: number, most: number) {
  const attr = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, attr);
  return attr;
}
export function instancedFrom(base: THREE.BufferGeometry) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const name in base.attributes) geo.setAttribute(name, base.attributes[name]);
  geo.instanceCount = 0;
  return geo;
}

export function createRings(g: Game): Rings {
  const geo = instancedFrom(shape());
  const at = instanced(geo, "iAt", 3, MOST);
  const size = instanced(geo, "iSize", 4, MOST);
  const tone = instanced(geo, "iColor", 3, MOST);
  const look = instanced(geo, "iLook", 2, MOST);
  const uniforms = { uTime: { value: 0 }, uSolid: { value: 0.3 }, uDay: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "job rings";
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  mesh.visible = false;
  g.scene.add(mesh);
  const items: Item[] = [];

  return {
    get count() {
      return items.length;
    },
    add(x, z, opts) {
      const item: Item = {
        x,
        y: g.world.ground(x, z) + 0.2,
        z,
        radius: opts.radius,
        height: opts.tall === false ? 0 : (opts.height ?? 70),
        color: new THREE.Color(opts.color),
        fade: 0,
        pop: -1,
        gone: false,
      };
      // more than there is room for: the oldest gives way
      if (items.length >= MOST) items.shift();
      items.push(item);
      const ring: Ring = {
        x,
        z,
        radius: opts.radius,
        move(nx, nz) {
          ring.x = item.x = nx;
          ring.z = item.z = nz;
          item.y = g.world.ground(nx, nz) + 0.2;
        },
        tint(color) {
          item.color.set(color);
        },
        remove(pop) {
          if (item.gone) return;
          item.gone = true;
          if (!pop) return;
          item.color.set(pop);
          item.pop = 0;
        },
      };
      return ring;
    },
    update(dt) {
      if (!items.length) {
        mesh.visible = false;
        return;
      }
      // slow motion must not freeze the glow
      uniforms.uTime.value += g.realDt;
      const night = clamp01(g.env.night);
      uniforms.uSolid.value = lerp(0.92, 0.2, night);
      uniforms.uDay.value = 1 - night;
      let n = 0;
      for (let i = items.length - 1; i >= 0; i--) {
        const r = items[i];
        if (r.pop >= 0) r.pop += dt / 0.45;
        else r.fade = damp(r.fade, r.gone ? 0 : 1, 8, dt);
        if (r.pop >= 1 || (r.gone && r.pop < 0 && r.fade < 0.02)) {
          items.splice(i, 1);
          continue;
        }
        at.setXYZ(n, r.x, r.y, r.z);
        size.setXYZW(n, r.radius, Math.min(2.4, 1 + r.radius * 0.22), Math.max(0.4, r.radius * 0.17), r.height);
        tone.setXYZ(n, r.color.r, r.color.g, r.color.b);
        look.setXY(n, Math.max(r.fade, r.pop >= 0 ? 0.8 : 0), r.pop >= 0 ? 1 - (1 - clamp01(r.pop)) ** 2 : 0);
        n++;
      }
      geo.instanceCount = n;
      mesh.visible = n > 0;
      at.needsUpdate = size.needsUpdate = tone.needsUpdate = look.needsUpdate = true;
    },
    clear() {
      items.length = 0;
      geo.instanceCount = 0;
      mesh.visible = false;
    },
    dispose() {
      g.scene.remove(mesh);
      items.length = 0;
      geo.dispose();
      mat.dispose();
    },
  };
}
