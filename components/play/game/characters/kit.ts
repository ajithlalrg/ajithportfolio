/**
 * What makes the hero more than a yellow robot: a courier's pack with running lights (the camera spends most of its
 * time behind Kit, so the back is the face the player knows), an aerial that whips about as Kit moves, the flames of
 * the boots, and a soft shadow on the ground that shows where a jump will come down.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Game } from "../types";
import { clamp, damp } from "../util";
import type { KitRig } from "./rigs";

export interface GearState {
  /** the feet, and the floor under them (far below when there is none) */
  x: number;
  y: number;
  z: number;
  floor: number;
  /** the body can be seen; the shadow on the ground is wanted */
  shown: boolean;
  shadow: boolean;
  /** 0..1: how hard the boots burn */
  thrust: number;
  /** how the body is being pushed, in its own frame (m/s²): x to its left, z ahead */
  pushX: number;
  pushZ: number;
  /** 0..1: the lights of the pack pulse red */
  alarm: number;
}
export interface Gear {
  update(dt: number, s: GearState): void;
  dispose(): void;
}

/** A geometry painted one colour, so that many can be merged and drawn at once. */
function painted(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, bright = 1) {
  const c = new THREE.Color(color).multiplyScalar(bright);
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}
function merged(parts: THREE.BufferGeometry[]) {
  // some of these come with an index and some without: merging wants them all alike
  const plain = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const all = mergeGeometries(plain, false);
  for (const p of parts) p.dispose();
  for (const p of plain) p.dispose();
  return all;
}

