/**
 * Paid side work with a start and an end: the Dashes, Lifts, Backlog runs and the driving test. One runs at a time
 * and never beside a story ticket. This file knows where each begins and who is running; each kind has its own file
 * in jobs/, kit.ts holds what they all show in the world, and run.ts is the frame every one of them runs in.
 */
import type { Blip, BlipIcon, JobsApi, ModuleFactory, Pose } from "./types";
import { startBacklog } from "./jobs/backlog";
import { afterTest, startTest } from "./jobs/certify";
import { startCup } from "./jobs/circuit";
import { clockOf, COURSES, CUP, startDash } from "./jobs/dashes";
import { createFleet } from "./jobs/fleet";
import { createKit } from "./jobs/kit";
import { startLifts } from "./jobs/lifts";
import { bestOf, medalOf } from "./jobs/medals";
import type { Pad, PadIcon } from "./jobs/pads";
import { createLeavers, createRun, WHY, type Run } from "./jobs/run";

/** how near a start pad is near enough, and how fast one may still roll over it */
const REACH = 4.6;
const ROLL = 8;
/** seconds for which a finished Dash can be run again from wherever Kit is */
const AGAIN = 8;
/** seconds after getting into a taxi in which it offers its work, before the key is for getting out again */
const ASK = 7;

interface Start {
  id: string;
  title: string;
  at: Pose;
  icon: BlipIcon;
  /** what the prompt says */
  label(): string;
  sub(): string;
  medal(): number;
  begin(run: Run): void;
  pad: Pad;
  blip: Blip | null;
}

