/**
 * The beacons that say "come here": a ring on the ground, a low curtain of light around it, a tall soft column
 * and a pair of chevrons that bob above it. One mesh and one draw call for each beacon.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game } from "../types";
import { clamp01, damp, lerp } from "../util";

export interface Beacon {
  x: number;
  z: number;
  move(x: number, z: number): void;
  /** Fades it out or back in without giving it up. */
  show(on: boolean): void;
  /** pop: it was reached, so it opens out as it goes. */
  remove(pop?: boolean): void;
}
export interface BeaconOptions {
  radius: number;
  color: string;
  /** the column of light, and how high it goes */
  tall: boolean;
  height?: number;
}
export interface Beacons {
  add(x: number, z: number, opts: BeaconOptions): Beacon;
  update(dt: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
attribute float aPart;
uniform float uRadius;
uniform float uWall;
uniform float uBeam;
uniform float uTall;
uniform float uTime;
uniform float uPop;
varying float vPart;
varying vec3 vLocal;
varying vec2 vFlat;
varying vec3 vWorld;
varying float vNear;

void main() {
  vPart = aPart;
  vLocal = position;
  vec3 p = position;
  vec3 centre = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float away = distance(cameraPosition, centre);
  // leaving: the ring opens out and the curtain shoots up
  float open = 1.0 + uPop * 0.7;
  if (aPart < 0.5) {
    p.xz *= uRadius * open;
  } else if (aPart < 1.5) {
    p.xz *= uRadius * open;
    p.y *= uWall * (1.0 + uPop * 2.0);
  } else if (aPart < 3.5) {
    // from far away a thin column would be a hair: it widens with distance so that it stays a few pixels across
    float wide = (aPart < 2.5 ? uBeam : uBeam * 2.8) * clamp(away / 38.0, 1.0, 9.0);
    p.xz *= wide;
    p.y *= uTall;
  }
  vec4 world = modelMatrix * vec4(p, 1.0);
  vec4 view = viewMatrix * world;
  if (aPart > 3.5) {
    // the chevrons always face the viewer, and grow a little with distance for the same reason as the column
    float size = uRadius * 0.55 * clamp(away / 26.0, 1.0, 5.0);
    float bob = sin(uTime * 2.6) * 0.22;
    vec3 at = centre + vec3(0.0, uWall + 1.5 + size * 0.5 + bob + uPop * 3.0, 0.0);
    world = vec4(at, 1.0);
    view = viewMatrix * world;
    view.xy += position.xy * size;
  }
  vWorld = world.xyz;
  vFlat = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z) + vec3(0.0001, 0.0, 0.0)).xz;
  // nothing of it may cut through the lens when the player stands inside
  vNear = smoothstep(0.4, 2.2, -view.z);
  gl_Position = projectionMatrix * view;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uSolid;
uniform float uDay;
uniform float uFade;
uniform float uPop;
varying float vPart;
varying vec3 vLocal;
varying vec2 vFlat;
varying vec3 vWorld;
varying float vNear;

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
    // rings that close in on the middle: "here"
    float wave = fract(r * 1.6 + uTime * 0.45);
    float ripple = smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.05, 0.32, wave)) * smoothstep(0.08, 0.5, r) * (1.0 - step(0.88, r));
    float fill = (1.0 - step(0.88, r)) * (0.06 + 0.1 * r * r);
    a = band * dash + halo + ripple * 0.3 + fill;
    hot = band * dash;
    white = band * dash * 0.4;
  } else if (vPart < 1.5) {
    float h = vLocal.y;
    float ang = atan(vLocal.z, vLocal.x);
    // a curtain that sways, not a row of spikes
    float threads = 0.8 + 0.14 * sin(ang * 34.0 + sin(uTime * 0.7) * 2.0) + 0.06 * sin(ang * 9.0 - uTime * 1.1);
    float foot = 1.0 - smoothstep(0.0, 0.06, h);
    a = pow(1.0 - h, 2.4) * 0.4 * threads + foot * 0.5;
    hot = foot;
    white = foot * 0.35;
  } else if (vPart < 3.5) {
    // bright where the column is seen through its middle, nothing at its edges: it reads as a soft shaft, not a tube
    vec2 eye = normalize(cameraPosition.xz - vWorld.xz + vec2(0.0001));
    float through = abs(dot(vFlat, eye));
    float h = vLocal.y;
    // full strength for the lower third, then it thins into the sky
    float rise = 1.0 - smoothstep(0.3, 1.0, h);
    if (vPart < 2.5) {
      float pulse = 0.82 + 0.18 * sin(h * 46.0 - uTime * 3.2);
      a = pow(through, 3.5) * rise * pulse * 0.85;
      hot = pow(through, 6.0) * rise;
      white = pow(through, 10.0) * rise * rise * 0.35;
    } else {
      // by day the soft outer shaft carries the colour: it is what shows against a pale sky
      a = pow(through, 3.5) * rise * rise * mix(0.22, 0.6, uDay);
    }
    a *= smoothstep(0.0, 0.012, h);
    // standing in it, the column must not fill the screen: it thins out as the viewer comes close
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
  a = clamp(a, 0.0, 1.0) * uFade * (1.0 - uPop) * vNear;
  // by day it is kept nearer its own colour: light that burns out to white is lost in a bright sky
  vec3 light = mix(uColor, vec3(1.0), clamp(white, 0.0, 1.0) * mix(1.0, 0.5, uDay)) * (1.0 + 1.4 * clamp(hot, 0.0, 1.0) * mix(1.0, 0.4, uDay));
  // light that also covers a little of what is behind it: against a bright day sky pure added light would vanish
  gl_FragColor = vec4(light * a, a * uSolid);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** All five parts in one geometry: the vertex shader tells them apart by aPart and gives each its size. */
function build(): THREE.BufferGeometry {
  const tag = (geo: THREE.BufferGeometry, part: number) => {
    const count = geo.getAttribute("position").count;
    geo.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(count).fill(part), 1));
    geo.deleteAttribute("normal");
    geo.deleteAttribute("uv");
    return geo;
  };
  const parts = [
    tag(new THREE.CircleGeometry(1.4, 56).rotateX(-Math.PI / 2), 0),
    tag(new THREE.CylinderGeometry(1, 1, 1, 56, 1, true).translate(0, 0.5, 0), 1),
    tag(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0), 2),
    tag(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0), 3),
    tag(new THREE.PlaneGeometry(1, 1), 4),
  ];
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

