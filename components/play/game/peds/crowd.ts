/**
 * The crowd: who is out tonight, where, and what they are up to. Walkers keep to the pavements, strollers wander the
 * parks, squares and the beach, and groups stand about: talking, sitting, dancing. Robots that fall behind Kit are
 * taken out of sight and put to use again further on, so the streets are always full and the cost is always the same.
 */
import { PALETTE } from "../config";
import type { Clip, Game, Lot, Rig, Rng, Vehicle } from "../types";
import { clamp, headingTo, pick, range, seeded, turn } from "../util";
import { createWardrobe, type Wardrobe } from "./gear";
import { Robot, WALK, type Brain, type Host } from "./robot";
import type { Link, Stop } from "./walks";

/** Eight body colours for the whole city: each is one material, whoever wears it. Amber is Kit's alone. */
const COLORS = [PALETTE.tomato, "#4a5cff", "#17c98d", "#ff4fa8", "#38cfe8", "#9a6bff", "#f1ecfa", "#b4e04a"];
/** how busy each district is */
const BUSY: Record<string, number> = { boardwalk: 1, downtown: 1, oldtown: 0.9, techpark: 0.8, heights: 0.7, docks: 0.5, circuit: 0.55 };
const NEAR = 45;
const FAR = 95;
const GONE = 120;
const PI2 = Math.PI * 2;

type Mood = "chat" | "dance" | "sit" | "watch";
export interface Scene {
  x: number;
  z: number;
  mood: Mood;
  count: number;
  radius: number;
  /** called for by another part of the game: it is filled first */
  asked: boolean;
  live: Member[];
  /** game time before which it stays empty */
  rest: number;
  over: boolean;
}

/* ------------------------------------------------------------------ brains */

