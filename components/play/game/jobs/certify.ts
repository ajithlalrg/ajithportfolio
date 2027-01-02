/**
 * Get Certified: the driving test at the Academy, in the school's compact, on the four streets round the block. Four
 * parts that flow into one another: a slalom, reversing into a bay, an emergency stop, and a clean lap. A cone that
 * falls or a bump is a fault, and the third one ends the test.
 */
import { LANE, COLLECT, money, PALETTE } from "../config";
import { mid } from "../city";
import type { Pose } from "../types";
import { turn } from "../util";
import { through } from "./dashes";
import type { Fleet } from "./fleet";
import { AMBER, PINK, TEAL, type Box } from "./kit";
import { countdown, keepClear, type Run } from "./run";

const S = 0;
const E = Math.PI / 2;
const N = Math.PI;
const W = -Math.PI / 2;
const WEST = mid(21);
const EAST = mid(26);
const NORTH = mid(28);
const SOUTH = mid(33);
const MID_X = (WEST + EAST) / 2;
const MID_Z = (NORTH + SOUTH) / 2;

/** where the test begins: on the west street, heading south past the Academy's gate */
export const TEST_START: Pose = { x: WEST + LANE, z: NORTH + 10, heading: S };
const FAULTS = 3;
const PAY = 150;
/** km/h at the front line of the box, and the same in m/s */
const STOP_KMH = 60;
const STOP_SPEED = STOP_KMH / 3.6;

/** the slalom: cones down the middle of the street, and a gate to one side of each in turn. [z, side] */
const WEAVE: [number, number][] = [
  [-160, 1],
  [-148, -1],
  [-136, 1],
  [-124, -1],
];
/** the bay on the south street, at the kerb; the car passes it, then backs in */
const BAY = { x: -262, z: SOUTH - LANE - 0.4, width: 3.3, length: 6.4 };
const PULL_UP = { x: -248, z: SOUTH + 1.4 };
/** the box of the emergency stop, on the east street */
const BOX = { x: EAST - LANE + 1.2, z: -165, width: 6.4, length: 13 };

