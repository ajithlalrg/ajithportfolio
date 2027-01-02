/**
 * The lights: one directional light that is the sun by day and the moon by night, with a shadow map that travels
 * with the camera, a light from the sky, and the small map of the sky that paint and glass reflect.
 */
import * as THREE from "three";
import type { Game, Quality } from "../types";
import type { Sky } from "./sky";

export interface Lights {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** Points the light (dir is towards it). It moves in small steps, so the shadows do not crawl all the time. */
  aim(dir: THREE.Vector3, force?: boolean): void;
  /** Moves the shadow map to where the camera looks. Call just before drawing. */
  follow(): void;
  /** Makes the reflection map again from the sky as it is now. */
  reflect(): void;
  setQuality(q: Quality): void;
  dispose(): void;
}

export function createLights(g: Game, sky: Sky): Lights {
  const sun = new THREE.DirectionalLight("#ffffff", 1);
  sun.name = "sun";
  const hemi = new THREE.HemisphereLight("#ffffff", "#444444", 1);
  hemi.name = "sky-light";
  g.scene.add(sun, sun.target, hemi);

  const dir = new THREE.Vector3(0.3, 0.8, 0.5).normalize();
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const look = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  /** how far round the camera's spot the shadows reach on the ground, in metres */
  let reach = 100;
  /** half the size of the shadow map's view, across the light and up it */
  let halfX = 100;
  let halfY = 100;
  const BACK = 320;

  /** The light has turned: its two sideways axes, and the shape of the box the shadow map sees. */
  function axes() {
    axisX.crossVectors(UP, dir).normalize();
    axisY.crossVectors(dir, axisX).normalize();
    // seen from a low sun the ground is a thin strip: the map needs less height for it (plus room for tall
    // casters) and can spend the rest sideways, where long shadows would otherwise be cut off in plain sight
    const up = dir.y;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    halfX = reach * (1.05 + 0.75 * (1 - up));
    halfY = Math.min(reach * 1.15, reach * up + 55 * flat);
    const c = sun.shadow.camera;
    c.left = -halfX;
    c.right = halfX;
    c.bottom = -halfY;
    c.top = halfY;
    c.updateProjectionMatrix();
  }
  axes();

  function setQuality(q: Quality) {
    // flipping this is what makes three.js rebuild the materials with or without shadows
    sun.castShadow = q.shadows;
    reach = q.shadowSize >= 2048 ? 105 : 72;
    const s = sun.shadow;
    if (s.mapSize.x !== q.shadowSize) {
      s.mapSize.set(q.shadowSize, q.shadowSize);
      s.map?.dispose();
      s.map = null;
    }
    s.camera.near = 20;
    s.camera.far = BACK * 2 + 60;
    axes();
    s.bias = -0.00035;
    s.normalBias = q.shadowSize >= 2048 ? 0.07 : 0.11;
    s.radius = 1.6;
  }
  setQuality(g.quality);

  const pmrem = new THREE.PMREMGenerator(g.renderer);
  let mirror: THREE.WebGLRenderTarget | null = null;

  return {
    sun,
    hemi,
    aim(to, force) {
      if (!force && to.dot(dir) > 0.99997) return;
      dir.copy(to).normalize();
      axes();
    },
    follow() {
      const cam = g.camera;
      cam.getWorldDirection(look);
      const flat = Math.hypot(look.x, look.z) || 1;
      // the map sits ahead of the camera: what is behind you needs no shadows
      centre.set(cam.position.x + (look.x / flat) * reach * 0.72, 0, cam.position.z + (look.z / flat) * reach * 0.72);
      // moved in whole texels, so a shadow's edge does not shimmer as the camera moves
      const texelX = (halfX * 2) / sun.shadow.mapSize.x;
      const texelY = (halfY * 2) / sun.shadow.mapSize.y;
      const x = Math.round(centre.dot(axisX) / texelX) * texelX;
      const y = Math.round(centre.dot(axisY) / texelY) * texelY;
      const z = centre.dot(dir);
      centre.set(0, 0, 0).addScaledVector(axisX, x).addScaledVector(axisY, y).addScaledVector(dir, z);
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(dir, BACK);
    },
    reflect() {
      const next = pmrem.fromScene(sky.mirror, 0, 0.1, 10, { size: 64 });
      g.scene.environment = next.texture;
      mirror?.dispose();
      mirror = next;
    },
    setQuality,
    dispose() {
      g.scene.remove(sun, sun.target, hemi);
      if (mirror && g.scene.environment === mirror.texture) g.scene.environment = null;
      mirror?.dispose();
      pmrem.dispose();
      sun.shadow.map?.dispose();
      sun.dispose();
      hemi.dispose();
    },
  };
}
