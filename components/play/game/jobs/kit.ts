/**
 * What the side jobs put into the world: rings of light, gates, start pads, the arrow over Kit that shows the way,
 * parcels, and painted boxes on the road. Everything is pooled: one draw call for each kind (two for the gates and
 * for the arrow), none for what is not there. The pads hide while a job runs, so 7 is the most at any one time.
 */
import * as THREE from "three";
import { PALETTE } from "../config";
import { canvas2d, typefaces } from "../draw";
import type { Game, Vec2 } from "../types";
import { clamp01, damp, dampAngle, headingTo, turn } from "../util";
import { createGates, type Gates } from "./gates";
import { createPads, type Pads } from "./pads";
import { createRings, instanced, instancedFrom, type Rings } from "./rings";

export const AMBER = PALETTE.sun;
export const TEAL = PALETTE.green;
export const PINK = PALETTE.pink;

export interface Box {
  tint(color: string): void;
  remove(): void;
}
export interface Kit {
  readonly rings: Rings;
  readonly gates: Gates;
  readonly pads: Pads;
  /** The arrow over Kit turns to this point; null puts it away. Call it whenever the goal changes. */
  point(to: { x: number; z: number } | null): void;
  /** A parcel hops in an arc from one place to another, lands, and stays there. */
  parcel(fromX: number, fromY: number, fromZ: number, toX: number, toZ: number, landed: () => void): void;
  clearParcels(): void;
  /** A box painted on the road: hazard stripes round its edge. Lies along the heading. */
  box(x: number, z: number, heading: number, width: number, length: number, color: string): Box;
  /** A job has ended: arrow and boxes go at once, delivered parcels lie there a little longer. The pads stay. */
  clear(): void;
  update(dt: number): void;
  dispose(): void;
}

const PARCELS = 10;
const BOXES = 4;

