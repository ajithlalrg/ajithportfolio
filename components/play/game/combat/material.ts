/**
 * The one material of everything in a fight: bugs, pickups, nests and the Monolith. Each is an instanced mesh whose
 * parts move in the vertex shader (wings beat, heads turn, shutters slide), so a whole swarm costs one draw call.
 */
import * as THREE from "three";

/** What a part of a shape does, kept in aRig.w; aRig.xyz is the point it turns or grows about, aSwing how much. */
export const PART = { body: 0, wing: 1, orb: 2, head: 3, shutter: 4, slab: 5, drift: 6, pickup: 10 } as const;

export interface LookUniforms {
  uTime: { value: number };
  /** how far past plain white a flash goes: 1 for a bug, less for a tower that would fill the screen with white */
  uFlash: { value: number };
}

export function createMaterial(time: { value: number }, flash = 1): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35, side: THREE.DoubleSide });
  const uniforms: LookUniforms = { uTime: time, uFlash: { value: flash } };
  material.customProgramCacheKey = () => "combat-look";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec4 aRig;
attribute vec2 aSwing; // x: how far it swings or slides, y: how brightly it shines by itself
attribute vec4 iAnim;  // flash, charge, wing phase, how much of it is there yet
attribute vec4 iAim;   // head yaw, head pitch, seed, which pickup
uniform float uTime;
varying float vGlow;
varying float vFlash;
varying float vCharge;
float combatHash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
vec3 combatTurn(vec3 p, float yaw, float pitch) {
  float c = cos(pitch), s = sin(pitch);
  p = vec3(p.x, p.y * c + p.z * s, p.z * c - p.y * s);
  c = cos(yaw); s = sin(yaw);
  return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `#include <beginnormal_vertex>
float part = aRig.w;
if (part > 2.5 && part < 3.5) objectNormal = combatTurn(objectNormal, iAim.x, iAim.y);`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `vec3 transformed = position;
vec3 hinge = aRig.xyz;
vGlow = aSwing.y;
vFlash = iAnim.x;
vCharge = iAnim.y;
if (part > 0.5 && part < 1.5) {
  // wings: a turn about the line they are hung on, faster down than up
  float beat = sin(iAnim.z + hinge.z * 3.0);
  float a = aSwing.x * (beat + 0.25 * beat * beat);
  vec3 q = transformed - hinge;
  transformed = hinge + vec3(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z);
} else if (part > 1.5 && part < 2.5) {
  // what swells before an attack
  transformed = hinge + (transformed - hinge) * mix(aSwing.x, 1.0, iAnim.y) * (1.0 + 0.16 * iAnim.y * sin(uTime * 55.0));
  vGlow *= 0.45 + 0.9 * iAnim.y;
} else if (part > 2.5 && part < 3.5) {
  transformed = hinge + combatTurn(transformed - hinge, iAim.x, iAim.y);
} else if (part > 3.5 && part < 4.5) {
  transformed.x += aSwing.x * iAnim.y;
} else if (part > 4.5 && part < 5.5) {
  // slices of a slab that do not sit quite true, and jump when it is hurt
  float slip = combatHash(hinge.y + floor(uTime * 1.7 + hinge.y) + iAim.z) - 0.5;
  transformed.x += slip * aSwing.x * (0.6 + iAnim.x * 4.0);
  transformed.z += (combatHash(hinge.y * 3.1 + floor(uTime * 1.3 + hinge.y * 0.7)) - 0.5) * aSwing.x * (0.4 + iAnim.x * 3.0);
} else if (part > 5.5 && part < 6.5) {
  // loose bits that ride along
  transformed += vec3(sin(uTime * 3.1 + hinge.z * 9.0 + iAim.z), sin(uTime * 4.3 + hinge.x * 7.0 + iAim.z * 2.0), cos(uTime * 2.7 + hinge.y * 8.0)) * aSwing.x;
} else if (part > 9.5) {
  // the four pickups share a geometry: only the one this instance is stays
  if (abs(part - 10.0 - iAim.w) > 0.5) transformed = vec3(0.0);
}
if (part < 4.5) {
  // a glitch: slices of the body jump sideways, now and then by themselves, wildly while it arrives or is hit
  float slice = floor((transformed.y + 4.0) * 5.0);
  float tick = floor(uTime * 20.0) + iAim.z * 17.0;
  float fit = step(0.95, combatHash(floor(uTime * 5.0) + iAim.z * 31.0)) * 0.22 + iAnim.x * 0.3 + (1.0 - iAnim.w) * 1.4;
  transformed.x += (combatHash(slice + tick) - 0.5) * fit;
  transformed.z += (combatHash(slice * 1.7 + tick) - 0.5) * fit * 0.6;
}`,
      );
    // what comes right up to the lens burns less, or a swarm behind Kit would hide the whole fight in light
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      /* glsl */ `#include <project_vertex>
vGlow *= clamp((-mvPosition.z - 1.0) / 7.0, 0.22, 1.0);`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
varying float vGlow;
varying float vFlash;
varying float vCharge;
uniform float uFlash;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
// dark parts catch a little of their own colour, so that a bug never sinks into the night
totalEmissiveRadiance += vColor.rgb * (vGlow * (1.0 + vCharge * 1.1) + 0.06);`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `outgoingLight = mix(outgoingLight, vec3(2.6, 2.5, 2.7), clamp(vFlash * uFlash, 0.0, 1.0));
#include <opaque_fragment>`,
      );
  };
  return material;
}

