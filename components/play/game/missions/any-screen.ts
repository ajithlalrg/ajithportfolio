/**
 * Ticket 11, "Any Screen": one parcel, four ways of carrying it, one clock that never stops. The truck takes it up
 * the ring road and through whatever is standing in the way; the compact zigzags it through Downtown; the scooter
 * goes where cars do not fit, down the canal walk into the Old Quarter; and the last stretch is Kit's own feet,
 * across Market Square. At every hand-over Kit drives into the bay, is out at once, and the next ride waits a few
 * steps on. The parcel is seen on whatever has it.
 */
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef, Pose, Vehicle, VehicleKind } from "../types";
import { clamp } from "../util";
import { board, carry, mark, offDuty, recall, riding, stage, strip, sturdy, trafficAt, won } from "./kit-a";
import { gate, hint, poseOf } from "./lib";

const GIVER = WORDS.giver;
interface Leg {
  kind: VehicleKind;
  color: string;
  /** where the ride waits */
  at: Pose;
  /** rings to pass on the way, then the hand-over bay: the middle of the lane there and the way the lane runs */
  via: [x: number, z: number, label: string][];
  bay: Pose;
  /** seconds the clock is given for the stretch after this one, and what Ajith says at the bay */
  next: number;
  line: string;
  objective: string;
  sub: "drive" | "handbrake" | "boost";
}
const NORTH = Math.PI;
const E = Math.PI / 2;
const W = -Math.PI / 2;
const LEGS: Leg[] = [
  {
    kind: "truck",
    color: PALETTE.tomato,
    at: poseOf(224, 293.5, E),
    via: [
      [277.5, 262, "Ring road"],
      [277.5, 120, "Ring road"],
    ],
    bay: poseOf(277.5, 42, NORTH),
    next: 40,
    line: "Out you get. The little one is for corners: zigzag through Downtown.",
    objective: "Take the truck up the ring road",
    sub: "drive",
  },
  {
    kind: "compact",
    color: PALETTE.sun,
    at: poseOf(277.5, 28, NORTH),
    via: [
      [252, -21.5, "Port gate"],
      [202.5, 12, "Dock street"],
      [172, 58.5, "Station row"],
      [122.5, 98, "Lab street"],
    ],
    bay: poseOf(61, 138.5, W),
    next: 30,
    line: "Scooter now. Over the bridge, then the canal walk: it fits where cars don't.",
    objective: "Zigzag the compact through Downtown",
    sub: "handbrake",
  },
  {
    kind: "bike",
    color: PALETTE.cyan,
    at: poseOf(50, 138.5, W),
    via: [
      [-24, 158, "Canal walk"],
      [-25, 202, "Canal walk"],
      [-53.5, 232, "Old Quarter"],
      [-58, 297, "Old Quarter"],
    ],
    bay: poseOf(-118, 298.5, W),
    next: 28,
    line: "Last stretch is on your own two feet. Across Market Square: they are waving.",
    objective: "Ride the scooter down the canal walk",
    sub: "boost",
  },
];
/** The last stretch, on foot, and where it ends. */
const WALK: [x: number, z: number][] = [
  [-161, 280],
  [-210, 240],
];
const DOOR = { x: -266, z: 234 };
/** What stands across the ring road for the truck: the fleet cars of a queue that has forgotten how to move. */
const JAM: [kind: VehicleKind, x: number, z: number, heading: number, color: string][] = [
  ["sedan", 276.4, 186, 2.5, PALETTE.violet],
  ["compact", 281.6, 183, 1.1, PALETTE.green],
  ["sedan", 279.5, 176, 1.75, PALETTE.paper],
  ["van", 283.8, 171, 3.6, PALETTE.cobalt],
];
const BAY = 7.5;

