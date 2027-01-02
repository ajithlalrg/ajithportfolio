/**
 * The Bug Bash: target practice. Three ranges in three districts, each a 45-second score attack on boards that pop up,
 * slide about and go again. Hits in a row raise the multiplier; a board that gets away resets it. Bronze, silver and
 * gold pay Story Points. It starts from a pad as the side jobs do, never during a ticket or a job, and leaves nothing.
 */
import { COLLECT, money, PALETTE, WORDS } from "../config";
import type { Blip, Game, UiState } from "../types";
import { clamp01, headingTo } from "../util";
import type { Dummy } from "./belt";
import { GADGET } from "./gadgets";
import type { Light } from "./light";
import type { Crowd } from "./material";

const KIND = "bashes";
const SECONDS = 45;
/** bronze, silver, gold */
const MARKS = [0, 2000, 4000, 5600];
const PAY = [0, 60, 120, 250];
const MEDAL = ["No medal", "Bronze", "Silver", "Gold"] as const;
const MEDAL_COLOR = ["#8f96c8", "#e08a4a", "#dfe7ff", "#ffcf3a"];
const LIVE = 6;
const MOST = 8;
/** plain, mover, bonus: what each is worth, how long it stays, how near a bolt must pass, its part and its colour */
const SORTS = [
  { points: 10, life: 3.4, size: 0.75, part: GADGET.target, color: PALETTE.sun },
  { points: 20, life: 4, size: 0.65, part: GADGET.mover, color: PALETTE.pink },
  { points: 50, life: 2.3, size: 0.55, part: GADGET.bonus, color: "#ffe14d" },
] as const;

interface Range {
  id: string;
  name: string;
  x: number;
  z: number;
  /** the way the boards stand from the pad */
  heading: number;
  blip: Blip | null;
  off: (() => void) | null;
}
interface Board extends Dummy {
  dead: boolean;
  size: number;
  sort: number;
  /** where it stands; a mover slides about this */
  bx: number;
  bz: number;
  by: number;
  age: number;
  /** seconds since it was hit or gave up: it is drawn a moment longer */
  out: number;
  hit: boolean;
  phase: number;
  sx: number;
  sz: number;
  face: number;
}
export interface Bash {
  readonly targets: Dummy[];
  /** the range that is being played, or null */
  readonly active: string | null;
  readonly ranges: readonly { id: string; x: number; z: number }[];
  readonly score: number;
  begin(id: string): void;
  abort(): void;
  /** A bolt passes from a to b: true when a board took it. */
  take(ax: number, ay: number, az: number, b: { x: number; y: number; z: number }): boolean;
  /** busy: a ticket or a job has the streets. */
  update(dt: number, busy: boolean): void;
  dispose(): void;
}

