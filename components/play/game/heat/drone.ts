/**
 * The spotter: a small flying body with a searchlight. It stays over the street near whoever it looks for, slides
 * along tall buildings instead of passing through them, and loses sight behind them like everybody else.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import type { Game, Vec2 } from "../types";
import { clamp, clamp01, damp, dampAngle, headingTo } from "../util";

const HIGH = 15;
const TOP = 47;
const SIGHT = 60;
/** Nothing lower than this hides the player from above. */
const COVER = 7.5;

export interface Drone {
  readonly here: boolean;
  /** It has the player in its light. */
  readonly sees: boolean;
  /** Comes in from out of sight over (x, z). */
  call(x: number, z: number): void;
  /** Looks again at once. */
  blink(): void;
  /** Climbs away and is gone. */
  dismiss(): void;
  /** target: where to look. lit: the player itself is there; otherwise the light sweeps about. */
  update(dt: number, target: Vec2, height: number, player: { x: number; z: number; vx: number; vz: number }, lit: boolean): void;
  dispose(): void;
}

/** One colour for a whole piece, so that the body can be a single mesh. */
const paint = (geo: THREE.BufferGeometry, color: string, lift = 1) => {
  const c = new THREE.Color(color).multiplyScalar(lift);
  const n = geo.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  geo.deleteAttribute("uv");
  return geo.index ? geo.toNonIndexed() : geo;
};
const ARMS: [number, number][] = [
  [1.15, 1.05],
  [-1.15, 1.05],
  [1.15, -1.05],
  [-1.15, -1.05],
];

