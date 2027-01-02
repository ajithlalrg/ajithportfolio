/**
 * The skill chips: small glowing circuit tiles that turn over a disc of light, one for every skill on the owner's
 * page, each group in the colour of the district that teaches it. All of them are one draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvas2d } from "../draw";
import type { Game } from "../types";
import { clamp01, seeded } from "../util";
import type { Finder } from "./finder";
import type { Glow } from "./glow";
import type { ChipSpot } from "./spots";

const PAY = 20;
/** how near Kit's middle must come, on foot and on wheels */
const REACH = 1.25;
const REACH_WHEELS = 2.3;
const SHOWN = 240;
const TENTH = 10;

const VERTEX = /* glsl */ `
attribute float aPart; // 0 the dark body, 1 the metal feet, 2 the two faces
attribute vec3 iTint;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vTint;
varying vec3 vEye;
varying float vPart;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vTint = iTint;
  vPart = aPart;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vEye = normalize(cameraPosition - world.xyz);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uTraces;
uniform float uTime;
uniform float uNight;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vTint;
varying vec3 vEye;
varying float vPart;
#include <fog_pars_fragment>
void main() {
  vec3 n = normalize(vNormalW);
  float lit = mix(0.9, 0.34, uNight) * (0.55 + 0.45 * n.y) + 0.25;
  float rim = pow(1.0 - abs(dot(n, vEye)), 2.5);
  vec3 c;
  if (vPart < 0.5) c = mix(vec3(0.02, 0.025, 0.06), vTint, 0.28) * lit + vTint * (rim * 1.1 + 0.16);
  else if (vPart < 1.5) c = mix(vec3(0.95, 0.88, 0.7), vTint, 0.25) * (lit + 0.25) + vTint * rim * 0.6;
  else {
    vec4 t = texture2D(uTraces, vUv);
    // light runs out along the traces from the core
    float away = length(vUv - 0.5) * 2.0;
    float pulse = 0.65 + 0.6 * pow(0.5 + 0.5 * sin(away * 7.0 - uTime * 5.0), 3.0);
    c = mix(vec3(0.015, 0.02, 0.05), vTint, 0.16) * lit + vTint * t.r * pulse * 2.1 + mix(vTint, vec3(1.0), 0.5) * t.g * (1.9 + 0.5 * sin(uTime * 3.0));
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** The face: traces in the red of the picture, the core and its solder points in the green. */
function traces() {
  const S = 256;
  const [canvas, c] = canvas2d(S, S);
  c.fillStyle = "#000000";
  c.fillRect(0, 0, S, S);
  const rng = seeded(1931);
  c.globalCompositeOperation = "lighter";
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = "#ff0000";
  c.lineWidth = 7;
  c.strokeRect(13, 13, S - 26, S - 26);
  c.lineWidth = 6;
  const ends: [number, number][] = [];
  for (let side = 0; side < 4; side++) {
    c.save();
    c.translate(S / 2, S / 2);
    c.rotate((side * Math.PI) / 2);
    for (let i = -2; i <= 2; i++) {
      // out of the core, a bend, and on to the edge
      const from = i * 15;
      const to = i * 35 + (rng() - 0.5) * 6;
      const bend = 62 + Math.abs(i) * 8;
      const end = i % 2 ? 110 : 92;
      c.beginPath();
      c.moveTo(from, 42);
      c.lineTo(from, bend);
      c.lineTo(to, bend + Math.abs(to - from) * 0.8);
      c.lineTo(to, Math.max(end, bend + Math.abs(to - from) * 0.8 + 6));
      c.stroke();
      if (i % 2 === 0) ends.push([to, Math.max(end, bend + Math.abs(to - from) * 0.8 + 6)]);
    }
    c.fillStyle = "#00ff00";
    for (const [x, y] of ends.splice(0)) {
      c.beginPath();
      c.arc(x, y, 7, 0, 7);
      c.fill();
    }
    c.restore();
  }
  c.globalCompositeOperation = "source-over";
  c.fillStyle = "#00e000";
  c.fillRect(S / 2 - 40, S / 2 - 40, 80, 80);
  c.fillStyle = "#300000";
  c.fillRect(S / 2 - 31, S / 2 - 31, 62, 62);
  // a pair of angle brackets and a stroke: what all of this is written in
  c.strokeStyle = "#00ff00";
  c.lineWidth = 7;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(S / 2 + s * 12, S / 2 - 15);
    c.lineTo(S / 2 + s * 24, S / 2);
    c.lineTo(S / 2 + s * 12, S / 2 + 15);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(S / 2 + 5, S / 2 - 18);
  c.lineTo(S / 2 - 5, S / 2 + 18);
  c.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

function shape() {
  const tag = (geo: THREE.BufferGeometry, part: number) => {
    const n = geo.getAttribute("position").count;
    geo.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    return geo.toNonIndexed();
  };
  const W = 0.25;
  const D = 0.045;
  const parts: THREE.BufferGeometry[] = [tag(new THREE.BoxGeometry(W * 2, W * 2, D * 2), 0)];
  for (const s of [1, -1]) {
    const face = new THREE.PlaneGeometry(W * 1.9, W * 1.9);
    if (s < 0) face.rotateY(Math.PI);
    parts.push(tag(face.translate(0, 0, s * (D + 0.003)), 2));
  }
  for (let i = -2; i <= 2; i++) {
    for (const s of [-1, 1]) {
      parts.push(tag(new THREE.BoxGeometry(0.035, 0.075, 0.03).translate(i * 0.095, s * (W + 0.032), 0), 1));
      parts.push(tag(new THREE.BoxGeometry(0.075, 0.035, 0.03).translate(s * (W + 0.032), i * 0.095, 0), 1));
    }
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export interface Chips {
  update(dt: number): void;
  dispose(): void;
}

export function createChips(g: Game, spots: ChipSpot[], find: Finder, glow: Glow): Chips {
  const geometry = shape();
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, spots.length) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("iTint", tint);
  const texture = traces();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTraces: { value: null }, uTime: { value: 0 }, uNight: { value: 0 } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
  });
  material.uniforms.uTraces.value = texture;
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, spots.length));
  mesh.name = "skill chips";
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  g.scene.add(mesh);

  const colors = spots.map((s) => {
    const c = new THREE.Color(g.world.districts.find((d) => d.id === s.district)?.color ?? "#20e3ff");
    // a pure colour goes dark at night: every chip keeps a little of each channel
    return c.lerp(new THREE.Color("#ffffff"), 0.12);
  });
  const hex = colors.map((c) => `#${c.getHexString()}`);
  for (const s of spots) find.mark({ x: s.x, z: s.z, district: s.district, icon: "chip", label: "Skill chip", near: 120, done: () => find.has("chips", s.id) });

  const groups = g.content.skills;
  const toolbox = () => {
    if (g.notes.has("toolbox") || find.list("chips").length < TENTH) return;
    find.later(() => void g.notes.unlock("toolbox"));
  };
  g.notes.hint("toolbox", "Find ten skill chips");
  toolbox();

  /** A ticket's own words come first: a chip picked up on the way is told once, when the ticket is over. */
  let held = "";
  const tell = (text: string) => {
    if (g.missions.active === null) {
      g.ui.toast(text, "chip", 3);
      return;
    }
    if (!held) {
      find.later(() => {
        g.ui.toast(held, "chip", 3);
        held = "";
      });
    }
    held = text;
  };

  const take = (i: number) => {
    const s = spots[i];
    const n = find.take("chips", s.id, PAY);
    if (!n) return;
    const inGroup = spots.filter((o) => o.group === s.group);
    const left = inGroup.filter((o) => !find.has("chips", o.id)).length;
    g.fx.burst(s.x, s.y + 1, s.z, hex[i], 22);
    g.input.rumble(0.15, 0.4, 90);
    tell(`${s.name} · ${n} of ${spots.length}`);
    if (n === TENTH) toolbox();
    if (left === 0) {
      const group = groups[s.group];
      find.later(() => void g.notes.show({ title: group.group, text: `${group.items.join(", ")}.` }));
    }
  };

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  return {
    update() {
      const p = g.player.pos;
      const cam = g.camera.position;
      const t = g.time;
      const night = clamp01(g.env.night);
      material.uniforms.uTime.value = t;
      material.uniforms.uNight.value = night;
      const wheels = g.player.mode === "vehicle";
      const reach = wheels ? REACH_WHEELS : REACH;
      const may = g.player.health > 0 && !g.cam.inCutscene;
      const found = find.list("chips");
      let n = 0;
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        const away = Math.abs(s.x - cam.x) + Math.abs(s.z - cam.z);
        if (away > SHOWN * 1.42 || found.includes(s.id)) continue;
        const dx = s.x - p.x;
        const dz = s.z - p.z;
        if (may && dx * dx + dz * dz < reach * reach && p.y - s.y < 2.2 && s.y - p.y < 1.4) {
          take(i);
          continue;
        }
        const d = Math.hypot(s.x - cam.x, s.z - cam.z);
        if (d > SHOWN) continue;
        const y = s.y + 1.05 + Math.sin(t * 1.9 + i) * 0.1;
        // it leans as it turns, so that both its face and its edge catch the eye; far away it is drawn a little larger
        m.compose(at.set(s.x, y, s.z), q.setFromEuler(e.set(0.22, t * 1.5 + i * 1.7, 0.12, "YXZ")), size.setScalar(1.12 + clamp01((d - 14) / 50) * 0.9));
        mesh.setMatrixAt(n, m);
        const c = colors[i];
        tint.setXYZ(n, c.r, c.g, c.b);
        n++;
        const beat = 0.85 + 0.15 * Math.sin(t * 3 + i);
        glow.disc(s.x, s.y + 0.23, s.z, 1.05, c, (0.35 + night * 0.45) * beat);
        glow.halo(s.x, y, s.z, 0.95, c, (0.22 + night * 0.36 + clamp01((d - 20) / 40) * 0.5) * beat);
        if (d > 7) glow.beam(s.x, s.y + 0.2, s.z, 0.2, 5 + clamp01((d - 20) / 50) * 5, c, (0.25 + night * 0.35 + clamp01((d - 25) / 40) * 0.35) * clamp01((d - 7) / 14));
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) {
        mesh.instanceMatrix.needsUpdate = true;
        tint.needsUpdate = true;
      }
    },
    dispose() {
      g.scene.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
