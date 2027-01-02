/**
 * The Dashes against the clock: where they run, what they ask, and the run itself. The Circuit Cup, which is a race
 * against others, is in circuit.ts.
 */
import { LANE } from "../config";
import { mid } from "../city";
import type { Game, Pose, Vehicle, VehicleKind } from "../types";
import type { Fleet } from "./fleet";
import type { Gate } from "./gates";
import type { PadIcon } from "./pads";
import { award, bestOf } from "./medals";
import { countdown, keepClear, type Run } from "./run";

const S = 0;
const E = Math.PI / 2;
const N = Math.PI;
const W = -Math.PI / 2;

/**
 * x, z, the way through, half the width, the height of the ground it stands on when that is not the street, and the
 * least speed in m/s it sends a vehicle on with: at the foot of a canal ramp every car has to make the jump.
 */
export type Spot = [x: number, z: number, heading: number, half?: number, y?: number, kick?: number];
export interface Course {
  id: string;
  title: string;
  /** under the name on the sign: what it is done in */
  how: string;
  icon: PadIcon;
  start: Pose;
  /** what may be driven: null is on foot */
  fits: ((v: Vehicle) => boolean) | null;
  /** lent to a player who comes without */
  loan: VehicleKind;
  color?: string;
  gates: Spot[];
  /** seconds for gold, silver and bronze */
  times: [number, number, number];
  /** one line under the objective at the start */
  tip: string;
  /** how much of the usual traffic is about while it runs */
  traffic: number;
  /** a street that is used twice and has to stay empty all the while: x, z, metres */
  quiet?: [number, number, number];
}

const car = (v: Vehicle) => v.kind !== "bike" && v.kind !== "truck";
/** half of a gate over a whole street, kerb to kerb and a little more */
const STREET = 7;

export const COURSES: Course[] = [
  {
    id: "ring",
    title: "Ring Road Sprint",
    how: "Dash · any car",
    icon: "loop",
    start: { x: 176, z: mid(64) - LANE, heading: E },
    fits: car,
    loan: "sports",
    gates: [
      [246, mid(64), E],
      [mid(57), 330, N],
      [mid(57), 190, N],
      [mid(57), 40, N],
      [mid(57), -120, N],
      [mid(57), -270, N],
      [220, mid(18), W],
      [70, mid(18), W],
      [-90, mid(18), W],
      [-250, mid(18), W],
      [-400, mid(18), W],
    ],
    times: [41, 49, 64],
    tip: "East, then north, then home along the top",
    traffic: 0.25,
  },
  {
    id: "canal",
    title: "Canal Hop",
    how: "Dash · any car",
    icon: "leap",
    start: { x: -196, z: mid(53) - LANE, heading: E },
    fits: car,
    loan: "sports",
    gates: [
      [mid(31), 250, S],
      [-96, mid(58), E],
      [mid(36), 252, N],
      // the foot of the first ramp, and where the jump comes down
      [mid(36), 132, N, 4.2, undefined, 38],
      [mid(36), 34, N],
      [-96, mid(38), W],
      [mid(31), -66, N],
      [-176, mid(33), W],
      [mid(26), -50, S],
      [mid(26), 60, S, 4.2, undefined, 38],
      [mid(26), 158, S],
      [mid(26), 204, S],
    ],
    times: [44, 53, 72],
    tip: "Two jumps: hit the ramps straight",
    traffic: 0.4,
  },
  {
    id: "slalom",
    title: "Scooter Slalom",
    how: "Dash · on a scooter",
    icon: "weave",
    start: { x: 150, z: mid(58) + LANE, heading: W },
    fits: (v) => v.kind === "bike",
    loan: "bike",
    gates: [
      [118, 293.5, W, 2.7],
      [92, 298, W, 2.7],
      [66, 305, S, 3],
      [63, 322, S, 2.8],
      [60.5, 340, S, 2.5],
      [67, 357, S, 2.5],
      [61, 372, S, 2.8],
      [65, 385, E, 3],
      [69.5, 372, N, 2.8],
      [62.5, 355, N, 2.5],
      [69, 338, N, 2.5],
      [66, 322, N, 2.8],
      [66, 305, N, 3],
      [98, 298, E, 2.8],
      [124, 294.5, E, 2.8],
      [148, mid(58), E, 5],
    ],
    quiet: [100, mid(58), 95],
    times: [32, 39, 52],
    tip: "Out along the pier and back: brake before the turn",
    traffic: 0.3,
  },
  {
    id: "roofs",
    title: "Rooftop Run",
    how: "Dash · on foot",
    icon: "climb",
    start: { x: mid(26) - 1, z: 236, heading: N },
    fits: null,
    loan: "compact",
    gates: [
      [mid(26) - 1, 196, N, 3.4],
      [mid(26) - 1, 158, N, 3.4],
      [-231, 141, W, 2.6],
      // up the outside stairs, over the roof, and a leap back down to the street
      [-235, 154, N, 2.6, 9.9],
      [-252, 138, W, 4],
      [mid(21), 148, S, 4],
      [mid(21), 200, S, 4],
      [-344, 219, W, 4],
      [-388, 224, W, 2.4],
      [-387.5, 231, S, 2.6, 9.9],
      [-391, 245, S, 4, 9.8],
    ],
    times: [66, 78, 100],
    tip: "Stairs up, and the quick way down",
    traffic: 0.6,
  },
];
export const CUP: Omit<Course, "gates" | "times" | "tip" | "traffic"> = {
  id: "cup",
  title: "Circuit Cup",
  how: "Dash · two laps, four cars",
  icon: "cup",
  start: { x: 262, z: mid(10) + 3.2, heading: E },
  // against three sports cars only something as quick has a chance: to anyone else one is lent
  fits: (v) => car(v) && v.spec.topSpeed > 50,
  loan: "sports",
  color: "#ffb800",
};