export function createDrone(g: Game): Drone {
  const white = "#eef1ff";
  const ink = "#1b2038";
  const parts: THREE.BufferGeometry[] = [
    // a flat hull with a raised back, a dark visor in front and a white stripe down the middle
    paint(new THREE.SphereGeometry(0.72, 14, 8).scale(1, 0.42, 1.35), ink, 1.6),
    paint(new THREE.SphereGeometry(0.5, 12, 7).scale(0.62, 0.55, 1.5).translate(0, 0.16, -0.05), white, 0.85),
    paint(new THREE.BoxGeometry(0.9, 0.1, 0.3).translate(0, 0.02, 0.86), "#05070f"),
    paint(new THREE.CylinderGeometry(0.26, 0.34, 0.3, 12).translate(0, -0.32, 0.25), "#3a4166"),
    // the tail fin
    paint(new THREE.BoxGeometry(0.07, 0.42, 0.46).rotateX(-0.35).translate(0, 0.42, -0.86), white, 0.85),
  ];
  for (const [x, z] of ARMS) {
    parts.push(paint(new THREE.BoxGeometry(0.13, 0.09, Math.hypot(x, z)).translate(0, 0, Math.hypot(x, z) / 2).rotateY(Math.atan2(x, z)), "#3a4166"));
    parts.push(paint(new THREE.TorusGeometry(0.58, 0.055, 6, 20).rotateX(Math.PI / 2).translate(x, 0.07, z), x > 0 ? PALETTE.police[0] : PALETTE.police[1], 0.75));
    parts.push(paint(new THREE.CylinderGeometry(0.09, 0.11, 0.2, 8).translate(x, 0.04, z), "#05070f"));
  }
  const bodyGeo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35, emissive: "#20264a", emissiveIntensity: 0.5 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;

  const bladeGeo = mergeGeometries(ARMS.map(([x, z]) => new THREE.CircleGeometry(0.53, 18).rotateX(-Math.PI / 2).translate(x, 0.1, z)));
  const bladeMat = new THREE.MeshBasicMaterial({ color: "#aebcff", transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const blades = new THREE.Mesh(bladeGeo, bladeMat);

  const lensGeo = new THREE.SphereGeometry(0.24, 12, 8).translate(0, -0.47, 0.25);
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.3, 6) });
  const lens = new THREE.Mesh(lensGeo, lensMat);

  // the light bar, as on the cars: one side red, the other blue
  const barGeo = new THREE.BoxGeometry(0.42, 0.13, 0.2);
  const redMat = new THREE.MeshBasicMaterial();
  const blueMat = new THREE.MeshBasicMaterial();
  const red = new THREE.Mesh(barGeo, redMat);
  const blue = new THREE.Mesh(barGeo, blueMat);
  red.position.set(0.25, 0.47, -0.15);
  blue.position.set(-0.25, 0.47, -0.15);

  const craft = new THREE.Group();
  craft.scale.setScalar(1.35);
  craft.add(body, blades, lens, red, blue);
  craft.rotation.order = "YXZ";

  /* ---- the beam: a cone that is brightest at the lens and soft at its edges, and its disc on the ground */
  const coneGeo = new THREE.CylinderGeometry(0.03, 1, 1, 36, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color("#cfe2ff") } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vNormalV;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        vAlong = position.z;
        vNormalV = normalize(normalMatrix * normal);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 view = viewMatrix * world;
        vView = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      uniform float uTime;
      uniform vec3 uColor;
      varying float vAlong;
      varying vec3 vNormalV;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        float edge = abs(dot(normalize(vNormalV), normalize(vView)));
        // slow bands drift through it, like dust in a beam
        float dust = 0.82 + 0.18 * sin(vWorld.x * 0.9 + vWorld.y * 1.7 + uTime * 0.8) * sin(vWorld.z * 1.1 - vWorld.y + uTime * 0.6);
        float a = pow(edge, 1.7) * mix(0.55, 0.1, sqrt(clamp(vAlong, 0.0, 1.0))) * dust;
        a *= smoothstep(1.0, 4.0, length(vView));
        gl_FragColor = vec4(uColor * a * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.frustumCulled = false;
  cone.renderOrder = 4;
  const discGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const discMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: { uPower: { value: 0 }, uColor: { value: new THREE.Color("#dbe8ff") } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = length(vUv);
        float pool = 1.0 - smoothstep(0.62, 1.0, d);
        float ring = smoothstep(0.66, 0.84, d) * (1.0 - smoothstep(0.84, 0.98, d));
        gl_FragColor = vec4(uColor * (pool * (0.24 + 0.16 * (1.0 - d)) + ring * 0.3) * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.renderOrder = 2;

  const root = new THREE.Group();
  root.add(craft, cone, disc);
  root.visible = false;
  g.scene.add(root);

  let here = false;
  let leaving = false;
  let sees = false;
  let look = 0;
  let power = 0;
  const pos = { x: 0, z: 0 };
  let y = HIGH;
  let vx = 0;
  let vz = 0;
  let heading = 0;
  /** where the light falls: it trails what it follows a little, so that it reads as somebody aiming it */
  const spot = new THREE.Vector3();
  const from = new THREE.Vector3();
  let tiltX = 0;
  let tiltZ = 0;

  return {
    get here() {
      return here && !leaving;
    },
    get sees() {
      return here && !leaving && sees;
    },
    call(x, z) {
      if (here) {
        leaving = false;
        return;
      }
      here = true;
      leaving = false;
      sees = false;
      power = 0;
      pos.x = x;
      pos.z = z;
      y = 44;
      vx = vz = 0;
      spot.set(x, 0, z);
      heading = 0;
      root.visible = true;
    },
    blink() {
      sees = false;
      look = 0;
    },
    dismiss() {
      if (!here) return;
      leaving = true;
      sees = false;
    },
    update(dt, target, height, player, lit) {
      if (!here) return;
      const t = g.time;
      look -= dt;
      if (look <= 0) {
        look = 0.18;
        const d = Math.hypot(player.x - pos.x, player.z - pos.z);
        sees = !leaving && d < SIGHT && y < 26 && g.physics.clear(pos.x, pos.z, player.x, player.z, Math.max(COVER, height + 2));
      }
      /* ---- flight: behind and to one side of what it follows, so that the beam falls at a slant and can be seen */
      const swing = t * 0.35;
      const back = lit ? 9 : 14;
      let gx = target.x + Math.sin(swing) * back;
      let gz = target.z + Math.cos(swing) * back;
      if (lit) {
        // led a little by the speed, or it would trail a fast car by its whole lag
        gx += player.vx * 0.45;
        gz += player.vz * 0.45;
      }
      let wx = (gx - pos.x) * 1.6;
      let wz = (gz - pos.z) * 1.6;
      const want = Math.hypot(wx, wz);
      if (want > TOP) {
        wx *= TOP / want;
        wz *= TOP / want;
      }
      if (leaving) {
        wx = Math.sin(heading) * 16;
        wz = Math.cos(heading) * 16;
      }
      const ax = clamp((wx - vx) * 2.6, -34, 34);
      const az = clamp((wz - vz) * 2.6, -34, 34);
      vx += ax * dt;
      vz += az * dt;
      pos.x += vx * dt;
      pos.z += vz * dt;
      // the taller houses are in its way too: it slides along them
      const hit = y < 40 && !leaving ? g.physics.resolve(pos, 1.6, y - 1, 0) : null;
      if (hit) {
        const into = vx * hit.nx + vz * hit.nz;
        if (into < 0) {
          vx -= into * hit.nx;
          vz -= into * hit.nz;
        }
      }
      y = leaving ? y + 15 * dt : damp(y, HIGH + Math.sin(t * 1.3) * 0.5 + height * 0.6, 1.5, dt);
      if (Math.hypot(vx, vz) > 2) heading = dampAngle(heading, lit ? headingTo(pos.x, pos.z, target.x, target.z) : Math.atan2(vx, vz), 4, dt);

      if (leaving && y > 75) {
        here = leaving = false;
        root.visible = false;
        return;
      }
      /* ---- it leans into its own pushes, as rotor craft do */
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      tiltX = damp(tiltX, clamp((ax * sin + az * cos) * 0.014 + (vx * sin + vz * cos) * 0.006, -0.5, 0.5), 6, dt);
      tiltZ = damp(tiltZ, clamp(-(ax * cos - az * sin) * 0.014, -0.5, 0.5), 6, dt);
      craft.position.set(pos.x, y, pos.z);
      craft.rotation.set(tiltX, heading, tiltZ);
      const beat = Math.floor(t * 9) % 6;
      const r = beat === 0 || beat === 2;
      const b = beat === 3 || beat === 5;
      redMat.color.setRGB(r ? 8 : 0.35, r ? 0.35 : 0.02, r ? 0.3 : 0.03);
      blueMat.color.setRGB(b ? 0.3 : 0.02, b ? 1 : 0.05, b ? 9 : 0.4);
      bladeMat.opacity = 0.13 + 0.05 * Math.sin(t * 60);

      /* ---- the light */
      const gone = leaving || g.world.isWater(target.x, target.z) ? 0.25 : 1;
      const sweep = lit ? 0 : 9;
      const sx = target.x + Math.sin(t * 1.3) * sweep;
      const sz = target.z + Math.cos(t * 0.9) * sweep;
      const rate = lit ? 9 : 2.6;
      spot.x = damp(spot.x, sx + (lit ? player.vx * 0.1 : 0), rate, dt);
      spot.z = damp(spot.z, sz + (lit ? player.vz * 0.1 : 0), rate, dt);
      // it only reaches so far: a light that is left behind stays near the drone
      const reach = Math.hypot(spot.x - pos.x, spot.z - pos.z);
      if (reach > 34) {
        spot.x = pos.x + ((spot.x - pos.x) * 34) / reach;
        spot.z = pos.z + ((spot.z - pos.z) * 34) / reach;
      }
      spot.y = g.world.ground(spot.x, spot.z) + 0.1;
      power = damp(power, leaving ? 0 : gone * (0.35 + 0.65 * clamp01(g.env.night)), 3, dt);
      from.set(pos.x + sin * 0.34, y - 0.68, pos.z + cos * 0.34);
      cone.position.copy(from);
      const long = from.distanceTo(spot);
      const wide = clamp(long * 0.2, 2.6, 6.2);
      cone.scale.set(wide, wide, long);
      cone.lookAt(spot);
      disc.position.copy(spot);
      // seen at a slant, the circle is drawn out away from the drone
      disc.rotation.y = headingTo(pos.x, pos.z, spot.x, spot.z);
      disc.scale.set(wide * 1.12, 1, wide * 1.12 * clamp(long / Math.max(4, y), 1, 1.9));
      coneMat.uniforms.uPower.value = power;
      coneMat.uniforms.uTime.value = t;
      discMat.uniforms.uPower.value = power;
    },
    dispose() {
      g.scene.remove(root);
      for (const geo of [bodyGeo, bladeGeo, lensGeo, barGeo, coneGeo, discGeo]) geo.dispose();
      for (const mat of [bodyMat, bladeMat, lensMat, redMat, blueMat, coneMat, discMat]) mat.dispose();
    },
  };
}
