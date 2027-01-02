/**
 * Ticket 17, "Home to Checkout": Creep, a tall purple hauler, has driven off with the release on its roof, and keeps
 * adding "one more thing" to the road behind it. Kit chases it round a lap of Downtown and the Docklands in the fast
 * car: every solid knock from behind or the side shakes one of six glowing modules loose, to be driven through.
 * With the sixth gone Creep pulls over, and somebody small steps out and waves.
 */
import * as THREE from "three";
import { mid } from "../city";
import { GRAVITY, LANE, PALETTE, WORDS } from "../config";
import type { Blip, Driver, DrivePlan, Marker, MissionDef, Pose, Vehicle } from "../types";
import { clamp, seeded } from "../util";
import { clearSpot, hint, poseOf, rideObjective, scenery } from "./lib";
import { createJunk, MODULE_SIZE, moduleLook, plusOne, streetLap } from "./kit-c";

const GIVER = WORDS.giver;
const CREEP = "Creep";
const TOTAL = 6;
/** the second Sprint, any six of which open this ticket */
const SPRINT2 = ["hot-basket", "glass-cargo", "two-shores", "full-circle", "vault-run", "any-screen", "four-borders", "site-clearance", "house-call", "cold-chain", "snack-parade"];
/** seconds between two knocks that count, and how hard one must be (the speed the car lost, or the hauler) */
const RAM_EVERY = 4;
const RAM_CAR = 5;
const RAM_HAULER = 1.3;
/** the most of the car's strength one knock against the hauler may cost: it has six of them to deliver */
const RAM_COST = 3;
/** how fast Creep goes for how far ahead it is: it never gets away for good */
const PACE: [ahead: number, speed: number][] = [
  [250, 5],
  [150, 10],
  [70, 16],
  [0, 24],
];
/** where the six sit on the roof of the hauler's box, from the back forward: [to the side, above, along] */
const ROOF_Y = 3.12;
const SEATS: [number, number, number][] = [
  [-0.55, ROOF_Y, -2.9],
  [0.55, ROOF_Y, -2.9],
  [-0.55, ROOF_Y, -1.8],
  [0.55, ROOF_Y, -1.8],
  [-0.55, ROOF_Y, -0.7],
  [0.55, ROOF_Y, -0.7],
];
const ONE_MORE = ["One more thing!", "Just a tiny change!", "While you're in there...", "It'll only take a minute!", "Could it also do this?", "Small tweak. Very small.", "Nearly forgot this!"];
const OUCH = ["Hey! That was load-bearing!", "Careful, that one was new!", "I was going to use that!", "You'll thank me for these later!", "That's half of them!", "Not the last one!"];

interface Loose {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  /** flying, lying in the road, or on its way to Kit */
  state: "fly" | "rest" | "home";
  age: number;
  ring: Marker | null;
}