interface Item {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  fade: number;
  want: number;
  /** -1 while it stands; 0..1 while it opens out and goes */
  pop: number;
  gone: boolean;
}

export function createBeacons(g: Game): Beacons {
  const geometry = build();
  // the same two numbers for every beacon: the clock, and how much of the background a beacon covers
  const uTime = { value: 0 };
  const uSolid = { value: 0.3 };
  const uDay = { value: 0 };
  const items: Item[] = [];

  const drop = (item: Item) => {
    g.scene.remove(item.mesh);
    item.mesh.material.dispose();
    const i = items.indexOf(item);
    if (i >= 0) items.splice(i, 1);
  };

  return {
    add(x, z, opts) {
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime,
          uSolid,
          uDay,
          uColor: { value: new THREE.Color(opts.color) },
          uRadius: { value: opts.radius },
          uWall: { value: Math.min(2.4, 1 + opts.radius * 0.22) },
          uBeam: { value: Math.max(0.4, opts.radius * 0.17) },
          uTall: { value: opts.tall ? (opts.height ?? 80) : 0 },
          uFade: { value: 0 },
          uPop: { value: 0 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        // a beacon is there to be seen from across the city: it shines through haze and rain
        fog: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      // its shape is made in the shader, so the size three knows is not its real size
      mesh.frustumCulled = false;
      mesh.renderOrder = 30;
      const place = (px: number, pz: number) => {
        // a little above the pavement, which is a step higher than the road
        mesh.position.set(px, g.world.ground(px, pz) + 0.2, pz);
        mesh.updateMatrixWorld();
      };
      place(x, z);
      g.scene.add(mesh);
      const item: Item = { mesh, fade: 0, want: 1, pop: -1, gone: false };
      items.push(item);
      const beacon: Beacon = {
        x,
        z,
        move(nx, nz) {
          beacon.x = nx;
          beacon.z = nz;
          place(nx, nz);
        },
        show(on) {
          item.want = on ? 1 : 0;
          if (on) mesh.visible = true;
        },
        remove(pop = false) {
          if (item.gone) return;
          item.gone = true;
          if (pop && mesh.visible && item.fade > 0.2) item.pop = 0;
          else item.want = 0;
        },
      };
      return beacon;
    },
    update(dt) {
      // slow motion must not freeze the glow
      uTime.value += g.realDt;
      const night = clamp01(g.env.night);
      uSolid.value = lerp(0.92, 0.2, night);
      uDay.value = 1 - night;
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        const u = item.mesh.material.uniforms;
        if (item.pop >= 0) {
          item.pop += dt / 0.45;
          u.uPop.value = 1 - (1 - clamp01(item.pop)) ** 2;
          if (item.pop >= 1) drop(item);
          continue;
        }
        item.fade = Math.abs(item.fade - item.want) < 0.01 ? item.want : damp(item.fade, item.want, 7, dt);
        u.uFade.value = item.fade;
        if (item.fade === 0) {
          if (item.gone) drop(item);
          else item.mesh.visible = false;
        }
      }
    },
    dispose() {
      for (const item of [...items]) drop(item);
      geometry.dispose();
    },
  };
}
