/** The Circuit Cup: two laps of Circuit Island against three rivals, from the back of the grid. */
import { mid } from "../city";
import { PALETTE } from "../config";
import type { Driver, Vehicle } from "../types";
import { clamp } from "../util";
import { CUP, clockOf, through, toTheLine, type Spot } from "./dashes";
import type { Fleet } from "./fleet";
import type { Gate } from "./gates";
import { award } from "./medals";
import { countdown, keepClear, type Run } from "./run";

const E = Math.PI / 2;
const WEST = mid(54);
const EAST = mid(70);
const NORTH = mid(5);
const SOUTH = mid(10);
const LINE = 296;
const LAPS = 2;
const LAP = 2 * (EAST - WEST) + 2 * (SOUTH - NORTH);
const ORDINAL = ["First", "Second", "Third", "Fourth"];

const RIVALS = [
  { name: "Magenta", color: PALETTE.pink, aggression: 0.9, x: 286, z: SOUTH - 3.2 },
  { name: "Cyan", color: PALETTE.cyan, aggression: 0.8, x: 278, z: SOUTH + 3.2 },
  { name: "Violet", color: PALETTE.violet, aggression: 0.7, x: 270, z: SOUTH - 3.2 },
];
/** the gates of one lap: all four sides have to be driven, so nobody cuts across the paddock */
const GATES: Spot[] = [
  [400, SOUTH, E],
  [EAST, -512, Math.PI],
  [360, NORTH, -E],
  [WEST, -512, 0],
  [LINE, SOUTH, E],
];

/** How far round the lap a place is, counted from the line. */
function lapAt(x: number, z: number) {
  let best = Infinity;
  let s = 0;
  const leg = (ax: number, az: number, bx: number, bz: number, from: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (len * len), 0, 1);
    const off = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (off >= best) return;
    best = off;
    s = from + t * len;
  };
  const tall = SOUTH - NORTH;
  leg(LINE, SOUTH, EAST, SOUTH, 0);
  leg(EAST, SOUTH, EAST, NORTH, EAST - LINE);
  leg(EAST, NORTH, WEST, NORTH, EAST - LINE + tall);
  leg(WEST, NORTH, WEST, SOUTH, 2 * EAST - LINE - WEST + tall);
  leg(WEST, SOUTH, LINE, SOUTH, LAP - (LINE - WEST));
  return s;
}

interface Racer {
  v: Vehicle;
  name: string;
  s: number;
  togo: number;
  done: boolean;
  driver: Driver | null;
  base: number;
}