export function createGear(g: Game, rig: KitRig): Gear {
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T) => {
    owned.push(thing);
    return thing;
  };

  /* ------------------------------------------------------------- the pack */

  const shell = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }));
  // unlit and brighter than white: these are lamps, and the bloom picks them up
  const lamps = keep(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const pack = new THREE.Group();
  const box = keep(
    merged([
      painted(new RoundedBoxGeometry(0.4, 0.4, 0.2, 3, 0.05), PALETTE.cobalt),
      painted(new RoundedBoxGeometry(0.43, 0.12, 0.23, 3, 0.04).translate(0, 0.18, 0), PALETTE.paper),
      painted(new RoundedBoxGeometry(0.1, 0.22, 0.06, 2, 0.02).translate(-0.23, -0.04, 0), "#1a2270"),
      painted(new RoundedBoxGeometry(0.1, 0.22, 0.06, 2, 0.02).translate(0.23, -0.04, 0), "#1a2270"),
    ]),
  );
  const chevron = (y: number) => [
    new THREE.BoxGeometry(0.12, 0.034, 0.014).rotateZ(0.62).translate(-0.045, y, -0.104),
    new THREE.BoxGeometry(0.12, 0.034, 0.014).rotateZ(-0.62).translate(0.045, y, -0.104),
  ];
  const lights = keep(
    merged([
      ...[...chevron(-0.1), ...chevron(-0.01)].map((c) => painted(c, PALETTE.cyan, 2.6)),
      painted(new THREE.BoxGeometry(0.3, 0.02, 0.014).translate(0, 0.118, -0.118), PALETTE.sun, 2.4),
    ]),
  );
  const packShell = new THREE.Mesh(box, shell);
  packShell.castShadow = true;
  const packLights = new THREE.Mesh(lights, lamps);
  pack.add(packShell, packLights);

  // the aerial: a whip with a lit bead, on a hinge at the corner of the pack
  const aerial = new THREE.Group();
  const whip = new THREE.Mesh(
    keep(
      merged([
        painted(new THREE.CylinderGeometry(0.03, 0.04, 0.04, 8).translate(0, 0.01, 0), "#20242f"),
        painted(new THREE.CylinderGeometry(0.006, 0.011, 0.44, 6).translate(0, 0.22, 0), "#20242f"),
        painted(new THREE.SphereGeometry(0.042, 10, 8).translate(0, 0.46, 0), PALETTE.pink, 3),
      ]),
    ),
    lamps,
  );
  aerial.add(whip);
  // the hinge stays upright on the head; the whip bends on it
  const hinge = new THREE.Group();
  hinge.add(aerial);

  /* ------------------------------------------------------------ the boots */

  // added to the picture, so a colour that fades to black fades to nothing: each flame is bright at the boot and gone at its tip
  const fire = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const flame = (radius: number, length: number, x: number, color: THREE.ColorRepresentation, bright: number) => {
    const cone = painted(new THREE.ConeGeometry(radius, length, 12, 3, true).rotateX(Math.PI).translate(x, -length / 2, 0), color, bright);
    const at = cone.attributes.position;
    const tint = cone.attributes.color;
    for (let i = 0; i < at.count; i++) {
      const k = Math.max(0, 1 + at.getY(i) / length) ** 1.6;
      tint.setXYZ(i, tint.getX(i) * k, tint.getY(i) * k, tint.getZ(i) * k);
    }
    return cone;
  };
  const jet = (x: number) => [flame(0.17, 0.85, x, PALETTE.tomato, 1.1), flame(0.11, 0.6, x, PALETTE.sun, 1.6), flame(0.06, 0.36, x, "#d8f6ff", 2.4)];
  const jets = new THREE.Mesh(keep(merged([...jet(0.23), ...jet(-0.23)])), fire);
  jets.position.set(0, 0.06, -0.04);
  jets.visible = false;
  jets.frustumCulled = false;
  rig.pivot.add(jets);

  /* ----------------------------------------------------------- the shadow */

  const [dot, c] = canvas2d(64, 64);
  const fall = c.createRadialGradient(32, 32, 2, 32, 32, 31);
  fall.addColorStop(0, "rgba(0,0,0,0.85)");
  fall.addColorStop(0.55, "rgba(0,0,0,0.4)");
  fall.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = fall;
  c.fillRect(0, 0, 64, 64);
  const soft = keep(new THREE.CanvasTexture(dot));
  const shade = keep(new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: "#000" }));
  const blob = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), shade);
  blob.renderOrder = 1;
  blob.visible = false;
  g.scene.add(blob);

  rig.whenBuilt(() => {
    rig.mount("Torso_1", pack, 0, 0.86, -0.33);
    rig.mount("Head", hinge, 0.17, 1.69, -0.12);
  });

  // the aerial is a spring: it lags behind every start, stop and turn
  let bendX = 0;
  let bendZ = 0;
  let speedX = 0;
  let speedZ = 0;
  let clock = 0;
  const lampColor = new THREE.Color(1, 1, 1);

  return {
    update(dt, s) {
      clock += dt;
      const toX = clamp(-s.pushZ * 0.018, -0.7, 0.7);
      const toZ = clamp(s.pushX * 0.018, -0.7, 0.7);
      speedX += ((toX - bendX) * 160 - speedX * 7) * dt;
      speedZ += ((toZ - bendZ) * 160 - speedZ * 7) * dt;
      bendX = clamp(bendX + speedX * dt, -1, 1);
      bendZ = clamp(bendZ + speedZ * dt, -1, 1);
      aerial.rotation.set(bendX - 0.12, 0, bendZ + 0.08);

      // the lamps breathe; hurt, they beat red
      const beat = s.alarm > 0 ? 0.55 + 0.45 * Math.sin(clock * 22) : 0.88 + 0.12 * Math.sin(clock * 3.1);
      lampColor.setRGB(beat, beat * (1 - s.alarm * 0.75), beat * (1 - s.alarm * 0.75));
      lamps.color.copy(lampColor);

      jets.visible = s.shown && s.thrust > 0.02;
      if (jets.visible) {
        const flick = 0.82 + 0.18 * Math.sin(clock * 61) + 0.1 * Math.sin(clock * 37);
        jets.scale.set(0.7 + s.thrust * 0.3, s.thrust * flick, 0.7 + s.thrust * 0.3);
      }

      const drop = s.y - s.floor;
      blob.visible = s.shadow && drop < 40;
      if (blob.visible) {
        // smaller and fainter from high up, where real shadows spread out
        const size = damp(1.25, 0.6, 0.12, drop);
        blob.position.set(s.x, s.floor + 0.03, s.z);
        blob.scale.set(size, 1, size);
        shade.opacity = (g.quality.shadows ? 0.42 : 0.7) * clamp(1 - drop / 40, 0, 1);
      }
    },
    dispose() {
      pack.removeFromParent();
      hinge.removeFromParent();
      jets.removeFromParent();
      g.scene.remove(blob);
      for (const thing of owned) thing.dispose();
    },
  };
}