/** Walks the pavements: picks a way at every corner and waits for a gap at every crossing. */
class Walker implements Brain {
  private to: Stop | null = null;
  private from: Stop | null = null;
  private link: Link | null = null;
  private wait = 0;
  private waited = 0;
  private pause: number;
  private readonly ox: number;
  private readonly oz: number;
  constructor(
    private readonly c: Crowd,
    private readonly pace: number,
    start: Link | null,
  ) {
    const { rng } = c.host;
    // everyone keeps to a line of their own on the pavement
    this.ox = range(rng, -0.75, 0.75);
    this.oz = range(rng, -0.75, 0.75);
    this.pause = range(rng, 12, 50);
    if (start) {
      this.to = start.to;
      this.from = start.from;
      this.link = start;
    }
  }
  lost(r: Robot) {
    const stop = this.c.host.walks.nearest(r.x, r.z, r.y);
    // the way it was on is still the way, unless it was thrown far off it
    if (this.to && this.link?.kind !== "cross" && Math.hypot(this.to.x - r.x, this.to.z - r.z) < 60 && this.c.host.walks.free(r.x, r.z, this.to.x, this.to.z, r.y)) return;
    this.to = stop;
    this.from = null;
    this.link = null;
    this.wait = 0;
  }
  private choose() {
    const at = this.to;
    if (!at) return;
    const { g, rng } = this.c.host;
    let total = 0;
    // the city is big and the crowd is small: further out they mostly turn the way that brings them past Kit
    const kit = g.player.pos;
    const here = Math.hypot(at.x - kit.x, at.z - kit.z);
    const pull = here > 34 ? 2.6 : 1;
    const weight = (l: Link) => {
      if (l.to === this.from) return 0;
      const w = l.kind === "street" ? 3 : l.kind === "corner" ? 1.7 : 1.1;
      return Math.hypot(l.to.x - kit.x, l.to.z - kit.z) < here - 1 ? w * pull : w / pull;
    };
    for (const l of at.links) total += weight(l);
    let pickAt = rng() * total;
    let next: Link | null = null;
    for (const l of at.links) {
      pickAt -= weight(l);
      if (weight(l) > 0) next = l;
      if (pickAt <= 0 && next) break;
    }
    next ??= at.links[0] ?? null;
    if (!next) return;
    this.link = next;
    this.from = at;
    this.to = next.to;
    this.wait = next.kind === "cross" ? 0.25 + rng() * 0.5 : 0;
    this.waited = 0;
  }
  tick(r: Robot, dt: number) {
    const { g, rng } = this.c.host;
    if (!this.to) this.lost(r);
    const to = this.to;
    if (!to) {
      r.pace = 0;
      return;
    }
    if (this.wait > 0) {
      // at the kerb: looking along the street until nothing is coming
      r.pace = 0;
      this.wait -= dt;
      this.waited += dt;
      r.turnTo(to.x, to.z, dt, 5);
      r.state = "idle";
      if (this.wait > 0 || !this.link) return;
      if (this.c.clear(this.link)) return;
      this.wait = 0.4;
      if (this.waited > 13) {
        // tired of waiting: another way
        this.to = this.from;
        this.choose();
      }
      return;
    }
    this.pause -= dt;
    if (this.pause <= 0 && this.link?.kind === "street") {
      // a moment to look around, or at the phone
      this.pause = range(rng, 25, 70);
      if (r.every < 3) {
        r.pace = 0;
        r.emote(pick(rng, ["Yes", "No", "Wave", "ThumbsUp"]));
        r.feel(pick(rng, ["dots", "ask", "heart", "note"]), 1.5);
        return;
      }
    }
    r.state = "walk";
    const x = to.x + this.ox;
    const z = to.z + this.oz;
    const near = Math.hypot(x - r.x, z - r.z);
    r.aimX = x;
    r.aimZ = z;
    r.stops = false;
    const cross = this.link?.kind === "cross";
    r.pace = this.pace * (r.cross > g.time ? 1.35 : 1) * (g.env.wet > 0.4 ? 1.2 : 1) * (cross ? 1.3 : 1);
    if (this.late(near, dt) && near > 1) {
      // something it cannot get round: back the other way
      const back = this.from;
      this.from = to;
      this.to = back ?? null;
      this.link = null;
      return;
    }
    if (near < 0.8) {
      this.best = Infinity;
      this.choose();
    }
  }
  private best = Infinity;
  private slow = 0;
  private late(d: number, dt: number) {
    if (d < this.best - 0.3) {
      this.best = d;
      this.slow = 0;
      return false;
    }
    this.slow += dt;
    if (this.slow < 4) return false;
    this.slow = 0;
    this.best = Infinity;
    return true;
  }
}

/** Wanders about one piece of open ground, stopping here and there. */
class Stroller implements Brain {
  private x = 0;
  private z = 0;
  private wait: number;
  private left = 0;
  constructor(
    private readonly c: Crowd,
    private readonly lot: Lot,
    private readonly pace: number,
  ) {
    this.wait = range(c.host.rng, 0, 1);
  }
  lost() {
    this.left = 0;
    this.wait = 0.2;
  }
  tick(r: Robot, dt: number) {
    const { rng, walks } = this.c.host;
    if (this.left <= 0) {
      r.pace = 0;
      r.state = "idle";
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = 0.5;
      const l = this.lot;
      this.x = range(rng, l.x0 + 2.5, l.x1 - 2.5);
      this.z = range(rng, l.z0 + 2.5, l.z1 - 2.5);
      const d = Math.hypot(this.x - r.x, this.z - r.z);
      if (d < 5 || !walks.free(r.x, r.z, this.x, this.z, r.y)) return;
      this.left = d / this.pace + 4;
    }
    this.left -= dt;
    r.state = "walk";
    r.aimX = this.x;
    r.aimZ = this.z;
    r.stops = true;
    r.pace = this.pace;
    if (this.left > 0 && Math.hypot(this.x - r.x, this.z - r.z) > 0.6) return;
    this.left = 0;
    this.wait = range(rng, 1.5, 6);
    if (rng() < 0.4 && r.every < 3) {
      r.pace = 0;
      r.emote(pick(rng, ["Yes", "Wave", "No"]));
      r.feel(pick(rng, ["dots", "heart", "note", "ask"]), 1.5);
    }
  }
}

