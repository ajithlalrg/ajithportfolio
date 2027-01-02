/**
 * The furniture of the streets, parks, squares, the beach and the pier, and everything that can be knocked over.
 *
 * street/models.ts   what each kind looks like and how it takes a hit
 * street/layout.ts   where everything stands
 * street/field.ts    the table of all pieces, and the instanced meshes that draw the ones in sight
 * street/bodies.ts   the flight of a piece that was hit, and its way home
 * street/lights.ts   pools of light under the lamps, and jets of water
 */
import * as THREE from "three";
import { typefaces } from "./draw";
import { createJets, createPools } from "./street/lights";
import { Bodies, OUT } from "./street/bodies";
import { Field, type Item } from "./street/field";
import { defaultsFor, furnish } from "./street/layout";
import { createStreetMaterial } from "./street/material";
import { KINDS } from "./street/models";
import { paintSigns } from "./street/signs";
import type { ModuleFactory, PropsApi, Vehicle } from "./types";
import { clamp, clamp01, seeded } from "./util";

/** The names other parts may use for a kind. */
const ALSO: Record<string, string> = { cones: "cone", box: "crate", drum: "barrel", tire: "tyres", tyre: "tyres", streetlight: "lamp", trash: "bin", mailbox: "postbox" };
const BROKEN_SECONDS = 14;
/** Kit's own reach: what stands in the way on foot is solid within this distance. */
const ROUND_KIT = 7;

