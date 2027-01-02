/** The five things the effects are made of: puffs, lights, chips, discs on the ground, and tyre marks. One draw call each. */
import * as THREE from "three";
import type { Game, Quality } from "../types";
import { seeded } from "../util";
import { CELL, makeAtlas } from "./atlas";
import { Pool } from "./pool";
import { makeMaterials, type Shared } from "./shaders";

const MAX = { puffs: 1700, lights: 3000, chips: 900, discs: 120, skids: 1100 };
/** No floor: for what never comes near the ground. */
export const NO_FLOOR = -1e4;
export const DISC = { ring: 0, pool: 1, scorch: 2, foam: 3 };

export type Systems = ReturnType<typeof createSystems>;

export function createSystems(g: Game) {
  const rng = seeded(60606);
  const rand = (lo: number, hi: number) => lo + rng() * (hi - lo);
  const atlas = makeAtlas();
  const shared: Shared = {
    uTime: { value: 0 },
    uAtlas: { value: atlas },
    uSun: { value: new THREE.Color(1, 1, 1) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
    uSky: { value: new THREE.Color(0.5, 0.6, 0.8) },
    uGround: { value: new THREE.Color(0.3, 0.3, 0.3) },
    uBlast: { value: new THREE.Vector4(0, -999, 0, 10) },
    uBlastColor: { value: new THREE.Color(0, 0, 0) },
    uFogColor: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uFog: { value: new THREE.Vector2(1e5, 2e5) },
    uWind: { value: new THREE.Vector2(0.75, 0.32) },
  };
  const mats = makeMaterials(shared);

  const quad = new THREE.BufferGeometry();
  quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const cube = new THREE.BoxGeometry(1, 1, 1);
  cube.deleteAttribute("uv");

  const SPRITE = ["aPos", "aVel", "aSize", "aCol", "aMove", "aLook"];
  const puffs = new Pool(MAX.puffs, 24, quad, SPRITE);
  const lights = new Pool(MAX.lights, 24, quad, SPRITE);
  const chips = new Pool(MAX.chips, 24, cube, SPRITE);
  const discs = new Pool(MAX.discs, 12, quad, ["aPos", "aShape", "aCol"]);
  const skids = new Pool(MAX.skids, 16, quad, ["aFrom", "aTo", "aInfo", "aEnds"]);

  const root = new THREE.Group();
  root.name = "fx";
  const mesh = (pool: Pool, material: THREE.Material, order: number) => {
    const m = new THREE.Mesh(pool.geometry, material);
    m.name = material.name;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = order;
    m.visible = false;
    root.add(m);
    return m;
  };
  const skidMesh = mesh(skids, mats.skids, 1);
  const discMesh = mesh(discs, mats.discs, 2);
  const chipMesh = mesh(chips, mats.chips, 0);
  const puffMesh = mesh(puffs, mats.puffs, 8);
  const lightMesh = mesh(lights, mats.lights, 9);
  g.scene.add(root);

  let now = 0;

  /** A soft puff, lit by the sun. heat above 0 makes it burn first. A negative pull lets it rise. */
  function puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, r: number, gr: number, b: number, a: number, pull: number, drag: number, floor: number, fadeIn: number, heat: number, delay: number, must: boolean, cell = -1) {
    const o = puffs.take(now, life + delay, must);
    if (o < 0) return;
    const d = puffs.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = now + delay;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = from;
    d[o + 9] = to;
    d[o + 10] = rng() * 6.283;
    d[o + 11] = (rng() - 0.5) * 1.8;
    d[o + 12] = r;
    d[o + 13] = gr;
    d[o + 14] = b;
    d[o + 15] = a;
    d[o + 16] = pull;
    d[o + 17] = drag;
    d[o + 18] = floor;
    d[o + 19] = 0;
    d[o + 20] = cell < 0 ? CELL.puff + Math.floor(rng() * 4) : cell;
    d[o + 21] = fadeIn;
    d[o + 22] = heat;
    d[o + 23] = 0;
  }
  /** A long drop of water: lit like a puff, drawn out along its way. */
  function drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, gr: number, b: number, a: number, pull: number, floor: number, tail: number, delay: number, must: boolean) {
    const o = puffs.take(now, life + delay, must);
    if (o < 0) return;
    const d = puffs.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = now + delay;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = size;
    d[o + 9] = size * 0.55;
    d[o + 10] = d[o + 11] = 0;
    d[o + 12] = r;
    d[o + 13] = gr;
    d[o + 14] = b;
    d[o + 15] = a;
    d[o + 16] = pull;
    d[o + 17] = 0.5;
    d[o + 18] = floor;
    d[o + 19] = tail;
    d[o + 20] = CELL.drop;
    d[o + 21] = 0;
    d[o + 22] = 0;
    d[o + 23] = 0;
  }
  /**
   * A piece of light. tail 0: a sprite that faces the eye. tail above 0: a streak that long in seconds.
   * mode above 0: it bounces off the floor and keeps that share of its speed. Below 0: it twinkles.
   */
  function light(cell: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, r: number, gr: number, b: number, a: number, pull: number, drag: number, floor: number, tail: number, heat: number, mode: number, delay: number, must: boolean) {
    const o = lights.take(now, life + delay, must);
    if (o < 0) return;
    const d = lights.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = now + delay;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = from;
    d[o + 9] = to;
    d[o + 10] = rng() * 6.283;
    d[o + 11] = 0;
    d[o + 12] = r;
    d[o + 13] = gr;
    d[o + 14] = b;
    d[o + 15] = a;
    d[o + 16] = pull;
    d[o + 17] = drag;
    d[o + 18] = floor;
    d[o + 19] = tail;
    d[o + 20] = cell;
    d[o + 21] = 0;
    d[o + 22] = heat;
    d[o + 23] = mode;
  }
  /** A ribbon of light from one point along (dx, dy, dz), carried along at (mx, mz). Its bright head is at the first point. */
  function ribbon(cell: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, mx: number, mz: number, life: number, from: number, to: number, r: number, gr: number, b: number, a: number, must: boolean) {
    light(cell, x, y, z, dx, dy, dz, life, from, to, r, gr, b, a, mx, mz, NO_FLOOR, -1, 0, 0, 0, must);
  }
  /** A solid piece: a lump that bounces, or (bounce 0) a scrap of paper that flutters. glow above 0 is heat, below 0 colour kept in the dark. */
  function chip(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, sx: number, sy: number, sz: number, r: number, gr: number, b: number, glow: number, pull: number, drag: number, floor: number, bounce: number, spin: number, delay: number, must: boolean) {
    const o = chips.take(now, life + delay, must);
    if (o < 0) return;
    const d = chips.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = now + delay;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = sx;
    d[o + 9] = sy;
    d[o + 10] = sz;
    d[o + 11] = spin;
    d[o + 12] = r;
    d[o + 13] = gr;
    d[o + 14] = b;
    d[o + 15] = glow;
    d[o + 16] = pull;
    d[o + 17] = drag;
    d[o + 18] = floor;
    d[o + 19] = bounce;
    d[o + 20] = rng() - 0.5;
    d[o + 21] = (rng() - 0.5) * 0.6;
    d[o + 22] = rng() - 0.5 || 0.1;
    d[o + 23] = rng() * 6.283;
  }
  function disc(kind: number, x: number, y: number, z: number, from: number, to: number, life: number, r: number, gr: number, b: number, a: number, delay: number) {
    const o = discs.take(now, life + delay, true);
    const d = discs.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = now + delay;
    d[o + 4] = from;
    d[o + 5] = to;
    d[o + 6] = life;
    d[o + 7] = kind;
    d[o + 8] = r;
    d[o + 9] = gr;
    d[o + 10] = b;
    d[o + 11] = a;
  }

  /* tyre marks: a call often carries on from an earlier one, so the marks still growing are remembered */
  const TIPS = 48;
  /** each: slot offset, end x, end z, direction x, direction z, length, time */
  const tips = new Float64Array(TIPS * 7);
  for (let i = 0; i < TIPS; i++) tips[i * 7 + 6] = -99;
  /** Writes the far end of a new piece n, and remembers it as the one that grows. */
  function finish(n: number, i: number, bx: number, bz: number, y: number, dx: number, dz: number, w: number, len: number, dark: number) {
    const d = skids.data;
    d[n + 4] = bx - dz * w;
    d[n + 5] = bz + dx * w;
    d[n + 6] = bx + dz * w;
    d[n + 7] = bz - dx * w;
    d[n + 9] = y;
    d[n + 10] = now;
    d[n + 11] = dark;
    // the newest end is faint: it is under the tyre, and if the mark stops here it stops softly
    d[n + 13] = 0;
    d[n + 15] = len;
    const k = i * 7;
    tips[k] = n;
    tips[k + 1] = bx;
    tips[k + 2] = bz;
    tips[k + 3] = dx;
    tips[k + 4] = dz;
    tips[k + 5] = len;
    tips[k + 6] = now;
  }
  function skid(ax: number, az: number, bx: number, bz: number, width: number, dark: number) {
    const d = skids.data;
    let tip = -1;
    let near = 0.16;
    let spare = 0;
    for (let i = 0; i < TIPS; i++) {
      const k = i * 7;
      if (tips[k + 6] < tips[spare * 7 + 6]) spare = i;
      if (now - tips[k + 6] > 0.3) continue;
      const q = (tips[k + 1] - ax) ** 2 + (tips[k + 2] - az) ** 2;
      if (q < near) {
        near = q;
        tip = i;
      }
    }
    if (tip >= 0) {
      ax = tips[tip * 7 + 1];
      az = tips[tip * 7 + 2];
    }
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.04) {
      if (tip >= 0) tips[tip * 7 + 6] = now;
      return;
    }
    if (len > 6) return;
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    const w = width * 0.5;
    const y = g.world.ground(bx, bz);
    if (tip >= 0) {
      const k = tip * 7;
      const o = tips[k];
      const straight = dx * tips[k + 3] + dz * tips[k + 4];
      if (straight > 0.997 && tips[k + 5] + len < 1.5) {
        // straight on: the last piece grows instead of a new one being laid
        d[o + 4] = bx - dz * w;
        d[o + 5] = bz + dx * w;
        d[o + 6] = bx + dz * w;
        d[o + 7] = bz - dx * w;
        d[o + 9] = y;
        d[o + 15] = tips[k + 5] += len;
        tips[k + 1] = bx;
        tips[k + 2] = bz;
        tips[k + 6] = now;
        touched(o);
        return;
      }
      if (straight > 0) {
        // a bend: both pieces share the edge between them
        let mx = dx + tips[k + 3];
        let mz = dz + tips[k + 4];
        const ml = Math.hypot(mx, mz) || 1;
        mx /= ml;
        mz /= ml;
        const wide = w / Math.max(0.6, mx * dx + mz * dz);
        d[o + 4] = ax - mz * wide;
        d[o + 5] = az + mx * wide;
        d[o + 6] = ax + mz * wide;
        d[o + 7] = az - mx * wide;
        d[o + 13] = 1;
        touched(o);
        const n = skids.take(now, 20, true);
        d[n] = d[o + 4];
        d[n + 1] = d[o + 5];
        d[n + 2] = d[o + 6];
        d[n + 3] = d[o + 7];
        d[n + 8] = d[o + 9];
        d[n + 12] = 1;
        d[n + 14] = d[o + 14] + d[o + 15];
        finish(n, tip, bx, bz, y, dx, dz, w, len, dark);
        return;
      }
    }
    const n = skids.take(now, 20, true);
    d[n] = ax - dz * w;
    d[n + 1] = az + dx * w;
    d[n + 2] = ax + dz * w;
    d[n + 3] = az - dx * w;
    d[n + 8] = g.world.ground(ax, az);
    d[n + 12] = 0;
    d[n + 14] = 0;
    finish(n, spare, bx, bz, y, dx, dz, w, len, dark);
  }
  /** Old pieces changed this frame, as a span of the store. */
  let lo = Infinity;
  let hi = -1;
  const touched = (o: number) => {
    if (o < lo) lo = o;
    if (o > hi) hi = o;
  };
  const again = { start: 0, count: 0 };

  /* the light the puffs and chips are seen by */
  let sun: THREE.DirectionalLight | null = null;
  let hemi: THREE.HemisphereLight | null = null;
  const findLights = () => {
    g.scene.traverse((o) => {
      if (!sun && o instanceof THREE.DirectionalLight) sun = o;
      if (!hemi && o instanceof THREE.HemisphereLight) hemi = o;
    });
  };
  const lamp = new THREE.Color("#e2dcff");
  function relight() {
    const night = g.env?.night ?? 0;
    // three.js lights a white surface with strength / PI
    if (sun) shared.uSun.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    if (g.env) shared.uSunDir.value.copy(g.env.sunDir);
    if (hemi) {
      // the sky's reflection lights everything else a little more than this light alone does
      shared.uSky.value.copy(hemi.color).multiplyScalar((hemi.intensity / Math.PI) * 1.5);
      shared.uGround.value.copy(hemi.groundColor).multiplyScalar((hemi.intensity / Math.PI) * 1.5);
    }
    // the glow of a lit city, without which smoke is lost in the dark
    const k = night * 0.2;
    const s = shared.uSky.value;
    const u = shared.uGround.value;
    s.r += lamp.r * k * 0.7;
    s.g += lamp.g * k * 0.7;
    s.b += lamp.b * k * 0.8;
    u.r += lamp.r * k * 0.8;
    u.g += lamp.g * k * 0.78;
    u.b += lamp.b * k * 0.75;
    const fog = g.scene.fog;
    if (fog instanceof THREE.Fog) {
      shared.uFogColor.value.copy(fog.color);
      shared.uFog.value.set(fog.near, fog.far);
    }
  }

  let blastLeft = 0;
  let blastFor = 1;
  const blastFull = new THREE.Color();
  function blast(x: number, y: number, z: number, reach: number, power: number, seconds: number) {
    shared.uBlast.value.set(x, y, z, reach);
    blastFull.setRGB(power, power * 0.42, power * 0.1);
    blastLeft = blastFor = seconds;
  }

  function setQuality(q: Quality) {
    const k = q.level === "low" ? 0.33 : q.level === "medium" ? 0.66 : 1;
    puffs.setLimit(MAX.puffs * k);
    lights.setLimit(MAX.lights * k);
    chips.setLimit(MAX.chips * k);
    skids.setLimit(MAX.skids * k);
    for (let i = 0; i < TIPS; i++) tips[i * 7 + 6] = -99;
    lo = Infinity;
    hi = -1;
  }
  setQuality(g.quality);

  return {
    rand,
    rng,
    puff,
    drop,
    light,
    ribbon,
    chip,
    disc,
    skid,
    blast,
    findLights,
    setQuality,
    now: () => now,
    live: () => puffs.live(now) + lights.live(now) + chips.live(now) + discs.live(now),
    update(dt: number) {
      now += dt;
      shared.uTime.value = now;
      if (!sun || !hemi) findLights();
      relight();
      if (blastLeft > 0) {
        blastLeft -= dt;
        const t = Math.max(0, blastLeft / blastFor);
        shared.uBlastColor.value.copy(blastFull).multiplyScalar(t * t);
      }
      puffMesh.visible = puffs.flush(now);
      lightMesh.visible = lights.flush(now);
      chipMesh.visible = chips.flush(now);
      discMesh.visible = discs.flush(now);
      skidMesh.visible = skids.flush(now);
      if (hi >= 0) {
        again.start = lo;
        again.count = hi - lo + 16;
        skids.buffer.updateRanges.push(again);
        skids.buffer.needsUpdate = true;
        lo = Infinity;
        hi = -1;
      }
    },
    dispose() {
      g.scene.remove(root);
      for (const p of [puffs, lights, chips, discs, skids]) p.dispose();
      for (const m of Object.values(mats)) m.dispose();
      quad.dispose();
      cube.dispose();
      atlas.dispose();
    },
  };
}
