/**
 * Ticket 16, "Snack Parade": ninety seconds in the muscle car on the Boardwalk, the ring road and the road along the
 * sea, to reach a score. Points come from drifts, air and near misses, from hoops of light, stacks of empty crates and
 * lines of cones, and from the crowds, who dance when a drift ends in front of them. Doing different things in a
 * row multiplies everything: the parade likes variety.
 */
import * as THREE from "three";
import { mid } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef, Ped } from "../types";
import { clamp, seeded } from "../util";
import { won } from "./kit-a";
import { board, countIn, fence, glow, keepClear, lightBoxes, mark, offDuty, stage, thinTraffic } from "./kit-b";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
const E = Math.PI / 2;
const SECONDS = 90;
/** the three scores: the first ships, the others pay more */
const TARGETS = [4000, 9000, 15000];
const TIER = ["Snack", "Meal", "Feast"];
const BONUS = [0, 120, 260];
/** how long a kind of trick keeps counting towards the multiplier */
const FRESH = 8;

/** the three roads of the parade, by their middles */
const WALK = mid(58);
const RING = mid(57);
const SEA = mid(64);

type Kind = "drift" | "air" | "nearmiss" | "hoop" | "crate" | "cone" | "crowd";
const LABEL: Record<Kind, string> = { drift: "Drift", air: "Air", nearmiss: "Near miss", hoop: "Hoop", crate: "Crates", cone: "Cones", crowd: "Crowd" };

/** hoops of light to drive through: [x, z, the way the road runs] */
const HOOPS: [number, number, number][] = [
  [204, WALK - 2.6, E],
  [246, WALK + 2.6, E],
  [RING - 2.6, 322, 0],
  [RING + 2.6, 362, 0],
  [244, SEA - 2.6, E],
  [202, SEA + 2.6, E],
  [182, SEA, E],
];
/** stacks of empty crates in the road: [x, z] */
const STACKS: [number, number][] = [
  [224, WALK + 2.4],
  [262, WALK - 2.6],
  [RING + 2.4, 342],
  [258, SEA + 2.6],
  [222, SEA - 2.4],
  [196, SEA + 2.8],
];
/** lines of cones across a lane: [x, z, x, z] */
const CONES: [number, number, number, number][] = [
  [232, WALK - 5.4, 238, WALK - 0.6],
  [RING - 5.2, 378, RING - 0.6, 372],
  [232, SEA + 0.6, 238, SEA + 5.4],
];
/** where the crowds stand: [x, z] */
const CROWDS: [number, number][] = [
  [236, WALK + 10.4],
  [RING - 12.5, 346],
  [180, SEA - 11.4],
];
const ROBOTS = ["#ff8fb8", PALETTE.cyan, PALETTE.sun, "#9dff7a"];