const factory: ModuleFactory = async (g) => {
  const began = performance.now();
  const fonts = await typefaces(g.canvas);
  const root = new THREE.Group();
  root.name = "street";
  const signs = paintSigns(fonts, g.quality.level === "low");
  const mat = createStreetMaterial(signs.texture, signs.rects);
  const field = new Field(g, mat, root);
  for (const [name, spec] of Object.entries(KINDS)) field.define(name, spec);
  const pools = createPools();
  const jets = createJets();
  const bodies = new Bodies(g, field);
  const plan = furnish(g, field, signs);
  field.onLights = (items) => pools.fill(items);
  root.add(pools.mesh, jets.mesh);
  g.scene.add(root);

  const fixed = Math.min(plan.fountains.length, jets.count - 4);
  plan.fountains.slice(0, fixed).forEach((f, i) => jets.set(i, f.x, 2.8, f.z, 2.2, 0.75, 1));
  /** hydrants that run: which jet, and until when */
  const broken: { x: number; z: number; until: number; next: number }[] = [];
  const rng = seeded(90211);
  let placed = 0;

  if (g.debug) {
    let triangles = 0;
    const each: string[] = [];
    for (const k of field.kinds.values()) {
      triangles += k.triangles * k.total;
      each.push(`${k.name} ${k.total} x ${k.triangles}`);
    }
    console.info(`[street] ${field.items.length} pieces of ${field.kinds.size} kinds, ${Math.round(triangles / 1000)}k triangles in the whole city, ${plan.solids.length} obstacles, in ${Math.round(performance.now() - began)} ms: ${each.join(", ")}`);
  }

  /* ---------------------------------------------------------------- knocking over */

  const hits: Item[] = [];
  /**
   * One piece is struck by something that moves with (vx, vz). side is -1..1: how far off the middle it was caught,
   * which sends it off at an angle and sets it spinning.
   */
  function strike(item: Item, vx: number, vz: number, fromX: number, fromZ: number, by?: Vehicle) {
    const spec = item.kind.spec;
    const weight = spec.weight ?? 1;
    const speed = Math.hypot(vx, vz);
    let dx = item.x - fromX;
    let dz = item.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const away = Math.min(26, speed * (1.12 - 0.17 * weight) + 1);
    const nx = speed > 0.1 ? vx / speed : dx;
    const nz = speed > 0.1 ? vz / speed : dz;
    const wide = 0.34 * away;
    const up = Math.min(8.5, (1.4 + speed * 0.24) * (1.25 - 0.3 * weight)) * (0.8 + rng() * 0.5);
    const roll = (3 + speed * 0.42) / (0.6 + weight * 0.55);
    // it goes over forwards, as if swept off its feet, with a twist of its own
    bodies.launch(item, nx * away + dx * wide, up, nz * away + dz * wide, nz * roll + (rng() - 0.5) * 3, (rng() - 0.5) * 7, -nx * roll + (rng() - 0.5) * 3);
    const y = Math.min(1.1, spec.half[1]);
    if (speed > 4) {
      if (spec.stuff === "metal" || spec.stuff === "glass") g.fx.sparks(item.x, y, item.z, nx, nz, 7);
      if (spec.stuff === "wood") g.fx.dust(item.x, item.z, 5);
      if (item.kind.name === "stall") g.fx.burst(item.x, 1.2, item.z, "#ff7a2e", 22);
      else if (item.kind.name === "planter") g.fx.burst(item.x, 0.8, item.z, "#6fbf5a", 12);
      else if (item.kind.name === "lamp") g.fx.burst(item.x, 3.4, item.z, "#ffd9a0", 14);
    }
    if (item.kind.name === "lamp") item.b = OUT;
    if (item.kind.name === "hydrant" && Math.hypot(item.homeX - item.x, item.homeZ - item.z) < 1) burst(item.homeX, item.homeZ);
    g.events.emit("prop:hit", { kind: item.kind.name, x: item.x, z: item.z, by });
  }
  function burst(x: number, z: number) {
    const most = jets.count - fixed;
    for (const b of broken) if (Math.hypot(b.x - x, b.z - z) < 1) return;
    if (broken.length >= most) broken.shift();
    broken.push({ x, z, until: g.time + BROKEN_SECONDS, next: 0 });
    g.fx.splash(x, z, 1.2);
  }

  /* ------------------------------------------------------------ in the way of a walker */

  /** What is solid for Kit at the moment: only what is near, and only on foot, since a car must be able to hit it. */
  const walls = new Map<Item, number>();
  let wallT = 0;
  const wanted = new Set<Item>();
  const drop = (item: Item) => {
    const id = walls.get(item);
    if (id === undefined) return;
    g.physics.remove(id);
    walls.delete(item);
  };
  function wall(item: Item) {
    const [hx, hy, hz] = item.kind.spec.half;
    const top = item.matrix[13] + (item.kind.name === "table" ? 0.74 : hy * 2);
    const turned = Math.abs(Math.sin(item.heading));
    const square = turned < 0.05 || turned > 0.999;
    if (!square || Math.abs(hx - hz) < 0.1) walls.set(item, g.physics.addCircle(item.x, item.z, Math.min(0.62, Math.max(0.16, (hx + hz) / 2)), top, "prop"));
    else {
      const x = turned > 0.5 ? hz : hx;
      const z = turned > 0.5 ? hx : hz;
      walls.set(item, g.physics.addBox(item.x - x, item.z - z, item.x + x, item.z + z, top, "prop"));
    }
  }
  function onFoot(dt: number) {
    const p = g.player.pos;
    const foot = g.player.mode === "foot" && !g.player.vehicle;
    wallT -= dt;
    if (wallT <= 0 || !foot) {
      wallT = 0.12;
      wanted.clear();
      if (foot) {
        field.around(p.x, p.z, ROUND_KIT, (item) => {
          const spec = item.kind.spec;
          if (item.state !== "stand" || spec.weight === undefined || spec.kick || Math.hypot(item.x - p.x, item.z - p.z) > ROUND_KIT) return;
          // a car on its way here must find the thing itself, not a wall where it stands
          for (const v of g.vehicles.all) {
            if (v.kinematic || v.dead || Math.abs(v.speed) < 1.5) continue;
            if (Math.hypot(v.x - item.x, v.z - item.z) < 6 + Math.abs(v.speed) * 0.35) return;
          }
          wanted.add(item);
        });
      }
      for (const item of walls.keys()) if (!wanted.has(item)) drop(item);
      for (const item of wanted) if (!walls.has(item)) wall(item);
    }
    // light things are kicked along
    if (!foot || g.player.speed < 1.2 || p.y > 0.6) return;
    hits.length = 0;
    field.around(p.x, p.z, 1, (item) => {
      if (item.kind.spec.kick && item.state !== "gone" && Math.hypot(item.x - p.x, item.z - p.z) < 0.52) hits.push(item);
    });
    const h = g.player.heading;
    for (const item of hits) strike(item, Math.sin(h) * (g.player.speed * 0.75 + 1), Math.cos(h) * (g.player.speed * 0.75 + 1), p.x, p.z);
  }

  const offs = [
    g.events.on("player:punch", ({ x, z, heading }) => {
      const fx = x + Math.sin(heading) * 0.9;
      const fz = z + Math.cos(heading) * 0.9;
      hits.length = 0;
      field.around(fx, fz, 2, (item) => {
        const w = item.kind.spec.weight;
        if (w !== undefined && w < 1.3 && Math.hypot(item.x - fx, item.z - fz) < 0.75 + Math.min(0.6, item.reach)) hits.push(item);
      });
      for (const item of hits) strike(item, Math.sin(heading) * 8, Math.cos(heading) * 8, x, z);
    }),
    g.events.on("quality:change", ({ quality }) => field.shadows(quality.shadows)),
  ];

  /* ------------------------------------------------------------------------ frame */

  let last = 1 / 60;
  let signalT = 0;
  let sweepT = 0;
  const STATES = { red: 0, amber: 1, green: 2 } as const;

  const props: PropsApi = {
    add(kind, x, z, heading = 0) {
      const name = ALSO[kind] ?? kind;
      const known = field.kinds.get(name)?.spec.weight !== undefined;
      if (!known) g.warn(`props.add ${kind}`, new Error("no such kind: a crate stands in for it"));
      const as = known ? name : "crate";
      const a = as === "newsbox" ? signs.papers[placed % 3] : as === "board" ? signs.boards[placed % 4] : -1;
      field.add(as, x, g.world.ground(x, z), z, heading, { ...defaultsFor(as, placed++), a, added: true });
    },
    remove(x, z, r) {
      hits.length = 0;
      for (const item of field.items) {
        if (item.added && (Math.hypot(item.x - x, item.z - z) <= r || Math.hypot(item.homeX - x, item.homeZ - z) <= r)) hits.push(item);
      }
      for (const item of hits) {
        drop(item);
        bodies.forget(item);
        field.erase(item);
      }
      return hits.length;
    },
    sweep(x, z, r, vx, vz, mass, by) {
      const speed = Math.hypot(vx, vz);
      if (speed < 0.5) return 0;
      // the way it came during this frame counts too, so that nothing is jumped over at speed
      const back = Math.min(last, 1 / 30);
      const ax = x - vx * back;
      const az = z - vz * back;
      const len2 = (x - ax) ** 2 + (z - az) ** 2;
      hits.length = 0;
      const test = (item: Item) => {
        const spec = item.kind.spec;
        if (spec.weight === undefined || item.state === "gone") return;
        const t = len2 > 0 ? clamp01(((item.x - ax) * (x - ax) + (item.z - az) * (z - az)) / len2) : 1;
        const d = Math.hypot(item.x - ax - (x - ax) * t, item.z - az - (z - az) * t);
        // long things are caught anywhere along their length: near enough with something between their two sizes
        const size = spec.half[0] * 0.6 + spec.half[2] * 0.4;
        if (d < r + size) hits.push(item);
      };
      field.around(x, z, r + 3.5, test);
      for (const b of bodies.live) {
        if (b.item?.state === "fly" && b.p.y < 1.3 && bodies.since(b.item) > 0.5) test(b.item);
      }
      let lost = 0;
      for (const item of hits) {
        const spec = item.kind.spec;
        lost += (spec.drag ?? 0.5) * (item.state === "stand" ? 1 : 0.35);
        drop(item);
        strike(item, vx, vz, x - vx * 0.02, z - vz * 0.02, by);
      }
      return Math.min(speed * 0.4, (lost * clamp(speed / 14, 0.25, 1.3)) / clamp(mass, 0.5, 4));
    },
    near(x, z, r) {
      const out: { kind: string; x: number; z: number }[] = [];
      field.around(x, z, r, (item) => {
        const spec = item.kind.spec;
        if ((spec.weight !== undefined || spec.solid || spec.solidBox) && Math.hypot(item.x - x, item.z - z) <= r) out.push({ kind: item.kind.name, x: item.x, z: item.z });
      });
      return out;
    },
    update(dt) {
      last = dt;
      const night = clamp01(g.env.night);
      mat.time.value = g.time;
      mat.night.value = night;
      mat.wind.value += ((g.env.weather === "storm" ? 1.5 : g.env.weather === "rain" ? 0.8 : 0.3) - mat.wind.value) * Math.min(1, dt);
      onFoot(dt);
      // ambient cars on their lanes do not steer round what lies in the road: they push it aside
      sweepT -= dt;
      if (sweepT <= 0) {
        sweepT = 0.1;
        for (let i = bodies.live.length - 1; i >= 0; i--) {
          const item = bodies.live[i]?.item;
          if (!item || item.state !== "rest") continue;
          for (const v of g.vehicles.all) {
            if (!v.kinematic || Math.abs(v.speed) < 3 || Math.hypot(v.x - item.x, v.z - item.z) > v.spec.length * 0.55) continue;
            strike(item, v.vx * 0.7, v.vz * 0.7, v.x, v.z, v);
            break;
          }
        }
      }
      bodies.update(dt);
      signalT -= dt;
      if (signalT <= 0) {
        signalT = 0.15;
        for (const s of plan.signals) {
          const now = STATES[g.world.roads.signal(s.node, s.heading)];
          if (s.item.a === now) continue;
          s.item.a = now;
          field.dirty = true;
        }
      }
      field.update();
      for (let i = broken.length - 1; i >= 0; i--) if (g.time > broken[i].until) broken.splice(i, 1);
      for (let i = fixed; i < jets.count; i++) {
        const b = broken[i - fixed];
        if (!b) {
          jets.set(i, 0, -50, 0, 0, 0, 0);
          continue;
        }
        // the pressure falls off at the end
        jets.set(i, b.x, 0.1, b.z, 5.2 * clamp01((b.until - g.time) / 3), 0.55, 0);
        if (g.time > b.next) {
          b.next = g.time + 0.85;
          g.fx.splash(b.x, b.z, 0.62);
        }
      }
      jets.update(g.time, night);
      pools.update(night, clamp01(g.env.wet));
    },
    dispose() {
      for (const off of offs) off();
      for (const item of [...walls.keys()]) drop(item);
      for (const id of plan.solids) g.physics.remove(id);
      g.scene.remove(root);
      field.dispose();
      pools.dispose();
      jets.dispose();
      mat.dispose();
      signs.dispose();
    },
  };
  return { props };
};

export default factory;
