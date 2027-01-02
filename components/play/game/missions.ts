/**
 * The story machine: keeps the list of missions, shows where each available one starts, runs one at a time, and hands
 * out what passing it earns. The scripts themselves are in missions/, one file each, listed by sprint.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "./config";
import { createBeacons, type Beacon } from "./missions/marker";
import { createRun, STOP, type Checkpoint, type Run, type Stay } from "./missions/run";
import sprint1 from "./missions/sprint1";
import sprint2 from "./missions/sprint2";
import sprint2b from "./missions/sprint2b";
import sprint3 from "./missions/sprint3";
import type { Blip, MissionDef, MissionsApi, MissionSummary, ModuleFactory, Vec2, Vehicle, Weather } from "./types";
import { clamp01, smooth } from "./util";

const START_RADIUS = 3;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The story in its order, Sprint by Sprint. A ticket that is registered but not named here goes to the end of its Sprint. */
const STORY: readonly (readonly string[])[] = [
  ["boot", "hotfix", "clean-tables", "two-doors", "leap"],
  ["hot-basket", "glass-cargo", "two-shores", "full-circle", "vault-run", "any-screen", "four-borders", "site-clearance", "house-call", "cold-chain", "snack-parade"],
  ["home-to-checkout", "release-night"],
];
const ORDER = STORY.flat();
const FINALE = "release-night";
const LAST_CHASE = "home-to-checkout";

/**
 * Release Night: the sky is the progress bar. The hour and the weather for each number of shipped tickets, from dusk
 * to sunrise. The last two rows belong to the last act whatever the count is: a storm once the chase is done, and the
 * sun when the finale ships.
 */
const NIGHT: readonly (readonly [hour: number, weather: Weather])[] = [
  [18.6, "clear"],
  [19.0, "clear"],
  [19.4, "clear"],
  [19.9, "clear"],
  [20.4, "clear"],
  [21.0, "clear"],
  [21.6, "clear"],
  [22.2, "fog"],
  [22.8, "fog"],
  [23.4, "clear"],
  [0.0, "rain"],
  [0.6, "rain"],
  [1.2, "clear"],
  [1.8, "fog"],
  [2.4, "clear"],
  [3.0, "rain"],
  [3.6, "rain"],
  [4.4, "storm"],
  [6.4, "clear"],
];
const RANKS = ["Trainee", "Associate", "Senior Associate", "Manager"];
/** the fifth ticket of the second Sprint is a promotion, and a card of its own */
const SENIOR_AT = 5;
const SENIOR_NOTE = "climb";
/** the ship moment, in real seconds: how long it lasts, when the reward lands, and from when it can be skipped */
const SHIP_SECONDS = 3.6;
const PAY_AT = 0.9;
const SKIP_FROM = 0.5;
/** a finished game opens by day: between these hours it is left as it was saved, otherwise it is put at the first */
const DAY_FROM = 7;
const DAY_TO = 17.5;
const DAY_HOUR = 8;
/** how long the sky takes to move on when a ticket ships */
const SKY_SECONDS = 4;
/** how far the player must go from where a ticket shipped before the scenery it left standing is taken away */
const LEAVE = 70;

type Left = { x: number; z: number; stays: Stay[] };

