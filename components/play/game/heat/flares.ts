/**
 * The light Traffic Control brings with it: the burning sticks laid out before a roadblock, so that a driver sees it in
 * time, and the red and blue that every siren throws on the street around it. Three instanced meshes for all of it.
 */
import * as THREE from "three";
import { PALETTE } from "../config";
import type { Game, Pose, Vehicle } from "../types";
import { clamp01, leftOf } from "../util";

const ROWS = [-11, 11];
const ACROSS = [-4.2, -2.1, 0, 2.1, 4.2];
const EACH = ROWS.length * ACROSS.length;
const MOST = EACH * 2;

export interface Flares {
  /** Shows the flares of the roadblocks that stand now. */
  set(blocks: readonly Pose[]): void;
  /** cars: those with their sirens on */
  update(cars: readonly Vehicle[]): void;
  dispose(): void;
}
/** Chasing cars, two roadblocks, and a little room for those that change places. */
const CARS = 12;

export function createFlares(g: Game): Flares {
  const stickGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6).rotateZ(Math.PI / 2).translate(0, 0.05, 0);
  const glowGeo = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2).translate(0, 0.045, 0);
  const pink = new THREE.Color(PALETTE.pink);
  // hot pink burning towards white: brighter than 1 so that the bloom takes it
  const stickMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(pink.r * 5 + 1.2, pink.g * 5 + 0.7, pink.b * 5 + 0.9) });
  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: { uColor: { value: pink }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      varying float vAway;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vSeed = instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 1.7;
        vec4 view = viewMatrix * world;
        vAway = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      varying float vAway;
      void main() {
        float d = max(0.0, 1.0 - length(vUv));
        float flick = 0.8 + 0.2 * sin(uTime * 23.0 + vSeed) * sin(uTime * 13.7 + vSeed * 2.0);
        gl_FragColor = vec4(uColor * (d * d * 0.85 + pow(d, 8.0) * 1.2) * flick * exp(-vAway * 0.004), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sticks = new THREE.InstancedMesh(stickGeo, stickMat, MOST);
  const glows = new THREE.InstancedMesh(glowGeo, glowMat, MOST);
  glows.renderOrder = 2;
  for (const mesh of [sticks, glows]) {
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
  }
  g.scene.add(sticks, glows);
  /* ---- what the light bars throw on the ground: one soft pool on each side of the car, taking turns */
  const washMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { uPower: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAway;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vTint = instanceColor;
        vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        vAway = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAway;
      void main() {
        float d = max(0.0, 1.0 - length(vUv));
        gl_FragColor = vec4(vTint * d * d * uPower * exp(-vAway * 0.006), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const washGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const wash = new THREE.InstancedMesh(washGeo, washMat, CARS * 2);
  wash.setColorAt(0, pink);
  wash.count = 0;
  wash.visible = false;
  wash.frustumCulled = false;
  wash.renderOrder = 2;
  g.scene.add(wash);
  const red = new THREE.Color(PALETTE.police[0]);
  const blue = new THREE.Color(PALETTE.police[1]);
  const tint = new THREE.Color();
  const wide = new THREE.Vector3(15, 1, 13);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const left = { x: 0, z: 0 };
  return {
    set(blocks) {
      let n = 0;
      for (const b of blocks) {
        leftOf(b.heading, left);
        for (const row of ROWS) {
          for (const side of ACROSS) {
            if (n >= MOST) break;
            // a shallow arrow pointing at the cars, each stick thrown down a little differently
            const back = row + Math.sign(row) * (2.1 - Math.abs(side) * 0.5);
            at.set(b.x + Math.sin(b.heading) * back + left.x * side, 0, b.z + Math.cos(b.heading) * back + left.z * side);
            q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.heading + Math.sin(n * 2.3) * 0.7);
            m.compose(at, q, one);
            sticks.setMatrixAt(n, m);
            glows.setMatrixAt(n, m);
            n++;
          }
        }
      }
      for (const mesh of [sticks, glows]) {
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    update(cars) {
      glowMat.uniforms.uTime.value = g.time;
      let n = 0;
      for (const v of cars) {
        if (n >= CARS * 2 || v.dead) continue;
        leftOf(v.heading, left);
        // the same beat as the lamps on the roof: two flashes to one side, two to the other
        const beat = (g.time * 11 + v.id * 3) % 8;
        for (const side of [1, -1]) {
          const t = side > 0 ? beat : (beat + 4) % 8;
          const flash = t < 3.4 ? clamp01(1 - (t % 2) * 0.55) : 0;
          at.set(v.x + left.x * side * 2.6, v.y + 0.07, v.z + left.z * side * 2.6);
          q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, v.heading);
          m.compose(at, q, wide);
          wash.setMatrixAt(n, m);
          wash.setColorAt(n, tint.copy(side > 0 ? red : blue).multiplyScalar(0.05 + flash));
          n++;
        }
      }
      wash.count = n;
      wash.visible = n > 0;
      if (!n) return;
      washMat.uniforms.uPower.value = 0.25 + 0.65 * clamp01(g.env.night);
      wash.instanceMatrix.needsUpdate = true;
      if (wash.instanceColor) wash.instanceColor.needsUpdate = true;
    },
    dispose() {
      g.scene.remove(sticks, glows, wash);
      wash.dispose();
      washGeo.dispose();
      washMat.dispose();
      sticks.dispose();
      glows.dispose();
      stickGeo.dispose();
      glowGeo.dispose();
      stickMat.dispose();
      glowMat.dispose();
    },
  };
}
