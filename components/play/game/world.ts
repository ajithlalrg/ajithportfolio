/**
 * The ground of the whole city: streets, squares, parks, beaches, docks, the shores, the bridges, the jumps and the water.
 * The plan itself (what every tile is, the roads, the places) comes from city.ts: this module draws it, and answers
 * questions about it by passing them on.
 *
 * How it is drawn: every kind of ground is painted once into one picture (world/atlas.ts, world/paint.ts), the tiles are
 * merged into a few big meshes by squares of the map so that squares out of sight are skipped, and one material with
 * a small addition to the standard shader lights them all (so wet streets can shine).
 */
import * as THREE from "three";
import { buildCity, createPhysics, HALF, N } from "./city";
import { PALETTE, TILE } from "./config";
import type { ModuleFactory, WorldApi } from "./types";
import { createAtlas, detailTexture } from "./world/atlas";
import { Batch, Chunks } from "./world/batch";
import { buildGround } from "./world/ground";
import { drawCityMap, MAP_SCALE } from "./world/map";
import { makePlan } from "./world/plan";
import { buildShore } from "./world/shore";
import { buildStructures, rampHeight } from "./world/structures";
import { createSea } from "./world/water";

/** Tiles along one side of a square of ground. */
const SQUARE = 16;

/**
 * The standard material, with three things added: a world-wide grain so that no surface looks flat close up,
 * roughness that comes from the mesh (tarmac, grass and stone each take the light their own way), and rain.
 */