/** Belongs to a group: has a place in it, and plays its part. */
export class Member implements Brain {
  firm = true;
  private next: number;
  private phase: number;
  private settled = false;
  constructor(
    private readonly c: Crowd,
    readonly scene: Scene,
    readonly robot: Robot,
    private readonly x: number,
    private readonly z: number,
    private readonly facing: number,
  ) {
    this.next = range(c.host.rng, 0.3, 3);
    this.phase = range(c.host.rng, 0.9, 1.12);
  }
  lost(r: Robot) {
    this.settled = false;
    if (this.scene.over || Math.hypot(this.x - r.x, this.z - r.z) > 30) this.c.release(this);
  }
  tick(r: Robot, dt: number) {
    const { g, rng } = this.c.host;
    const s = this.scene;
    const d = Math.hypot(this.x - r.x, this.z - r.z);
    if (d > (this.settled ? 0.9 : 0.15)) {
      // pushed or frightened off: back to its place
      this.settled = false;
      r.state = "walk";
      r.aimX = this.x;
      r.aimZ = this.z;
      r.stops = true;
      r.pace = WALK;
      if (r.cross > g.time) r.pace = WALK * 1.3;
      return;
    }
    r.pace = 0;
    r.state = "idle";
    this.settled = true;
    this.next -= dt;
    const kit = g.player.pos;
    const kd = Math.hypot(kit.x - r.x, kit.z - r.z);
    if (s.mood === "sit") {
      r.heading += turn(r.heading, this.facing) * Math.min(1, dt * 6);
      if (r.rig.clip !== "Sitting") r.rig.play("Sitting", { once: true, fade: 0.25 });
      if (this.next <= 0) {
        this.next = range(rng, 6, 16);
        if (r.every < 3) r.feel(pick(rng, ["heart", "dots", "note"]), 1.7);
      }
      return;
    }
    if (s.mood === "dance" && (s.asked || g.env.night > 0.35)) {
      r.heading += turn(r.heading, this.facing + Math.sin(g.time * 0.7 * this.phase + r.id) * 0.9) * Math.min(1, dt * 4);
      if (r.rig.clip !== "Dance") r.rig.play("Dance", { fade: 0.3, speed: this.phase });
      if (this.next <= 0) {
        this.next = range(rng, 3, 9);
        if (r.every < 3) r.feel("note", 1.5);
      }
      return;
    }
    // talking, or watching: they face the middle, and Kit when it comes up to them
    if (kd < 4 && g.player.mode === "foot" && s.mood !== "watch") r.turnTo(kit.x, kit.z, dt, 4);
    else r.heading += turn(r.heading, this.facing) * Math.min(1, dt * 4);
    if (r.rig.clip !== "Idle" && !r.busy) {
      if (r.rig.move) r.rig.move(0);
      else r.rig.play("Idle");
    }
    if (this.next > 0) return;
    this.next = range(rng, 2.2, 6.5);
    if (r.every > 2) return;
    const says: Clip[] = s.mood === "watch" ? ["Wave", "Yes", "Jump", "ThumbsUp"] : ["Yes", "No", "ThumbsUp", "Yes", "Wave"];
    r.emote(pick(rng, says));
    if (rng() < 0.6) r.feel(pick(rng, s.mood === "watch" ? ["heart", "bang", "note"] : ["dots", "dots", "ask", "heart"]), 1.5);
  }
}

/* --------------------------------------------------------------- the crowd */