const h2c: MissionDef = {
  id: "home-to-checkout",
  title: "Home to Checkout",
  kind: "chase",
  giver: GIVER,
  brief: "Creep has the release on its roof and keeps adding to it. Knock all six modules loose.",
  at: "hq",
  needs: ["leap"],
  needsCount: { of: SPRINT2, count: 6 },
  reward: 600,
  notes: ["p13"],
  async run(m) {
    const g = m.g;
    const rng = seeded(60617);
    const saved = /^modules-(\d)$/.exec(m.lastCheckpoint ?? "");
    const resumed = saved !== null;
    let collected = saved ? Number(saved[1]) : 0;
    let knocked = collected;
    const hq = g.world.poi("hq");

    // the lap: east along the Studio's street into the Docklands, south, back west along the boulevard, north again
    const north = mid(33);
    const south = mid(48);
    const west = mid(42);
    const east = mid(57);
    const ring = streetLap(
      [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
      LANE,
    );
    const route: DrivePlan & { mode: "route" } = { mode: "route", points: ring.points, loop: true, speed: PACE[3][1] };

    // nobody hands out tickets for this chase, and the streets are a little emptier for it
    const heatWas = g.heat.enabled;
    const trafficWas = g.traffic.density;
    g.heat.clear();
    g.heat.enabled = false;
    g.traffic.density = Math.min(trafficWas, 0.55);
    m.onEnd(() => {
      g.heat.enabled = heatWas;
      g.traffic.density = trafficWas;
    });

    // the fast car, at the kerb a few steps from the Studio's door, pointing the way Creep went
    if (!resumed) g.traffic.clear(hq.x + 18, north, 34);
    const kerb = clearSpot(g, hq.x + 10, north - 3.9, 2.2, [
      [0, 0],
      [7, 0],
      [-20, 0],
      [14, 0],
    ]);
    const car = m.vehicle("super", poseOf(kerb.x, kerb.z, Math.PI / 2), { color: PALETTE.cyan });
    if (resumed && g.player.vehicle !== car) {
      // the checkpoint was taken on foot: the car is brought to where Kit is
      const p = g.player.pos;
      const spot = clearSpot(g, p.x, p.z, 2.2, [
        [3.2, 0],
        [-3.2, 0],
        [0, 3.2],
        [0, -3.2],
      ]);
      car.teleport(spot.x, spot.z, g.player.heading);
    }

    /* ------------------------------------------------------------- Creep */

    const look = moduleLook();
    // the hauler's box is pale: its back door is made Creep's own, so that it is known from behind, lights on it or not
    const badge = plusOne(2.34, 2.02);
    let door: THREE.Mesh | null = null;
    const set = new THREE.Group();
    set.name = "home-to-checkout";
    g.scene.add(set);
    const pose: Pose = { x: 0, z: 0, heading: 0 };
    const startPose = () => {
      if (!resumed) return poseOf(hq.x + 34, north - LANE, Math.PI / 2);
      const p = g.player.pos;
      return { ...ring.at(ring.nearest(p.x, p.z) + 70, pose) };
    };
    let creep!: Vehicle;
    let driver: Driver | null = null;
    let over = false;
    /** the modules still on the roof, the last one first to go */
    const mounted: THREE.Mesh[] = [];
    function makeCreep(at: Pose) {
      creep = g.vehicles.spawn("truck", at.x, at.z, at.heading, { color: PALETTE.violet, tags: ["mission", "rival"] });
      for (const mesh of mounted.splice(0)) mesh.removeFromParent();
      door?.removeFromParent();
      door = badge.make();
      door.position.set(0, 2.08, -3.535);
      door.rotation.y = Math.PI;
      creep.root.add(door);
      // what is still to be won sits at the front of the roof: the back ones go first
      for (let i = knocked; i < TOTAL; i++) {
        const mesh = new THREE.Mesh(look.geo, look.mats[i % look.mats.length]);
        const [x, y, z] = SEATS[i];
        mesh.position.set(x, y + MODULE_SIZE / 2, z);
        mesh.castShadow = true;
        creep.root.add(mesh);
        mounted.unshift(mesh);
      }
      driver = over ? null : m.driver(creep, route, 0.8);
    }
    makeCreep(startPose());
    const offGone = g.events.on("vehicle:removed", (e) => {
      if (e.vehicle !== creep) return;
      driver = null;
      // its wreck was cleared away mid-chase: it is back on the lap at once, a little way ahead
      if (!over && !ended) makeCreep({ ...ring.at(ring.nearest(g.player.pos.x, g.player.pos.z) + 80, pose) });
    });
    let ended = false;
    // Creep and its driver are still there when the tape comes across: they go when Kit has left
    scenery(m, () => {
      ended = true;
      offGone();
      for (const mesh of mounted.splice(0)) mesh.removeFromParent();
      door?.removeFromParent();
      badge.dispose();
      if (g.vehicles.all.includes(creep)) {
        if (g.player.vehicle === creep) g.player.exit(true);
        creep.remove();
      }
      look.dispose();
    });

    const blip: Blip = m.blip(creep.x, creep.z, "target", CREEP);
    blip.color = PALETTE.pink;

    /* ---------------------------------------------------- one more thing */

    const junk = createJunk(g, (x, z, by) => {
      if (by !== g.player.vehicle) return;
      g.events.emit("prop:hit", { kind: "crate", x, z, by });
      g.fx.sparks(x, 0.5, z, by.vx * 0.05, by.vz * 0.05, 6);
    });
    const loose: Loose[] = [];
    m.onEnd(() => {
      junk.dispose();
      for (const l of loose.splice(0)) l.mesh.removeFromParent();
      g.scene.remove(set);
    });

    let dropIn = 5;
    let drops = 0;
    function oneMore() {
      const sin = Math.sin(creep.heading);
      const cos = Math.cos(creep.heading);
      const tail = creep.spec.length / 2 + 0.5;
      const n = 2 + (knocked >= 2 ? 1 : 0) + (knocked >= 4 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        // across the road behind it: the hauler keeps left, so most of the room is to its right
        const side = -6 + ((i + rng()) / n) * 7.6;
        const back = tail + rng() * 2.5;
        const x = creep.x - sin * back;
        const z = creep.z - cos * back;
        junk.drop(Math.floor(rng() * 3), x, 1.5, z, creep.vx * 0.3 + (cos * side) / 0.8, creep.vz * 0.3 + (-sin * side) / 0.8);
      }
      if (drops++ % 3 === 0) void m.say(CREEP, ONE_MORE[Math.floor(rng() * ONE_MORE.length)], 2.2);
    }

    /* ------------------------------------------------------- the modules */

    const world = new THREE.Vector3();
    function knock() {
      const mesh = mounted.shift();
      if (!mesh) return;
      mesh.getWorldPosition(world);
      set.add(mesh);
      mesh.position.copy(world);
      mesh.rotation.set(0, creep.heading, 0);
      const side = (rng() - 0.5) * 7;
      loose.push({ mesh, vx: creep.vx * 0.55 + Math.cos(creep.heading) * side, vy: 8.5, vz: creep.vz * 0.55 - Math.sin(creep.heading) * side, state: "fly", age: 0, ring: null });
      knocked++;
      const tint = `#${(mesh.material as THREE.MeshStandardMaterial).emissive.getHexString()}`;
      g.fx.burst(world.x, world.y, world.z, tint, 16);
      g.fx.sparks(world.x, world.y - 0.4, world.z, -Math.sin(creep.heading), -Math.cos(creep.heading), 8);
      g.audio.sfx("zap", { x: world.x, z: world.z, rate: 1.2 + knocked * 0.06 });
      // the first and the last get a moment to be looked at
      if (knocked === 1 || knocked === TOTAL) g.fx.slowmo(0.3, 0.9);
      if (creep.health < creep.spec.health * 0.6) creep.repair();
      void m.say(CREEP, OUCH[Math.min(OUCH.length - 1, knocked - 1)], 2.4);
      if (knocked === TOTAL) {
        over = true;
        if (driver) driver.plan = { mode: "stop" };
      }
    }

    function collect(l: Loose) {
      const p = l.mesh.position;
      loose.splice(loose.indexOf(l), 1);
      l.ring?.remove();
      l.mesh.removeFromParent();
      collected++;
      g.fx.burst(p.x, p.y, p.z, PALETTE.green, 22);
      g.post.flash(PALETTE.cyan, 0.16, 0.25);
      g.audio.sfx("pickup", { rate: 0.9 + collected * 0.07 });
      g.ui.toast(`Module ${collected} of ${TOTAL}`, "chip", 2.2);
      // every module patches the car up: it has a lot more knocking to do
      const ride = g.player.vehicle;
      if (ride === car && car.health < car.spec.health * 0.6) car.repair();
      if (ride === car && !car.airborne && !g.world.isWater(car.x, car.z)) m.checkpoint(`modules-${collected}`);
      if (collected === 1) void m.say(GIVER, "That's one. Drive through them as they fall.", 3);
      else if (collected === 3) void m.say(GIVER, "Halfway. It keeps adding things. Keep taking them off.", 3.2);
      else if (collected === 5) void m.say(GIVER, "One left. Don't let it add anything else.", 3);
    }

    const offCrash = g.events.on("vehicle:crash", (e) => {
      const mine = g.player.vehicle;
      if (!mine || over || e.other !== "vehicle") return;
      const mineHit = e.vehicle === mine && e.with === creep;
      const creepHit = e.vehicle === creep && e.with === mine;
      if (!mineHit && !creepHit) return;
      // the fast car is not built for this: most of what the blow took from it is given back
      if (mineHit && mine === car && !car.dead) car.health = Math.max(car.health, Math.min(car.spec.health, carHealth - RAM_COST));
      if (e.force < (mineHit ? RAM_CAR : RAM_HAULER) || g.time - lastRam < RAM_EVERY) return;
      // from behind or the side: its nose does not count
      const along = (mine.x - creep.x) * Math.sin(creep.heading) + (mine.z - creep.z) * Math.cos(creep.heading);
      if (along > creep.spec.length / 2 + 0.6) {
        if (g.time - scolded > 6) {
          scolded = g.time;
          void m.say(CREEP, "Wrong end! The modules are at the back!", 2.2);
        }
        return;
      }
      lastRam = g.time;
      knock();
    });
    m.onEnd(offCrash);
    let lastRam = -9;
    let scolded = -9;
    /** the car's strength as it was a frame ago, before whatever it has just hit */
    let carHealth = car.health;

    /* -------------------------------------------------------- every frame */

    let stuck = 0;
    let navIn = 0;
    const objective = rideObjective(m, car, `Get back in the ${car.spec.name}`);
    const showCount = () => m.progress("Modules", collected, TOTAL);
    m.each((dt) => {
      const p = g.player.pos;
      carHealth = car.health;
      blip.x = creep.x;
      blip.z = creep.z;
      const gap = Math.hypot(creep.x - p.x, creep.z - p.z);

      if (!over) {
        // the further ahead, the slower: the plan is read every frame, so its speed can simply be changed
        let speed = PACE[PACE.length - 1][1];
        for (const [ahead, pace] of PACE) {
          if (gap > ahead) {
            speed = pace;
            break;
          }
        }
        route.speed = speed;
        // somebody took its seat for a moment, or it lost its driver: back to work
        if (creep.driver !== "ai" && g.player.vehicle !== creep && g.vehicles.all.includes(creep)) driver = m.driver(creep, route, 0.8);
        // wedged against something: it is put back on its line
        stuck = Math.abs(creep.speed) < 1.2 ? stuck + dt : 0;
        if (stuck > (gap > 60 ? 3.5 : 7) || g.world.isWater(creep.x, creep.z)) {
          stuck = 0;
          const at = ring.at(ring.nearest(creep.x, creep.z) + 14, pose);
          creep.teleport(at.x, at.z, at.heading);
          if (driver) driver.plan = route;
        }
        if (creep.health < creep.spec.health * 0.45) creep.repair();

        dropIn -= dt;
        if (dropIn <= 0 && creep.speed > 8 && gap < 150 && g.player.vehicle === car) {
          dropIn = clamp(5.4 - knocked * 0.45, 3, 5.4) + rng() * 1.2;
          oneMore();
        }
        navIn -= dt;
        if (navIn <= 0) {
          navIn = 2;
          // the line on the road leads to Creep, unless a module is lying somewhere: then its ring has the line
          if (loose.length === 0) {
            if (gap > 60) g.nav.set(creep, CREEP);
            else if (g.nav.dest) g.nav.set(null);
          }
        }
      }

      junk.update(dt);
      for (let i = loose.length - 1; i >= 0; i--) {
        const l = loose[i];
        const at = l.mesh.position;
        l.age += dt;
        l.mesh.rotation.y += dt * (l.state === "fly" ? 7 : 2.2);
        if (l.state === "fly") {
          l.vy -= GRAVITY * dt;
          at.x += l.vx * dt;
          at.y += l.vy * dt;
          at.z += l.vz * dt;
          l.mesh.rotation.x += dt * 6;
          const floor = g.world.ground(at.x, at.z) + MODULE_SIZE / 2;
          if (at.y <= floor) {
            at.y = floor;
            g.fx.dust(at.x, at.z, 4);
            if (l.vy < -4.5) {
              l.vy *= -0.5;
              l.vx *= 0.6;
              l.vz *= 0.6;
              g.audio.sfx("prop", { x: at.x, z: at.z, volume: 0.6, rate: 1.4 });
            } else {
              // where it came down may be no place for a car: then it is set on the road beside it
              const lane = g.world.isWater(at.x, at.z) || g.world.tile(at.x, at.z) !== "road" ? g.world.roads.nearestLane(at.x, at.z) : null;
              if (lane) {
                at.x = lane.lane.ax + (lane.lane.bx - lane.lane.ax) * lane.t;
                at.z = lane.lane.az + (lane.lane.bz - lane.lane.az) * lane.t;
              }
              l.state = "rest";
              l.mesh.rotation.x = 0;
              l.ring = m.marker(at.x, at.z, { radius: 3.4, color: PALETTE.sun, label: "Module", icon: "drop" });
            }
          }
        } else {
          // it hovers and turns, waiting; near Kit, or after a long wait, it comes by itself
          const d = Math.hypot(at.x - p.x, at.z - p.z);
          if (l.state === "rest" && (d < 9 || l.age > 22)) l.state = "home";
          if (l.state === "home") {
            const pace = Math.min(d, (26 + l.age) * dt);
            at.x += ((p.x - at.x) / (d || 1)) * pace;
            at.z += ((p.z - at.z) / (d || 1)) * pace;
            at.y += (p.y + 1 - at.y) * Math.min(1, dt * 6);
          } else at.y = g.world.ground(at.x, at.z) + 0.95 + Math.sin(l.age * 3) * 0.16;
          if (d < 3.4) {
            collect(l);
            showCount();
          }
        }
      }
    });
    m.onEnd(() => {
      if (g.nav.dest) g.nav.set(null);
    });

    /* ----------------------------------------------------------- the story */

    const name = car.spec.name;
    if (!resumed) {
      void m.say(GIVER, "Creep took the release. Six modules on its roof. The fast car is yours.");
      // low at the kerb as the hauler pulls away with its lights on the roof
      const eye = new THREE.Vector3();
      await m.cutscene([{ from: [creep.x + 26, 1.3, north + 6.4], to: [creep.x + 30, 2.4, north + 6.9], look: () => eye.set(creep.x, 2.6, creep.z), seconds: 2.8, fov: 44 }]);
      m.objective(`Get in the ${name}`, hint(g, "enter").replace("get on", "get in"));
      const at = m.marker(car.x, car.z, { radius: 2.6, color: PALETTE.pink, label: name, icon: "vehicle", tall: false });
      await m.until(() => g.player.vehicle === car);
      at.remove();
      m.checkpoint("modules-0");
      void m.say(GIVER, "Hit it from behind. Every solid knock shakes a module loose.");
    } else {
      void m.say(GIVER, collected ? "Fresh car, same hauler. It's just ahead of you." : "Fresh car. Creep is just ahead of you.");
    }
    objective.set(`Ram ${CREEP} from behind`, "Every solid knock shakes a module loose");
    showCount();

    await m.until(() => knocked >= TOTAL);
    objective.set("Pick up the last module", "Drive through it");
    await m.until(() => collected >= TOTAL);

    // Creep has pulled over: somebody gets out
    g.nav.set(null);
    blip.remove();
    void m.say(CREEP, "All right, all right. Nothing more. You win.", 3);
    objective.set(`Pull up beside ${CREEP}`);
    const stop = m.marker(creep.x, creep.z, { radius: 15, color: PALETTE.green, label: CREEP, tall: false });
    const follow = m.each(() => {
      if (Math.abs(stop.x - creep.x) + Math.abs(stop.z - creep.z) > 1) stop.move(creep.x, creep.z);
    });
    await m.until(() => Math.abs(creep.speed) < 1.5);
    await m.reach(stop, { radius: 15 });
    follow();
    stop.remove();

    // out of the cab on the side away from the traffic, and round to face Kit
    const sin = Math.sin(creep.heading);
    const cos = Math.cos(creep.heading);
    const step = clearSpot(g, creep.x + sin * 2.2, creep.z + cos * 2.2, 0.5, [
      [cos * 2.3, -sin * 2.3],
      [-cos * 2.3, sin * 2.3],
      [sin * 3.4, cos * 3.4],
    ]);
    const kit = g.player.pos;
    const facing = Math.atan2(kit.x - step.x, kit.z - step.z);
    g.peds.clear(step.x, step.z, 6);
    const small = g.peds.spawn(step.x, step.z, { color: PALETTE.violet, scripted: true, heading: facing });
    scenery(m, () => small.remove());
    g.fx.burst(step.x, 1, step.z, PALETTE.violet, 14);
    g.audio.sfx("door", { x: step.x, z: step.z });
    small.emote?.("Wave");
    small.feel?.("hello", 3);
    const waving = m.each(() => {
      // it keeps waving for as long as anybody is looking
      if (small.state === "idle" && small.rig.clip !== "Wave") small.emote?.("Wave");
    });
    m.objective("Creep gives in");
    void m.say(CREEP, "Fine. Ship it as it is. It was good already.", 3.4);
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    await m.cutscene([
      { from: [step.x + fx * 4.2 + fz * 1.4, 1.5, step.z + fz * 4.2 - fx * 1.4], to: [step.x + fx * 3 + fz * 0.6, 1.35, step.z + fz * 3 - fx * 0.6], look: [step.x, 1.15, step.z], seconds: 2.6, fov: 38 },
      { from: [step.x + fx * 9 - fz * 5, 3.4, step.z + fz * 9 + fx * 5], to: [step.x + fx * 11 - fz * 3, 4.6, step.z + fz * 11 + fx * 3], look: [creep.x, 2, creep.z], seconds: 2.2, fov: 46 },
    ]);
    waving();
    g.fx.fireworks(creep.x + sin * 14, creep.z + cos * 14, 3);
    await m.say(GIVER, "That's the whole release, and nothing added. Well chased.", 3.2);
  },
};

export default h2c;
