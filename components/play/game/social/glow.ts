/**
 * The few things the social part draws in the world: the light that marks where a favour leads, the lost drone,
 * and the small bot that tags along. Each is one mesh, and all of them share one unlit material whose colours are
 * painted on the corners, brighter than white where they should glow.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";

const tint = new THREE.Color();
/** Paints a whole shape one colour, times a brightness that may fall off with height. */
function paint(geo: THREE.BufferGeometry, color: string, bright: number, fade?: (y: number) => number): THREE.BufferGeometry {
  const pos = geo.getAttribute("position");
  const out = new Float32Array(pos.count * 3);
  tint.set(color);
  for (let i = 0; i < pos.count; i++) {
    const k = bright * (fade ? fade(pos.getY(i)) : 1);
    out[i * 3] = tint.r * k;
    out[i * 3 + 1] = tint.g * k;
    out[i * 3 + 2] = tint.b * k;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(out, 3));
  geo.deleteAttribute("uv");
  geo.deleteAttribute("normal");
  return geo;
}
function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  for (const p of parts) p.dispose();
  return whole;
}

export interface Glow {
  /** the ring on the ground with its tall soft beam */
  readonly marker: THREE.Mesh;
  readonly drone: THREE.Mesh;
  readonly pal: THREE.Mesh;
  dispose(): void;
}

export function createGlow(scene: THREE.Scene): Glow {
  // light: added to what is behind it, so a beam never hides the street
  const light = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
  // bodies: solid, unlit, with eyes and lamps brighter than white so that they bloom
  const solid = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });

  const ring = paint(new THREE.RingGeometry(1.7, 2.2, 40).rotateX(-Math.PI / 2).translate(0, 0.06, 0), PALETTE.sun, 2.4);
  const disc = paint(new THREE.CircleGeometry(1.7, 32).rotateX(-Math.PI / 2).translate(0, 0.05, 0), PALETTE.sun, 0.35);
  const beam = paint(new THREE.CylinderGeometry(0.9, 1.5, 22, 20, 1, true).translate(0, 11, 0), PALETTE.sun, 0.8, (y) => Math.pow(Math.max(0, 1 - y / 22), 1.6));
  const marker = new THREE.Mesh(join([ring, disc, beam]), light);
  marker.renderOrder = 2;

  const droneBody = paint(new THREE.OctahedronGeometry(0.2, 0).scale(1, 0.6, 1), "#e9edf7", 0.8);
  const droneEye = paint(new THREE.SphereGeometry(0.075, 8, 6).translate(0, 0, 0.17), PALETTE.cyan, 3.4);
  const rotors = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => paint(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 10).translate(sx * 0.2, 0.11, sz * 0.2), PALETTE.sun, 1.6)));
  const drone = new THREE.Mesh(join([droneBody, droneEye, ...rotors]), solid);

  // shaded by hand, since nothing lights it: paler on top, a violet belly
  const palBody = paint(new THREE.SphereGeometry(0.19, 14, 10).scale(1, 0.86, 1), "#cfc4ff", 1, (y) => 0.5 + (y + 0.17) * 1.5);
  const palBelt = paint(new THREE.TorusGeometry(0.21, 0.03, 6, 18).rotateX(Math.PI / 2), PALETTE.pink, 1.5);
  const palEye = paint(new THREE.SphereGeometry(0.085, 10, 8).scale(1, 1, 0.6).translate(0, 0.02, 0.15), PALETTE.cyan, 3.6);
  const palAerial = paint(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5).translate(0, 0.24, 0), "#f3f0ff", 0.8);
  const palTip = paint(new THREE.SphereGeometry(0.035, 6, 5).translate(0, 0.33, 0), PALETTE.sun, 3.2);
  const pal = new THREE.Mesh(join([palBody, palBelt, palEye, palAerial, palTip]), solid);
  pal.scale.setScalar(1.25);

  for (const m of [marker, drone, pal]) {
    m.visible = false;
    m.frustumCulled = true;
    scene.add(m);
  }
  return {
    marker,
    drone,
    pal,
    dispose() {
      for (const m of [marker, drone, pal]) {
        m.removeFromParent();
        m.geometry.dispose();
      }
      light.dispose();
      solid.dispose();
    },
  };
}