export interface Crowd {
  readonly host: Host;
  density: number;
  /** Nothing is coming along the street this crossing goes over, and the light is red for it. */
  clear(l: Link): boolean;
  /** A member leaves its group for good and walks on. */
  release(m: Member): void;
  /** A robot of the crowd at a place, walking on from there. */
  join(x: number, z: number, heading: number, color?: string): Robot;
  /** A place where robots gather, until the returned function is called. */
  gather(x: number, z: number, mood: Mood, count: number, radius: number): () => void;
  /** The body of a robot that has left. */
  recycle(r: Robot): void;
  body(color: string): Rig;
  /** Takes the crowd away round a point. */
  sweep(x: number, z: number, r: number): void;
  populate(dt: number): void;
  adjust(): void;
  dispose(): void;
}

const fast = (v: Vehicle) => v.vx * v.vx + v.vz * v.vz;

export function createCrowd(host: Host): Crowd {
  const g: Game = host.g;
  const rng: Rng = host.rng;
  const { walks } = host;
  const fixed = seeded(74021);
  const wardrobe: Wardrobe = createWardrobe(g);
  const pool: Rig[] = [];
  const members = new Map<Robot, Member>();
  const scenes: Scene[] = [];
  let beat = 0;
  let burst = true;
  let lastX = Infinity;
  let lastZ = Infinity;

  /* ------------------------------------------- where groups may be found */

  const open = g.world.lots.filter((l) => (l.kind === "park" || l.kind === "plaza" || l.kind === "beach") && l.x1 - l.x0 >= 16 && l.z1 - l.z0 >= 16);
  const probe = { x: 0, z: 0 };
  /** Room for a group: dry, clear of walls, off the jumps, and well away from any named place. */
  const roomy = (x: number, z: number, r: number) => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * PI2;
      const kind = g.world.tile(x + Math.sin(a) * (r + 1), z + Math.cos(a) * (r + 1));
      if (kind === "water" || kind === "road" || kind === "bridge" || kind === "lot") return false;
    }
    probe.x = x;
    probe.z = z;
    if (g.physics.resolve(probe, r, 0, 0.2)) return false;
    for (const p of g.world.pois) if (Math.hypot(p.x - x, p.z - z) < 8.5 + r) return false;
    for (const p of g.world.ramps) {
      // the run-up and the landing matter as much as the wedge itself
      const along = (x - p.x) * Math.sin(p.heading) + (z - p.z) * Math.cos(p.heading);
      const across = (x - p.x) * Math.cos(p.heading) - (z - p.z) * Math.sin(p.heading);
      if (Math.abs(across) < p.width / 2 + r + 2 && along > -45 && along < 60) return false;
    }
    for (const s of scenes) if (Math.hypot(s.x - x, s.z - z) < 11 + r) return false;
    return true;
  };
  const scene = (x: number, z: number, mood: Mood, count: number, radius: number, asked = false): Scene => ({ x, z, mood, count, radius, asked, live: [], rest: 0, over: false });
  function place(lot: Lot, mood: Mood) {
    const count = mood === "dance" ? 4 + Math.floor(fixed() * 2) : mood === "sit" ? 2 + Math.floor(fixed() * 2) : 2 + Math.floor(fixed() * 2);
    const radius = mood === "dance" ? 2.3 : mood === "sit" ? 1.6 : count === 2 ? 0.62 : 0.85;
    for (let k = 0; k < 30; k++) {
      const x = range(fixed, lot.x0 + radius + 1, lot.x1 - radius - 1);
      const z = range(fixed, lot.z0 + radius + 1, lot.z1 - radius - 1);
      if (!roomy(x, z, radius + 0.6)) continue;
      scenes.push(scene(x, z, mood, count, radius));
      return;
    }
  }
  const nearest = (id: string, kinds: Lot["kind"][]) => {
    const p = g.world.poi(id);
    const gapTo = (l: Lot) => Math.hypot(clamp(p.x, l.x0, l.x1) - p.x, clamp(p.z, l.z0, l.z1) - p.z);
    return open.filter((l) => kinds.includes(l.kind)).sort((a, b) => gapTo(a) - gapTo(b))[0];
  };
  // the places that dance at night come first, so that they get the best ground
  for (const [id, kinds, moods] of [
    ["market", ["plaza"], ["dance", "chat", "sit", "chat", "chat"]],
    ["beach", ["beach"], ["dance", "sit", "sit", "chat"]],
    ["pier", ["plaza"], ["chat", "sit"]],
    ["paddock", ["plaza"], ["watch", "chat", "chat"]],
    ["park", ["park"], ["sit", "chat", "sit", "chat"]],
    ["green", ["park"], ["sit", "chat", "sit"]],
  ] as [string, Lot["kind"][], Mood[]][]) {
    const lot = nearest(id, kinds);
    if (lot) for (const mood of moods) place(lot, mood);
  }
  for (const lot of open) {
    const n = Math.floor(((lot.x1 - lot.x0) * (lot.z1 - lot.z0)) / 2600 + fixed() * 0.9);
    for (let k = 0; k < n; k++) place(lot, lot.kind === "beach" ? pick(fixed, ["sit", "dance", "chat"]) : pick(fixed, ["sit", "chat", "chat"]));
  }

  /* -------------------------------------------------------------- bodies */

  const body = (color: string) => {
    const rig = pool.pop() ?? g.rigs.create({ color });
    rig.tint(color);
    rig.face("neutral");
    rig.root.visible = true;
    g.scene.add(rig.root);
    return rig;
  };
  const stow = (rig: Rig) => {
    rig.root.visible = false;
    rig.root.removeFromParent();
    wardrobe.strip(rig);
    if (pool.length < g.quality.peds) pool.push(rig);
    else rig.dispose();
  };
  const robot = (x: number, z: number, heading: number, color = pick(rng, COLORS)) => {
    const r = new Robot(host, body(color), x, z, heading, false);
    // most are about Kit's size; a few are small, and hurry
    r.size = rng() < 0.16 ? range(rng, 0.7, 0.8) : range(rng, 0.9, 1.1);
    r.state = "walk";
    // who it is follows from what it looks like (the social part reads this)
    r.data.color = color;
    r.place();
    const where = g.world.districtAt(x, z).id;
    if (rng() < (where === "docks" ? 0.85 : 0.6)) wardrobe.dress(r.rig, where, color, rng);
    (host.all as Robot[]).push(r);
    return r;
  };
  const pace = (r: Robot) => WALK * range(rng, 0.85, 1.25) * (r.size < 0.82 ? 1.3 : 1);

  /* --------------------------------------------------- filling the streets */

  const factor = () => {
    const p = g.player.pos;
    // the small hours are quieter, and nobody likes a storm
    const late = g.env.hour > 1 && g.env.hour < 5 ? 0.85 : 1;
    return (BUSY[g.world.districtAt(p.x, p.z).id] ?? 0.8) * late * (g.env.weather === "storm" ? 0.7 : 1);
  };
  const crowded = () => {
    let n = 0;
    for (const r of host.all) if (!r.scripted) n++;
    return n;
  };
  /** May a robot appear here now? 0 no, 1 yes, 2 yes but it has to grow into place because it can be seen. */
  function welcome(x: number, z: number): 0 | 1 | 2 {
    const p = g.player.pos;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > FAR || d < (burst ? 7 : NEAR)) return 0;
    if (burst) return 1;
    const v = g.player.vehicle;
    if (v && fast(v) > 144 && (x - p.x) * v.vx + (z - p.z) * v.vz < 0) return 0; // left behind before it is ever seen
    if (host.hidden(x, z)) return 1;
    return d > 74 ? 2 : 0;
  }
  const settle = (r: Robot, how: 1 | 2) => {
    r.grow = how === 2 ? 0 : 1;
    r.place();
  };
  function fill(s: Scene) {
    const how = welcome(s.x, s.z);
    if (!how && !(s.asked && Math.hypot(s.x - g.player.pos.x, s.z - g.player.pos.z) > NEAR)) return false;
    for (let k = s.live.length; k < s.count; k++) {
      const a = (k / s.count) * PI2 + s.x;
      let x = s.x + Math.sin(a) * s.radius;
      let z = s.z + Math.cos(a) * s.radius;
      let facing = headingTo(x, z, s.x, s.z);
      if (s.mood === "sit") {
        // side by side on their seats, looking the same way
        facing = Math.round((s.x + s.z) / 7) * 0.9;
        const off = (k - (s.count - 1) / 2) * 1.05;
        x = s.x + Math.cos(facing) * off;
        z = s.z - Math.sin(facing) * off;
      } else if (s.mood === "watch") {
        const off = (k - (s.count - 1) / 2) * 1.15;
        x = s.x + off;
        z = s.z + Math.sin(k * 2.1) * 0.5;
        facing = 0;
      }
      const r = robot(x, z, facing);
      r.size = Math.max(0.88, r.size);
      const m = new Member(crowd, s, r, x, z, facing);
      r.brain = m;
      r.state = "idle";
      s.live.push(m);
      members.set(r, m);
      settle(r, how || 2);
    }
    if (s.mood === "dance") wardrobe.party(s.x, s.z, true);
    if (s.mood === "sit") wardrobe.seats(s.live.length ? seatsOf(s) : [], s.x);
    return true;
  }
  const seatsOf = (s: Scene) => {
    const list: { x: number; z: number; heading: number }[] = [];
    const facing = Math.round((s.x + s.z) / 7) * 0.9;
    for (let k = 0; k < s.count; k++) {
      const off = (k - (s.count - 1) / 2) * 1.05;
      list.push({ x: s.x + Math.cos(facing) * off - Math.sin(facing) * 0.24, z: s.z - Math.sin(facing) * off - Math.cos(facing) * 0.24, heading: facing });
    }
    return list;
  };
  function empty(s: Scene) {
    s.rest = g.time + 20;
    if (s.mood === "dance") wardrobe.party(s.x, s.z, false);
    if (s.mood === "sit") wardrobe.seats([], s.x);
  }
  function spawn(room: number) {
    const p = g.player.pos;
    let grouped = 0;
    for (const m of members.keys()) if (!m.gone) grouped++;
    const wanted = g.quality.peds * crowd.density;
    // what another part asked for comes first, then groups up to half of everyone
    let best: Scene | null = null;
    let least = Infinity;
    for (const s of scenes) {
      if (s.live.length || s.rest > g.time || s.count > room + (s.asked ? 3 : 0)) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d > FAR || (!s.asked && grouped + s.count > wanted * 0.42 + 1)) continue;
      const score = d * (0.6 + rng() * 0.8) - (s.asked ? 1000 : s.mood === "dance" ? 30 : 0);
      if (score < least && (s.asked || welcome(s.x, s.z))) {
        least = score;
        best = s;
      }
    }
    if (best && fill(best)) return;
    if (rng() < 0.38) {
      const near = open.filter((l) => Math.hypot(clamp(p.x, l.x0, l.x1) - p.x, clamp(p.z, l.z0, l.z1) - p.z) < FAR - 10);
      if (near.length) {
        const lot = pick(rng, near);
        const x = range(rng, lot.x0 + 2.5, lot.x1 - 2.5);
        const z = range(rng, lot.z0 + 2.5, lot.z1 - 2.5);
        const how = welcome(x, z);
        probe.x = x;
        probe.z = z;
        if (how && !g.world.isWater(x, z) && !g.physics.resolve(probe, 0.5, 0, 0.3)) {
          const r = robot(x, z, rng() * PI2);
          r.brain = new Stroller(crowd, lot, pace(r));
          settle(r, how);
          return;
        }
      }
    }
    for (let k = 0; k < 14; k++) {
      let l = near[Math.floor(rng() * near.length)];
      if (!l) return;
      const t = rng();
      // most of them come towards Kit: a street is as full as the part of it that can be seen
      const off = (l.from.x - p.x) ** 2 + (l.from.z - p.z) ** 2 < (l.to.x - p.x) ** 2 + (l.to.z - p.z) ** 2;
      const back = off && rng() < 0.9 ? l.to.links.find((o) => o.to === l?.from) : undefined;
      if (back) l = back;
      const x = l.from.x + (l.to.x - l.from.x) * t;
      const z = l.from.z + (l.to.z - l.from.z) * t;
      const how = welcome(x, z);
      if (!how || rng() > (BUSY[g.world.districtAt(x, z).id] ?? 0.8)) continue;
      // near is worth more than far: the same few robots fill the picture better
      const d = Math.hypot(x - p.x, z - p.z);
      if (burst ? d > 14 + rng() * 62 : d > 52 + rng() * 48) continue;
      const h = headingTo(l.from.x, l.from.z, l.to.x, l.to.z);
      if (rng() < 0.24 && room >= 2 && Math.min(t, 1 - t) * l.length > 6) {
        // two who have met: they stand at the wall side and let the others by
        for (const s of [1, -1]) {
          const sx = x + Math.cos(h) * s * 0.95;
          const sz = z - Math.sin(h) * s * 0.95;
          probe.x = sx;
          probe.z = sz;
          // the wall side is the one further from the road
          if (g.world.tile(sx + Math.cos(h) * s * 3, sz - Math.sin(h) * s * 3) === "road" || g.physics.resolve(probe, 0.9, 0, 0.3)) continue;
          let clear = true;
          for (const q of g.world.pois) if (Math.hypot(q.x - sx, q.z - sz) < 8) clear = false;
          if (!clear) break;
          const talk = scene(sx, sz, "chat", 2, 0.62);
          talk.rest = Infinity; // this pair only
          for (let n = 0; n < 2; n++) {
            const e = n ? 1 : -1;
            const r = robot(sx + Math.sin(h) * e * 0.62, sz + Math.cos(h) * e * 0.62, n ? h + Math.PI : h);
            r.size = Math.max(0.88, r.size);
            const m = new Member(crowd, talk, r, r.x, r.z, n ? h + Math.PI : h);
            r.brain = m;
            talk.live.push(m);
            members.set(r, m);
            settle(r, how);
          }
          return;
        }
      }
      const r = robot(x + range(rng, -0.5, 0.5), z + range(rng, -0.5, 0.5), h);
      r.brain = new Walker(crowd, pace(r), l);
      settle(r, how);
      return;
    }
  }
  /** the stretches of pavement in reach of Kit, looked up again as it moves */
  let near: Link[] = [];
  let nearX = Infinity;
  let nearZ = Infinity;
  function look() {
    const p = g.player.pos;
    if (Math.hypot(p.x - nearX, p.z - nearZ) < 20) return;
    nearX = p.x;
    nearZ = p.z;
    near = walks.streets.filter((l) => Math.hypot((l.from.x + l.to.x) / 2 - p.x, (l.from.z + l.to.z) / 2 - p.z) < FAR + l.length / 2);
  }

  const crowd: Crowd = {
    host,
    density: 1,
    clear(l) {
      const roads = g.world.roads;
      if (l.node >= 0 && roads.nodes[l.node]?.signal && roads.signal(l.node, l.heading) !== "red") return false;
      const mx = (l.from.x + l.to.x) / 2;
      const mz = (l.from.z + l.to.z) / 2;
      for (const v of g.vehicles.all) {
        const s2 = fast(v);
        if (s2 < 4) continue;
        const dx = mx - v.x;
        const dz = mz - v.z;
        const along = (dx * v.vx + dz * v.vz) / s2;
        if (along < -0.3 || along > 4) continue;
        if (Math.hypot(dx - v.vx * along, dz - v.vz * along) < 6.5) return false;
      }
      return true;
    },
    release(m) {
      const s = m.scene;
      const i = s.live.indexOf(m);
      if (i >= 0) s.live.splice(i, 1);
      members.delete(m.robot);
      if (!s.live.length) empty(s);
      if (m.robot.gone) return;
      const b = new Walker(crowd, pace(m.robot), null);
      m.robot.brain = b;
      b.lost(m.robot);
    },
    join(x, z, heading, color) {
      const r = robot(x, z, heading, color);
      const b = new Walker(crowd, pace(r), null);
      r.brain = b;
      b.lost(r);
      return r;
    },
    gather(x, z, mood, count, radius) {
      const s = scene(x, z, mood, clamp(Math.round(count), 1, 8), radius, true);
      scenes.unshift(s);
      return () => {
        if (s.over) return;
        s.over = true;
        const i = scenes.indexOf(s);
        if (i >= 0) scenes.splice(i, 1);
        for (const m of [...s.live]) crowd.release(m);
        empty(s);
      };
    },
    recycle(r) {
      const m = members.get(r);
      if (m) {
        members.delete(r);
        const i = m.scene.live.indexOf(m);
        if (i >= 0) m.scene.live.splice(i, 1);
        if (!m.scene.live.length) empty(m.scene);
      }
      if (r.scripted) {
        r.rig.root.removeFromParent();
        r.rig.dispose();
      } else {
        r.rig.root.rotation.set(0, 0, 0);
        r.rig.root.scale.setScalar(1);
        r.shadow(true);
        stow(r.rig);
      }
    },
    body,
    sweep(x, z, radius) {
      for (let i = host.all.length - 1; i >= 0; i--) {
        const r = host.all[i];
        if (!r.scripted && !r.seat && Math.hypot(r.x - x, r.z - z) < radius) r.remove();
      }
    },
    populate(dt) {
      wardrobe.update(dt);
      const p = g.player.pos;
      // a jump across the map: everyone there is new, and nobody has to hide while they arrive
      if (Math.hypot(p.x - lastX, p.z - lastZ) > 60) burst = true;
      lastX = p.x;
      lastZ = p.z;
      beat -= dt;
      if (beat > 0 && !burst) return;
      beat = 0.2;
      look();
      const wanted = Math.round(g.quality.peds * clamp(crowd.density, 0, 1) * factor());
      let n = crowded();
      const v = g.player.vehicle;
      const quick = v ? fast(v) > 100 : false;
      for (let i = host.all.length - 1; i >= 0; i--) {
        const r = host.all[i];
        if (r.scripted || r.seat || r.held > g.time) continue;
        const d = Math.hypot(r.x - p.x, r.z - p.z);
        // walking off round a corner: whoever takes its place comes the other way
        // (a group that only stands there is worth keeping for longer: Kit may be on the way to it)
        const going = d > (members.has(r) ? 84 : 58) && r.vx * (r.x - p.x) + r.vz * (r.z - p.z) >= 0;
        const leaves = d > GONE || ((going || (n > wanted && d > 12) || (d > 55 && quick && v && (r.x - p.x) * v.vx + (r.z - p.z) * v.vz < 0)) && host.hidden(r.x, r.z));
        if (!leaves) continue;
        r.remove();
        n--;
      }
      // while driving the street ahead must fill faster than it is used up
      let tries = burst ? 120 : quick ? 5 : 2;
      while (n < wanted && tries-- > 0) {
        spawn(wanted - n);
        n = crowded();
      }
      burst = false;
    },
    adjust() {
      // a lower quality lets bodies go for good
      while (pool.length && pool.length + host.all.length > g.quality.peds + 2) pool.pop()?.dispose();
    },
    dispose() {
      for (const rig of pool.splice(0)) rig.dispose();
      wardrobe.dispose();
    },
  };
  // bodies are made while the game loads: making one takes a moment that a drive does not have
  for (let k = pool.length; k < g.quality.peds; k++) {
    const rig = g.rigs.create({ color: COLORS[k % COLORS.length] });
    rig.root.visible = false;
    wardrobe.measure(rig);
    pool.push(rig);
  }
  return crowd;
}
