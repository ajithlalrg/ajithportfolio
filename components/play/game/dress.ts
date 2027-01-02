/**
 * Raises the city: a building on every plot, in the manner of its district, the landmarks, and the quays with their
 * containers and cranes. All of it is a few dozen meshes that share one material (see dress/material.ts), cut into
 * squares of the map so that what is far away or behind the camera is not drawn.
 */
import * as THREE from "three";
import { typefaces } from "./draw";
import { dockyard } from "./dress/docks";
import type { Kit, Rooftop } from "./dress/kit";
import { landmark } from "./dress/landmarks";
import { createFacadeMaterial } from "./dress/material";
import { Builder, CHUNK } from "./dress/mesh";
import { bigWheel, lighthouseLamp, type Mover } from "./dress/moving";
import { type Beyond, cutLot, type CutRules, type Plot, type Side } from "./dress/plots";
import { STYLES } from "./dress/styles";
import { facadeTexture, signTexture, TINT_FROM } from "./dress/textures";
import type { DressApi, Lot, ModuleFactory } from "./types";
import { clamp01, seeded, smooth } from "./util";

const RULES: Record<string, CutRules> = {
  oldtown: { depth: 15, minW: 7, maxW: 11, inset: 0.3, gap: 0 },
  downtown: { depth: 31, minW: 26, maxW: 36, inset: 1, gap: 1.5 },
  techpark: { depth: 44, minW: 28, maxW: 40, inset: 1, gap: 0 },
  heights: { depth: 18, minW: 13, maxW: 17, inset: 0.5, gap: 0 },
  docks: { depth: 36, minW: 28, maxW: 40, inset: 1, gap: 0 },
  boardwalk: { depth: 20, minW: 11, maxW: 22, inset: 0.3, gap: 0 },
};
/** How many roofs in each district get a way up from the street. */
const CLIMBS: Record<string, number> = { oldtown: 3, downtown: 2, techpark: 2, heights: 2, docks: 1, boardwalk: 2 };

interface Chunk {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  radius: number;
  /** tall things are drawn from further away */
  reach: number;
}

