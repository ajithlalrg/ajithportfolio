/**
 * Lifts: taxi fares, one after another. A robot waves at the kerb; it gets in, names a place, and has only so much
 * patience: bumps cost it, a smooth and quick drive wins time. Each fare goes a little farther and waits a little less.
 */
import { money, PAVEMENT, LANE } from "../config";
import type { Blip, Ped, Poi, Vec2, Vehicle } from "../types";
import { clamp, headingTo, pick, range } from "../util";
import { AMBER, TEAL } from "./kit";
import type { Ring } from "./rings";
import { roadLength, type Run } from "./run";

const TINTS = ["#9a6bff", "#ff8a5b", "#4fd1ff", "#ffd75e", "#ff7ab8", "#7dff9a"];
/** places a fare can ask for: each has a door or a name that means something from the road */
const PLACES = ["market", "beach", "boardwalk", "port", "workshop", "hq", "police", "vault", "exchange", "serverfarm", "campus", "lab", "mast", "academy", "villa", "warehouse", "arena", "hotel", "depot", "cinema", "quay-north", "quay-south", "grandstand"];
const HELLO = ["No rush. Well, some rush.", "The quick way, please.", "My stand-up starts in two minutes!", "I promised to be there by now.", "Smooth is fine. Fast is better.", "First time in a cab with a courier."];
const OUCH = ["Mind the paint!", "My circuits!", "Was that one on the map?", "I felt that in my hinges."];
const THANKS = ["Five out of five.", "Best ride all night.", "On time! I will tell everyone.", "That was something."];
const NEAR = 6;
const SLOW = 2;

/** The middle of the lane beside a place: where a car stops for it. */
function kerb(run: Run, x: number, z: number): { at: Vec2; heading: number; side: Vec2 } | null {
  const near = run.g.world.roads.nearestLane(x, z);
  if (!near) return null;
  const { lane, t } = near;
  // never in a junction: a little way in from either end
  const k = lane.length > 14 ? clamp(t, 7 / lane.length, 1 - 7 / lane.length) : 0.5;
  const at = { x: lane.ax + (lane.bx - lane.ax) * k, z: lane.az + (lane.bz - lane.az) * k };
  const out = PAVEMENT - LANE;
  return { at, heading: lane.heading, side: { x: at.x + Math.cos(lane.heading) * out, z: at.z - Math.sin(lane.heading) * out } };
}

/** "To the beach": a place named "The something" loses its capital in the middle of a line. */
const toward = (label: string) => `To ${label.replace(/^The /, "the ")}`;

