/**
 * Ticket 1, "Boot Sequence": the robot wakes on the canal bank, hops out of the crates it came in, crosses to the
 * Workshop, takes the scooter and rides the canal loop (over the middle bridge, along the far bank, back over the
 * east bridge) to the Garage. It teaches each control at the moment it is first needed.
 */
import { mid } from "../city";
import { PALETTE, WORDS } from "../config";
import type { MissionDef } from "../types";
import { buildPen } from "./crates";
import { clearSpot, gate, hint, poseOf, rideObjective } from "./lib";

/** The checkpoints, in the order they come. */
const STAGES = ["awake", "door", "ride", "gate1", "gate2", "gate3"];
const GIVER = WORDS.giver;

const boot: MissionDef = {
  id: "boot",
  title: "Boot Sequence",
  kind: "story",
  giver: GIVER,
  brief: "Evening, Kit. Find your feet, find your wheels, and meet me at the Garage.",
  at: "spawn",
  needs: [],
  reward: 100,
  notes: ["who", "start"],
  async run(m) {
    const g = m.g;
    const stage = STAGES.indexOf(m.lastCheckpoint ?? "");
    const workshop = g.world.poi("workshop");
    const garage = g.world.poi("garage");
    const hq = g.world.poi("hq");

    // a first day at work: nobody gets pulled over for knocking a bin
    const policed = g.heat.enabled;
    g.heat.enabled = false;
    m.onEnd(() => {
      g.heat.enabled = policed;
    });

    // the scooter waits on the pavement by the Workshop door, pointing the way the ride goes
    const park = clearSpot(g, workshop.x, workshop.z, 1.1, [
      [3.4, 0.9],
      [-3.4, 0.9],
      [5.5, 0.9],
      [-5.5, 0.9],
      [3.4, -1.6],
    ]);
    const bike = m.vehicle("bike", poseOf(park.x, park.z, Math.PI / 2), { color: PALETTE.sun });

    if (stage < 1) {
      // on the promenade between the road and the water, nearer the road, with room all round
      const at = clearSpot(g, workshop.x + 30, mid(47) + 3, 5.6, [
        [0, 0],
        [8, 0],
        [-8, 0],
        [-16, 0],
        [14, 0],
      ]);
      const pen = await buildPen(g, at.x, at.z);
      try {
        m.onEnd(() => pen.dispose());
      } catch (stopped) {
        // the mission ended while the crates were being made
        pen.dispose();
        throw stopped;
      }
      // Kit wakes looking across the water; by the end of the scene it has turned to the Workshop, with its back to
      // the canal, so that "forward" is the way to go and not the way into the water
      const turned = Math.atan2(workshop.x - at.x, workshop.z - at.z) * 0.7;
      const sin = Math.sin(turned);
      const cos = Math.cos(turned);

      if (stage < 0) {
        g.player.teleport(at.x, at.z, Math.PI);
        const scene = m.cutscene([
          // high over the Old Quarter, looking across the water at the towers
          { from: [at.x - 52, 34, at.z + 50], to: [at.x - 26, 24, at.z + 30], look: [hq.x, 34, hq.z], seconds: 3.4, fov: 50 },
          // low over the canal, coming in: the crates on the bank, and a head above them
          { from: [at.x + 28, 1.5, at.z - 29], to: [at.x + 14, 2.3, at.z - 16], look: [at.x, 1.1, at.z], seconds: 2.4, fov: 46 },
          // and there is Kit, with the city it has been sent to behind it
          { from: [at.x + sin * 4.4 + cos * 0.8, 1.9, at.z + cos * 4.4 - sin * 0.8], to: [at.x + sin * 2.9, 1.55, at.z + cos * 2.9], look: [at.x, 1.3, at.z], seconds: 2.6, fov: 40 },
        ]);
        await m.race(scene, m.wait(1));
        void m.say(GIVER, "Kit. You there?", 2.2);
        await m.race(scene, m.wait(2.4));
        void m.say(GIVER, "Good. That's Downtown across the water. Most of the work is over there.", 3.8);
        // the turn happens on the cut to the last shot
        await m.race(scene, m.wait(2.35));
        g.player.teleport(at.x, at.z, turned);
        await m.race(scene, m.wait(0.7));
        g.player.emote("Wave");
        await scene;
      }
      g.player.teleport(at.x, at.z, turned);
      if (stage < 0) m.checkpoint("awake");

      const p = g.player.pos;
      const outside = () => Math.max(Math.abs(p.x - at.x), Math.abs(p.z - at.z)) > pen.inner + 1.3 && g.player.grounded;
      m.objective("Find your feet", hint(g, "move"));
      void m.say(GIVER, "You were delivered in crates. Several. Stretch your legs.");
      let walked = 0;
      let px = p.x;
      let pz = p.z;
      const pace = m.each(() => {
        walked += Math.hypot(p.x - px, p.z - pz);
        px = p.x;
        pz = p.z;
      });
      await m.race(
        m.until(() => walked > 2),
        m.until(outside),
        m.wait(9),
      );
      pace();

      m.objective("Hop out of the crates", hint(g, "jump"));
      if (!outside()) void m.say(GIVER, "Now hop out. The crates won't mind.");
      await m.until(outside);
      g.audio.sfx("checkpoint");

      m.objective("Go to the Workshop door", hint(g, "run"));
      // the blaster has been on Kit's arm all along: it is named once the feet are sorted, with the way to the door
      // still to walk, and not at all if the door has already been reached by then
      let onWay = true;
      m.say(GIVER, "Clean. The Workshop is the door with the light, across the road.")
        .then(() => {
          if (!onWay) return;
          m.objective("Go to the Workshop door", `${hint(g, "run")} · ${hint(g, "fire")}`);
          void m.say(GIVER, `Your ${WORDS.blaster.toLowerCase()} is live, by the way. Bugs only. Not the scooter.`);
        })
        .catch(() => {});
      await gate(m, workshop.x, workshop.z, { radius: 2.4, color: PALETTE.sun, label: "The Workshop", onFoot: true });
      onWay = false;
      m.checkpoint("door");
    }

    if (stage < 2) {
      m.objective("Take the scooter", hint(g, "enter"));
      void m.say(GIVER, "That scooter is yours. It isn't fast, but it's never late.");
      const ring = m.marker(bike.x, bike.z, { radius: 1.8, color: PALETTE.pink, label: "The scooter", icon: "vehicle", tall: false });
      await m.until(() => g.player.vehicle === bike);
      ring.remove();
      m.checkpoint("ride");
    }

    // the loop: over the middle bridge, along the far bank, back over the east bridge
    const west = g.world.poi("canal-mid");
    const east = g.world.poi("canal-east");
    const gates: { x: number; z: number; label: string; line: string }[] = [
      { x: west.x, z: west.z, label: "Middle bridge", line: "Over the bridge. Mind the traffic, it was here first." },
      { x: mid(26), z: mid(43), label: "The far bank", line: "Good. Nobody is timing you. Yet." },
      { x: east.x, z: east.z, label: "East bridge", line: "Last stretch. The Garage is back over the water, on your right." },
    ];
    const ride = rideObjective(m, bike, "Get back on the scooter");
    const first = Math.max(0, stage - 2);
    if (first === 0) void m.say(GIVER, "Take the canal loop. Three gates, then meet me at the Garage.");
    for (let i = first; i < gates.length; i++) {
      const to = gates[i];
      m.progress("Gates", i, gates.length);
      ride.set("Ride the canal loop", hint(g, i === 0 ? "drive" : "handbrake"));
      // the handbrake is worth knowing about just before the first corner, not a minute earlier
      const corner = i === 0 ? m.each(() => bike.x > to.x - 42 && ride.set("Ride the canal loop", hint(g, "handbrake"))) : null;
      await gate(m, to.x, to.z, { radius: 7, vehicle: bike, label: to.label });
      corner?.();
      m.checkpoint(`gate${i + 1}`);
      void m.say(GIVER, to.line);
    }
    m.progress("Gates", gates.length, gates.length);
    ride.set("Pull up at the Garage");
    // on the next ticket's own ring and no wider, so that stopping here leaves Kit where "Start" is offered
    await gate(m, garage.x, garage.z, { radius: 3, color: PALETTE.green, vehicle: bike, stop: true, label: "The Garage" });
    await m.say(GIVER, "On time, in one piece. That's most of the job.", 3);
  },
};

export default boot;