const factory: ModuleFactory = async (g) => {
  const began = performance.now();
  const root = new THREE.Group();
  root.name = "dress";
  const low = g.quality.level === "low";
  const anisotropy = Math.min(low ? 2 : 8, g.renderer.capabilities.getMaxAnisotropy());
  const fonts = await typefaces(g.canvas);
  const lots = g.world.lots;
  const specials = lots.filter((l) => l.kind === "special" && l.special);
  const facade = facadeTexture(low ? 0.5 : 1, anisotropy);
  const signs = signTexture(
    low ? 0.5 : 1,
    anisotropy,
    fonts,
    specials.map((l) => [l.special ?? "", g.world.poi(l.special ?? "").label]),
  );
  const mat = createFacadeMaterial(facade, signs.texture, TINT_FROM);

  const b = new Builder();
  const solids: number[] = [];
  const rooftops: Rooftop[] = [];
  let shopAt = 0;
  let boardAt = 0;
  const kit: Kit = {
    b,
    g,
    rng: seeded(7301),
    signs,
    rooftops,
    extras: {},
    solid(x0, z0, x1, z1, top, tag = "building") {
      const ax = b.worldX(x0, z0);
      const az = b.worldZ(x0, z0);
      const bx = b.worldX(x1, z1);
      const bz = b.worldZ(x1, z1);
      solids.push(g.physics.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), b.baseY + top, tag));
    },
    post(x, z, r, top, tag = "post") {
      solids.push(g.physics.addCircle(b.worldX(x, z), b.worldZ(x, z), r, b.baseY + top, tag));
    },
    // the names go round in an order that mixes them, so that neighbours differ and every one is seen
    shop: () => signs.shops[(shopAt++ * 19) % signs.shops.length],
    board: () => signs.boards[(boardAt++ * 5) % signs.boards.length],
    roof(x, y, z, district) {
      rooftops.push({ x: b.worldX(x, z), y: b.baseY + y, z: b.worldZ(x, z), district });
    },
  };

  /** What is on the other side of each edge of a lot. */
  const lotAt = (x: number, z: number) => lots.find((l) => x >= l.x0 && x < l.x1 && z >= l.z0 && z < l.z1);
  const beyondOf = (lot: Lot): Record<Side, Beyond> => {
    const probe = (side: Side): Beyond => {
      if (lot.faces.includes(side)) return "street";
      let walls = 0;
      for (const t of [0.2, 0.5, 0.8]) {
        const x = side === "w" ? lot.x0 - 8 : side === "e" ? lot.x1 + 8 : lot.x0 + (lot.x1 - lot.x0) * t;
        const z = side === "n" ? lot.z0 - 8 : side === "s" ? lot.z1 + 8 : lot.z0 + (lot.z1 - lot.z0) * t;
        if (lotAt(x, z)?.kind === "building") walls++;
      }
      return walls >= 2 ? "wall" : "open";
    };
    return { n: probe("n"), s: probe("s"), e: probe("e"), w: probe("w") };
  };

  // every building lot is cut into plots first, so that the roofs with a way up can be spread over each district
  const plots: { plot: Plot; seed: number }[] = [];
  for (const lot of lots) {
    if (lot.kind !== "building") continue;
    const rules = RULES[lot.district];
    if (!rules) continue;
    const rng = seeded(lot.id * 977 + 131);
    cutLot(lot, rng, rules, beyondOf(lot)).forEach((plot, i) => plots.push({ plot, seed: lot.id * 7919 + i * 104729 + 17 }));
  }
  const climb = new Set<Plot>();
  for (const [district, count] of Object.entries(CLIMBS)) {
    const able = plots.filter(({ plot }) => plot.lot.district === district && plot.street && plot.d >= 14 && plot.w >= (district === "oldtown" ? 8.5 : 12));
    for (let i = 0; i < count && able.length; i++) climb.add(able[Math.floor(((i + 0.5) / count) * able.length)].plot);
  }
  for (const { plot, seed } of plots) {
    const style = STYLES[plot.lot.district];
    if (!style) continue;
    kit.rng = seeded(seed);
    const base = g.world.ground(plot.cx, plot.cz);
    b.target(plot.cx, plot.cz).frame(plot.cx, base, plot.cz, plot.heading);
    try {
      style(kit, plot, climb.has(plot));
    } catch (err) {
      g.warn(`dress plot ${plot.lot.id}`, err);
    }
  }

  // the landmarks: each in a frame whose +Z looks out of its door
  for (const lot of specials) {
    const id = lot.special ?? "";
    const door = g.world.poi(id);
    const cx = (lot.x0 + lot.x1) / 2;
    const cz = (lot.z0 + lot.z1) / 2;
    const sideways = Math.abs(Math.sin(door.heading)) > 0.5;
    kit.rng = seeded(lot.id * 6151 + 29);
    b.target(cx, cz).frame(cx, g.world.ground(cx, cz), cz, door.heading);
    try {
      landmark(kit, id, sideways ? lot.z1 - lot.z0 : lot.x1 - lot.x0, sideways ? lot.x1 - lot.x0 : lot.z1 - lot.z0, lot.district);
    } catch (err) {
      g.warn(`dress landmark ${id}`, err);
    }
  }
  kit.rng = seeded(4409);
  try {
    dockyard(
      kit,
      lots.filter((l) => l.kind === "dock"),
    );
  } catch (err) {
    g.warn("dress docks", err);
  }

  // one mesh for each square of the map
  const chunks: Chunk[] = [];
  let triangles = 0;
  for (const buf of b.chunks.values()) {
    if (!buf.nv) continue;
    const geo = buf.geometry();
    const mesh = new THREE.Mesh(geo, mat.material);
    mesh.castShadow = g.quality.shadows;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    const sphere = geo.boundingSphere ?? new THREE.Sphere();
    chunks.push({ mesh, x: sphere.center.x, z: sphere.center.z, radius: Math.max(CHUNK * 0.71, Math.hypot((geo.boundingBox?.max.x ?? 0) - sphere.center.x, (geo.boundingBox?.max.z ?? 0) - sphere.center.z)), reach: Math.min(3, 1 + buf.maxY / 60) });
    triangles += buf.ni / 3;
  }

  const movers: Mover[] = [];
  if (kit.extras.wheel) movers.push(bigWheel(root, mat.material, kit.extras.wheel));
  if (kit.extras.lamp) movers.push(lighthouseLamp(root, kit.extras.lamp.x, kit.extras.lamp.y, kit.extras.lamp.z));
  g.scene.add(root);
  if (g.debug) console.info(`[dress] ${plots.length} buildings, ${specials.length} landmarks, ${chunks.length} meshes, ${Math.round(triangles / 1000)}k triangles, ${solids.length} obstacles, ${rooftops.length} roofs to climb, in ${Math.round(performance.now() - began)} ms`);

  // the budget can change while playing: how sharp the walls are at a slant, and whether all this throws shadows
  const offQuality = g.events.on("quality:change", ({ quality }) => {
    const sharp = Math.min(quality.level === "low" ? 2 : 8, g.renderer.capabilities.getMaxAnisotropy());
    for (const tex of [facade, signs.texture]) {
      if (tex.anisotropy === sharp) continue;
      tex.anisotropy = sharp;
      tex.needsUpdate = true;
    }
    for (const c of chunks) c.mesh.castShadow = quality.shadows;
  });

  const skyDay = new THREE.Color("#9fc4ff");
  const api: DressApi = {
    root,
    rooftops,
    update(dt) {
      const night = clamp01(g.env?.night ?? 0);
      mat.time.value = g.time;
      mat.night.value = smooth(clamp01((night - 0.2) / 0.6));
      // the glass mirrors the colour of the horizon: the fog has it when there is fog
      const fog = g.scene.fog;
      const back = g.scene.background;
      if (fog) mat.sky.value.copy(fog.color);
      else if (back instanceof THREE.Color) mat.sky.value.copy(back);
      else mat.sky.value.copy(skyDay).multiplyScalar(1 - night * 0.9);
      // what is too far to see is not drawn
      const cam = g.camera.position;
      const far = g.quality.drawDistance;
      for (const c of chunks) c.mesh.visible = Math.hypot(c.x - cam.x, c.z - cam.z) - c.radius < far * c.reach;
      for (const m of movers) m.update(dt, night);
    },
    dispose() {
      offQuality();
      g.scene.remove(root);
      for (const m of movers) m.dispose();
      for (const c of chunks) c.mesh.geometry.dispose();
      mat.dispose();
      facade.dispose();
      signs.texture.dispose();
      for (const id of solids) g.physics.remove(id);
      solids.length = 0;
      rooftops.length = 0;
    },
  };

  return { dress: api };
};

export default factory;
