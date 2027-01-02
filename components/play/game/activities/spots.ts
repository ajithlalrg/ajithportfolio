/**
 * Where everything to find is hidden. One seed and one set of rules, so that every visit has it in the same places,
 * and every place is checked against the city as it was really built: dry, outside walls and furniture, off the jumps.
 */
import { HALF } from "../city";
import { TILE } from "../config";
import type { Game, GameContent, Rng, TileKind } from "../types";
import { dist, headingTo, pick, range, seeded, TAU } from "../util";

export interface Spot {
  x: number;
  y: number;
  z: number;
  heading: number;
}
/** What kind of place a chip lies in: the first is in plain sight, the others take a look round. */
export type Where = "pavement" | "park" | "plaza" | "sand" | "dock" | "pier" | "bridge" | "causeway" | "rock" | "landing" | "roof";
export interface ChipSpot extends Spot {
  /** stable: made from the skill's own name, so that the order on the page may change */
  id: string;
  name: string;
  group: number;
  district: string;
  where: Where;
}
export interface BotSpot extends Spot {
  id: string;
  /** the landmark it stands by */
  by: string;
}
export interface ViewSpot extends Spot {
  id: string;
  district: string;
  /** the landmark the view starts from */
  from: string;
}
export interface FloorSpot extends Spot {
  id: string;
  label: string;
  /** room beside it for a few robots who dance with Kit */
  party: { x: number; z: number } | null;
}
export interface Layout {
  chips: ChipSpot[];
  bots: BotSpot[];
  team: Spot[];
  /** where each of the Team stands once it has joined: round the Studio */
  crew: Spot[];
  views: ViewSpot[];
  floors: FloorSpot[];
}

