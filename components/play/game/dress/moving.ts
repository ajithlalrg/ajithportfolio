/**
 * The two things in the city's skyline that move: the big wheel on the pier, and the lamp of the lighthouse.
 */
import * as THREE from "three";
import { ALL, Buf, Builder, glowSteady, SIDES } from "./mesh";
import { LAY } from "./textures";

export interface Mover {
  update(dt: number, night: number): void;
  dispose(): void;
}

export interface WheelSpot {
  x: number;
  /** the height of the hub */
  y: number;
  z: number;
  heading: number;
  radius: number;
}

const CARS = 16;
const CAR_COLORS = [0xff4a2e, 0xffb800, 0x20c8e8, 0xff2d95, 0x8a5bff, 0x00b67a, 0xffffff, 0x2b5bd6];

export function bigWheel(scene: THREE.Object3D, material: THREE.Material, at: WheelSpot): Mover {
  const group = new THREE.Group();
  group.position.set(at.x, at.y, at.z);
  group.rotation.y = at.heading;
  const R = at.radius;

  // the wheel lies in the XY plane and turns about Z
  const wb = new Builder(new Buf());
  wb.light(0, 0).ao(1).cap().tex(LAY.plain);
  const SEGS = 32;
  for (const z of [-1.3, 1.3]) {
    for (let i = 0; i < SEGS; i++) {
      const a0 = (i / SEGS) * Math.PI * 2;
      const a1 = ((i + 1) / SEGS) * Math.PI * 2;
      wb.glow(0).ink(0xf2f2f2).beam(Math.cos(a0) * R, Math.sin(a0) * R, z, Math.cos(a1) * R, Math.sin(a1) * R, z, 0.32);
      wb.beam(Math.cos(a0) * R * 0.6, Math.sin(a0) * R * 0.6, z, Math.cos(a1) * R * 0.6, Math.sin(a1) * R * 0.6, z, 0.16);
    }
    for (let i = 0; i < CARS; i++) {
      const a = (i / CARS) * Math.PI * 2;
      // spokes of neon, two colours in turn
      wb.ink(i % 2 ? 0xff2d95 : 0x20e3ff).glow(glowSteady(1.1)).beam(Math.cos(a) * 1.2, Math.sin(a) * 1.2, z, Math.cos(a) * R, Math.sin(a) * R, z, 0.16);
    }
  }
  wb.glow(0).ink(0xdfe3e8);
  for (let i = 0; i < CARS; i++) {
    const a = (i / CARS) * Math.PI * 2;
    wb.beam(Math.cos(a) * R, Math.sin(a) * R, -1.3, Math.cos(a) * R, Math.sin(a) * R, 1.3, 0.2);
  }
  // the hub, with a star of light on its face
  wb.ink(0xffb800).box(-1.5, -1.5, -1.7, 1.5, 1.5, 1.7, ALL | 32);
  wb.ink(0xfff2c8).glow(glowSteady(1.6)).box(-0.8, -0.8, 1.7, 0.8, 0.8, 1.78, ALL);
  wb.box(-0.8, -0.8, -1.78, 0.8, 0.8, -1.7, ALL | 32);
  const wheelGeo = wb.buf.geometry();
  const wheel = new THREE.Mesh(wheelGeo, material);
  wheel.castShadow = true;
  group.add(wheel);

  // one car, hanging from its pivot: every car is an instance of it
  const cb = new Builder(new Buf());
  cb.light(0, 0).ao(1).cap().tex(LAY.plain).ink(0x8a93a3);
  cb.box(-0.06, -0.7, -0.9, 0.06, 0, 0.9, SIDES);
  cb.ink(0xffffff).tex(LAY.panel, 2, 2).box(-1.2, -2.9, -0.9, 1.2, -2.0, 0.9, ALL | 32);
  cb.light(0.4, 1).ink(0xdff2ff).tex(LAY.atrium, 2.4, 2.6, true).box(-1.15, -2.0, -0.85, 1.15, -0.95, 0.85, SIDES);
  cb.light(0, 0).ink(0xffffff).tex(LAY.panel, 2, 2).box(-1.3, -0.95, -1, 1.3, -0.7, 1, ALL | 32);
  const carGeo = cb.buf.geometry();
  const cars = new THREE.InstancedMesh(carGeo, material, CARS);
  cars.castShadow = true;
  cars.frustumCulled = false;
  const color = new THREE.Color();
  for (let i = 0; i < CARS; i++) {
    const hex = CAR_COLORS[i % CAR_COLORS.length];
    cars.setColorAt(i, color.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace));
  }
  group.add(cars);
  scene.add(group);

  const m = new THREE.Matrix4();
  let angle = 0;
  const place = () => {
    for (let i = 0; i < CARS; i++) {
      const a = angle + (i / CARS) * Math.PI * 2;
      m.makeTranslation(Math.cos(a) * R, Math.sin(a) * R, 0);
      cars.setMatrixAt(i, m);
    }
    cars.instanceMatrix.needsUpdate = true;
    wheel.rotation.z = angle;
  };
  place();
  return {
    update(dt) {
      angle = (angle + dt * 0.11) % (Math.PI * 2);
      place();
    },
    dispose() {
      scene.remove(group);
      wheelGeo.dispose();
      carGeo.dispose();
      cars.dispose();
    },
  };
}

/** The lamp of the lighthouse: two beams that sweep round at night, and a glow where they start. */
export function lighthouseLamp(scene: THREE.Object3D, x: number, y: number, z: number): Mover {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const LENGTH = 150;
  // a cone from the lamp outwards, bright at the lamp and fading to nothing
  const geo = new THREE.BufferGeometry();
  const SEGS = 10;
  const pos: number[] = [];
  const col: number[] = [];
  for (const dir of [1, -1]) {
    for (let i = 0; i < SEGS; i++) {
      const a0 = (i / SEGS) * Math.PI * 2;
      const a1 = ((i + 1) / SEGS) * Math.PI * 2;
      const r = 9;
      pos.push(0, 0, dir * 0.8, Math.cos(a0) * r, Math.sin(a0) * r - 6, dir * LENGTH, Math.cos(a1) * r, Math.sin(a1) * r - 6, dir * LENGTH);
      col.push(1, 0.92, 0.7, 0, 0, 0, 0, 0, 0);
    }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, opacity: 0 });
  const beams = new THREE.Mesh(geo, beamMat);
  beams.frustumCulled = false;
  beams.renderOrder = 5;
  group.add(beams);
  // the lamp itself: brighter than white, so that it blooms
  const lampGeo = new THREE.SphereGeometry(1.1, 12, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.9, 0.6) });
  const lamp = new THREE.Mesh(lampGeo, lampMat);
  group.add(lamp);
  scene.add(group);
  return {
    update(dt, night) {
      group.rotation.y += dt * 0.55;
      beamMat.opacity = night * 0.42;
      beams.visible = night > 0.03;
      lampMat.color.setRGB(1, 0.9, 0.6).multiplyScalar(0.9 + night * 3.2);
    },
    dispose() {
      scene.remove(group);
      geo.dispose();
      beamMat.dispose();
      lampGeo.dispose();
      lampMat.dispose();
    },
  };
}