/** Builds a shape out of simple pieces, each with its colour, its own light and the way it moves. */
export class Shape {
  private pos: number[] = [];
  private col: number[] = [];
  private rig: number[] = [];
  private swing: number[] = [];
  private c = new THREE.Color();

  add(
    geometry: THREE.BufferGeometry,
    color: string | number,
    opts: {
      glow?: number;
      at?: [number, number, number];
      /** pitch, yaw and roll: rolled first and yawed last, unless order says otherwise */
      turn?: [number, number, number];
      order?: THREE.EulerOrder;
      scale?: [number, number, number] | number;
      part?: number;
      hinge?: [number, number, number];
      swing?: number;
    } = {},
  ): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const s = opts.scale ?? 1;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(opts.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(opts.turn ?? [0, 0, 0]), opts.order ?? "YXZ")),
      typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s),
    );
    const p = flat.getAttribute("position");
    const v = new THREE.Vector3();
    const h = opts.hinge ?? [0, 0, 0];
    this.c.set(color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.rig.push(h[0], h[1], h[2], opts.part ?? PART.body);
      this.swing.push(opts.swing ?? 0, opts.glow ?? 0);
    }
    if (flat !== geometry) flat.dispose();
    geometry.dispose();
    return this;
  }

  /** Flat faces everywhere: the facets are the look. */
  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    geometry.setAttribute("aRig", new THREE.Float32BufferAttribute(this.rig, 4));
    geometry.setAttribute("aSwing", new THREE.Float32BufferAttribute(this.swing, 2));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** An instanced mesh with the two extra numbers sets its parts are moved by. It is filled afresh every frame. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private anim: THREE.InstancedBufferAttribute;
  private aim: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YXZ");
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private n = 0;

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, private max: number, name: string) {
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aim = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("iAnim", this.anim);
    geometry.setAttribute("iAim", this.aim);
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }
  begin() {
    this.n = 0;
  }
  put(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, sx: number, sy: number, sz: number, flash: number, charge: number, phase: number, there: number, a = 0, b = 0, seed = 0, which = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(pitch, yaw, roll)), this.s.set(sx, sy, sz));
    this.mesh.setMatrixAt(i, this.m);
    this.anim.setXYZW(i, flash, charge, phase, there);
    this.aim.setXYZW(i, a, b, seed, which);
  }
  end() {
    const mesh = this.mesh;
    mesh.count = this.n;
    mesh.visible = this.n > 0;
    if (!this.n) return;
    mesh.instanceMatrix.needsUpdate = true;
    this.anim.needsUpdate = true;
    this.aim.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