export const clockOf = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`);

/** Has the player gone through a gate? y only matters for a gate on a roof. */
export function through(g: Game, q: Gate | { x: number; z: number; heading: number; half: number; y: number }, deep = 2.4) {
  const p = g.player.pos;
  const dx = p.x - q.x;
  const dz = p.z - q.z;
  const sin = Math.sin(q.heading);
  const cos = Math.cos(q.heading);
  if (Math.abs(dx * sin + dz * cos) > deep || Math.abs(dx * cos - dz * sin) > q.half + 0.5) return false;
  return p.y > q.y - 2 && p.y < q.y + 9;
}

/** A gate on a roof needs the roof: without one (the city's plain stand-in) it stands in the street in front. */
function grounded(g: Game, spot: Spot): Spot {
  const [x, z, heading, half, y] = spot;
  if (!y || g.physics.support(x, z, y, 0.6) > y - 1) return spot;
  const lane = g.world.roads.nearestLane(x, z);
  if (!lane) return [x, z, heading, half];
  return [lane.lane.ax + (lane.lane.bx - lane.lane.ax) * lane.t, lane.lane.az + (lane.lane.bz - lane.lane.az) * lane.t, heading, 4];
}

/** Puts Kit on the line, at the wheel of whatever fits, with the street cleared. */
export function toTheLine(run: Run, fleet: Fleet, course: Pick<Course, "start" | "fits" | "loan" | "color">) {
  const g = run.g;
  const at = course.start;
  // wide enough that nobody waits at its edge, just where the first gates stand
  g.traffic.clear(at.x, at.z, 120);
  g.peds.clear(at.x, at.z, 9);
  if (course.fits) {
    const v = fleet.take(course.fits, course.loan, at, course.color);
    v.boostTank = 1;
    v.repair();
    run.vehicle = v;
  } else {
    if (g.player.vehicle) g.player.exit(true);
    g.player.teleport(at.x, at.z, at.heading);
  }
}

export function startDash(run: Run, fleet: Fleet, course: Course) {
  const { g } = run;
  const foot = course.fits === null;
  const spots = course.gates.map((s) => grounded(g, s));
  toTheLine(run, fleet, course);
  if (course.quiet) keepClear(run, ...course.quiet);
  const density = g.traffic.density;
  g.traffic.density = density * course.traffic;
  run.undo(() => {
    g.traffic.density = density;
  });

  const standing: (Gate | null)[] = spots.map(() => null);
  const raise = (i: number) => {
    if (i >= spots.length || standing[i]) return;
    const [x, z, heading, half = STREET, y] = spots[i];
    // cars that would cross the way are held back while it is still far off
    if (!foot && Math.hypot(x - g.player.pos.x, z - g.player.pos.z) > 75) g.traffic.clear(x, z, 34);
    standing[i] = run.gate(x, z, heading, { half, y, height: foot ? 3.6 : half < 3.5 ? 4.2 : 6.4, finish: i === spots.length - 1 });
  };
  let at = 0;
  let time = 0;
  let running = false;
  const best = bestOf(g, course.id);
  const [gold, silver, bronze] = course.times;
  const aim = () => {
    raise(at);
    raise(at + 1);
    standing[at]?.next(true);
    run.guide({ x: spots[at][0], z: spots[at][1] });
    run.progress("Gates", at, spots.length);
  };
  /** the medal that can still be had, as the line under the objective */
  const pace = () => (time < gold ? `Gold ${clockOf(gold)}` : time < silver ? `Silver ${clockOf(silver)}` : time < bronze ? `Bronze ${clockOf(bronze)}` : "To the finish");
  const tell = () => run.objective(at === spots.length - 1 ? "Through the finish" : "Through the gates", running ? pace() + (best ? ` · best ${clockOf(best)}` : "") : course.tip);
  aim();
  tell();
  run.clock("Time", { countUp: true });
  run.time(0);

  let least = Infinity;
  run.each((dt) => {
    if (!running) return;
    time += dt;
    run.time(time);
    tell();
    const gate = standing[at];
    if (!gate) return;
    const p = g.player.pos;
    const d = Math.hypot(gate.x - p.x, gate.z - p.z);
    least = Math.min(least, d);
    if (d > least + (foot ? 110 : 320)) return run.quit("Too far from the course");
    if (time > bronze * 2) return run.quit("Out of time");
    if (!through(g, gate)) return;
    gate.pass();
    const v = g.player.vehicle;
    const kick = spots[at][5];
    if (v && kick && Math.cos(v.heading - gate.heading) > 0.8) {
      const speed = Math.hypot(v.vx, v.vz);
      if (speed < kick) {
        v.vx = Math.sin(v.heading) * kick;
        v.vz = Math.cos(v.heading) * kick;
      }
      g.audio.sfx("boost");
      g.post.flash("#20e3ff", 0.14, 0.25);
    }
    at++;
    least = Infinity;
    g.audio.sfx("checkpoint", { rate: 0.94 + (0.3 * at) / spots.length });
    g.fx.burst(p.x + Math.sin(gate.heading) * 2, p.y + 1.6, p.z + Math.cos(gate.heading) * 2, "#20e3ff", 10);
    if (at < spots.length) {
      aim();
      return;
    }
    const medal = time <= gold ? 3 : time <= silver ? 2 : time <= bronze ? 1 : 0;
    run.end();
    award(g, course.id, course.title, medal, time, clockOf(time));
    if (foot && g.player.grounded) g.player.emote(medal ? "ThumbsUp" : "No");
  });
  countdown(run, () => {
    running = true;
    tell();
  }, { sub: course.title });
}