const BOX_VERTEX = /* glsl */ `
attribute vec3 iAt;
attribute vec4 iForm;
attribute vec3 iColor;
varying vec2 vSpot;
varying vec2 vSize;
varying vec3 vColor;
void main() {
  vSize = iForm.zw;
  vSpot = position.xz * vSize;
  vColor = iColor;
  vec3 p = vec3(vSpot.x, 0.0, vSpot.y);
  vec3 w = vec3(iAt.x + p.x * iForm.y + p.z * iForm.x, iAt.y, iAt.z - p.x * iForm.x + p.z * iForm.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const BOX_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vSpot;
varying vec2 vSize;
varying vec3 vColor;
void main() {
  vec2 d = vSize * 0.5 - abs(vSpot);
  float edge = min(d.x, d.y);
  float band = 1.0 - step(0.42, edge);
  float stripe = step(0.5, fract((vSpot.x + vSpot.y) * 0.8));
  float fill = 0.1 + 0.07 * step(0.5, fract(vSpot.y * 0.5 - uTime * 0.5));
  float a = mix(fill, mix(0.55, 0.95, stripe), band);
  vec3 col = mix(vColor * 1.2, mix(vec3(0.02, 0.025, 0.06), vColor * 2.1, stripe), band);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** metres from a point to a straight piece of road */
const toPiece = (p: Vec2, a: Vec2, b: Vec2) => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const k = clamp01(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(a.x + dx * k - p.x, a.z + dz * k - p.z);
};

export async function createKit(g: Game): Promise<Kit> {
  const fonts = await typefaces(g.canvas);
  const rings = createRings(g);
  const gates = createGates(g);
  const pads = createPads(g, fonts);

  /* ------------------------------------------------------------- the arrow */

  const shape = new THREE.Shape();
  shape.moveTo(0, 0.85);
  shape.lineTo(0.62, -0.5);
  shape.lineTo(0, -0.2);
  shape.lineTo(-0.62, -0.5);
  shape.closePath();
  const arrowGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 }).rotateX(Math.PI / 2);
  // lit enough to read at night, not so much that the bloom eats its shape; dark sides draw it against a bright sky
  const arrowMat = new THREE.MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.5, roughness: 0.5 });
  const arrowSide = new THREE.MeshStandardMaterial({ color: PALETTE.ink, roughness: 0.6 });
  const arrow = new THREE.Mesh(arrowGeo, [arrowMat, arrowSide]);
  const upright = new THREE.Vector3(0, 1, 0);
  const across = new THREE.Vector3();
  const lean = new THREE.Quaternion();
  arrow.name = "job arrow";
  arrow.visible = false;
  g.scene.add(arrow);
  let goal: { x: number; z: number } | null = null;
  let shown = 0;
  let turned = 0;
  let bob = 0;
  const point = (dt: number) => {
    const p = g.player.pos;
    let want = 0;
    if (goal) {
      const d = Math.hypot(goal.x - p.x, goal.z - p.z);
      // up close the ring or the gate itself is the guide
      want = d > 16 ? 1 : 0;
      let tx = goal.x;
      let tz = goal.z;
      // far away it shows the next turn of the way, not the crow's line over the roofs
      if (d > 50 && g.nav.dest && Math.abs(g.nav.dest.x - goal.x) + Math.abs(g.nav.dest.z - goal.z) < 1) {
        // the last piece of the way that Kit is on: the road graph starts a way at the far end of a lane, so its first
        // piece can lead off in the wrong direction and come straight back past Kit
        const way = g.nav.path;
        let on = 0;
        for (let i = 1; i < way.length; i++) if (toPiece(p, way[i - 1], way[i]) < 9) on = i;
        // a corner that is as good as reached is no help: the one after it is
        while (on > 0 && on < way.length - 1 && Math.hypot(way[on].x - p.x, way[on].z - p.z) < 16) on++;
        if (on > 0) {
          tx = way[on].x;
          tz = way[on].z;
        }
      }
      const h = headingTo(p.x, p.z, tx, tz);
      // straight ahead and in plain sight, the arrow would only stand in front of what it points at
      const m = g.camera.matrixWorld.elements;
      const view = Math.atan2(-m[8], -m[10]);
      if (d < 170 && Math.abs(turn(h, view)) < 0.22 && Math.abs(turn(headingTo(p.x, p.z, goal.x, goal.z), view)) < 0.22) want = 0;
      turned = shown < 0.05 ? h : dampAngle(turned, h, 9, dt);
    }
    shown = damp(shown, want, 9, dt);
    arrow.visible = shown > 0.03 && !g.ui.get().cinematic;
    if (!arrow.visible) return;
    bob += g.realDt;
    const v = g.player.vehicle;
    arrow.position.set(p.x, p.y + (v ? (v.kind === "van" || v.kind === "truck" ? 3.5 : 2.5) : 2.5) + Math.sin(bob * 3) * 0.07, p.z);
    // leaned towards the camera, whichever way it points: flat, it is seen edge-on from behind a car
    across.setFromMatrixColumn(g.camera.matrixWorld, 0).setY(0).normalize();
    arrow.quaternion.setFromAxisAngle(upright, turned).premultiply(lean.setFromAxisAngle(across, 0.75));
    arrow.scale.setScalar(0.66 * shown);
  };

  /* ------------------------------------------------------------ the parcels */

  const [face, c] = canvas2d(128, 128);
  c.fillStyle = "#d99a55";
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = "#b87a3c";
  c.fillRect(0, 0, 128, 6);
  c.fillRect(0, 122, 128, 6);
  c.fillRect(0, 0, 6, 128);
  c.fillRect(122, 0, 6, 128);
  c.fillStyle = PALETTE.sun;
  c.fillRect(50, 0, 28, 128);
  c.fillStyle = PALETTE.ink;
  c.fillRect(78, 78, 36, 30);
  c.fillStyle = PALETTE.paper;
  c.fillRect(83, 84, 26, 4);
  c.fillRect(83, 92, 18, 4);
  const faceMap = new THREE.CanvasTexture(face);
  faceMap.colorSpace = THREE.SRGBColorSpace;
  const parcelGeo = new THREE.BoxGeometry(0.72, 0.56, 0.72);
  const parcelMat = new THREE.MeshStandardMaterial({ map: faceMap, emissiveMap: faceMap, emissive: "#ffffff", emissiveIntensity: 0.22, roughness: 0.8 });
  const parcelMesh = new THREE.InstancedMesh(parcelGeo, parcelMat, PARCELS);
  parcelMesh.name = "job parcels";
  parcelMesh.castShadow = parcelMesh.receiveShadow = true;
  parcelMesh.frustumCulled = false;
  parcelMesh.count = 0;
  parcelMesh.visible = false;
  g.scene.add(parcelMesh);
  interface Parcel {
    ax: number;
    ay: number;
    az: number;
    bx: number;
    by: number;
    bz: number;
    t: number;
    spin: number;
    landed: (() => void) | null;
  }
  const parcels: Parcel[] = [];
  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  let parcelsDirty = false;
  /** seconds until what was delivered is taken in */
  let parcelsFor = Infinity;
  const fly = (dt: number) => {
    if (!parcelsDirty) return;
    parcelsDirty = false;
    parcels.forEach((p, i) => {
      if (p.t < 1.25) {
        p.t += dt / 0.55;
        parcelsDirty = true;
      }
      const k = clamp01(p.t);
      if (k >= 1 && p.landed) {
        const done = p.landed;
        p.landed = null;
        g.fx.dust(p.bx, p.bz, 6);
        g.fx.burst(p.bx, p.by + 0.5, p.bz, TEAL, 14);
        done();
      }
      // it squashes a little as it lands
      const squash = k >= 1 ? 1 - 0.3 * Math.sin(clamp01((p.t - 1) / 0.25) * Math.PI) : 1;
      pos.set(p.ax + (p.bx - p.ax) * k, p.ay + (p.by - p.ay) * k + Math.sin(k * Math.PI) * 1.9 + 0.28 * squash, p.az + (p.bz - p.az) * k);
      euler.set((1 - k) * -5, p.spin + (1 - k) * 4, 0);
      mtx.compose(pos, quat.setFromEuler(euler), scale.set(2 - squash, squash, 2 - squash));
      parcelMesh.setMatrixAt(i, mtx);
    });
    parcelMesh.count = parcels.length;
    parcelMesh.visible = parcels.length > 0;
    parcelMesh.instanceMatrix.needsUpdate = true;
  };

  /* -------------------------------------------------------- painted boxes */

  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  plane.deleteAttribute("normal");
  plane.deleteAttribute("uv");
  const boxGeo = instancedFrom(plane);
  const boxAt = instanced(boxGeo, "iAt", 3, BOXES);
  const boxForm = instanced(boxGeo, "iForm", 4, BOXES);
  const boxTone = instanced(boxGeo, "iColor", 3, BOXES);
  const uTime = { value: 0 };
  const boxMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: BOX_VERTEX,
    fragmentShader: BOX_FRAGMENT,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const boxMesh = new THREE.Mesh(boxGeo, boxMat);
  boxMesh.name = "job boxes";
  boxMesh.frustumCulled = false;
  boxMesh.visible = false;
  boxMesh.renderOrder = 5;
  g.scene.add(boxMesh);
  interface Painted {
    x: number;
    z: number;
    heading: number;
    width: number;
    length: number;
    color: THREE.Color;
  }
  const boxes: Painted[] = [];
  const paint = () => {
    boxes.forEach((b, i) => {
      boxAt.setXYZ(i, b.x, g.world.ground(b.x, b.z) + 0.06, b.z);
      boxForm.setXYZW(i, Math.sin(b.heading), Math.cos(b.heading), b.width, b.length);
      boxTone.setXYZ(i, b.color.r, b.color.g, b.color.b);
    });
    boxGeo.instanceCount = boxes.length;
    boxMesh.visible = boxes.length > 0;
    boxAt.needsUpdate = boxForm.needsUpdate = boxTone.needsUpdate = true;
  };

  const kit: Kit = {
    rings,
    gates,
    pads,
    point(to) {
      goal = to;
    },
    parcel(ax, ay, az, bx, bz, landed) {
      if (parcels.length >= PARCELS) parcels.shift();
      parcels.push({ ax, ay, az, bx, by: g.physics.support(bx, bz, 0.4, 0.3), bz, t: 0, spin: headingTo(ax, az, bx, bz), landed });
      parcelsDirty = true;
    },
    clearParcels() {
      parcels.length = 0;
      parcelMesh.count = 0;
      parcelMesh.visible = false;
      parcelsDirty = false;
      parcelsFor = Infinity;
    },
    box(x, z, heading, width, length, color) {
      const b: Painted = { x, z, heading, width, length, color: new THREE.Color(color) };
      if (boxes.length >= BOXES) boxes.shift();
      boxes.push(b);
      paint();
      return {
        tint(next) {
          b.color.set(next);
          paint();
        },
        remove() {
          const i = boxes.indexOf(b);
          if (i < 0) return;
          boxes.splice(i, 1);
          paint();
        },
      };
    },
    clear() {
      // rings and gates that are on their way out may finish going; what still stands is told to go by its job
      goal = null;
      if (parcels.length) parcelsFor = 9;
      boxes.length = 0;
      paint();
    },
    update(dt) {
      rings.update(dt);
      gates.update(dt);
      pads.update(dt);
      if (goal || shown > 0.01) point(dt);
      fly(dt);
      if (parcelsFor < 99 && (parcelsFor -= dt) < 0) kit.clearParcels();
      if (boxes.length) uTime.value += dt;
    },
    dispose() {
      rings.dispose();
      gates.dispose();
      pads.dispose();
      g.scene.remove(arrow, parcelMesh, boxMesh);
      arrowGeo.dispose();
      arrowMat.dispose();
      arrowSide.dispose();
      parcelGeo.dispose();
      parcelMat.dispose();
      faceMap.dispose();
      parcelMesh.dispose();
      boxGeo.dispose();
      boxMat.dispose();
    },
  };
  return kit;
}