export function createBash(g: Game, light: Light, crowd: Crowd, confirm: (x: number, y: number, z: number, color: string) => void): Bash {
  /** Open ground each: the boards stand 8 to 18 m out from the pad, along its heading. */
  const ranges: Range[] = [
    { id: "heights", name: "The Heights", x: -346, z: -232, heading: 0, blip: null, off: null },
    { id: "boardwalk", name: "Boardwalk", x: 320, z: 416, heading: -Math.PI / 2, blip: null, off: null },
    { id: "circuit", name: "Circuit Island", x: 536, z: -496, heading: Math.PI, blip: null, off: null },
  ];
  const boards: Board[] = [];
  let run: Range | null = null;
  let left = 0;
  let score = 0;
  let combo = 0;
  let spawnT = 0;
  let shownScore = -1;
  let shownMult = -1;
  let hidden = false;
  let objective: UiState["objective"] = null;
  let timer: UiState["timer"] = null;
  let progress: UiState["progress"] = null;
  const flat = { volume: 1, rate: 1 };

  const mult = () => Math.min(5, 1 + Math.floor(combo / 4));
  const stat = (name: string) => g.save.data.stats[name] ?? 0;
  const medalOf = (id: string) => stat(`bashMedal:${id}`);

  for (let i = 0; i < MOST; i++) {
    const b: Board = {
      x: 0,
      y: 0,
      z: 0,
      dead: true,
      size: 0.7,
      sort: 0,
      bx: 0,
      bz: 0,
      by: 0,
      age: 0,
      out: 9,
      hit: false,
      phase: 0,
      sx: 0,
      sz: 0,
      face: 0,
      strike() {
        if (b.dead || !run) return;
        b.dead = true;
        b.hit = true;
        b.out = 0;
        const sort = SORTS[b.sort];
        const gain = sort.points * mult();
        combo++;
        score += gain;
        confirm(b.x, b.y, b.z, sort.color);
        light.bits(b.x, b.y, b.z, sort.color, b.sort === 2 ? 26 : 14, 7, 0.14);
        light.flare(b.x, b.y, b.z, b.sort === 2 ? 3.4 : 2, 0.2, sort.color, 2.2);
        light.flare(b.x, b.y, b.z, 0.9, 0.1, "#ffffff", 2.4);
        g.fx.burst(b.x, b.y, b.z, sort.color, 6);
        flat.volume = 0.75;
        flat.rate = 1 + Math.min(combo, 24) * 0.03 + (b.sort === 2 ? 0.35 : 0);
        g.audio.sfx("target", flat);
        if (combo > 0 && combo % 4 === 0 && mult() > shownMult) {
          g.audio.sfx("checkpoint");
          g.post.flash(PALETTE.sun, 0.06, 0.15);
        }
      },
    };
    boards.push(b);
  }

  const show = () => {
    const m = mult();
    if (!run || (score === shownScore && m === shownMult)) return;
    shownScore = score;
    shownMult = m;
    const next = MARKS.find((v) => v > score) ?? MARKS[3];
    objective = { text: `${WORDS.range}: ${run.name}`, sub: `${score} points · x${m}` };
    progress = { label: score >= MARKS[3] ? "Gold" : `To ${MEDAL[MARKS.indexOf(next)].toLowerCase()}`, value: Math.min(score, next), max: next };
    g.ui.set({ objective, progress });
  };
  /** Takes the HUD's lines back, but only those that are still ours. */
  const unshow = () => {
    const u = g.ui.get();
    const patch: Partial<UiState> = {};
    if (u.objective === objective) patch.objective = null;
    if (u.timer === timer) patch.timer = null;
    if (u.progress === progress) patch.progress = null;
    g.ui.set(patch);
    objective = timer = progress = null;
  };
  function stop() {
    run = null;
    for (const b of boards) {
      b.dead = true;
      b.out = 9;
    }
    unshow();
  }

  function finish(r: Range) {
    const s = g.save.data;
    const medal = score >= MARKS[3] ? 3 : score >= MARKS[2] ? 2 : score >= MARKS[1] ? 1 : 0;
    const before = stat(`bash:${r.id}`);
    const record = score > before;
    if (record) s.stats[`bash:${r.id}`] = score;
    // each medal pays in full the first time it is earned, and a tenth of that afterwards
    const earned = stat(`bashEarned:${r.id}`);
    const first = medal > 0 && (earned & (1 << medal)) === 0;
    const pay = medal > 0 ? Math.round(PAY[medal] * (first ? 1 : 0.1)) : 0;
    if (first) s.stats[`bashEarned:${r.id}`] = earned | (1 << medal);
    if (medal > medalOf(r.id)) s.stats[`bashMedal:${r.id}`] = medal;
    s.stats.bashPlays = stat("bashPlays") + 1;
    const tail = [`${score} points`, record && before > 0 ? "New best" : "", pay ? `+${money(pay)}` : medal < 3 ? `${MEDAL[medal + 1]} at ${MARKS[medal + 1]}` : ""].filter(Boolean).join(" · ");
    stop();
    g.ui.banner(medal ? "unlock" : "info", medal ? `${MEDAL[medal]}: ${WORDS.range}` : WORDS.range, tail, 4.5);
    if (pay) g.wallet.add(pay, "bash");
    const p = g.player.pos;
    if (medal) {
      const found = (s.collected[KIND] ??= []);
      if (!found.includes(r.id)) {
        found.push(r.id);
        g.events.emit("collect", { kind: KIND, id: r.id, found: found.length, total: COLLECT[KIND].total });
      } else g.audio.sfx("chip");
      g.fx.burst(p.x, p.y + 1.4, p.z, MEDAL_COLOR[medal], 26);
      if (medal === 3) {
        g.fx.fireworks(r.x + Math.sin(r.heading) * 16, r.z + Math.cos(r.heading) * 16, 2);
        if (g.timeScale === 1) g.fx.slowmo(0.45, 0.7);
      }
    } else g.audio.sfx("checkpoint");
    g.save.commit();
  }

  function begin(r: Range) {
    if (run || g.missions.active || g.jobs.active) return;
    run = r;
    left = SECONDS;
    score = combo = 0;
    spawnT = 0.25;
    shownScore = shownMult = -1;
    timer = { label: WORDS.range };
    g.ui.set({ timer });
    g.ui.fast.timer = left;
    show();
    g.ui.toast("Hit every board you can: hits in a row multiply", "blaster", 3.5);
    g.audio.sfx("go");
    light.wave(r.x, g.world.ground(r.x, r.z) + 0.26, r.z, 0.5, 9, 0.6, PALETTE.green, 1.6);
    // robots that stand where the boards come up would only be in the way
    g.peds.clear(r.x + Math.sin(r.heading) * 13, r.z + Math.cos(r.heading) * 13, 16);
  }

  /** The next board comes up somewhere in the fan in front of the pad, clear of the others. */
  function raise(r: Range) {
    const b = boards.find((o) => o.dead && o.out > 0.25);
    if (!b) return;
    const roll = g.rng();
    const late = 1 - left / SECONDS;
    b.sort = roll < 0.58 - late * 0.12 ? 0 : roll < 0.88 ? 1 : 2;
    for (let tries = 0; tries < 8; tries++) {
      const a = r.heading + (g.rng() - 0.5) * 1.7;
      const d = 8 + g.rng() * 10;
      b.bx = r.x + Math.sin(a) * d;
      b.bz = r.z + Math.cos(a) * d;
      // never behind a tree or a wall: every board can be hit from the pad
      let free = g.physics.clear(r.x, r.z, b.bx, b.bz, 1.2) && !g.world.isWater(b.bx, b.bz);
      for (const o of boards) if (o !== b && !o.dead && (o.bx - b.bx) ** 2 + (o.bz - b.bz) ** 2 < 9) free = false;
      if (free) break;
    }
    const floor = g.world.ground(b.bx, b.bz);
    b.by = floor + (b.sort === 2 ? 3 + g.rng() * 0.9 : b.sort === 1 ? 1.5 + g.rng() * 1.2 : 1.3 + g.rng());
    b.size = SORTS[b.sort].size;
    b.age = 0;
    b.out = 0;
    b.hit = false;
    b.dead = false;
    b.phase = g.rng() * 6.28;
    // a mover slides across the line of fire
    const side = headingTo(r.x, r.z, b.bx, b.bz) + Math.PI / 2;
    b.sx = Math.sin(side);
    b.sz = Math.cos(side);
    b.face = headingTo(b.bx, b.bz, r.x, r.z);
    b.x = b.bx;
    b.y = b.by;
    b.z = b.bz;
    light.flare(b.bx, b.by, b.bz, 1.4, 0.18, SORTS[b.sort].color, 1.2);
  }

  const api: Bash = {
    targets: boards,
    get active() {
      return run ? run.id : null;
    },
    ranges,
    get score() {
      return score;
    },
    begin(id) {
      const r = ranges.find((o) => o.id === id);
      if (r) begin(r);
    },
    abort() {
      if (run) stop();
    },
    take(ax, ay, az, bolt) {
      if (!run) return false;
      const dx = bolt.x - ax;
      const dy = bolt.y - ay;
      const dz = bolt.z - az;
      const len2 = dx * dx + dy * dy + dz * dz || 1;
      for (const o of boards) {
        if (o.dead) continue;
        const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy + (o.z - az) * dz) / len2));
        const ex = ax + dx * t - o.x;
        const ey = ay + dy * t - o.y;
        const ez = az + dz * t - o.z;
        if (ex * ex + ey * ey + ez * ez > o.size * o.size) continue;
        bolt.x = ax + dx * t;
        bolt.y = ay + dy * t;
        bolt.z = az + dz * t;
        o.strike();
        return true;
      }
      return false;
    },
    update(dt, busy) {
      const p = g.player.pos;
      /* ---- the pads: on the map and on the ground while the streets are free */
      if (busy !== hidden || ranges[0].off === null) {
        hidden = busy;
        for (const r of ranges) {
          r.off ??= g.interact.add({ x: r.x, z: r.z, radius: 2.6, label: `Start: ${WORDS.range}`, mode: "foot", priority: 2, when: () => !run && !hidden, onUse: () => begin(r) });
          if (busy) {
            r.blip?.remove();
            r.blip = null;
          } else r.blip ??= g.blips.add({ x: r.x, z: r.z, icon: "trial", label: `${WORDS.range}: ${r.name}` });
        }
      }
      if (run && busy) stop();
      if (!busy) {
        for (const r of ranges) {
          const d = Math.hypot(r.x - p.x, r.z - p.z);
          if (d > 150) continue;
          const y = g.world.ground(r.x, r.z);
          const mine = run === r;
          const color = mine ? PALETTE.green : PALETTE.sun;
          const beat = 0.5 + 0.5 * Math.sin(g.time * 2.6 + r.x);
          light.ring(r.x, y + 0.24, r.z, 1.7 + beat * 0.1, 0.16, color, 1.4);
          light.ring(r.x, y + 0.25, r.z, 2.5, 0.05, color, 0.7);
          light.pool(r.x, y + 0.23, r.z, 2.8, color, 0.8);
          if (mine) continue;
          light.streak(r.x, y + 0.6, r.z, r.x, y + 15, r.z, 1.4, color, 0.45 + beat * 0.12);
          // the sign: a board turning over the pad, ringed in the colour of the best medal so far
          const medal = medalOf(r.id);
          crowd.put(r.x, y + 2.7 + Math.sin(g.time * 1.7 + r.z) * 0.12, r.z, g.time * 1.1, 0, 0, 1.5, 1.5, 1.5, 0, 0.4 + beat * 0.4, 0, 1, 0, 0, 0, GADGET.sign);
          light.halo(r.x, y + 2.7, r.z, medal ? 2.6 : 1.8, medal ? MEDAL_COLOR[medal] : color, medal ? 0.8 : 0.45);
        }
      }
      if (!run) return;
      const r = run;

      /* ---- the clock */
      left -= dt;
      g.ui.fast.timer = Math.max(0, left);
      if (left < 10 && timer && !timer.danger) {
        timer = { label: WORDS.range, danger: true };
        g.ui.set({ timer });
      }
      if (Math.hypot(r.x - p.x, r.z - p.z) > 26 || g.player.vehicle || g.player.health <= 0) {
        stop();
        g.ui.toast(`${WORDS.range} called off`, "info", 2.5);
        return;
      }
      if (left <= 0) {
        finish(r);
        return;
      }

      /* ---- the boards */
      spawnT -= dt;
      let live = 0;
      for (const b of boards) if (!b.dead) live++;
      if (spawnT <= 0 && live < LIVE) {
        spawnT = 0.5 - 0.16 * (1 - left / SECONDS) + g.rng() * 0.15;
        raise(r);
      }
      for (const b of boards) {
        const sort = SORTS[b.sort];
        if (b.dead) {
          if (b.out > 0.25) continue;
          b.out += dt;
          // hit: it is gone in its burst; given up: it sinks
          if (b.hit) continue;
          const sink = 1 - b.out / 0.25;
          crowd.put(b.x, b.y - (1 - sink) * 1.2, b.z, b.face, 0, 0, sink, sink, sink, 0, 0, 0, 1, 0, 0, 0, sort.part);
          continue;
        }
        b.age += dt;
        if (b.age >= sort.life) {
          b.dead = true;
          b.out = 0;
          if (combo >= 4) g.audio.sfx("back");
          combo = 0;
          continue;
        }
        const sway = b.sort === 1 ? Math.sin(b.age * 2.1 + b.phase) * 3.2 : 0;
        b.x = b.bx + b.sx * sway;
        b.z = b.bz + b.sz * sway;
        b.y = b.by + (b.sort === 2 ? Math.sin(b.age * 5 + b.phase) * 0.35 : 0);
        const pop = clamp01(b.age / 0.16);
        const size = (0.5 + 0.5 * pop) * (1 + 0.12 * Math.sin(pop * Math.PI));
        const lastBit = sort.life - b.age;
        // in its last second it flickers: now or never
        const blink = lastBit < 1 && Math.sin(b.age * 30) > 0.2 ? 0.5 : 0;
        crowd.put(b.x, b.y - (1 - pop) * 1.1, b.z, b.sort === 2 ? b.age * 4 : b.face, 0, 0, size, size, size, blink, 0.5 + 0.4 * Math.sin(b.age * 6), 0, 1, 0, 0, 0, sort.part);
        light.halo(b.x, b.y, b.z, b.sort === 2 ? 1.5 : 1.2, sort.color, 0.55);
      }
      show();
    },
    dispose() {
      if (run) stop();
      for (const r of ranges) {
        r.blip?.remove();
        r.off?.();
      }
    },
  };
  return api;
}