const factory: ModuleFactory = async (g) => {
  const kit = await createKit(g);
  const leavers = createLeavers(g);
  const fleet = createFleet(g);
  const starts: Start[] = [];
  let run: Run | null = null;
  let again: { start: Start; until: number } | null = null;
  let seated = -99;
  let quiet = false;

  const add = (id: string, title: string, at: Pose, icon: PadIcon, blip: BlipIcon, rest: Pick<Start, "label" | "sub" | "medal" | "begin">) => {
    starts.push({ id, title, at, icon: blip, ...rest, pad: kit.pads.add(at.x, at.z, icon, title), blip: null });
  };

  /* ------------------------------------------------------- where they begin */

  for (const c of COURSES) {
    add(c.id, c.title, c.start, c.icon, "trial", {
      label: () => (c.fits && !(g.player.vehicle && c.fits(g.player.vehicle)) ? `Borrow a ${g.vehicles.specs[c.loan].name}: ${c.title}` : `Start: ${c.title}`),
      sub: () => (bestOf(g, c.id) ? `Best ${clockOf(bestOf(g, c.id))}` : c.how),
      medal: () => medalOf(g, c.id),
      begin: (r) => startDash(r, fleet, c),
    });
  }
  add(CUP.id, CUP.title, CUP.start, CUP.icon, "trial", {
    label: () => (g.player.vehicle && CUP.fits?.(g.player.vehicle) ? `Start: ${CUP.title}` : `Borrow a ${g.vehicles.specs[CUP.loan].name}: ${CUP.title}`),
    sub: () => (bestOf(g, CUP.id) ? `Best place ${bestOf(g, CUP.id)} of 4` : CUP.how),
    medal: () => medalOf(g, CUP.id),
    begin: (r) => startCup(r, fleet),
  });

  // the stands are spread by hand on ground that is clear: beside the hotel's door, in the Depot's yard, across from the Academy
  const taxi = fleet.stand("taxi", { x: 292.5, z: 236, heading: Math.PI });
  const van = fleet.stand("van", { x: -261, z: 312.5, heading: Math.PI }, "#ffb800");
  const school = fleet.stand("compact", { x: -308.5, z: -146, heading: 0 }, "#ffffff");
  add("lifts", "Lifts", taxi, "lift", "fare", {
    label: () => "Start Lifts",
    sub: () => (g.save.stat("liftsChain") ? `Best chain ${g.save.stat("liftsChain")}` : "Taxi fares, one after another"),
    medal: () => 0,
    begin(r) {
      const now = g.player.vehicle;
      startLifts(r, now?.kind === "taxi" ? now : fleet.take((v) => v.kind === "taxi", "taxi", taxi));
    },
  });
  add("backlog", "Backlog run", van, "parcel", "drop", {
    label: () => "Start Backlog run",
    sub: () => (g.save.stat("backlogBest") ? `Best ${g.save.stat("backlogBest")} of 8` : "Eight parcels, eight doors"),
    medal: () => 0,
    begin: (r) => startBacklog(r, fleet.take((v) => v.kind === "van", "van", van, van.color)),
  });
  add("certified", "Get Certified", school, "test", "trial", {
    label: () => "Start: Get Certified",
    sub: () => (g.save.data.collected.tests?.length ? "Passed · take it again" : "The driving test"),
    medal: () => (g.save.data.collected.tests?.length ? 3 : 0),
    begin: (r) => startTest(r, fleet),
  });

  /* ------------------------------------------------------- start and finish */

  const free = () => !run && !g.missions.active && !g.cam.inCutscene && !g.player.frozen && g.player.health > 0 && g.ui.get().screen === "play" && !g.ui.get().fail;

  function begin(s: Start) {
    if (!free()) return;
    again = null;
    leavers.clear();
    kit.clearParcels();
    const mine = createRun(g, kit, leavers, s.id, s.title, (r, why) => ended(r, s, why));
    run = mine;
    marks(false);
    try {
      s.begin(mine);
    } catch (err) {
      g.warn(`job ${s.id}`, err);
      mine.quit("Something came loose");
    }
  }
  function ended(r: Run, s: Start, why: string | null) {
    if (run === r) run = null;
    if (COURSES.some((c) => c.id === s.id) || s.id === CUP.id) again = { start: s, until: g.time + AGAIN };
    if (why) g.ui.banner("info", `${s.title}: ${why}`, r.summary?.() || undefined, 2.8);
    write();
  }
  /** The story, or Traffic Control, has the stage now: no plate, and nobody left driving about. */
  function drop(why: string | null) {
    const mine = run;
    if (mine) {
      if (why) mine.quit(why);
      else mine.end();
    }
    again = null;
    leavers.clear();
    kit.clearParcels();
  }

  /** The signs on the pads say what has been done. */
  const write = () => {
    for (const s of starts) s.pad.write(s.sub(), s.medal());
  };
  /** Pads and their blips are there for whoever is free to use them. */
  function marks(on: boolean) {
    if (on === !quiet && starts.every((s) => Boolean(s.blip) === on)) return;
    quiet = !on;
    for (const s of starts) {
      s.pad.show(on);
      if (on) s.blip ??= g.blips.add({ x: s.at.x, z: s.at.z, icon: s.icon, label: s.title });
      else {
        s.blip?.remove();
        s.blip = null;
      }
    }
  }

  const offs = [
    g.events.on("mission:start", () => drop(null)),
    g.events.on("heat:caught", () => drop(WHY.caught)),
    g.events.on("player:down", () => run?.quit(WHY.down)),
    g.events.on("vehicle:destroyed", ({ vehicle }) => {
      if (run?.vehicle === vehicle) run.quit(WHY.wreck);
    }),
    g.events.on("vehicle:water", ({ vehicle }) => {
      if (run?.vehicle === vehicle) run.quit(WHY.water);
    }),
    g.events.on("vehicle:removed", ({ vehicle }) => {
      if (run?.vehicle === vehicle) run.quit(WHY.wreck);
    }),
    g.events.on("vehicle:enter", () => {
      seated = g.time;
    }),
  ];

  /** What can be started from where Kit is. */
  function offers() {
    const p = g.player.pos;
    const v = g.player.vehicle;
    const speed = Math.abs(v ? v.speed : g.player.speed);
    if (again && g.time > again.until) again = null;
    // standing at another pad already: that one is what Kit came for
    const other = again && starts.some((s) => s.id !== again?.start.id && Math.hypot(s.at.x - p.x, s.at.z - p.z) <= REACH && Math.abs(p.y) <= 1.5);
    if (again && !other && p.y > -1) {
      const { start } = again;
      g.interact.offer(`Again: ${start.title}`, () => begin(start), 3);
      return;
    }
    if (speed > (v ? ROLL : 12)) return;
    for (const s of starts) {
      if (Math.hypot(s.at.x - p.x, s.at.z - p.z) > REACH || Math.abs(p.y) > 1.5) continue;
      g.interact.offer(s.label(), () => begin(s), 2);
      return;
    }
    if (v?.kind === "taxi" && g.time - seated < ASK) {
      const lifts = starts.find((s) => s.id === "lifts");
      if (lifts) g.interact.offer(lifts.label(), () => begin(lifts), 2);
    }
  }

  const jobs: JobsApi = {
    get active() {
      return run?.id ?? null;
    },
    abort: () => drop(null),
    start() {
      g.notes.hint("certs", "Pass the driving test at the Academy");
      write();
    },
    update(dt) {
      // a ticket that began without a word still ends the side work
      if (run && g.missions.active) drop(null);
      run?.step(dt);
      if (!run) {
        const open = !g.missions.active;
        marks(open);
        if (open && free()) offers();
        afterTest();
      }
      fleet.update(dt);
      leavers.update(dt);
      kit.update(dt);
    },
    dispose() {
      for (const off of offs) off();
      drop(null);
      afterTest(true);
      for (const s of starts) s.blip?.remove();
      fleet.dispose();
      leavers.dispose();
      kit.dispose();
      if (g.debug) delete (window as unknown as { __jobs?: unknown }).__jobs;
    },
  };
  // the tests start a job by its name and read where the gates are
  if (g.debug) {
    (window as unknown as { __jobs?: unknown }).__jobs = {
      begin: (id: string) => {
        const s = starts.find((q) => q.id === id);
        if (s) begin(s);
      },
      courses: COURSES,
      cup: CUP,
      leavers,
      kit,
    };
  }
  return { jobs };
};

export default factory;
