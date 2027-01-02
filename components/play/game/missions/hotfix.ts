/**
 * Ticket 2, "Hotfix": a fix has to reach the Studio, Downtown, before the deploy window closes. Over the canal (by
 * a bridge or, for the bold, by the ramp), past the Vault, through the park, to the Studio's door. Every gate buys a
 * little more time, and the seconds left at the end are paid out.
 */
import { mid } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef } from "../types";
import { clearSpot, gate, hint, poseOf, rideObjective } from "./lib";

const STAGES = ["wheel", "north", "corner", "park"];
/** The clock at the start, and what is on it when picking up again at each checkpoint. */
const WINDOW = 30;
const RESUME = [30, 24, 20, 13];
/** What each of the three gates adds. */
const GATES = [6, 6, 5];
const GIVER = WORDS.giver;

const hotfix: MissionDef = {
  id: "hotfix",
  title: "Hotfix",
  kind: "drive",
  giver: GIVER,
  brief: "A fix is due at the Studio before the deploy window closes. Drive like it matters.",
  at: "garage",
  needs: ["boot"],
  reward: 150,
  notes: ["job1"],
  async run(m) {
    const g = m.g;
    const stage = STAGES.indexOf(m.lastCheckpoint ?? "");
    const garage = g.world.poi("garage");
    const hq = g.world.poi("hq");
    const bridge = g.world.poi("canal-east");
    const road = mid(48);

    // across the road from the Garage, two wheels on the kerb, already pointing at the bridge
    const spot = clearSpot(g, garage.x, road - 5.2, 2.3, [
      [-3, 0],
      [4, 0],
      [-10, 0],
      [11, 0],
      [-17, 0],
    ]);
    const car = m.vehicle("compact", poseOf(spot.x, spot.z, Math.PI / 2), { color: PALETTE.tomato });
    const name = car.spec.name;

    if (stage < 0) {
      m.objective(`Get in the ${name}`, hint(g, "enter").replace("get on", "get in"));
      void m.say(GIVER, "A fix is due at the Studio before the deploy window closes. It's in the car over the road.");
      const ring = m.marker(car.x, car.z, { radius: 2.6, color: PALETTE.pink, label: name, icon: "vehicle" });
      await m.until(() => g.player.vehicle === car);
      ring.remove();
      m.checkpoint("wheel");
    }

    const clock = m.countdown(stage < 0 ? WINDOW : RESUME[stage], { label: "Deploy window", reason: "The deploy window closed." });
    g.audio.sfx("go");
    const more = (seconds: number) => {
      clock.add(seconds);
      g.ui.toast(`+${seconds} s`, "time", 2);
    };
    const ride = rideObjective(m, car, `Get back in the ${name}`);

    // any way over the water counts; flying over it is remembered
    let flew = false;
    if (stage < 1) {
      ride.set("Get across the canal", hint(g, "drive"));
      void m.say(GIVER, "Clock's running. Take the bridge. There is also a ramp, but I didn't say that.");
      // its near edge is where the far bank begins to count, so that driving into the ring is what does it
      const ring = m.marker(bridge.x, mid(44) - 15, { radius: 7, label: "Over the bridge" });
      const air = m.each(() => {
        if (car.airborne && g.world.isWater(car.x, car.z)) flew = true;
      });
      // the far bank, past the foot of the ramp that faces this way, and on its wheels
      await m.until(() => g.player.vehicle === car && car.z < mid(44) - 8 && !car.airborne && !g.world.isWater(car.x, car.z));
      air();
      ring.remove();
      g.audio.sfx("checkpoint");
      more(GATES[0]);
      m.checkpoint("north");
      void m.say(GIVER, flew ? "I saw nothing. Nice air. Now north, past the Vault." : "Good. Straight on, past the Vault.");
    }

    const cornerX = mid(31);
    if (stage < 2) {
      ride.set("Head north, past the Vault");
      m.progress("Gates", 1, 3);
      await gate(m, cornerX, mid(38), { radius: 7, vehicle: car, label: "Vault corner" });
      more(GATES[1]);
      m.checkpoint("corner");
    }

    if (stage < 3) {
      // the short way is across the grass, over the little ramp: if the park turns out to be shut in, the gate is on the road instead
      const lawn = clearSpot(g, mid(35), mid(35) + 8, 3, [
        [0, 0],
        [0, 6],
        [0, -6],
        [10, 0],
        [-8, 0],
      ]);
      // (looked for to either side of the little ramp, which stands in the straight line)
      const way = (dz: number) => g.physics.clear(cornerX + 6, lawn.z + dz, lawn.x, lawn.z + dz, 0.5);
      const open = way(-6) || way(6);
      m.progress("Gates", 2, 3);
      if (open) {
        ride.set("Cut through the park");
        void m.say(GIVER, "Cut through the park. The grass will forgive you.");
        await gate(m, lawn.x, lawn.z, { radius: 7, vehicle: car, label: "Central Park" });
      } else {
        ride.set("Round the park to the Studio");
        void m.say(GIVER, "Round the park, then it's the big door on the left.");
        await gate(m, cornerX, mid(33), { radius: 7, vehicle: car, label: "Park corner" });
      }
      more(GATES[2]);
      m.checkpoint("park");
    }

    m.progress("Gates", 3, 3);
    ride.set("Stop at the Studio");
    if (stage < 3) void m.say(GIVER, "The Studio is dead ahead. Don't scratch it.");
    await gate(m, hq.x, mid(33) - 1.5, { radius: 6, color: PALETTE.green, vehicle: car, stop: true, label: "The Studio" });

    const left = Math.floor(clock.seconds);
    clock.stop();
    const bonus = left * 5 + (flew ? 75 : 0);
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(flew ? `${left} s to spare, and the ramp: +${money(bonus)}` : `${left} s to spare: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, left > 8 ? "Fix is in, with time to spare. Nobody will ever know it was broken." : "Fix is in. Nobody will ever know how close that was.", 3.4);
  },
};

export default hotfix;