export function startCup(run: Run, fleet: Fleet) {
  const { g } = run;
  const cx = (WEST + EAST) / 2;
  const cz = (NORTH + SOUTH) / 2;
  keepClear(run, cx, cz, 190);
  const density = g.traffic.density;
  g.traffic.density = 0;
  run.undo(() => {
    g.traffic.density = density;
  });
  toTheLine(run, fleet, CUP);
  const racer = (v: Vehicle, name: string, base: number): Racer => {
    const s = lapAt(v.x, v.z);
    // the grid stands just before the line: what is left of that first bit counts on top of the two laps
    return { v, name, s, togo: LAPS * LAP + (LAP - s), done: false, driver: null, base };
  };
  const kit = racer(run.vehicle as Vehicle, "", 0);
  const rivals = RIVALS.map((r) => {
    const v = g.vehicles.spawn("sports", r.x, r.z, E, { color: r.color, tags: ["rival"], driver: "none" });
    v.controls.handbrake = true;
    return racer(v, r.name, r.aggression);
  });
  const all = [kit, ...rivals];
  run.undo(() => {
    // they drive on, and are gone once nobody looks
    for (const r of rivals) if (!r.v.dead) run.leavers.vehicle(r.v, r.driver);
  });
  const gone = g.events.on("vehicle:removed", ({ vehicle }) => {
    const i = rivals.findIndex((r) => r.v === vehicle);
    if (i < 0) return;
    all.splice(all.indexOf(rivals[i]), 1);
    rivals.splice(i, 1);
  });
  run.undo(gone);

  /** the line the rivals drive: the corners of the circuit, each rounded with a point before and after */
  const line: { x: number; z: number }[] = [];
  for (const [x, z] of [
    [LINE + 4, SOUTH], [400, SOUTH], [EAST - 14, SOUTH], [EAST, SOUTH - 14], [EAST, -512], [EAST, NORTH + 14], [EAST - 14, NORTH],
    [360, NORTH], [WEST + 14, NORTH], [WEST, NORTH + 14], [WEST, -512], [WEST, SOUTH - 14], [WEST + 14, SOUTH],
  ]) line.push({ x, z });

  let at = 0;
  let time = 0;
  let running = false;
  let rank = 4;
  let finished = 0;
  const gates: (Gate | null)[] = [];
  const last = GATES.length * LAPS;
  const raise = (i: number) => {
    if (i >= last || gates[i]) return;
    const [x, z, heading] = GATES[i % GATES.length];
    // the gate of the line stands through both laps: a second one in the same place would flicker
    if (i % GATES.length === GATES.length - 1 && i !== at && i !== at + 1) return;
    gates[i] = run.gate(x, z, heading, { half: 8, height: 6.8, finish: i % GATES.length === GATES.length - 1 });
  };
  const lapNow = () => Math.min(LAPS, Math.floor(at / GATES.length) + 1);
  const tell = () => run.objective(`Lap ${lapNow()} of ${LAPS}`, rank === 1 ? "In front: hold it" : "Three places pay: first is gold");
  const aim = () => {
    raise(at);
    raise(at + 1);
    gates[at]?.next(true);
    const [x, z] = GATES[at % GATES.length];
    run.guide({ x, z });
  };
  aim();
  tell();
  run.progress("Position", rank, 4);
  run.clock("Race", { countUp: true });
  run.time(0);

  const finish = (place: number) => {
    run.end();
    const medal = place <= 3 ? 4 - place : 0;
    award(g, CUP.id, CUP.title, medal, place, `${ORDINAL[place - 1]} · ${clockOf(time)}`);
  };
  let offT = 0;
  run.each((dt) => {
    if (!running) return;
    time += dt;
    run.time(time);
    for (const r of all) {
      const s = lapAt(r.v.x, r.v.z);
      let ds = s - r.s;
      if (ds < -LAP / 2) ds += LAP;
      else if (ds > LAP / 2) ds -= LAP;
      r.s = s;
      if (Math.abs(ds) < 40) r.togo -= ds;
      if (r === kit || r.done || r.togo > 0) continue;
      r.done = true;
      finished++;
      g.ui.toast(`${r.name} is over the line`, "ticket", 2);
      // over the line they ease off
      if (r.driver) r.driver.aggression = 0.35;
    }
    // the rivals keep the race close: a little slower far ahead, a little bolder behind
    for (const r of rivals) {
      if (!r.driver || r.done) continue;
      const lead = kit.togo - r.togo;
      r.driver.aggression = clamp(r.base + (lead > 80 ? -0.18 : lead > 40 ? -0.08 : lead < -50 ? 0.06 : 0), 0.5, 0.96);
    }
    let ahead = 0;
    for (const r of rivals) if (r.done || r.togo < kit.togo) ahead++;
    if (ahead + 1 !== rank) {
      if (ahead + 1 < rank) g.audio.sfx("chip", { volume: 0.7 });
      rank = ahead + 1;
      run.progress("Position", rank, 4);
      tell();
    }
    if (finished >= 3) return finish(4);
    // off the island's road for long: the race has gone on without Kit
    const p = g.player.pos;
    offT = Math.abs(p.x - cx) > (EAST - WEST) / 2 + 45 || Math.abs(p.z - cz) > (SOUTH - NORTH) / 2 + 45 ? offT + dt : 0;
    if (offT > 3) return run.quit("Off the circuit");
    const gate = gates[at];
    if (!gate || !through(g, gate, 3)) return;
    gate.pass();
    at++;
    g.audio.sfx("checkpoint");
    if (at >= last) return finish(finished + 1);
    if (at % GATES.length === 0) g.ui.banner("info", `Lap ${lapNow()} of ${LAPS}`, `Position ${rank}`, 1.4);
    aim();
    tell();
  });
  countdown(
    run,
    () => {
      running = true;
      for (const r of rivals) {
        r.v.controls.handbrake = false;
        r.driver = g.traffic.drive(r.v, { mode: "route", points: line, loop: true }, r.base);
      }
      tell();
    },
    { skip: false, sub: "Two laps" },
  );
}