function groundMaterial(map: THREE.Texture, detail: THREE.Texture, wet: { value: number }, sheen: { value: THREE.Color }, decal: boolean) {
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1, metalness: 0 });
  if (decal) {
    material.transparent = true;
    material.depthWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -4;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uWet = wet;
    shader.uniforms.uSheen = sheen;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;\nvarying vec2 vGroundXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = surf;\nvGroundXZ = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uDetail;\nuniform float uWet;\nuniform vec3 uSheen;\nvarying vec2 vSurf;\nvarying vec2 vGroundXZ;")
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec4 groundTexel = texture2D(map, vMapUv);
        ${
          // the picture is stored with its colour already multiplied by its alpha, so that cut-outs have clean edges: undo that here
          decal ? "groundTexel.rgb = pow(pow(groundTexel.rgb, vec3(0.4545)) / max(groundTexel.a, 0.004), vec3(2.2));" : "groundTexel.a = 1.0;"
        }
        diffuseColor *= groundTexel;
        vec3 groundFine = texture2D(uDetail, vGroundXZ * 0.29).rgb;
        vec3 groundWide = texture2D(uDetail, vGroundXZ * 0.021).rgb;
        diffuseColor.rgb *= (0.8 + 0.4 * groundFine.r) * (0.88 + 0.24 * groundWide.g);
        float groundPuddle = smoothstep(0.35, 0.7, groundWide.b + groundFine.g * 0.25);
        float groundWet = uWet * vSurf.y;
        diffuseColor.rgb *= 1.0 - 0.4 * groundWet;`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(vSurf.x, mix(vSurf.x, 0.06, vSurf.y), uWet * (0.4 + 0.6 * groundPuddle));")
      // there is nothing for a wet street to mirror but the sun, so the sky is added by hand: most at a shallow angle, most in the puddles
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight += uSheen * (pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0) * groundWet * (0.2 + 0.8 * groundPuddle));\n#include <opaque_fragment>",
      );
  };
  material.customProgramCacheKey = () => (decal ? "deadline-ground-decal" : "deadline-ground");
  return material;
}

const factory: ModuleFactory = (g) => {
  const city = buildCity(() => g.time);
  const plan = makePlan(city);
  const height = rampHeight(city.ramps);
  const physics = createPhysics(height);

  const caps = g.renderer.capabilities;
  const atlas = createAtlas(g.quality.level === "low" || caps.maxTextureSize < 4096 ? 2048 : 4096);
  const per = Math.ceil(N / SQUARE);
  const ground = new Chunks(per, HALF, SQUARE * TILE);
  const solid = new Chunks(per, HALF, SQUARE * TILE);
  const decals = new Chunks(2, HALF, HALF);
  const glow = new Batch();
  buildGround(plan, atlas, ground, decals);
  const shore = buildShore(plan, atlas, ground);
  buildStructures(plan, atlas, solid, glow, physics);

  const anisotropy = () => Math.min(caps.getMaxAnisotropy(), g.quality.level === "high" ? 8 : g.quality.level === "medium" ? 4 : 2);
  const texture = atlas.finish(anisotropy());
  const detail = detailTexture();
  const wet = { value: 0 };
  const sheen = { value: new THREE.Color() };
  const groundMat = groundMaterial(texture, detail, wet, sheen, false);
  const decalMat = groundMaterial(texture, detail, wet, sheen, true);
  // lamps: brighter than white at night, so that they bloom; by day they are just pale
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  const root = new THREE.Group();
  root.name = "world";
  const geometries: THREE.BufferGeometry[] = [];
  let triangles = 0;
  const add = (batch: Batch, material: THREE.Material, name: string, cast: boolean, order = 0) => {
    triangles += batch.triangles;
    const geometry = batch.build();
    if (!geometry) return;
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = material !== glowMat;
    mesh.castShadow = cast;
    mesh.renderOrder = order;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
  };
  ground.list.forEach((batch, k) => add(batch, groundMat, `ground ${k}`, false));
  solid.list.forEach((batch, k) => add(batch, groundMat, `built ${k}`, true));
  decals.list.forEach((batch, k) => add(batch, decalMat, `laid ${k}`, false, -2));
  add(glow, glowMat, "lamps", false);
  const sea = createSea(shore, (i, j) => city.kindAt(i, j) === "water");
  sea.setLow(g.quality.level === "low");
  sea.setMirror(g.quality.reflections);
  root.add(sea.mesh);
  g.scene.add(root);

  const mapCanvas = drawCityMap(plan);
  if (g.debug) console.info(`[world] ${triangles} triangles, ${root.children.length} meshes, ${atlas.used} cells of ground`);

  const offQuality = g.events.on("quality:change", ({ quality }) => {
    sea.setLow(quality.level === "low");
    sea.setMirror(quality.reflections);
    const wanted = anisotropy();
    if (texture.anisotropy !== wanted) {
      texture.anisotropy = wanted;
      texture.needsUpdate = true;
    }
  });

  const up = new THREE.Vector3(0.3, 0.8, 0.5).normalize();
  const lampLight = new THREE.Color(PALETTE.lamp);
  const world: WorldApi = {
    root,
    bounds: city.bounds,
    districts: city.districts,
    lots: city.lots,
    roads: city.roads,
    ramps: city.ramps,
    pois: city.pois,
    poi: city.poi,
    tile: city.tile,
    districtAt: city.districtAt,
    isWater: city.isWater,
    ground: height,
    randomLane: city.randomLane,
    randomPavement: city.randomPavement,
    mapCanvas,
    mapScale: MAP_SCALE,
    mapOrigin: { x: -HALF, z: -HALF },
    update() {
      // the sky is made after the ground, and may be a stand-in: take what it offers, and sensible values otherwise
      const env = g.env;
      const night = env ? Math.min(1, Math.max(0, env.night)) : 0;
      const rain = env ? Math.min(1, Math.max(0, env.wet)) : 0;
      wet.value = rain;
      glowMat.color.setScalar(0.45 + night * 2.6);
      const fog = g.scene.fog;
      // what a wet street shows: the sky by day, a warm trace of the street lamps by night
      if (fog) sheen.value.copy(fog.color);
      else sheen.value.set("#9fb4d8");
      sheen.value.lerp(lampLight, night * 0.8).multiplyScalar(1 - night * 0.55);
      sea.update(g.time, night, rain, env?.sunDir ?? up, fog ? fog.color : null);
    },
    dispose() {
      offQuality();
      g.scene.remove(root);
      for (const geometry of geometries) geometry.dispose();
      groundMat.dispose();
      decalMat.dispose();
      glowMat.dispose();
      texture.dispose();
      detail.dispose();
      sea.dispose();
    },
  };
  return { world, physics };
};

export default factory;