const snackParade: MissionDef = {
  id: "snack-parade",
  title: "Snack Parade",
  kind: "drive",
  giver: GIVER,
  brief: "Ninety seconds on the Boardwalk in the V8. Drift, fly, smash. The crowd scores variety.",
  at: "boardwalk",
  needs: ["leap"],
  reward: 280,
  notes: ["p12"],
  async run(m) {
    const g = m.g;
    const resumed = m.lastCheckpoint !== null;
    const st = stage(m);
    const rng = seeded(9051);
    offDuty(m);
    thinTraffic(m, 0.5);
    // the crates and the cones stand in the road: nothing is parked on them
    keepClear(m, 230, SEA - 6, 30);
    g.traffic.clear(224, WALK, 60);
    g.traffic.clear(RING, 345, 60);
    g.traffic.clear(224, SEA, 70);

    const start = g.world.poi("boardwalk");
    const car = m.vehicle("muscle", poseOf(start.x + 10, WALK + 2.5, E), { color: PALETTE.pink });
    const name = car.spec.name;

    /* -------------------------------------------------------------------- the set */

    // the road along the sea ends in the sea: a car that is sideways at the time is kept out of it
    const end = g.world.bounds.minX;
    let shore = 0;
    for (let x = 200; x > end; x -= 1) {
      if (!g.world.isWater(x, SEA)) continue;
      shore = x;
      break;
    }
    if (shore) fence(st, [[shore + 3.2, SEA - 8.5, shore + 3.2, SEA + 8.5]], PALETTE.pink, PALETTE.ink);

    // hoops: a ring of light standing across the lane
    const torus = st.keep(new THREE.TorusGeometry(3.1, 0.13, 8, 40));
    const hoops = HOOPS.map(([x, z, heading]) => {
      const mat = st.keep(new THREE.MeshBasicMaterial({ color: glow(PALETTE.sun, 2.6) }));
      const mesh = new THREE.Mesh(torus, mat);
      mesh.position.set(x, 3.25, z);
      mesh.rotation.y = heading;
      st.add(mesh);
      return { x, z, sin: Math.sin(heading), cos: Math.cos(heading), mesh, mat, side: 0, back: 0 };
    });

    // crates: three, two, one
    const boxes = lightBoxes(m, st, STACKS.length * 6, 4417);
    const TINTS = ["#ffd9a0", "#ffb36b", "#f7e3c2", "#ff9d9d"];
    const stacks = STACKS.map(([x, z]) => {
      let row = 0;
      const turn = (rng() - 0.5) * 0.5;
      const alongX = Math.abs(z - WALK) < 8 || Math.abs(z - SEA) < 8;
      for (const count of [3, 2, 1]) {
        for (let k = 0; k < count; k++) {
          const s = (k - (count - 1) / 2) * 1.12;
          // the stack stands across the lane it is in
          boxes.add(x + (alongX ? 0 : s), row * 1.04, z + (alongX ? s : 0), 1.02, 1.02, 1.02, turn, TINTS[Math.floor(rng() * TINTS.length)]);
        }
        row++;
      }
      return { x, z, downAt: -1 };
    });

    // cones
    const cones: { x: number; z: number }[] = [];
    let conesAt = 0;
    let conesDown = false;
    const layCones = () => {
      for (const c of cones) g.props.remove?.(c.x, c.z, 0.7);
      for (const [ax, az, bx, bz] of CONES) g.props.remove?.((ax + bx) / 2, (az + bz) / 2, 16);
      cones.length = 0;
      for (const [ax, az, bx, bz] of CONES) {
        for (let k = 0; k < 5; k++) {
          const x = ax + ((bx - ax) * k) / 4;
          const z = az + ((bz - az) * k) / 4;
          g.props.add("cone", x, z, 0);
          cones.push({ x, z });
        }
      }
      conesDown = false;
    };
    layCones();
    m.onEnd(() => {
      for (const c of cones) g.props.remove?.(c.x, c.z, 0.7);
      for (const [ax, az, bx, bz] of CONES) g.props.remove?.((ax + bx) / 2, (az + bz) / 2, 16);
    });

    // the crowds: four robots each, turned to the road
    const crowds = CROWDS.map(([x, z], i) => {
      const robots: Ped[] = [];
      const face = i === 0 ? Math.PI : i === 1 ? E : 0;
      for (let k = 0; k < 4; k++) {
        const along = (k - 1.5) * 1.5;
        robots.push(m.ped({ x: x + (i === 1 ? 0 : along), z: z + (i === 1 ? along : 0), heading: face }, { color: ROBOTS[(k + i) % ROBOTS.length] }));
      }
      return { x, z, robots, dancing: 0 };
    });
    const dance = (crowd: (typeof crowds)[number], seconds: number) => {
      crowd.dancing = seconds;
      for (const robot of crowd.robots) {
        if (robot.emote) robot.emote("Dance");
        else robot.rig.play("Dance");
        robot.feel?.("heart", 2);
      }
    };

    // two vans of the parade go round the block to the north: something to miss by a hair
    const block: { x: number; z: number }[] = [
      { x: 214, z: WALK - 2.5 },
      { x: 266, z: WALK - 2.5 },
      { x: RING - 2.5, z: WALK - 14 },
      { x: RING - 2.5, z: mid(53) + 14 },
      { x: 266, z: mid(53) + 2.5 },
      { x: 214, z: mid(53) + 2.5 },
      { x: mid(52) + 2.5, z: mid(53) + 14 },
      { x: mid(52) + 2.5, z: WALK - 14 },
    ];
    const vans = [PALETTE.sun, PALETTE.cyan];
    for (let i = 0; i < vans.length; i++) {
      const at = block[i * 4];
      const van = m.vehicle("van", poseOf(at.x, at.z, i ? -E : E), { color: vans[i], tags: ["parade"] });
      m.driver(van, { mode: "route", points: block, loop: true }, 0.3);
    }

    /* ------------------------------------------------------------------ the start */

    if (!resumed) {
      void m.say(GIVER, "Ninety seconds, one boardwalk. Drift, fly, smash. The crowd likes variety.");
      await board(m, car);
      mark(m, "start");
    } else void m.say(GIVER, "Same boardwalk, fresh ninety seconds. Mix it up this time.");
    const ride = rideObjective(m, car, `Get back in the ${name}`);
    ride.set(`Score ${TARGETS[0].toLocaleString("en")} in ${SECONDS} seconds`, "Different tricks in a row multiply everything");
    await countIn(m, "Go", `${SECONDS} seconds`);

    /* ------------------------------------------------------------------ the score */

    let score = 0;
    let tier = 0;
    let over = false;
    const last: Record<Kind, number> = { drift: -99, air: -99, nearmiss: -99, hoop: -99, crate: -99, cone: -99, crowd: -99 };
    const mult = () => {
      let n = 0;
      for (const kind in last) if (g.time - last[kind as Kind] < FRESH) n++;
      return clamp(n, 1, 5);
    };
    let bannerT = 0;
    const show = () => {
      const goal = TARGETS[Math.min(tier, TARGETS.length - 1)];
      m.progress("Score", Math.min(score, goal), goal);
      const x = mult();
      ride.set(
        tier === 0 ? `Score ${goal.toLocaleString("en")} before the parade ends` : tier < TARGETS.length ? `${TIER[tier - 1]} reached: now ${goal.toLocaleString("en")}` : "Feast reached: keep it dancing",
        x > 1 ? `Variety ×${x}: drifts, hoops, crates, cones, near misses` : hint(g, "handbrake"),
      );
    };
    const add = (kind: Kind, points: number, quiet = false) => {
      if (over) return;
      last[kind] = g.time;
      const x = mult();
      const won = Math.round(points * x);
      score += won;
      if (!quiet || bannerT <= 0) {
        bannerT = 0.5;
        g.ui.banner("stunt", x > 1 ? `${LABEL[kind]} ×${x}` : LABEL[kind], `+${won}`, 1);
      }
      while (tier < TARGETS.length && score >= TARGETS[tier]) {
        tier++;
        g.audio.sfx("checkpoint");
        g.ui.toast(`${TIER[tier - 1]}: ${TARGETS[tier - 1].toLocaleString("en")} reached`, "star", 3);
        g.fx.fireworks(car.x, car.z - 12, 1);
        for (const crowd of crowds) dance(crowd, 4);
      }
      show();
    };
    show();

    const offStunt = g.events.on("stunt", (e) => {
      if (g.player.vehicle !== car) return;
      if (e.kind === "drift") {
        add("drift", 140 * Math.min(e.value, 5));
        // a drift that ends in front of a crowd sets it dancing
        for (const crowd of crowds) {
          if (Math.hypot(e.x - crowd.x, e.z - crowd.z) > 20) continue;
          dance(crowd, 4.5);
          add("crowd", 250);
          g.fx.burst(crowd.x, 2, crowd.z, PALETTE.pink, 24);
        }
      } else if (e.kind === "air") add("air", 120 + 220 * Math.min(e.value, 3));
      else if (e.kind === "nearmiss") add("nearmiss", 150);
    });
    m.onEnd(offStunt);
    const offProp = g.events.on("prop:hit", (e) => {
      if (e.by !== car || e.kind !== "cone") return;
      add("cone", 30, true);
      if (!conesDown) {
        conesDown = true;
        conesAt = g.time;
      }
    });
    m.onEnd(offProp);
    boxes.onKnock = (_i, x, z, _speed, by) => {
      if (by !== car) return;
      add("crate", 40, true);
      for (const stack of stacks) if (Math.hypot(stack.x - x, stack.z - z) < 4) stack.downAt = g.time;
    };

    // a slide too short for the car to call a drift still counts for a little
    let slide = 0;
    const floor = car.spec.health * 0.45;
    m.each((dt) => {
      bannerT -= dt;
      // the parade's car is built to be driven into things: it dents, and it keeps going
      if (car.health < floor) car.health = floor;
      if (g.player.vehicle !== car) return;
      const speed = Math.hypot(car.vx, car.vz);
      const sliding = !car.airborne && speed > 9 && Math.abs(car.slip) > 4;
      if (sliding) slide += dt;
      else {
        if (slide > 0.35 && slide < 1) add("drift", 50, true);
        slide = 0;
      }

      // hoops: through the ring, from either side
      for (const hoop of hoops) {
        if (hoop.back > 0) {
          hoop.back -= dt;
          if (hoop.back <= 0) {
            hoop.mesh.visible = true;
            hoop.side = 0;
          }
          continue;
        }
        const dx = car.x - hoop.x;
        const dz = car.z - hoop.z;
        const ahead = dx * hoop.sin + dz * hoop.cos;
        const across = dx * hoop.cos - dz * hoop.sin;
        const side = ahead > 0 ? 1 : -1;
        if (hoop.side !== 0 && side !== hoop.side && Math.abs(across) < 3 && Math.abs(ahead) < 5 && car.y < 2.4) {
          hoop.back = 9;
          hoop.mesh.visible = false;
          add("hoop", 200);
          g.audio.sfx("chip");
          g.fx.burst(hoop.x, 2.4, hoop.z, PALETTE.sun, 18);
        }
        hoop.side = Math.abs(ahead) < 14 ? side : 0;
      }
      const beat = 1 + 0.12 * Math.sin(g.time * 6);
      for (const hoop of hoops) hoop.mesh.scale.setScalar(beat);

      // what was knocked over is stood up again once the car has gone
      for (const stack of stacks) {
        if (stack.downAt < 0 || g.time - stack.downAt < 8 || Math.hypot(car.x - stack.x, car.z - stack.z) < 55) continue;
        stack.downAt = -1;
        boxes.restore(stack.x, stack.z, 3.2);
      }
      if (conesDown && g.time - conesAt > 14) {
        let near = false;
        for (const [ax, az] of CONES) if (Math.hypot(car.x - ax, car.z - az) < 60) near = true;
        if (!near) layCones();
      }
      for (const crowd of crowds) {
        if (crowd.dancing <= 0) continue;
        crowd.dancing -= dt;
        if (crowd.dancing > 0 && crowd.dancing % 1.5 < dt) for (const robot of crowd.robots) if (!robot.emote) robot.rig.play("Dance");
      }
    });

    /* ------------------------------------------------------------------- the clock */

    let timeUp = false;
    const clock = m.countdown(SECONDS, {
      label: "Parade",
      onEnd: () => {
        timeUp = true;
      },
    });
    let called = false;
    m.each(() => {
      if (called || clock.seconds > 15) return;
      called = true;
      g.ui.banner("info", "Fifteen seconds", tier === 0 ? `${(TARGETS[0] - score).toLocaleString("en")} to go` : "Everything still counts", 1.6);
      g.audio.sfx("countdown");
    });
    await m.race(
      m.until(() => timeUp),
      m.until(() => tier >= TARGETS.length),
    );
    clock.stop();
    over = true;
    if (tier === 0) m.fail(`The parade ended ${(TARGETS[0] - score).toLocaleString("en")} points short of a ${TIER[0].toLowerCase()}.`);

    /* ------------------------------------------------------------------ the finale */

    won(m);
    g.fx.slowmo(0.4, 1.4);
    for (let k = 0; k < 5; k++) g.fx.fireworks(190 + k * 18, SEA + 16, 1);
    for (const crowd of crowds) dance(crowd, 8);
    const bonus = BONUS[tier - 1];
    g.ui.banner("stunt", TIER[tier - 1], `${score.toLocaleString("en")} points`, 2.6);
    ride.set("The parade is over", `${score.toLocaleString("en")} points: ${TIER[tier - 1]}`);
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${TIER[tier - 1]}: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, tier === 3 ? "A feast. The Boardwalk will be sweeping up crates until Monday." : tier === 2 ? "A proper meal. The crowd got its money's worth, and it was free." : "A snack. It counts. The crowd clapped politely.", 3.6);
  },
};

export default snackParade;
