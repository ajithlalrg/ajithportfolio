/**
 * Escalation: what Traffic Control makes of the player. This file keeps the count (what raises it, when it is lost,
 * what a ticket costs); heat/squad.ts runs the cars, the roadblocks and the drone.
 */
import { money, PALETTE, WORDS } from "./config";
import { createSquad, type Quarry } from "./heat/squad";
import type { Blip, HeatApi, ModuleFactory, UiState, Vehicle } from "./types";
import { clamp, clamp01, lerp } from "./util";

/** A dry line for each level on the way up. */
const LINES = ["", "One unit assigned. Please pull over.", "A second pair of eyes is on it.", "This now has its own meeting.", "Air support has joined the thread.", "Everyone has been paged."];
/** How long the player must sit still next to a unit, and how long the ticket takes to write. */
const WRITE = 1.5;
const HAND_OVER = 1.1;
const FADE = 0.3;
/** Before the first unit has set eyes on the player the search clock waits, but not for ever. */
const ON_THE_WAY = 12;
/** For this long after losing sight they still know which way the player went: longer the more of them there are. */
const HUNCH = [0, 2.4, 2.7, 3, 3.3, 3.6];

const factory: ModuleFactory = (g) => {
  const squad = createSquad(g);
  const offs: (() => void)[] = [];

  let level = 0;
  let shown = 0;
  let enabled = true;
  let pin: number | null = null;

  /* ---- the search */
  let contact = false;
  let waited = 0;
  let sinceSeen = 0;
  let left = 0;
  let hunting = false;
  const last = { x: 0, z: 0 };
  let area: Blip | null = null;
  const fullClock = () => 10 + 6 * Math.max(1, shown);

  /* ---- offences */
  let quiet = 99;
  let propWindow = 0;
  let propPoints = 0;
  let pedAt = -99;
  let fastFor = 0;
  let clocked = -99;
  let watchT = 0;
  let toldAt = -99;
  /** the lane the player was last on, for red lights */
  let laneId = -1;
  const crashedInto = new Map<number, number>();

  /* ---- the player, as the units see them */
  const q: Quarry = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, sin: 0, cos: 1, heading: 0, foot: true };
  let known = false;

  /* ---- the ticket */
  let writing = 0;
  let caught: { t: number; moved: boolean } | null = null;
  /** no second ticket before this time: after a fine paid at the kerb the unit is still standing right there */
  let spared = -99;
  let gauge: UiState["progress"] = null;
  let before: UiState["progress"] = null;

  const inPlay = () => g.ui.get().screen === "play";

  /** Shows the ticket being written in the HUD's one bar, and gives the bar back to whoever had it. */
  const showGauge = (share: number) => {
    const now = g.ui.get().progress;
    if (share <= 0) {
      if (gauge && now === gauge) g.ui.set({ progress: before });
      gauge = before = null;
      return;
    }
    const value = Math.min(100, Math.ceil(share * 10) * 10);
    if (gauge && now === gauge && gauge.value === value) return;
    if (now !== gauge) before = now;
    gauge = { label: WORDS.caught, value, max: 100 };
    g.ui.set({ progress: gauge });
  };

  function setLevel(next: number, say = true) {
    const floor = enabled && pin !== null ? clamp(pin, 0, 5) : 0;
    level = Number.isFinite(next) ? clamp(next, floor, 5) : floor;
    const whole = Math.floor(level + 1e-6);
    if (whole === shown) return;
    const prev = shown;
    shown = whole;
    g.ui.set({ heat: whole });
    if (prev === 0) {
      // somebody has called it in: they know where, and the clock waits for the first unit
      contact = hunting = false;
      waited = sinceSeen = 0;
      last.x = g.player.pos.x;
      last.z = g.player.pos.z;
    }
    if (whole > prev) left = fullClock();
    if (whole === 0) endSearch();
    g.events.emit("heat:change", { level: whole, prev });
    if (whole > prev && say && !g.cam.inCutscene) g.ui.banner("heat", `${WORDS.heat} ${whole}`, LINES[whole], 2.6);
  }
  function endSearch() {
    hunting = contact = false;
    area?.remove();
    area = null;
    squad.standDown();
  }
  /** What the player does. Past level 2 each new thing adds less: the climb to the top takes a while. */
  const offend = (points: number) => raise(shown >= 3 ? points * 0.5 : points);
  const raise = (points: number) => {
    if (!enabled || !(points > 0) || caught) return;
    quiet = 0;
    setLevel(level + points);
    // a fresh report tells them where to look
    if (shown > 0 && hunting) {
      last.x = g.player.pos.x;
      last.z = g.player.pos.z;
      left = fullClock();
      squad.lostSight(last);
    }
  };

  /* -------------------------------------------------------------------- offences */

  /** Cars that belong to a story or a race are part of the job: nobody phones in about those. */
  const private_ = (v: Vehicle | undefined) => Boolean(v && (v.tags.has("mission") || v.tags.has("rival")));

  offs.push(
    g.events.on("vehicle:crash", (e) => {
      const mine = g.player.vehicle;
      if (!mine || e.vehicle !== mine || e.other !== "vehicle" || !e.with || private_(e.with)) return;
      if (e.force < 2.5) return;
      const o = e.with;
      // whose fault: the player must have been driving into it, and not have been driven into
      const dx = o.x - mine.x;
      const dz = o.z - mine.z;
      const d = Math.max(0.1, Math.hypot(dx, dz));
      const theirs = squad.speedOf(o);
      const push = (q.vx * dx + q.vz * dz) / d;
      const pull = -((theirs ? theirs.x : o.vx) * dx + (theirs ? theirs.z : o.vz) * dz) / d;
      if (push < 3 || pull > push * 0.9) return;
      const unit = o.tags.has("police");
      if (g.time - (crashedInto.get(o.id) ?? -99) < (unit ? 2.5 : 1.5)) return;
      crashedInto.set(o.id, g.time);
      offend(unit ? 1.5 * clamp(e.force / 6, 0.35, 1) : clamp((e.force - 2) / 12, 0.1, 0.8));
    }),
    g.events.on("ped:hit", (e) => {
      if (e.by === "other" || (e.by === "vehicle" && (!e.vehicle || e.vehicle !== g.player.vehicle))) return;
      // the first is an accident worth a call; a row of them in one go is one accident and a bit
      offend(g.time - pedAt < 2 ? 0.35 : 1);
      pedAt = g.time;
    }),
    g.events.on("prop:hit", (e) => {
      if (!e.by || e.by !== g.player.vehicle) return;
      if (g.time - propWindow > 10) {
        propWindow = g.time;
        propPoints = 0;
      }
      if (propPoints >= 0.6) return;
      propPoints += 0.1;
      offend(0.1);
    }),
    g.events.on("vehicle:enter", ({ vehicle }) => {
      // sharing the fleet is fine; the patrol cars are not in the fleet
      if (vehicle.tags.has("police") && !vehicle.tags.has("owned") && !private_(vehicle)) {
        vehicle.tags.delete("police");
        raise(2);
      }
    }),
    // a reboot wipes the slate; so does a story ticket that takes the night over after one
    g.events.on("player:respawn", () => setLevel(0)),
    g.events.on("mission:fail", () => {
      // the story decides where the player goes next: the walk to the station is off
      if (!caught) return;
      release();
      g.post.fade = 0;
    }),
  );

  /** Speed and red lights, which only count when a patrol car is looking. */
  function watch(dt: number) {
    const v = g.player.vehicle;
    const eye = squad.witness;
    watchT -= dt;
    if (!enabled || !v || !eye || shown > 0 || v.airborne) {
      fastFor = 0;
      laneId = -1;
      return;
    }
    if (watchT > 0) return;
    watchT = 0.12;
    const { roads } = g.world;
    const near = roads.nearestLane(v.x, v.z);
    if (!near || near.dist > 12) {
      fastFor = 0;
      laneId = -1;
      return;
    }
    const pace = Math.abs(v.speed);
    if (pace > near.lane.limit * 1.6 + 2) {
      fastFor += 0.12;
      if (fastFor > 0.7) {
        if (g.time - clocked > 20) g.ui.toast(`${WORDS.police} clocked you at ${Math.round(pace * 3.6)} km/h`, "heat");
        clocked = g.time;
        raise(0.06);
      }
    } else fastFor = Math.max(0, fastFor - 0.12);
    /* ---- over the line on red: the lane it came by ends at a junction it is now in the middle of */
    const withIt = Math.cos(near.lane.heading - v.heading) > 0.5;
    const came = laneId >= 0 ? roads.lanes[laneId] : null;
    if (came && pace > 5) {
      const node = roads.nodes[came.to];
      if (Math.hypot(node.x - v.x, node.z - v.z) < 7.5) {
        laneId = -1;
        if (roads.signal(node.id, came.heading) === "red") {
          g.ui.toast(`${WORDS.police} saw that red light`, "heat");
          raise(0.5);
        }
        return;
      }
    }
    if (withIt && near.t < 0.995) laneId = near.lane.id;
  }

  /* --------------------------------------------------------------------- the ticket */

  function release() {
    caught = null;
    g.player.frozen = g.cam.inCutscene;
  }
  function ticket() {
    showGauge(0);
    writing = 0;
    const fine = Math.min(150, Math.round(g.wallet.cash * 0.1));
    if (fine > 0) g.wallet.spend(fine, "fine");
    g.save.stat("ticketed", 1);
    // a ticket or a side job runs on its own clock, and a trip to the station would lose it: there the fine is all
    const busy = g.missions.active !== null || g.jobs.active !== null;
    if (!busy) {
      g.player.frozen = true;
      caught = { t: 0, moved: false };
    }
    g.ui.banner("heat", WORDS.caught, fine > 0 ? `Fine: ${money(fine)}` : "Let off with a warning", 3);
    g.events.emit("heat:caught", {});
    if (busy) {
      spared = g.time + 8;
      startOver(g.player.pos.x, g.player.pos.z);
    }
  }
  /** The slate is wiped; where a story holds the level up, they begin again from this spot. */
  function startOver(x: number, z: number) {
    known = false;
    level = shown > 0 ? level : 0;
    setLevel(0);
    if (shown > 0) {
      // pinned by a story: they start over from here
      endSearch();
      waited = 0;
      last.x = x;
      last.z = z;
    }
  }
  function handOver(dt: number) {
    if (!caught) return;
    caught.t += dt;
    // nobody has to wait for it
    if (!caught.moved && caught.t > 0.25 && caught.t < HAND_OVER - FADE && (g.input.pressed("skip") || g.input.pressed("confirm") || g.input.pressed("interact") || g.input.pressed("jump"))) caught.t = HAND_OVER - FADE;
    if (!caught.moved) {
      g.post.fade = clamp01((caught.t - HAND_OVER + FADE) / FADE);
      if (caught.t < HAND_OVER) return;
      caught.moved = true;
      if (g.player.vehicle) g.player.exit(true);
      const at = g.world.poi("police");
      g.player.teleport(at.x, at.z, at.heading);
      startOver(at.x, at.z);
      g.player.frozen = g.cam.inCutscene;
      return;
    }
    const k = clamp01((caught.t - HAND_OVER) / FADE);
    g.post.fade = 1 - k;
    if (k >= 1) caught = null;
  }

  /* ------------------------------------------------------------------------ frame */

  /** Reads the player's place and speed. The speed is measured, so that it is right on foot too. */
  function observe(dt: number) {
    const p = g.player;
    const v = p.vehicle;
    const x = p.pos.x;
    const z = p.pos.z;
    if (v) {
      q.vx = v.vx;
      q.vz = v.vz;
    } else if (known && Math.hypot(x - q.x, z - q.z) < 3) {
      const k = 1 - Math.exp(-14 * dt);
      q.vx = lerp(q.vx, (x - q.x) / dt, k);
      q.vz = lerp(q.vz, (z - q.z) / dt, k);
    } else q.vx = q.vz = 0;
    // moved by something other than its own legs or wheels (a shop, a story): nobody knows which way it went
    if (known && contact && Math.hypot(x - q.x, z - q.z) > 25) {
      sinceSeen = HUNCH[shown];
      squad.blink();
    }
    known = true;
    q.x = x;
    q.y = p.pos.y;
    q.z = z;
    q.foot = !v;
    q.speed = Math.hypot(q.vx, q.vz);
    // what counts is the way it is going; standing still, the way it faces
    q.heading = q.speed > 3 ? Math.atan2(q.vx, q.vz) : p.heading;
    q.sin = Math.sin(q.heading);
    q.cos = Math.cos(q.heading);
  }

  function search(dt: number, hold: boolean) {
    if (shown === 0) return;
    if (squad.seen) {
      contact = true;
      sinceSeen = 0;
      left = fullClock();
      if (hunting) {
        hunting = false;
        area?.remove();
        area = null;
      }
      last.x = q.x;
      last.z = q.z;
      return;
    }
    if (hold) return;
    sinceSeen += dt;
    if (!contact) {
      // on their way: they go by the call
      waited += dt;
      last.x = q.x;
      last.z = q.z;
      if (waited < ON_THE_WAY) return;
      contact = true;
    }
    left -= dt;
    if (sinceSeen < HUNCH[shown]) {
      last.x = q.x;
      last.z = q.z;
      return;
    }
    if (!hunting) {
      hunting = true;
      squad.lostSight(last);
    }
    const share = clamp01(left / fullClock());
    const radius = lerp(95, 42, share);
    if (area) {
      area.x = last.x;
      area.z = last.z;
      area.radius = radius;
    } else area = g.blips.add({ x: last.x, z: last.z, icon: "police", color: PALETTE.pink, label: "Search area", radius });
    if (left > 0) return;
    if (pin !== null && pin >= 1) {
      // a story holds the level: they are told where to look again
      setLevel(pin);
      left = fullClock();
      last.x = q.x;
      last.z = q.z;
      squad.lostSight(last);
      return;
    }
    setLevel(0);
    g.save.stat("escapes", 1);
    g.ui.banner("info", WORDS.lost, "Nobody is following you any more", 2.6);
    g.events.emit("heat:lost", {});
  }

  const api: HeatApi & { census(): Record<string, number>; peek(v: Vehicle): unknown } = {
    get level() {
      return level;
    },
    set level(next) {
      if (enabled) setLevel(next);
    },
    get enabled() {
      return enabled;
    },
    set enabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (!on) setLevel(0);
    },
    get pin() {
      return pin;
    },
    set pin(to) {
      pin = to;
      if (enabled && to !== null && level < to) setLevel(to);
    },
    get units() {
      return squad.units;
    },
    get seen() {
      return squad.seen;
    },
    get searching() {
      return hunting ? clamp01(left / fullClock()) : 0;
    },
    add: raise,
    report(x, z, points) {
      if (!enabled || caught || !(points > 0)) return false;
      // nobody phones this in: it counts when Traffic Control is looking, at the spot or at Kit
      if (!squad.seen && !squad.eyes(x, z)) return false;
      if (g.time - toldAt > 12) {
        toldAt = g.time;
        g.ui.toast(`${WORDS.police} saw that`, "heat");
      }
      offend(points);
      return true;
    },
    stun(v, seconds) {
      // zapping a unit is noticed by the unit
      if (squad.stun(v, seconds) && enabled && !private_(v)) offend(0.6);
    },
    clear() {
      if (caught && !caught.moved) return;
      setLevel(0);
    },
    census: () => squad.census(),
    peek: (v) => squad.peek(v),

    update(dt) {
      if (dt <= 0) return;
      observe(dt);
      const hold = g.cam.inCutscene || g.player.frozen || !inPlay();
      if (caught) handOver(dt);

      /* ---- what nobody has reported lately is forgotten, down to the level that stands */
      quiet += dt;
      if (quiet > (shown ? 9 : 4) && level > shown) setLevel(Math.max(shown, level - dt * (shown ? 0.03 : 0.06)));
      if (!hold) watch(dt);

      squad.update(dt, shown, hold, q, hunting, last, lerp(95, 42, clamp01(left / fullClock())), !enabled);
      search(dt, hold);

      /* ---- sitting still next to a unit */
      if (!caught) {
        const still = shown > 0 && !hold && q.speed < 2 && Math.abs(g.player.speed) < 2 && squad.within && g.player.health > 0 && g.time >= spared;
        writing = clamp(writing + (still ? dt : -dt * 2.5), 0, WRITE);
        showGauge(writing / WRITE);
        if (writing >= WRITE) ticket();
      }
      g.ui.fast.heat = level;
      if (crashedInto.size > 40) crashedInto.clear();
    },
    dispose() {
      for (const off of offs) off();
      showGauge(0);
      area?.remove();
      if (caught) {
        g.player.frozen = false;
        g.post.fade = 0;
      }
      squad.dispose();
      g.ui.set({ heat: 0 });
      g.ui.fast.heat = 0;
    },
  };
  return { heat: api };
};

export default factory;
