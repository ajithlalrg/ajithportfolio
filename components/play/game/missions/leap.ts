/**
 * Ticket 5, "Leap of Faith": a sports car, the whole length of the street as a run-up, and the ramp at its end that
 * points over the canal. Clearing the water and landing on the far bank ships it; the canal sends it back to the
 * start line.
 */
import { GRAVITY, PALETTE, SEA, WORDS } from "../config";
import * as THREE from "three";
import type { MissionDef, Ramp } from "../types";
import { turn } from "../util";
import { clearSpot, gate, hint, poseOf } from "./lib";

const GIVER = WORDS.giver;

const leap: MissionDef = {
  id: "leap",
  title: "Leap of Faith",
  kind: "stunt",
  giver: GIVER,
  brief: "No parcel today. A fast car, a long street, and a ramp left pointing at the canal.",
  at: "workshop",
  needs: ["two-doors"],
  reward: 200,
  notes: ["job5"],
  async run(m) {
    const g = m.g;
    const resumed = m.lastCheckpoint === "line";
    const workshop = g.world.poi("workshop");

    // the ramp on this bank that points north over the water, nearest the Workshop
    let ramp: Ramp = g.world.ramps[0];
    let least = Infinity;
    for (const r of g.world.ramps) {
      const d = Math.hypot(r.x - workshop.x, r.z - workshop.z);
      if (Math.abs(turn(r.heading, Math.PI)) < 0.2 && d < least) {
        least = d;
        ramp = r;
      }
    }
    const sin = Math.sin(ramp.heading);
    const cos = Math.cos(ramp.heading);
    /** A point s metres along the ramp's heading from its foot, and side metres to its left. */
    const along = (s: number, side = 0) => ({ x: ramp.x + sin * s + cos * side, z: ramp.z + cos * s - sin * side });
    /** How far along that line a point is, and how far off it. */
    const reach = (x: number, z: number) => (x - ramp.x) * sin + (z - ramp.z) * cos;
    const off = (x: number, z: number) => (x - ramp.x) * cos - (z - ramp.z) * sin;

    // where the water ends, and how far back the street goes
    let far = ramp.length + 34;
    for (let s = ramp.length + 2, wet = false; s < ramp.length + 90; s++) {
      const p = along(s);
      const water = g.world.isWater(p.x, p.z);
      if (water) wet = true;
      else if (wet) {
        far = s;
        break;
      }
    }
    let back = -40;
    for (let s = -8; s > -420; s -= 4) {
      const p = along(s);
      if (g.world.tile(p.x, p.z) !== "road") break;
      back = s;
    }
    const line = along(back + 8);
    const gap = far - ramp.length;
    // the speed that carries a car from the lip to the far bank: the vehicles give a jump a quarter more lift than the
    // slope alone would, and this allows for it
    const need = Math.sqrt((GRAVITY * (gap + 2)) / (2.5 * (ramp.height / ramp.length)));
    const needKmh = Math.ceil((need * 3.6) / 5) * 5;

    // parked round the corner from the Workshop door, on the street that leads to the ramp, pointing away from it
    const kerb = along(-30, -5.2);
    const spot = clearSpot(g, kerb.x, kerb.z, 2.3, [
      [0, 0],
      [0, 8],
      [0, 16],
      [0, -8],
    ]);
    const car = m.vehicle("sports", poseOf(spot.x, spot.z, ramp.heading + Math.PI), { color: PALETTE.pink });
    const name = car.spec.name;

    // on the line the car is held where it stands: through the scene that shows the ramp, and through the count
    let held = false;
    m.each(() => {
      if (held) car.teleport(line.x, line.z, ramp.heading);
    });
    m.onEnd(() => {
      if (held) g.player.frozen = false;
    });

    if (!resumed) {
      m.objective(`Get in the ${name}`, hint(g, "enter").replace("get on", "get in"));
      void m.say(GIVER, "No parcel today. Somebody left a ramp pointing at the canal. Seems rude not to.");
      const ring = m.marker(car.x, car.z, { radius: 2.6, color: PALETTE.pink, label: name, icon: "vehicle" });
      await m.until(() => g.player.vehicle === car);
      ring.remove();

      m.objective("Drive to the far end of the street", "Stop on the start line");
      void m.say(GIVER, "Take it to the far end of the street. Feel it out on the way. It bites.");
      await gate(m, line.x, line.z, { radius: 6.5, color: PALETTE.sun, vehicle: car, stop: true, label: "Start line" });

      // the car is turned to face the ramp while the camera shows what is coming: the gap first, then the long way to it
      const lip = along(ramp.length);
      const a = along(-20, 7);
      const b = along(-5, 4.5);
      const over = along(far + 6);
      const c = along(back + 8 - 8.5, 3.4);
      const d = along(back + 8 - 6, 1.7);
      const scene = m.cutscene([
        { from: [a.x, 2.6, a.z], to: [b.x, 6.2, b.z], look: [over.x, 0.5, over.z], seconds: 2.6, fov: 48 },
        { from: [c.x, 2.8, c.z], to: [d.x, 1.8, d.z], look: [lip.x, 2.5, lip.z], seconds: 2.4, fov: 40 },
      ]);
      held = true;
      car.teleport(line.x, line.z, ramp.heading);
      void m.say(GIVER, "Long run-up. Keep it straight. Don't lift.", 4);
      await scene;
      m.checkpoint("line");
    } else {
      void m.say(GIVER, "Same ramp, same canal. A little more commitment.");
    }

    // three, two, one: held on the line so that the count means something
    g.traffic.clear(along(back / 2).x, along(back / 2).z, -back / 2 + 30);
    held = true;
    g.player.frozen = true;
    m.objective("Get ready");
    for (const count of ["3", "2", "1"]) {
      g.ui.banner("info", count, undefined, 0.7);
      g.audio.sfx("countdown");
      await m.wait(0.75);
    }
    held = false;
    g.player.frozen = false;
    g.ui.banner("info", "Go", `${needKmh} km/h at the ramp`, 1.6);
    g.audio.sfx("go");

    // everything below is asked every frame: the answers come from these few numbers
    let s = 0;
    let side = 0;
    let wet = 0;
    let shown = 0;
    m.each((dt) => {
      s = reach(car.x, car.z);
      side = off(car.x, car.z);
      const water = g.world.isWater(car.x, car.z);
      // in the water: under the surface, or "driving" on it where there is nothing to fall through
      wet = water && (!car.airborne || car.y < SEA + 0.8) ? wet + dt : 0;
      shown += g.realDt;
      if (shown > 0.2) {
        shown = 0;
        m.progress("Launch speed", Math.min(needKmh, Math.max(0, Math.round(car.speed * 3.6))), needKmh);
      }
    });
    const eye = new THREE.Vector3();
    const follow = () => eye.set(car.x, car.y + 0.8, car.z);
    const mid = along(ramp.length + gap / 2);

    for (;;) {
      m.objective("Hit the ramp flat out", `${hint(g, "boost")} · ${needKmh} km/h clears it`);
      // off the lip, on the line, and moving
      await m.until(() => g.player.vehicle === car && s > ramp.length - 0.5 && s < far && Math.abs(side) < ramp.width / 2 + 0.8 && car.speed > 6);
      g.fx.slowmo(0.35, 2.3);
      m.objective("Hold on");
      // the jump, seen from the far bank: the car, the water under it and the street it came down
      const shot = g.cam.cutscene([{ from: [mid.x - cos * 25 + sin * 22, 8.5, mid.z + sin * 25 + cos * 22], to: [mid.x - cos * 21 + sin * 10, 6, mid.z + sin * 21 + cos * 10], look: follow, seconds: 2, fov: 40 }]);
      shot.catch(() => {});
      const result = await m.race(
        m.until(() => s > far + 1 && !car.airborne && car.y > -0.5 && !g.world.isWater(car.x, car.z)),
        m.until(() => wet > 0.15),
        m.wait(7),
      );
      if (result === 0) break;
      if (result === 1) m.fail("The car went for a swim.");
      // neither over nor in: it stopped short, or turned back. The ramp is still there
    }

    // down on the far bank: the moment stretches, and the sky ahead lights up
    g.fx.slowmo(0.4, 1.3);
    g.cam.shake(0.8);
    g.fx.dust(car.x, car.z, 18);
    m.objective("Landed");
    const landed = Math.max(s, far + 6);
    let fired = 0;
    let since = 1;
    m.each(() => {
      if (fired >= 9) return;
      since += g.realDt;
      if (since < 0.38) return;
      since = 0;
      // ahead of where the car came down, left and right of its way, further on each time: it drives into them
      const p = along(landed + 28 + fired * 7, (fired % 2 ? 1 : -1) * (11 + (fired % 3) * 5));
      g.fx.fireworks(p.x, p.z, 1);
      fired++;
    });
    await m.say(GIVER, "That's the one. Sometimes you just have to commit.", 3.6);
  },
};

export default leap;