const factory: ModuleFactory = (g) => {
  const defs: MissionDef[] = [];
  /** which Sprint a ticket came in with, for those the story table does not name */
  const listed = new Map<string, number>();
  const beacons = createBeacons(g);
  const offs: (() => void)[] = [];
  let started = false;
  let dead = false;

  /** the mission that is running, or that has failed and waits for "retry" or "drop" */
  let run: Run | null = null;
  let failed: string | null = null;
  /** the fail panel is up, with the game held behind it */
  let panel = false;
  /** the player went down: the panel waits these seconds for them to be put back on their feet */
  let downWait = 0;
  /** the rewards of the last mission are still being handed out */
  let wrapping = false;
  /** seconds until the first ticket starts by itself: 0 when that is not planned */
  let auto = 0;
  let autoDone = false;
  /** a fade between two places: out, the move, then in */
  let fade: { t: number; dir: 1 | -1; then: (() => void) | null } | null = null;
  const later: { left: number; fn: () => void }[] = [];
  /** vehicles left with the player after a pass: taken away once the player has left them behind */
  const orphans: Vehicle[] = [];
  /** scenery left standing after a pass, and where the player was then: taken away once they have gone */
  const sets: Left[] = [];
  let sweep = 0;

  const done = (id: string) => g.save.data.missionsDone.includes(id);
  const find = (id: string) => defs.find((d) => d.id === id);
  const sprintOf = (id: string) => {
    const at = STORY.findIndex((ids) => ids.includes(id));
    return at >= 0 ? at + 1 : (listed.get(id) ?? 2);
  };
  /** where a ticket stands in the story: the table's order, then whatever else its Sprint holds */
  const place = (def: MissionDef) => {
    const at = ORDER.indexOf(def.id);
    return at >= 0 ? at : sprintOf(def.id) * 100 + defs.indexOf(def);
  };
  const sorted = () => [...defs].sort((a, b) => sprintOf(a.id) - sprintOf(b.id) || place(a) - place(b));
  const open = (def: MissionDef) => def.needs.every(done) && (!def.needsCount || def.needsCount.of.filter(done).length >= def.needsCount.count);
  const state = (id: string): MissionSummary["state"] => {
    const def = find(id);
    if (!def) return "locked";
    if (run?.def === def) return "active";
    if (done(id)) return "done";
    return open(def) ? "available" : "locked";
  };
  const publish = () => {
    g.ui.set({ missions: sorted().map((d) => ({ id: d.id, title: d.title, kind: d.kind, brief: d.brief, giver: d.giver, reward: d.reward, state: state(d.id), sprint: sprintOf(d.id) })) });
  };
  /** The story ticket to do next: the first in story order that can be started. */
  const nextUp = () => sorted().find((d) => state(d.id) === "available") ?? null;
  /** Sprints that have begun: something in them can be started, is running or is done. */
  const opened = () => new Set(defs.filter((d) => state(d.id) !== "locked").map((d) => sprintOf(d.id)));

  /* ---------------------------------------------------------------- the rank */

  const shippedIn = (sprint: number) => g.save.data.missionsDone.filter((id) => sprintOf(id) === sprint && (ORDER.includes(id) || find(id))).length;
  const rankAt = () => (done(FINALE) ? 3 : shippedIn(2) >= SENIOR_AT ? 2 : done("leap") ? 1 : 0);

  /* --------------------------------------------------------------- the clock */

  /** what env.rate was before the story stopped the clock: it runs like that again after the finale */
  let dayRate = 0;
  let skyFrom = 0;
  let skySpan = 0;
  /** 0..1 through a move of the hour; 1 when the sky is where it belongs */
  let skyT = 1;
  let skySeconds = SKY_SECONDS;
  let weatherIn = 0;
  let weatherKept = 0;
  const finished = () => done(FINALE);
  const nightAt = () => NIGHT[done(FINALE) ? 18 : done(LAST_CHASE) ? 17 : Math.min(16, g.save.data.missionsDone.filter((id) => ORDER.includes(id)).length)];
  const wrap = (h: number) => ((h % 24) + 24) % 24;
  /** Starts the hour on its way to where the story is. forward: the night only ever moves on; otherwise the short way round. */
  function moveSky(seconds: number, forward: boolean) {
    const to = nightAt()[0];
    const from = wrap(g.env.hour);
    let span = wrap(to - from);
    if (!forward && span > 12) span -= 24;
    if (Math.abs(span) < 0.01) return;
    skyFrom = from;
    skySpan = span;
    skyT = 0;
    skySeconds = seconds;
  }
  /** After a ticket has had the sky to itself: back to the story's hour and weather. */
  function settleSky() {
    if (finished() || !started) return;
    moveSky(1.5, false);
    weatherIn = 0;
  }
  function stepSky(real: number) {
    if (skyT < 1) {
      skyT = Math.min(1, skyT + real / skySeconds);
      // small steps, written straight to the clock: the sky follows them as it follows its own time
      g.env.hour = wrap(skyFrom + skySpan * smooth(skyT));
      if (skyT >= 1) {
        g.env.setHour(wrap(skyFrom + skySpan));
        g.save.data.hour = g.env.hour;
        // the story is told: the day runs by itself again
        if (finished()) g.env.rate = dayRate;
      }
    }
    if (finished()) return;
    weatherIn -= real;
    weatherKept += real;
    if (weatherIn > 0) return;
    weatherIn = 2;
    const want = nightAt()[1];
    // a ticket may bring weather of its own; between tickets the story's weather holds, and is told so now and then,
    // or the sky would drift off with ideas of its own
    if (g.env.weather !== want ? !run : weatherKept > 120) {
      weatherKept = 0;
      g.env.setWeather(want, 4);
    }
  }

  /* ------------------------------------------------------------ start markers */

  const starts = new Map<string, { beacon: Beacon; blip: Blip; off: () => void }>();
  /** a new game: the first ticket is about to start by itself, so its door is not offered */
  const fresh = () => !autoDone && g.save.data.missionsDone.length === 0;
  const busy = () => run !== null || wrapping || fade !== null || auto > 0 || fresh();
  /** where the GPS was pointed by the story, as the nav keeps it: anything else there is the player's own waypoint */
  let guide: Vec2 | null = null;
  function syncStarts() {
    if (!started || dead) return;
    const places = new Set<string>();
    const next = busy() ? null : nextUp();
    for (const def of sorted()) {
      // two tickets that start at the same door: the earlier one shows, the other waits its turn (or starts from the phone)
      const want = !busy() && state(def.id) === "available" && !places.has(def.at);
      if (want) places.add(def.at);
      const have = starts.get(def.id);
      if (want && !have) {
        const at = g.world.poi(def.at);
        const beacon = beacons.add(at.x, at.z, { radius: START_RADIUS, color: PALETTE.sun, tall: true, height: 120 });
        const blip = g.blips.add({ x: at.x, z: at.z, icon: "mission", color: PALETTE.sun, label: def.title, pin: def === next });
        const off = g.interact.add({
          x: at.x,
          z: at.z,
          radius: START_RADIUS,
          label: `Start: ${def.title}`,
          priority: 10,
          // standing in it, or having stopped a vehicle in it
          when: () => !busy() && Math.abs(g.player.speed) < (g.player.mode === "foot" ? 9 : 2),
          onUse: () => api.begin(def.id),
        });
        starts.set(def.id, { beacon, blip, off });
      } else if (!want && have) {
        have.beacon.remove();
        have.blip.remove();
        have.off();
        starts.delete(def.id);
      } else if (have) have.blip.pin = def === next;
    }
    if (!next) unguide();
  }
  function unguide() {
    if (guide && g.nav.dest === guide) g.nav.set(null);
    guide = null;
  }
  /** The GPS line leads to the next ticket while the player has no waypoint of their own. */
  function steer() {
    if (busy() || g.ui.get().screen !== "play") return;
    if (g.nav.dest && g.nav.dest !== guide) return;
    const next = nextUp();
    if (!next) return;
    const at = g.world.poi(next.at);
    const p = g.player.pos;
    if (g.nav.dest && Math.hypot(g.nav.dest.x - at.x, g.nav.dest.z - at.z) < 1) return;
    // close by, the marker itself is the guide (and the nav lets go of a place once it is reached)
    if (Math.hypot(p.x - at.x, p.z - at.z) < 40) return;
    g.nav.set(at, next.title);
    guide = g.nav.dest;
  }

  /* ----------------------------------------------------------------- running */

  /** Takes away the scenery a shipped ticket left standing. */
  function strike(set: Left) {
    const at = sets.indexOf(set);
    if (at >= 0) sets.splice(at, 1);
    for (const s of set.stays.splice(0).reverse()) {
      try {
        s.undo();
      } catch (err) {
        g.warn("missions scenery", err);
      }
    }
  }

  function launch(def: MissionDef, from: Checkpoint | null) {
    failed = null;
    downWait = 0;
    unguide();
    // a new ticket starts on a clear stage: what the last one left standing goes first
    for (const set of [...sets]) strike(set);
    // one thing at a time: side work stops when the story starts
    try {
      if (g.jobs.active) g.jobs.abort();
    } catch (err) {
      g.warn("missions jobs", err);
    }
    const mine = createRun(g, beacons, def, from, fail);
    run = mine;
    syncStarts();
    publish();
    g.events.emit("mission:start", { id: def.id });
    let result: Promise<void>;
    try {
      result = Promise.resolve(def.run(mine.ctx));
    } catch (err) {
      result = Promise.reject(err);
    }
    result.then(
      () => {
        if (!mine.over) pass(mine);
      },
      (err) => {
        // STOP is how a script is told that its mission has ended: nothing to report
        if (err === STOP || mine.over) return;
        g.warn(`mission ${def.id}`, err);
        fail(mine, "Something came loose. Try it again.");
      },
    );
  }

  /* --------------------------------------------------------- the ship moment */

  /**
   * Time drops to a quarter, the camera swings a quarter circle round Kit, the tape comes across, Kit gives a
   * thumbs-up and the reward lands. Then the cards, one at a time, and whatever the ticket has opened.
   */
  let moment: { def: MissionDef; reward: number; first: boolean; t: number; paid: boolean; release: () => void; rank: number; sprints: Set<number>; ready: Set<string> } | null = null;
  const eye = new THREE.Vector3();

  function pass(mine: Run) {
    const def = mine.def;
    // the car the player is sitting in stays theirs: it is tidied away later, once they have left it behind
    const seat = g.player.vehicle;
    const keep = seat && mine.owns(seat) ? seat : null;
    // what Kit may be standing on stays until Kit has left it
    const stays = mine.leave();
    if (stays.length) sets.push({ x: g.player.pos.x, z: g.player.pos.z, stays });
    mine.clear(keep);
    if (keep) orphans.push(keep);
    run = null;
    wrapping = true;
    const rank = rankAt();
    const sprints = opened();
    const ready = new Set(defs.filter((d) => state(d.id) === "available").map((d) => d.id));
    const first = !done(def.id);
    // after the finale the day runs by itself: a ticket left over from the night no longer moves the sky
    const told = finished();
    if (first) g.save.data.missionsDone.push(def.id);
    // playing one again is for fun: it pays a little
    const reward = first ? def.reward : Math.round(def.reward * 0.2);
    g.save.stat("missionsPassed", 1);
    g.save.commit();
    g.events.emit("mission:pass", { id: def.id, reward });
    g.ui.banner("shipped", WORDS.passed, reward > 0 ? `${def.title} · +${money(reward)}` : def.title, 4);
    g.fx.slowmo(0.25, SHIP_SECONDS);
    const driving = g.player.vehicle !== null;
    const release = g.cam.orbit(() => eye.copy(g.player.pos).setY(g.player.pos.y + (g.player.vehicle ? 0.9 : 1.15)), driving ? 8.5 : 5, driving ? 2.4 : 1.1, Math.PI / 2 / SHIP_SECONDS);
    if (driving) g.player.vehicle?.horn();
    else g.player.emote("ThumbsUp");
    moment = { def, reward, first, t: 0, paid: false, release, rank, sprints, ready };
    // the night moves on while the tape is still on screen
    if (first && !told) {
      moveSky(SKY_SECONDS, true);
      g.env.setWeather(nightAt()[1], SKY_SECONDS);
      weatherKept = 0;
      // the story is told and the sky is already there: the day runs by itself again
      if (finished() && skyT >= 1) g.env.rate = dayRate;
    } else settleSky();
    publish();
  }

  function stepMoment(real: number) {
    const now = moment;
    if (!now) return;
    now.t += real;
    const skip = now.t > SKIP_FROM && g.input.pressed("skip");
    if (!now.paid && (now.t >= PAY_AT || skip)) {
      now.paid = true;
      if (now.reward > 0) g.wallet.add(now.reward, "mission");
    }
    if (now.t < SHIP_SECONDS && !skip) return;
    moment = null;
    now.release();
    // the world back to its pace, whether the moment ran out or was cut short
    g.fx.slowmo(1, 0.05);
    void handOut(now.def, now.first, now.rank, now.sprints, now.ready);
  }

  /** The cards the ticket earned, then the promotion, then what has opened. */
  async function handOut(def: MissionDef, first: boolean, rankBefore: number, sprintsBefore: Set<number>, readyBefore: Set<string>) {
    try {
      for (const id of def.notes) await g.notes.unlock(id);
      const rank = rankAt();
      if (first && rank >= 2 && !g.notes.has(SENIOR_NOTE) && g.content.notes.some((n) => n.id === SENIOR_NOTE)) await g.notes.unlock(SENIOR_NOTE);
      if (dead) return;
      g.ui.set({ rank: RANKS[rank] });
      const added = defs.filter((d) => state(d.id) === "available" && !readyBefore.has(d.id));
      const sprint = [...opened()].filter((n) => !sprintsBefore.has(n)).sort()[0];
      const count = sprint ? defs.filter((d) => sprintOf(d.id) === sprint).length : 0;
      const news = sprint ? `${WORDS.act} ${sprint} is open` : "";
      const size = sprint ? (count > 2 ? `${count} ${WORDS.mission}s, in any order` : count === 2 ? `Two ${WORDS.mission}s to sunrise` : `One ${WORDS.mission} to sunrise`) : "";
      if (rank > rankBefore) g.ui.banner("unlock", `Promoted: ${RANKS[rank]}`, news ? `${news}: ${size}` : undefined, 4.5);
      else if (news) g.ui.banner("unlock", news, size, 4.5);
      // a ticket or two is worth naming; a whole Sprint has its banner
      else if (added.length <= 2) for (const d of added) g.ui.toast(`New ${WORDS.mission}: ${d.title}`, "ticket", 5);
      // the credits, once the last banner has had its time
      if (def.id === FINALE) later.push({ left: 4, fn: () => !run && g.ui.get().screen === "play" && g.show("ending") });
    } catch (err) {
      g.warn("missions rewards", err);
    }
    wrapping = false;
    syncStarts();
    publish();
  }

  function fail(mine: Run, reason: string) {
    if (mine !== run || mine.over) return;
    mine.stop();
    mine.hush();
    failed = reason;
    g.save.stat("missionsFailed", 1);
    g.ui.set({ objective: null, progress: null, timer: null });
    g.events.emit("mission:fail", { id: mine.def.id, reason });
    if (downWait <= 0) showPanel();
  }

  /* ------------------------------------------------------------ the fail panel */

  let watch = 0;
  let answer = 0;
  let shownAt = 0;
  function showPanel() {
    if (panel || !run || failed === null) return;
    panel = true;
    downWait = 0;
    g.ui.banner("failed", WORDS.failed, failed, 3);
    g.pause(true);
    g.ui.set({ fail: { title: run.def.title, reason: failed } });
    shownAt = performance.now();
    cancelAnimationFrame(watch);
    watch = requestAnimationFrame(keys);
  }
  function hidePanel() {
    if (!panel) return;
    panel = false;
    cancelAnimationFrame(watch);
    clearTimeout(answer);
    answer = 0;
    g.ui.set({ fail: null });
    if (g.ui.get().banner?.kind === "failed") g.ui.set({ banner: null });
    g.pause(false);
  }
  /**
   * The panel's own buttons call retry() and abort(). These keys are a safety net for a screen that has no such
   * buttons: they wait a moment, so that a panel which does handle the key always answers first.
   */
  function keys() {
    if (!panel) return;
    watch = requestAnimationFrame(keys);
    if (answer || performance.now() - shownAt < 500) return;
    const focus = document.activeElement?.tagName;
    if (focus === "BUTTON" || focus === "A") return;
    const again = g.input.pressed("confirm");
    const drop = g.input.pressed("back");
    if (!again && !drop) return;
    answer = window.setTimeout(() => {
      answer = 0;
      if (!panel) return;
      if (again) api.retry();
      else api.abort();
    }, 150);
  }

  /* ------------------------------------------------------------------ moving */

  /** Drains the picture, does the move unseen, and brings the picture back. */
  function through(then: () => void) {
    fade = { t: 0, dir: 1, then };
    g.player.frozen = true;
    syncStarts();
  }
  function fadeIn() {
    g.post.fade = 1;
    fade = { t: 1, dir: -1, then: null };
  }
  function stepFade(dt: number) {
    if (!fade) return;
    fade.t = clamp01(fade.t + (fade.dir * dt) / (fade.dir > 0 ? 0.3 : 0.45));
    g.post.fade = fade.t;
    if (fade.dir > 0 && fade.t >= 1) {
      const then = fade.then;
      fade.dir = -1;
      fade.then = null;
      g.player.frozen = false;
      then?.();
    } else if (fade.dir < 0 && fade.t <= 0) {
      fade = null;
      syncStarts();
    }
  }
  function moveTo(x: number, z: number, heading: number, y?: number) {
    if (g.player.vehicle) g.player.exit(true);
    g.player.teleport(x, z, heading);
    // a checkpoint taken on a ledge or a roof: the player is put back up there, on whatever the script has built again
    if (y !== undefined && y > g.player.pos.y + 0.3) g.player.pos.y = y + 0.02;
  }

  const api: MissionsApi = {
    defs,
    get active() {
      return run ? run.def : null;
    },
    state,
    register(def) {
      const at = defs.findIndex((d) => d.id === def.id);
      if (at >= 0) defs[at] = def;
      else defs.push(def);
      for (const id of def.notes) g.notes.hint(id, `Ship: ${def.title}`);
      if (started) {
        syncStarts();
        publish();
      }
    },
    begin(id) {
      const def = find(id);
      if (!def || dead || fade || moment) return;
      if (run) {
        // while building and testing, starting another ticket drops the one that runs
        if (!g.debug) {
          g.ui.toast(`Finish the ${WORDS.mission} you are on first`);
          return;
        }
        api.abort();
      }
      if (state(id) === "locked" && !g.debug) {
        const need = def.needs.map(find).find((d) => d && !done(d.id));
        const short = def.needsCount ? def.needsCount.count - def.needsCount.of.filter(done).length : 0;
        g.ui.toast(need ? `Locked: ship "${need.title}" first` : short > 0 ? `Locked: ship ${short} more ${WORDS.mission}${short > 1 ? "s" : ""} first` : "Locked", "lock");
        return;
      }
      auto = 0;
      const at = g.world.poi(def.at);
      const p = g.player.pos;
      // already at its door: no need to go anywhere
      if (Math.hypot(p.x - at.x, p.z - at.z) < START_RADIUS + 5) {
        launch(def, null);
        return;
      }
      through(() => {
        moveTo(at.x, at.z, at.heading);
        launch(def, null);
      });
    },
    abort() {
      if (!run) return;
      hidePanel();
      run.hush();
      run.clear();
      run = null;
      failed = null;
      downWait = 0;
      g.ui.toast(`${capital(WORDS.mission)} dropped`);
      settleSky();
      syncStarts();
      publish();
    },
    pass() {
      if (!run || failed !== null || run.over) return;
      // cut short by hand: whatever was being said no longer applies
      run.hush();
      pass(run);
    },
    retry() {
      if (!run || failed === null) return;
      const def = run.def;
      const from = run.checkpoint;
      hidePanel();
      run.clear();
      run = null;
      const at = from ? from.pose : g.world.poi(def.at);
      moveTo(at.x, at.z, at.heading, from?.y);
      g.player.heal(100);
      // a second try starts clean: nobody is still chasing, and the sky is the story's again
      g.heat.clear();
      settleSky();
      fadeIn();
      launch(def, from);
    },
    start() {
      started = true;
      dayRate = g.env.rate;
      g.ui.set({ rank: RANKS[rankAt()] });
      if (g.content.notes.some((n) => n.id === SENIOR_NOTE)) g.notes.hint(SENIOR_NOTE, `Ship ${SENIOR_AT} ${WORDS.mission}s of ${WORDS.act} 2`);
      if (!finished()) {
        // the night stands still between tickets: only shipping moves it on. The save says how far it has come
        const [hour, weather] = nightAt();
        g.env.rate = 0;
        g.save.data.hour = hour;
        g.env.setHour(hour);
        g.env.setWeather(weather, 0.05);
      } else if (g.save.data.hour < DAY_FROM || g.save.data.hour > DAY_TO) {
        // the story is told and this is the day shift: a finished game that was left at night opens in the morning
        g.save.data.hour = DAY_HOUR;
        g.env.setHour(DAY_HOUR);
      }
      offs.push(
        g.events.on("screen", (e) => {
          // a new game: the first ticket starts by itself, once
          if (e.screen !== "play" || autoDone || run || g.save.data.missionsDone.length > 0 || !defs.length) return;
          autoDone = true;
          auto = 1;
        }),
        g.events.on("player:down", (e) => {
          if (!run || run.over || !run.rules.down) return;
          // the panel comes once the player is back on their feet, so that both things are not happening at once
          downWait = 6;
          fail(run, /water|sea|canal|drown/i.test(e.cause) ? `${WORDS.hero} went for a swim.` : `${WORDS.hero} went down.`);
        }),
        g.events.on("player:respawn", () => {
          if (!run) return;
          if (failed !== null) {
            if (downWait > 0) {
              downWait = 0;
              showPanel();
            }
          } else if (!run.over && run.rules.down) fail(run, `${WORDS.hero} had to reboot.`);
        }),
        g.events.on("vehicle:destroyed", (e) => {
          if (!run || run.over || !run.rules.wreck || !run.owns(e.vehicle)) return;
          if (e.vehicle === run.ride || e.vehicle.tags.has("vital")) fail(run, e.vehicle === run.ride ? "Your ride is wrecked." : "It did not make it.");
        }),
        g.events.on("vehicle:water", (e) => {
          if (!run || run.over || !run.rules.wreck || !run.owns(e.vehicle)) return;
          if (e.vehicle === run.ride || e.vehicle.tags.has("vital")) fail(run, e.vehicle === run.ride ? "Your ride went for a swim." : "It went into the water.");
        }),
        g.events.on("vehicle:enter", (e) => {
          if (run && !run.over && run.owns(e.vehicle)) run.ride = e.vehicle;
        }),
      );
      syncStarts();
      publish();
    },
    update(dt) {
      const real = Math.min(0.1, g.realDt > 0 ? g.realDt : dt);
      stepFade(dt);
      stepSky(real);
      stepMoment(real);
      if (auto > 0) {
        auto -= dt;
        if (auto <= 0 && !run && !fade && g.ui.get().screen === "play") {
          const def = sorted()[0];
          const at = g.world.poi(def.at);
          const p = g.player.pos;
          if (Math.hypot(p.x - at.x, p.z - at.z) > START_RADIUS + 5) moveTo(at.x, at.z, at.heading);
          launch(def, null);
        }
      }
      for (let i = later.length - 1; i >= 0; i--) {
        const job = later[i];
        job.left -= dt;
        if (job.left > 0) continue;
        later.splice(i, 1);
        job.fn();
      }
      if (run && failed === null) run.update(dt);
      for (const set of sets) {
        for (const s of set.stays) {
          if (!s.each) continue;
          try {
            s.each(dt);
          } catch (err) {
            s.each = undefined;
            g.warn("missions scenery", err);
          }
        }
      }
      if (downWait > 0) {
        downWait -= dt;
        if (downWait <= 0) showPanel();
      }
      beacons.update(dt);
      sweep += dt;
      if (sweep > 1) {
        sweep = 0;
        steer();
        const p = g.player.pos;
        if (!wrapping && !moment) for (const set of [...sets]) if (Math.hypot(set.x - p.x, set.z - p.z) > LEAVE) strike(set);
        for (let i = orphans.length - 1; i >= 0; i--) {
          const v = orphans[i];
          const gone = v.dead || !g.vehicles.all.includes(v);
          const left = g.player.vehicle !== v && Math.hypot(v.x - p.x, v.z - p.z) > 90;
          if (!gone && !left) continue;
          if (!gone) v.remove();
          orphans.splice(i, 1);
        }
      }
    },
    dispose() {
      dead = true;
      for (const off of offs.splice(0)) off();
      hidePanel();
      if (moment) {
        moment.release();
        g.timeScale = 1;
        moment = null;
      }
      run?.clear();
      run = null;
      unguide();
      for (const s of starts.values()) {
        s.blip.remove();
        s.off();
      }
      starts.clear();
      for (const v of orphans.splice(0)) if (g.vehicles.all.includes(v)) v.remove();
      for (const set of [...sets]) strike(set);
      later.length = 0;
      if (fade) g.post.fade = 0;
      fade = null;
      if (started) g.env.rate = dayRate;
      beacons.dispose();
    },
  };

  [sprint1, [...sprint2, ...sprint2b], sprint3].forEach((list, i) => {
    for (const def of list) {
      listed.set(def.id, i + 1);
      api.register(def);
    }
  });
  return { missions: api };
};

export default factory;