export function startTest(run: Run, fleet: Fleet) {
  const { g, kit } = run;
  keepClear(run, MID_X, MID_Z, 80);
  g.peds.clear(TEST_START.x, TEST_START.z, 9);
  const density = g.traffic.density;
  g.traffic.density = density * 0.5;
  run.undo(() => {
    g.traffic.density = density;
  });
  const car = fleet.take((v) => v.kind === "compact", "compact", TEST_START, "#ffffff");
  car.repair();
  run.vehicle = car;

  /* -------------------------------------------------------------- the cones */

  let laid = false;
  const cones = (spots: [number, number][]) => {
    laid = true;
    for (const [x, z] of spots) g.props.add("cone", x, z, 0);
  };
  const lift = () => {
    if (!laid) return;
    laid = false;
    // wherever they have rolled to
    g.props.remove?.(MID_X, MID_Z, 110);
  };
  run.undo(lift);

  /* ------------------------------------------------------------- the faults */

  let faults = 0;
  let calm = 1;
  let part = 0;
  const count = () => run.progress("Faults", faults, FAULTS);
  const fault = (why: string) => {
    if (calm > 0 || run.over) return;
    calm = 1.1;
    faults++;
    count();
    g.ui.toast(`Fault: ${why}`, "warn", 2.2);
    g.audio.sfx("alarm", { volume: 0.35 });
    g.post.flash(PINK, 0.14, 0.25);
    if (faults >= FAULTS) fail();
  };
  function fail() {
    run.end();
    g.ui.banner("info", "Test failed", "Three faults: the cones are forgiving, try again", 3.6);
  }
  run.undo(g.events.on("prop:hit", (e) => {
    if (e.by === car) fault(e.kind === "cone" ? "cone down" : "that was not a cone");
  }));
  run.undo(g.events.on("vehicle:crash", (e) => {
    if (e.vehicle === car && e.force > 1.6 && e.other !== "prop") fault("contact");
  }));

  const say = (title: string, text: string, sub: string) => {
    part++;
    g.ui.banner("info", `${part} of 4: ${title}`, undefined, 1.7);
    run.objective(text, sub);
    if (part > 1) g.audio.sfx("checkpoint");
  };
  const still = () => Math.hypot(car.vx, car.vz) < 0.7;

  /* -------------------------------------------------------------- the parts */

  function weave() {
    const all: [number, number][] = WEAVE.map(([z]) => [WEST, z]);
    // the far side of each gate has its own cone, so that the way through can be seen
    for (const [z, side] of WEAVE) all.push([WEST + side * 4.6, z]);
    cones(all);
    say("Slalom", "Weave between the cones", "Left of the first, right of the next");
    let at = 0;
    const gateAt = (i: number) => {
      const [z, side] = WEAVE[i];
      return run.gate(WEST + side * 2.3, z, S, { half: 2, height: 3.2 });
    };
    let now = gateAt(0);
    let next = gateAt(1);
    now.next(true);
    run.guide(now);
    const stop = run.each(() => {
      // past a gate on the wrong side: a fault, and on to the next one
      const missed = car.z > now.z + 3.2;
      if (!missed && !through(g, now, 1.6)) return;
      if (missed) {
        fault("wrong side");
        if (run.over) return;
        now.remove();
      } else {
        now.pass();
        g.audio.sfx("checkpoint", { rate: 1 + at * 0.05 });
      }
      at++;
      if (at >= WEAVE.length) {
        stop();
        reverse();
        return;
      }
      now = next;
      now.next(true);
      run.guide(now);
      if (at + 1 < WEAVE.length) next = gateAt(at + 1);
    });
  }

  function reverse() {
    lift();
    const { x, z, width, length } = BAY;
    const w = width / 2 + 0.35;
    const back = x - length / 2 - 0.5;
    cones([
      [back, z - w + 0.3], [back, z], [back, z + w - 0.3],
      [x - 2.2, z + w], [x + 0.4, z + w], [x + 3, z + w],
      [x - 2.2, z - w], [x + 0.4, z - w], [x + 3, z - w],
    ]);
    say("Reverse", "Round the corner, and past the bay", "Stop in the ring, then back in");
    const bay: Box = kit.box(x, z, E, width, length, PALETTE.cyan);
    const ring = run.ring(PULL_UP.x, PULL_UP.z, { radius: 3, color: AMBER, height: 24 });
    run.guide(PULL_UP);
    let passed = false;
    let held = 0;
    const stop = run.each((dt) => {
      if (!passed) {
        if (Math.hypot(car.x - PULL_UP.x, car.z - PULL_UP.z) > 3.4 || Math.hypot(car.vx, car.vz) > 2.5) return;
        passed = true;
        ring.remove(TEAL);
        bay.tint(AMBER);
        run.guide(null);
        run.objective("Reverse into the bay", "Stop inside the lines, straight");
        g.audio.sfx("checkpoint");
        return;
      }
      const inside = Math.abs(car.x - x) < (length - car.spec.length) / 2 + 0.5 && Math.abs(car.z - z) < (width - car.spec.width) / 2 + 0.3;
      const straight = Math.abs(turn(car.heading, E)) < 0.22;
      held = inside && straight && still() ? held + dt : 0;
      if (held < 0.25) return;
      stop();
      bay.tint(TEAL);
      g.fx.burst(car.x, 1.4, car.z, TEAL, 16);
      brake();
    });
  }

  function brake() {
    // the bay's cones stay until the car has left: lifting them from under its nose would look odd
    say("Emergency stop", `Reach ${STOP_KMH} km/h, then stop inside the box`, "Round the corner: brake once you are in it");
    const { x, z, width, length } = BOX;
    const box = kit.box(x, z, N, width, length, AMBER);
    const front = z + length / 2;
    const far = z - length / 2;
    let moved = false;
    let entered = false;
    let quick = false;
    let most = 0;
    run.guide({ x, z: front });
    const stop = run.each(() => {
      if (!moved && car.z < SOUTH - 12) {
        moved = true;
        lift();
        const w = width / 2 + 0.4;
        cones([[x - w, front], [x + w, front], [x - w, z], [x + w, z], [x - w, far], [x + w, far]]);
      }
      if (!moved) return;
      const speed = Math.hypot(car.vx, car.vz);
      const nose = car.z - car.spec.length / 2;
      const across = Math.abs(car.x - x) < width / 2;
      if (!entered) {
        most = speed;
        if (nose > front || !across || Math.abs(turn(car.heading, N)) > 0.6) {
          // gone by beside the box: once more
          if (car.z < far - 6) again("Through the box, not past it");
          return;
        }
        entered = true;
        quick = most >= STOP_SPEED - 0.3;
        if (quick) {
          run.objective("Brake!", "Stop before the far line");
          box.tint(PINK);
          g.audio.sfx("alarm", { volume: 0.5, rate: 1.3 });
        } else again(`${Math.round(most * 3.6)} km/h: it has to be ${STOP_KMH}`);
        return;
      }
      if (!quick) {
        if (car.z > front + 14) {
          entered = false;
          run.guide({ x, z: front });
        }
        return;
      }
      if (nose < far - 0.4) {
        fault("over the line");
        if (run.over) return;
        quick = false;
        box.tint(AMBER);
        again("Too long: back up and try again");
        return;
      }
      if (!still()) return;
      stop();
      box.tint(TEAL);
      g.fx.burst(car.x, 1.4, car.z, TEAL, 16);
      g.ui.toast(`Stopped from ${Math.round(most * 3.6)} km/h`, "check", 2.4);
      lap();
    });
    const again = (why: string) => {
      entered = true;
      quick = false;
      run.objective("Back up, and take another run", why);
      run.guide({ x, z: front + 34 });
    };
  }

  function lap() {
    say("Clean lap", "One lap of the block, no faults", "Left at every corner");
    const spots: [number, number, number][] = [
      [MID_X, NORTH, W],
      [WEST, MID_Z, S],
      [MID_X, SOUTH, E],
      [EAST, -128, N],
      [MID_X, NORTH, W],
      [WEST, NORTH + 26, S],
    ];
    let at = 0;
    const raise = (i: number) => run.gate(spots[i][0], spots[i][1], spots[i][2], { half: 7, finish: i === spots.length - 1 });
    let now = raise(0);
    now.next(true);
    run.guide(now);
    let next: typeof now | null = raise(1);
    lift();
    run.each(() => {
      if (!through(g, now)) return;
      now.pass();
      at++;
      if (at >= spots.length || !next) return pass();
      g.audio.sfx("checkpoint", { rate: 1 + at * 0.04 });
      now = next;
      now.next(true);
      run.guide(now);
      next = at + 1 < spots.length ? raise(at + 1) : null;
    });
  }

  function pass() {
    const clean = faults === 0;
    run.end();
    const found = (g.save.data.collected.tests ??= []);
    const first = !found.includes("driving");
    const pay = Math.round(PAY * (first ? 1 : 0.1)) + (clean ? 30 : 0);
    g.ui.banner("unlock", "Certified", `${clean ? "Not one fault" : faults === 1 ? "One fault" : "Two faults"} · +${money(pay)}`, 4);
    g.wallet.add(pay, "test");
    g.save.stat("testsPassed", 1);
    g.fx.burst(car.x, 2, car.z, AMBER, 30);
    g.fx.fireworks(car.x + Math.sin(car.heading) * 26, car.z + Math.cos(car.heading) * 26, 2);
    if (first) {
      found.push("driving");
      g.save.commit();
      g.events.emit("collect", { kind: "tests", id: "driving", found: found.length, total: COLLECT.tests.total });
    }
    // the card waits for the moment to be seen
    const at = g.time + 1.1;
    after = () => {
      if (g.time < at) return false;
      if (!g.missions.active) void g.notes.unlock("certs");
      return true;
    };
  }

  run.each((dt) => {
    calm -= dt;
  });
  count();
  run.objective("The driving test", "Four parts · three faults end it");
  countdown(run, weave, { sub: "Driving test" });
}

/** What still has to happen once the test is over: asked every frame by the owner until it says it is done. */
let after: (() => boolean) | null = null;
export function afterTest(forget = false) {
  if (forget || after?.()) after = null;
}