/** Half the side of a dance floor, in metres. */
export const FLOOR = 3.2;
const NESTS: [number, number][] = [
  [308, 36],
  [-474, 64],
  [424, -540],
  [64, 396],
  [-168, -368],
  [-434, 524],
];
/** Each group of skills belongs to one district, in the order the groups come in. */
const TAUGHT_IN = ["downtown", "oldtown", "boardwalk", "docks", "techpark", "heights", "circuit"];
/** What each district offers, easy places first. A group with more chips than there are entries starts again. */
const PLACES: Record<string, Where[]> = {
  oldtown: ["pavement", "pavement", "causeway", "roof", "plaza", "pavement", "landing", "rock", "plaza", "roof", "pavement", "park", "pavement"],
  downtown: ["pavement", "park", "roof", "pavement", "plaza", "bridge", "roof", "pavement"],
  boardwalk: ["pavement", "pier", "sand", "roof", "pier", "pavement"],
  docks: ["pavement", "dock", "roof", "dock", "pavement"],
  techpark: ["pavement", "roof", "bridge", "pavement", "park", "roof"],
  heights: ["pavement", "park", "roof", "pavement", "bridge", "park", "roof", "pavement"],
  circuit: ["plaza", "roof", "landing", "sand"],
};
const TEAM_IN: [string, number][] = [
  ["oldtown", 4],
  ["downtown", 4],
  ["techpark", 3],
  ["heights", 3],
  ["boardwalk", 3],
  ["docks", 2],
  ["circuit", 1],
];
const BOTS_AT = ["hq", "academy", "lighthouse", "cinema", "ferris", "hotel", "exchange", "campus"];
const VIEWS: [id: string, from: string][] = [
  ["lighthouse", "lighthouse"],
  ["viewpoint", "viewpoint"],
  ["crane", "crane"],
  ["wheel", "ferris"],
  ["mast", "mast"],
];
const FLOORS: [id: string, label: string, at: string, on: TileKind[]][] = [
  // at the head of the pier, under its strings of lights
  ["boardwalk", "The Boardwalk", "pier", ["plaza"]],
  ["market", "Market Square", "market", ["plaza"]],
  ["arena", "The Arena", "arena", ["lot", "plaza"]],
  ["cinema", "The Picture House", "cinema", ["lot", "plaza"]],
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function layOut(g: Game, content: GameContent): Layout {
  const world = g.world;
  const rng = seeded(481516);
  const probe = { x: 0, z: 0 };
  /** everything placed so far, and the room it keeps */
  const taken: { x: number; z: number; r: number }[] = [];

  /** On the tarmac, where cars drive. The circuit's pavements count as pavements too. */
  const onRoad = (x: number, z: number) => {
    const kind = world.tile(x, z);
    if (kind !== "road" && kind !== "bridge") return false;
    const node = world.roads.nearestNode(x, z);
    if (dist(x, z, node.x, node.z) < 12) return true;
    const near = world.roads.nearestLane(x, z);
    return !near || near.dist < 3.1;
  };
  const inJump = (x: number, z: number, room: number) =>
    world.ramps.some((r) => {
      const along = (x - r.x) * Math.sin(r.heading) + (z - r.z) * Math.cos(r.heading);
      const across = Math.abs((x - r.x) * Math.cos(r.heading) - (z - r.z) * Math.sin(r.heading));
      return along > -14 - room && along < r.length + 8 + room && across < r.width / 2 + 1 + room;
    });
  /** Dry ground with room for a circle of radius r, clear of everything that stands there. */
  const clear = (x: number, z: number, r: number, shore = 2.2) => {
    if (world.isWater(x, z) || world.ground(x, z) > 0.02) return false;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      if (world.isWater(x + dx * (r + shore), z + dz * (r + shore))) return false;
    for (const [nx, nz] of NESTS) if (dist(x, z, nx, nz) < 11 + r) return false;
    probe.x = x;
    probe.z = z;
    if (g.physics.resolve(probe, r, 0, 0.1)) return false;
    return g.props.near(x, z, r + 0.7).length === 0;
  };
  const free = (x: number, z: number, room: number) => taken.every((t) => dist(x, z, t.x, t.z) >= t.r + room);
  const offPois = (x: number, z: number, room: number) => world.pois.every((p) => p.id === "title" || p.id === "ending" || dist(x, z, p.x, p.z) >= room);

  /** The nearest good place to (x, z), going round it in a widening spiral. */
  const around = (x: number, z: number, from: number, to: number, good: (x: number, z: number) => boolean) => {
    for (let k = 0; k < 60000; k++) {
      const r = from + Math.sqrt(k) * 0.9;
      if (r > to) break;
      const px = x + Math.sin(k * 2.39996) * r;
      const pz = z + Math.cos(k * 2.39996) * r;
      if (good(px, pz)) return { x: px, z: pz };
    }
    return null;
  };

  /* ---------------------------------------------------------- dance floors */

  const floors: FloorSpot[] = [];
  for (const [id, label, at, on] of FLOORS) {
    const p = world.poi(at);
    const fits = (kinds: TileKind[] | null, gap: number, far = 90) =>
      around(p.x, p.z, 10, far, (x, z) => {
        const corner = FLOOR + 0.2;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const kind = world.tile(x + sx * corner, z + sz * corner);
            if (kinds ? !kinds.includes(kind) : onRoad(x + sx * corner, z + sz * corner)) return false;
          }
        }
        // far enough from any nest that dancing does not wake it
        if (NESTS.some(([nx, nz]) => dist(x, z, nx, nz) < 44)) return false;
        return clear(x, z, FLOOR * 1.35 + gap) && !inJump(x, z, FLOOR) && offPois(x, z, 10) && free(x, z, FLOOR + 1);
      });
    const spot = fits(on, 0.6) ?? fits(on, 0) ?? fits(null, 0) ?? fits(null, 0, 220);
    if (!spot) {
      g.warn(`activities floor ${id}`, new Error("no room for a dance floor"));
      continue;
    }
    taken.push({ x: spot.x, z: spot.z, r: FLOOR * 1.42 });
    const party = around(spot.x, spot.z, FLOOR + 4, FLOOR + 9, (x, z) => !onRoad(x, z) && clear(x, z, 2.5) && !inJump(x, z, 2) && offPois(x, z, 8) && free(x, z, 1.8));
    if (party) taken.push({ ...party, r: 3 });
    floors.push({ id, label, x: spot.x, y: 0, z: spot.z, heading: 0, party });
  }

  /* ------------------------------------------------- telescopes and robots */

  const beside = (id: string, room: number, r: number) => {
    const p = world.poi(id);
    const good = (x: number, z: number) => !onRoad(x, z) && clear(x, z, r, 1.2) && !inJump(x, z, 1) && offPois(x, z, 8.2) && free(x, z, room);
    return around(p.x, p.z, 8.4, 60, good) ?? { x: p.x, z: p.z };
  };
  const views: ViewSpot[] = VIEWS.map(([id, from]) => {
    const spot = beside(from, 4, 0.9);
    const p = world.poi(from);
    taken.push({ ...spot, r: 2.5 });
    // it looks out over the water where there is some, and away from the landmark where there is none
    let heading = headingTo(p.x, p.z, spot.x, spot.z);
    for (let k = 0; k < 16; k++) {
      const a = heading + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (TAU / 16);
      if (world.isWater(spot.x + Math.sin(a) * 34, spot.z + Math.cos(a) * 34) && g.physics.clear(spot.x, spot.z, spot.x + Math.sin(a) * 34, spot.z + Math.cos(a) * 34, 2)) {
        heading = a;
        break;
      }
    }
    return { id, from, district: world.districtAt(spot.x, spot.z).id, x: spot.x, y: 0, z: spot.z, heading };
  });
  const bots: BotSpot[] = content.faq.map((_, i) => {
    const by = BOTS_AT[i % BOTS_AT.length];
    const spot = beside(by, 4, 0.7);
    const p = world.poi(by);
    taken.push({ ...spot, r: 2 });
    return { id: `h${i + 1}`, by, x: spot.x, y: 0, z: spot.z, heading: headingTo(spot.x, spot.z, p.x + Math.sin(p.heading) * 9, p.z + Math.cos(p.heading) * 9) };
  });

  /* ------------------------------------------------------------ the chips */

  const roofs = (g.dress.rooftops ?? []).slice();
  const tilesOf = new Map<string, { x: number; z: number }[]>();
  for (let x = -HALF + TILE / 2; x < HALF; x += TILE) {
    for (let z = -HALF + TILE / 2; z < HALF; z += TILE) {
      const kind = world.tile(x, z);
      const key = `${kind} ${world.districtAt(x, z).id}`;
      const list = tilesOf.get(key);
      if (list) list.push({ x, z });
      else tilesOf.set(key, [{ x, z }]);
    }
  }
  const inTile = (kind: TileKind, district: string, r: Rng, test: (x: number, z: number) => boolean = () => true) => {
    const list = (tilesOf.get(`${kind} ${district}`) ?? []).filter((t) => test(t.x, t.z));
    if (!list.length) return null;
    const t = pick(r, list);
    return { x: t.x + range(r, -6.5, 6.5), y: 0, z: t.z + range(r, -6.5, 6.5) };
  };
  const isPier = (x: number, z: number) => x > 48 && x < 80 && z > 340;
  const isRock = (_: number, z: number) => z > 475;
  /** One throw at a place of this kind in this district: null when it missed. */
  const toss = (where: Where, district: string): { x: number; y: number; z: number } | null => {
    if (where === "roof") {
      const mine = roofs.filter((r) => r.district === district);
      if (!mine.length) return null;
      const r = pick(rng, mine);
      return { x: r.x, y: r.y, z: r.z };
    }
    let p: { x: number; y: number; z: number } | null = null;
    if (where === "pavement" || where === "bridge" || where === "causeway") {
      const at = world.randomPavement(rng);
      p = at && { x: at.x, y: 0, z: at.z };
      if (p) {
        const kind = world.tile(p.x, p.z);
        const long = p.z > 420;
        if (where === "causeway" ? !long : long) return null;
        if (where === "pavement" && kind !== "road") return null;
        if (where === "bridge" && kind !== "bridge") return null;
        // what stands along the kerb or the houses leaves a lane in the middle: that is where it lies
        if (onRoad(p.x, p.z)) return null;
      }
    } else if (where === "landing") {
      const r = pick(rng, world.ramps);
      const along = range(rng, r.height > 3 ? 44 : 18, r.height > 3 ? 74 : 26);
      p = { x: r.x + Math.sin(r.heading) * (r.length + along), y: 0, z: r.z + Math.cos(r.heading) * (r.length + along) };
    } else if (where === "pier") p = inTile("plaza", district, rng, isPier);
    else if (where === "rock") p = inTile("plaza", district, rng, isRock);
    else if (where === "plaza") p = inTile("plaza", district, rng, (x, z) => !isPier(x, z) && !isRock(x, z));
    else p = inTile(where, district, rng);
    if (!p || world.districtAt(p.x, p.z).id !== district) return null;
    if (!clear(p.x, p.z, 0.8) || inJump(p.x, p.z, 0.5) || !offPois(p.x, p.z, 6)) return null;
    return p;
  };

  const chips: ChipSpot[] = [];
  const ids = new Set<string>();
  content.skills.forEach((group, n) => {
    const district = TAUGHT_IN[n % TAUGHT_IN.length];
    const places = PLACES[district];
    group.items.forEach((name, i) => {
      let id = slug(name) || `chip-${n}-${i}`;
      while (ids.has(id)) id += "-2";
      ids.add(id);
      let best: { x: number; y: number; z: number } | null = null;
      let where: Where = places[i % places.length];
      // the place asked for; where the city has no such thing left, a pavement always has room
      for (const kind of [where, "pavement", "plaza", "sand", "park"] as Where[]) {
        let far = 0;
        for (let k = 0, hits = 0; k < 900 && hits < 9; k++) {
          const p = toss(kind, district);
          if (!p || !free(p.x, p.z, 4)) continue;
          // spread out: the throw that lands furthest from all the others counts
          let least = 400;
          for (const c of chips) least = Math.min(least, dist(c.x, c.z, p.x, p.z));
          if (least < 14) continue;
          hits++;
          if (least > far) {
            far = least;
            best = p;
            where = kind;
          }
        }
        if (best) break;
      }
      if (!best) {
        g.warn(`activities chip ${id}`, new Error("no place found"));
        return;
      }
      chips.push({ id, name, group: n, district, where, x: best.x, y: best.y, z: best.z, heading: rng() * TAU });
      taken.push({ x: best.x, z: best.z, r: 3 });
    });
  });

  /* ------------------------------------------------------------- the Team */

  const team: Spot[] = [];
  const person = (x: number, z: number) => clear(x, z, 0.3, 0.8) && !onRoad(x, z) && !inJump(x, z, 0.5) && offPois(x, z, 7) && free(x, z, 3);
  /** Against a wall, or with its back to a lamp post. */
  const slump = (district: string, wall: boolean): Spot | null => {
    const at = world.randomPavement(rng);
    if (!at || world.districtAt(at.x, at.z).id !== district || world.tile(at.x, at.z) !== "road" || onRoad(at.x, at.z)) return null;
    const lane = world.roads.nearestLane(at.x, at.z)?.lane;
    if (!lane) return null;
    const ox = Math.cos(lane.heading);
    const oz = -Math.sin(lane.heading);
    if (wall) {
      const hit = g.physics.ray(at.x, at.z, at.x + ox * 7, at.z + oz * 7, 1.4);
      if (!hit || (hit.tag !== "building" && hit.tag !== "wall")) return null;
      const reach = hit.t * 7 - 0.42;
      const x = at.x + ox * reach;
      const z = at.z + oz * reach;
      // a wall wide enough for both shoulders
      for (const s of [-0.8, 0.8]) {
        const side = g.physics.ray(x + hit.nz * s, z + hit.nx * s, x + hit.nz * s - hit.nx, z + hit.nx * s - hit.nz, 1.4);
        if (!side) return null;
      }
      if (!person(x + hit.nx * 0.1, z + hit.nz * 0.1)) return null;
      return { x, y: 0, z, heading: Math.atan2(hit.nx, hit.nz) };
    }
    const post = pick(rng, [...g.props.near(at.x, at.z, 9).filter((p) => p.kind === "lamp" || p.kind === "mast"), null]);
    if (!post) return null;
    const x = post.x + ox * 0.42;
    const z = post.z + oz * 0.42;
    // the post itself is in the way of the usual test, so this one looks at the ground ahead of it
    if (onRoad(x + ox * 0.5, z + oz * 0.5) || !clear(x + ox * 1.4, z + oz * 1.4, 0.35, 0.5) || !offPois(x, z, 7) || !free(x, z, 3)) return null;
    return { x, y: 0, z, heading: Math.atan2(ox, oz) };
  };
  for (const [district, count] of TEAM_IN) {
    for (let i = 0; i < count; i++) {
      let best: Spot | null = null;
      let far = 0;
      for (const way of [team.length % 2 === 0, team.length % 2 !== 0]) {
        for (let k = 0, hits = 0; k < 1400 && hits < 7; k++) {
          const s = slump(district, way);
          if (!s) continue;
          let least = 400;
          for (const t of team) least = Math.min(least, dist(t.x, t.z, s.x, s.z));
          if (least < 40) continue;
          hits++;
          if (least > far) {
            far = least;
            best = s;
          }
        }
        if (best) break;
      }
      for (let k = 0; k < 900 && !best; k++) {
        // no wall and no lamp to lean on: any clear bit of ground
        const p = toss(pick(rng, ["pavement", "plaza", "sand", "dock"]), district);
        if (p && free(p.x, p.z, 3)) best = { ...p, heading: rng() * TAU };
      }
      if (!best) {
        g.warn("activities team", new Error(`no place for robot ${team.length + 1}`));
        best = { ...world.poi("hq"), y: 0 };
      }
      team.push(best);
      taken.push({ x: best.x, z: best.z, r: 2 });
    }
  }

  /* --------------------------------------- the Team's corner at the Studio */

  const hq = world.poi("hq");
  const crew: Spot[] = [];
  // four knots of five round the block, far enough apart that one is seen whole before the next
  const KNOTS: [number, number][] = [
    [-15, -1.5],
    [15, -1.5],
    [-31, -24],
    [31, -24],
  ];
  for (let i = 0; i < 20; i++) {
    const [kx, kz] = KNOTS[i % KNOTS.length];
    const cx = hq.x + kx;
    const cz = hq.z + kz;
    const good = (x: number, z: number) => !onRoad(x, z) && clear(x, z, 0.4, 1) && offPois(x, z, 7) && taken.every((t) => dist(x, z, t.x, t.z) > 1.6) && crew.every((c) => dist(c.x, c.z, x, z) > 1.5);
    const spot = around(cx, cz, 0.4, 26, good) ?? { x: cx, z: cz };
    crew.push({ x: spot.x, y: 0, z: spot.z, heading: headingTo(spot.x, spot.z, cx, cz) + range(rng, -0.5, 0.5) });
  }

  return { chips, bots, team, crew, views, floors };
}