const anyScreen: MissionDef = {
  id: "any-screen",
  title: "Any Screen",
  kind: "drive",
  giver: GIVER,
  brief: "One parcel, four rides, one clock: truck, compact, scooter, then your own two feet.",
  at: "arena",
  needs: ["leap"],
  reward: 360,
  notes: ["p6"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    /** the stretch to start with: 0 is the truck, 3 is on foot */
    const first = from.stage === "leg" ? clamp(from.num("n", 0), 0, LEGS.length) : 0;
    const resumed = first > 0;
    const st = stage(m);
    offDuty(m);
    trafficAt(m, 0.55);
    const kit = g.player;
    const parcel = carry(m, st);

    /* the rides that are still to come, each waiting where its stretch begins, and a lit bay at the end of each */
    const rides: (Vehicle | null)[] = LEGS.map((leg, n) => (n >= first ? m.vehicle(leg.kind, leg.at, { color: leg.color }) : null));
    const bays = LEGS.map((leg, n) => (n >= first ? strip(st, leg.bay.x, 0.08, leg.bay.z, leg.bay.heading, 12, 4.6, PALETTE.sun) : null));
    for (const ride of rides) if (ride) sturdy(m, ride);
    /** rides that have done their stretch: the parcel has moved on, and so must Kit */
    const spent = new Set<Vehicle>();
    m.each(() => {
      for (const bay of bays) bay?.run(g.realDt, 1.1);
      if (kit.vehicle && spent.has(kit.vehicle)) {
        kit.exit(true);
        g.ui.toast("That one has done its part: the next ride is ahead", "vehicle", 2.6);
      }
    });
    if (first === 0) {
      for (const [kind, x, z, heading, color] of JAM) m.vehicle(kind, poseOf(x, z, heading), { color });
      g.traffic.clear(279, 180, 46);
    }

    const clock = m.countdown(resumed ? Math.max(from.num("t", 0), LEGS[first - 1].next - 4) : 44, { label: "Delivery", reason: "The parcel was late." });
    if (!resumed) void m.say(GIVER, "One parcel, four rides, one clock. The truck first: it is across the road.");
    else void m.say(GIVER, "Same parcel, same bay. The clock has been kind to you: don't count on it.");

    for (let n = first; n < LEGS.length; n++) {
      const leg = LEGS[n];
      const ride = rides[n] as Vehicle;
      m.progress("Hand-overs", n, LEGS.length + 1);
      if (n === 0) parcel.on(ride);
      else parcel.on("kit");
      await board(m, ride, ride.spec.open ? "Get on" : "Get in");
      parcel.on(ride);
      g.audio.sfx("pickup", { rate: 1 + n * 0.12 });
      const back = riding(m, ride, `Get back ${ride.spec.open ? "on" : "in"} the ${ride.spec.name}`);
      back.set(leg.objective, hint(g, leg.sub));
      if (n === 0) void m.say(GIVER, "Ring road, north. If something is in the way, remember what you are driving.");
      for (const [x, z, label] of leg.via) await gate(m, x, z, { radius: 7.5, color: PALETTE.cyan, vehicle: ride, label });

      /* the bay: in, slow enough, and out at once */
      back.set("Pull into the hand-over bay", "Slow down in the bay: Kit is out at once");
      const ring = m.marker(leg.bay.x, leg.bay.z, { radius: BAY, color: PALETTE.sun, label: "Hand-over", icon: "drop" });
      await m.until(() => kit.vehicle === ride && Math.abs(ride.speed) < 11 && (ride.x - leg.bay.x) ** 2 + (ride.z - leg.bay.z) ** 2 < BAY * BAY);
      ring.remove();
      back.stop();
      spent.add(ride);
      kit.exit(true);
      // it stops in its bay: left to roll, it would run into the next ride and push it down the street
      ride.vx = ride.vz = 0;
      ride.controls.handbrake = true;
      parcel.on("kit");
      clock.add(leg.next);
      g.audio.sfx("checkpoint", { rate: 1 + n * 0.1 });
      g.fx.burst(leg.bay.x, 1.2, leg.bay.z, PALETTE.sun, 24);
      g.ui.toast(`Hand-over ${n + 1} of ${LEGS.length}: +${leg.next} s`, "check", 2.6);
      mark(m, "leg", { n: n + 1, t: clock.seconds });
      void m.say(GIVER, leg.line);
    }

    /* on foot: the parcel on Kit's back, the square, and whoever ordered it */
    parcel.on("kit");
    m.progress("Hand-overs", LEGS.length, LEGS.length + 1);
    m.objective("Run it across Market Square", `${hint(g, "run")} · ${hint(g, "jump")}`);
    const buyer = m.ped(poseOf(DOOR.x - 2.2, DOOR.z - 1, Math.atan2(2.2, 1)), { color: PALETTE.pink });
    buyer.emote?.("Wave");
    for (const [x, z] of WALK) await gate(m, x, z, { radius: 5, color: PALETTE.cyan, onFoot: true, label: "Market Square" });
    m.objective("Hand it over", "They are waving at you");
    let wave = 0;
    const waving = m.each((dt) => {
      wave -= dt;
      if (wave > 0) return;
      wave = 2.4;
      buyer.emote?.("Wave");
    });
    await gate(m, DOOR.x, DOOR.z, { radius: 3.4, color: PALETTE.green, onFoot: true, label: "The order" });
    waving();
    const left = Math.floor(clock.seconds);
    clock.stop();
    parcel.on(null);
    m.progress("Hand-overs", LEGS.length + 1, LEGS.length + 1);
    won(m);
    m.objective("Delivered");
    buyer.emote?.("ThumbsUp");
    buyer.feel?.("heart", 4);
    g.fx.burst(DOOR.x - 2.2, 1.4, DOOR.z - 1, PALETTE.sun, 20);
    g.audio.sfx("chip");
    // what a clean run has left: more than that is luck, and is not paid twice
    const bonus = Math.min(left, 40) * 6;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${left} s early: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, "Truck, car, scooter, feet: same parcel, same smile. That is the whole job.", 3.4);
  },
};

export default anyScreen;
