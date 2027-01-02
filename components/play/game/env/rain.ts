/**
 * Rain: streaks in a box that travels with the camera, rings where drops land, and the bolt of a lightning strike.
 * The streaks are placed entirely in the shader, so a downpour costs one draw call and no work per drop.
 */
import * as THREE from "three";
import { SEA } from "../config";
import type { Game, Rng } from "../types";

const BOX = new THREE.Vector3(38, 26, 38);
const MAX_STREAKS = 9000;
const MAX_RINGS = 220;
const RING_LIFE = 0.5;

const STREAK_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform vec3 uBox;
uniform vec3 uOffset;
uniform vec3 uFall;
uniform vec3 uCamVel;
uniform float uAmount;
varying vec2 vQ;
varying float vAlpha;
void main() {
  // three speeds of drop, in quarters, so the shared offset can wrap without any of them jumping
  float quick = 0.75 + 0.25 * floor(seed.w * 3.0);
  vec3 p = seed.xyz * uBox + vec3(uOffset.x, uOffset.y * quick, uOffset.z);
  vec3 rel = mod(p - cameraPosition + 0.5 * uBox, uBox) - 0.5 * uBox;
  vec3 world = cameraPosition + rel;
  // a streak lies along the way the drop moves as the camera sees it: driving fast leans the rain towards you
  vec3 vel = vec3(uFall.x, uFall.y * quick, uFall.z) - uCamVel;
  float speed = length(vel);
  vec3 axis = vel / max(speed, 0.001);
  float dist = length(rel);
  // near drops are kept short: a streak across half the screen reads as a scratch, not as rain
  float len = clamp(speed * 0.03, 0.3, 2.2) * clamp(dist / 9.0, 0.3, 1.0);
  vec3 side = normalize(cross(axis, -rel) + vec3(0.0001, 0.0, 0.0002));
  // about a pixel and a half wide at any distance
  float width = dist * 0.00095;
  world += axis * (position.y - 0.5) * len + side * position.x * width;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vQ = position.xy;
  float on = step(fract(seed.w * 37.0), uAmount);
  vAlpha = on * smoothstep(0.5 * uBox.x, 0.3 * uBox.x, dist) * smoothstep(0.8, 4.0, dist);
  if (on < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const STREAK_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vQ;
varying float vAlpha;
void main() {
  float a = (1.0 - vQ.x * vQ.x) * smoothstep(0.0, 0.25, vQ.y) * smoothstep(1.0, 0.55, vQ.y);
  gl_FragColor = vec4(uColor, a * vAlpha * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VERTEX = /* glsl */ `
attribute vec4 drop;
uniform float uTime;
uniform float uLife;
varying vec2 vQ;
varying float vAge;
void main() {
  float age = (uTime - drop.w) / uLife;
  vAge = age;
  vQ = position.xy;
  float r = mix(0.05, 0.5, sqrt(clamp(age, 0.0, 1.0)));
  vec3 world = drop.xyz + vec3(position.x * r, 0.0, position.y * r);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (age <= 0.0 || age >= 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const RING_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vQ;
varying float vAge;
void main() {
  float d = length(vQ);
  float ring = smoothstep(0.55, 0.8, d) * smoothstep(1.0, 0.86, d);
  float fade = (1.0 - vAge);
  gl_FragColor = vec4(uColor, ring * fade * fade * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Rain {
  /** amount 0..1; wind in m/s along x and z; color: what the drops catch of the light */
  update(dt: number, amount: number, windX: number, windZ: number, color: THREE.Color): void;
  setBudget(particles: number): void;
  /** Shows a bolt somewhere ahead of the camera. Returns how far away it struck, in metres. */
  strike(): number;
  dispose(): void;
}

export function createRain(g: Game, rng: Rng): Rain {
  const root = new THREE.Group();
  root.name = "rain";
  let budget = g.quality.particles;

  /* streaks */
  const quad = new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]);
  const streaks = new THREE.InstancedBufferGeometry();
  streaks.setAttribute("position", new THREE.BufferAttribute(quad, 3));
  streaks.setIndex([0, 1, 2, 2, 1, 3]);
  const seeds = new Float32Array(MAX_STREAKS * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng();
  streaks.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  streaks.instanceCount = MAX_STREAKS;
  const streakU = {
    uBox: { value: BOX },
    uOffset: { value: new THREE.Vector3() },
    uFall: { value: new THREE.Vector3(0, -20, 0) },
    uCamVel: { value: new THREE.Vector3() },
    uAmount: { value: 0 },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.5 },
  };
  const streakMaterial = new THREE.ShaderMaterial({
    name: "rain",
    uniforms: streakU,
    vertexShader: STREAK_VERTEX,
    fragmentShader: STREAK_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const streakMesh = new THREE.Mesh(streaks, streakMaterial);
  streakMesh.frustumCulled = false;
  streakMesh.renderOrder = 20;
  streakMesh.visible = false;
  root.add(streakMesh);

  /* rings */
  const flat = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  const rings = new THREE.InstancedBufferGeometry();
  rings.setAttribute("position", new THREE.BufferAttribute(flat, 3));
  rings.setIndex([0, 1, 2, 2, 1, 3]);
  const drops = new Float32Array(MAX_RINGS * 4);
  for (let i = 0; i < MAX_RINGS; i++) drops[i * 4 + 3] = -100;
  const dropAttr = new THREE.InstancedBufferAttribute(drops, 4);
  dropAttr.setUsage(THREE.DynamicDrawUsage);
  rings.setAttribute("drop", dropAttr);
  rings.instanceCount = MAX_RINGS;
  const ringU = {
    uTime: { value: 0 },
    uLife: { value: RING_LIFE },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.5 },
  };
  const ringMaterial = new THREE.ShaderMaterial({
    name: "rain-rings",
    uniforms: ringU,
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const ringMesh = new THREE.Mesh(rings, ringMaterial);
  ringMesh.frustumCulled = false;
  ringMesh.renderOrder = 19;
  ringMesh.visible = false;
  root.add(ringMesh);

  /* the bolt: a ribbon of short straight pieces, rebuilt in place for every strike */
  const PIECES = 56;
  const boltPos = new Float32Array(PIECES * 4 * 3);
  const boltGeometry = new THREE.BufferGeometry();
  const boltAttr = new THREE.BufferAttribute(boltPos, 3);
  boltAttr.setUsage(THREE.DynamicDrawUsage);
  boltGeometry.setAttribute("position", boltAttr);
  const boltIndex: number[] = [];
  for (let i = 0; i < PIECES; i++) boltIndex.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  boltGeometry.setIndex(boltIndex);
  boltGeometry.setDrawRange(0, 0);
  // far brighter than white, so that the bloom makes it burn
  const boltMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 10.5, 14), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const bolt = new THREE.Mesh(boltGeometry, boltMaterial);
  bolt.frustumCulled = false;
  bolt.visible = false;
  bolt.renderOrder = 18;
  root.add(bolt);
  let boltLeft = 0;

  g.scene.add(root);

  const last = new THREE.Vector3().copy(g.camera.position);
  const camVel = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  let time = 0;
  let next = 0;
  let owed = 0;
  let wasOn = false;

  /** Writes one piece of the bolt: from a to b in the plane of the strike, as wide as asked. */
  function piece(i: number, ox: number, oz: number, rx: number, rz: number, au: number, ay: number, bu: number, by: number, wide: number) {
    const du = bu - au;
    const dy = by - ay;
    const l = Math.hypot(du, dy) || 1;
    const nu = (-dy / l) * wide;
    const ny = (du / l) * wide;
    const o = i * 12;
    const put = (k: number, u: number, y: number) => {
      boltPos[o + k * 3] = ox + rx * u;
      boltPos[o + k * 3 + 1] = y;
      boltPos[o + k * 3 + 2] = oz + rz * u;
    };
    put(0, au - nu, ay - ny);
    put(1, au + nu, ay + ny);
    put(2, bu - nu, by - ny);
    put(3, bu + nu, by + ny);
  }

  return {
    update(dt, amount, windX, windZ, color) {
      const cam = g.camera.position;
      time += dt;
      // the camera's speed, smoothed: a cut or a teleport must not throw the rain sideways
      if (dt > 0) {
        const jump = cam.distanceTo(last);
        if (jump > 40) camVel.set(0, 0, 0);
        else {
          const k = 1 - Math.exp(-10 * dt);
          camVel.x += ((cam.x - last.x) / dt - camVel.x) * k;
          camVel.y += ((cam.y - last.y) / dt - camVel.y) * k;
          camVel.z += ((cam.z - last.z) / dt - camVel.z) * k;
        }
        last.copy(cam);
      }

      if (boltLeft > 0) {
        boltLeft -= dt;
        // it stutters as it dies
        boltMaterial.opacity = boltLeft > 0.16 ? 1 : boltLeft > 0.11 ? 0.15 : Math.max(0, boltLeft / 0.11);
        if (boltLeft <= 0) bolt.visible = false;
      }

      const on = amount > 0.01;
      if (on !== wasOn) {
        wasOn = on;
        streakMesh.visible = ringMesh.visible = on;
      }
      if (!on) return;

      const fall = 19 + amount * 6;
      streakU.uFall.value.set(windX, -fall, windZ);
      const off = streakU.uOffset.value;
      off.x = (off.x + windX * dt) % BOX.x;
      off.y = (off.y - fall * dt) % (BOX.y * 4);
      off.z = (off.z + windZ * dt) % BOX.z;
      streakU.uCamVel.value.copy(camVel);
      streakU.uAmount.value = amount * Math.min(1, 0.45 + budget * 0.55);
      streakU.uColor.value.copy(color);
      streakU.uOpacity.value = 0.2 + 0.14 * amount;

      ringU.uTime.value = time;
      ringU.uColor.value.copy(color);
      ringU.uOpacity.value = 0.32;
      owed += dt * 260 * amount * budget;
      if (owed >= 1) {
        g.camera.getWorldDirection(ahead);
        const fl = Math.hypot(ahead.x, ahead.z) || 1;
        const cx = cam.x + (ahead.x / fl) * 11;
        const cz = cam.z + (ahead.z / fl) * 11;
        let made = 0;
        while (owed >= 1 && made < 12) {
          owed -= 1;
          made++;
          const a = rng() * Math.PI * 2;
          const r = 2 + 22 * Math.sqrt(rng());
          const x = cx + Math.cos(a) * r;
          const z = cz + Math.sin(a) * r;
          const o = next * 4;
          next = (next + 1) % MAX_RINGS;
          drops[o] = x;
          drops[o + 1] = (g.world.isWater(x, z) ? SEA : g.world.ground(x, z)) + 0.04;
          drops[o + 2] = z;
          drops[o + 3] = time - rng() * 0.05;
        }
        if (owed > 12) owed = 0;
        dropAttr.needsUpdate = true;
      }
    },
    setBudget(particles) {
      budget = particles;
      streaks.instanceCount = Math.max(600, Math.round(MAX_STREAKS * Math.min(1, particles)));
    },
    strike() {
      const cam = g.camera;
      cam.getWorldDirection(ahead);
      // somewhere in the half of the sky the camera faces, so that it is usually seen
      const yaw = Math.atan2(ahead.x, ahead.z) + (rng() - 0.5) * 1.25;
      const far = 340 + rng() * 260;
      const ox = cam.position.x + Math.sin(yaw) * far;
      const oz = cam.position.z + Math.cos(yaw) * far;
      // the plane of the bolt faces the camera
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const top = 250 + rng() * 90;
      const wide = far * 0.0042;
      let u = (rng() - 0.5) * 40;
      let y = top;
      let n = 0;
      while (y > 0 && n < PIECES - 12) {
        const drop = 14 + rng() * 26;
        const nu = u + (rng() - 0.5) * 44;
        const ny = Math.max(0, y - drop);
        piece(n++, ox, oz, rx, rz, u, y, nu, ny, wide);
        // a fork now and then: thinner, and it dies out after a few pieces
        if (rng() < 0.3 && n < PIECES - 6 && y < top - 40) {
          let bu = u;
          let by = y;
          const lean = rng() < 0.5 ? -1 : 1;
          const count = 2 + Math.floor(rng() * 3);
          for (let k = 0; k < count && n < PIECES; k++) {
            const eu = bu + lean * (14 + rng() * 24);
            const ey = Math.max(0, by - (8 + rng() * 18));
            piece(n++, ox, oz, rx, rz, bu, by, eu, ey, wide * 0.5);
            bu = eu;
            by = ey;
          }
        }
        u = nu;
        y = ny;
      }
      boltAttr.needsUpdate = true;
      boltGeometry.setDrawRange(0, n * 6);
      boltMaterial.opacity = 1;
      bolt.visible = true;
      boltLeft = 0.24;
      return far;
    },
    dispose() {
      g.scene.remove(root);
      streaks.dispose();
      streakMaterial.dispose();
      rings.dispose();
      ringMaterial.dispose();
      boltGeometry.dispose();
      boltMaterial.dispose();
    },
  };
}