export function startLifts(run: Run, taxi: Vehicle) {
  const { g } = run;
  run.vehicle = taxi;
  run.patience = 8;
  const rng = g.rng;
  let chain = 0;
  let earned = 0;
  let mood = 100;
  let fare: Ped | null = null;
  let ring: Ring | null = null;
  let blip: Blip | null = null;
  let stop: Vec2 = { x: 0, z: 0 };
  let to: Poi | null = null;
  let way = 0;
  let span = 1;
  let waveT = 0;
  let state: "fetch" | "board" | "ride" = "fetch";
  let boardT = 0;
  let calm = 0;
  let sayT = 0;
  let ring2 = false;
  const been: string[] = [];

  const unmark = (pop?: string) => {
    ring?.remove(pop);
    blip?.remove();
    ring = null;
    blip = null;
  };
  /** Someone at a kerb not far off, with room round them, on a street and not in a junction. */
  const call = () => {
    const p = g.player.pos;
    let found: ReturnType<typeof kerb> = null;
    for (let k = 0; k < 24 && !found; k++) {
      const far = k < 12 ? 170 : 250;
      const q = g.world.randomPavement(rng, p.x, p.z, 55, far);
      if (!q || g.world.tile(q.x, q.z) !== "road") continue;
      const c = kerb(run, q.x, q.z);
      if (!c || g.world.tile(c.side.x, c.side.z) !== "road" || g.world.pois.some((o) => Math.hypot(o.x - c.side.x, o.z - c.side.z) < 9)) continue;
      const probe = { x: c.side.x, z: c.side.z };
      if (g.physics.resolve(probe, 0.5, 0, 0.3)) continue;
      // the robot must be reachable: not over on the circuit when the cab is in town
      if (roadLength(g, p.x, p.z, c.at.x, c.at.z) > 420 && k < 20) continue;
      found = c;
    }
    if (!found) return run.quit("Nobody needs a ride here");
    state = "fetch";
    stop = found.at;
    const ped = g.peds.spawn(found.side.x, found.side.z, { scripted: true, color: pick(rng, TINTS), heading: headingTo(found.side.x, found.side.z, stop.x, stop.z) });
    fare = ped;
    ped.feel?.("hello", 3);
    waveT = 0;
    ring = run.ring(stop.x, stop.z, { radius: 4.2, color: AMBER });
    blip = run.blip(stop.x, stop.z, "fare", "Fare", true);
    ring2 = false;
    run.noProgress();
    run.guide(stop, "Fare");
    run.objective(chain ? "Pick up the next fare" : "Pick up a fare", chain ? `${chain} in a row · ${money(earned)}` : "Stop beside the robot that waves");
  };
  const ride = () => {
    const p = g.player.pos;
    // farther with every fare, and not back to where the last ones went
    const lo = 200 + chain * 45;
    const hi = 480 + chain * 90;
    const open = PLACES.filter((id) => !been.includes(id)).map((id) => g.world.poi(id));
    const inReach = open.filter((q) => {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      return d > Math.min(lo, 420) && d < Math.min(hi, 900);
    });
    const goal = pick(rng, inReach.length ? inReach : open.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > 120));
    const c = kerb(run, goal.x, goal.z);
    if (!c) return run.quit("Nobody needs a ride here");
    to = goal;
    been.push(goal.id);
    if (been.length > 6) been.shift();
    stop = c.at;
    way = roadLength(g, p.x, p.z, stop.x, stop.z);
    span = 13 + way / Math.min(20, 13 + chain * 0.9);
    mood = 100;
    calm = 0;
    state = "ride";
    unmark(TEAL);
    ring = run.ring(stop.x, stop.z, { radius: 5, color: AMBER });
    blip = run.blip(stop.x, stop.z, "drop", goal.label, true);
    run.guide(stop, goal.label);
    run.progress("Patience", mood, 100);
    run.objective(toward(goal.label), "Quick and smooth: bumps cost patience");
    g.ui.toast(toward(goal.label), "pin", 3);
    void g.ui.subtitle("Fare", pick(rng, HELLO), 2.4);
    g.audio.sfx("checkpoint");
  };
  const arrive = () => {
    const ped = fare;
    if (!ped || !to) return;
    const left = mood / 100;
    chain++;
    const base = 14 + way * 0.07;
    const tip = Math.round(base * left * 0.7);
    const pay = Math.round(base * (0.7 + 0.3 * left) * (1 + Math.min(0.5, (chain - 1) * 0.1))) + tip;
    earned += pay;
    g.wallet.add(pay, "lift");
    const s = g.save.data.stats;
    s.lifts = (s.lifts ?? 0) + 1;
    s.liftsEarned = (s.liftsEarned ?? 0) + pay;
    s.liftsChain = Math.max(s.liftsChain ?? 0, chain);
    g.save.commit();
    g.ui.toast(`+${money(pay)}${tip > 4 ? ` · ${money(tip)} of it a tip` : ""}`, "coin", 3.5);
    g.audio.sfx("checkpoint", { rate: 1.15 });
    void g.ui.subtitle("Fare", pick(rng, THANKS), 2);
    unmark(TEAL);
    ped.alight();
    ped.feel?.("heart", 2.5);
    const door = to;
    void ped.walkTo(door.x, door.z).then(() => ped.emote?.("Wave"));
    run.leavers.ped(ped);
    fare = null;
    call();
  };

  const bump = g.events.on("vehicle:crash", (e) => {
    if (e.vehicle !== taxi || state !== "ride" || e.force < 2) return;
    mood -= clamp(e.force * 1.1, 4, 18);
    calm = 0;
    if (sayT > 0) return;
    sayT = 4;
    void g.ui.subtitle("Fare", pick(rng, OUCH), 1.6);
  });
  run.undo(bump);
  run.undo(() => {
    const ped = fare;
    fare = null;
    if (!ped) return;
    // whoever is still aboard, or waiting, goes their own way
    ped.alight();
    run.leavers.ped(ped);
  });

  run.each((dt) => {
    const ped = fare;
    if (!ped) return;
    sayT -= dt;
    const d = Math.hypot(taxi.x - stop.x, taxi.z - stop.z);
    const slow = Math.hypot(taxi.vx, taxi.vz) < SLOW;
    if (state === "fetch") {
      waveT -= dt;
      if (waveT <= 0) {
        waveT = range(rng, 2.6, 3.6);
        if (ped.emote) ped.emote("Wave");
        else ped.rig.play("Wave", { once: true });
      }
      // knocked over by a wild arrival: it is where it is now
      if (!(slow && (d < NEAR || Math.hypot(taxi.x - ped.x, taxi.z - ped.z) < NEAR))) {
        if (d > 900) run.quit("The fare gave up");
        return;
      }
      state = "board";
      boardT = 0;
      ped.board(taxi);
      run.objective("Wait for the fare", "It is getting in");
      return;
    }
    if (state === "board") {
      boardT += dt;
      if (ped.state === "ride" || taxi.passengers.includes(ped) || boardT > 7) ride();
      return;
    }
    // patience: it runs out over the time a good drive needs, and a little slower while the drive is good
    const speed = Math.hypot(taxi.vx, taxi.vz);
    calm = speed > 11 ? calm + dt : Math.max(0, calm - dt * 2);
    mood -= (100 / span) * dt * (calm > 2.5 ? 0.7 : 1);
    run.progress("Patience", Math.max(0, mood), 100);
    if (d < 30 !== ring2) {
      ring2 = d < 30;
      run.objective(toward(to?.label ?? ""), ring2 ? "Stop in the ring" : "Quick and smooth: bumps cost patience");
    }
    if (d < NEAR && slow) return arrive();
    if (mood > 0) return;
    ped.feel?.("angry", 2);
    run.quit("Out of patience");
  });
  run.summary = () => (chain ? `${chain} in a row · ${money(earned)}` : "");
  call();
}
