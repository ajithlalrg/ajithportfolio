/**
 * Ticket 6, "Hot Basket": seven orders in the scooter's basket, seven doors across the Boardwalk and the Old Quarter,
 * and a clock that is always a little too short. The doors can be taken in any order; riding through a door's ring
 * throws its box to whoever is waiting there and buys the seconds to reach the next. The last two doors only show
 * once five are done, and they are at opposite ends of the map.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { Marker, MissionDef, Ped } from "../types";
import { board, fling, glow, mark, offDuty, recall, stage, sturdy, won } from "./kit-a";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
/** Each door: where its ring is (on the kerb), which way its building is from there, and what the map calls it. */
const DOORS: readonly [x: number, z: number, nx: number, nz: number, label: string][] = [
  [160, 130.5, 0, -1, "Corner flat"],
  [125.5, 176, 1, 0, "Night desk"],
  [240, 221.5, 0, 1, "The arcade"],
  [45.5, 256, 1, 0, "Canal side"],
  [-61.5, 176, -1, 0, "The old bakery"],
  [-210.5, 176, 1, 0, "Market lane"],
  [274.5, 344, -1, 0, "Stage door"],
];
/** how many doors show from the start: the rest appear when these are done */
const FIRST = 5;
const RING = 6;
/** The scooter is expected to cover this many metres of road for each second the clock is given. */
const PACE = 15;
const TINTS = [PALETTE.pink, PALETTE.cyan, PALETTE.violet, PALETTE.green, PALETTE.tomato, PALETTE.lamp, PALETTE.cobalt];

const hotBasket: MissionDef = {
  id: "hot-basket",
  title: "Hot Basket",
  kind: "drive",
  giver: GIVER,
  brief: "Seven orders, seven doors, one scooter. Any order you like, as long as it arrives hot.",
  at: "cinema",
  needs: ["leap"],
  reward: 300,
  notes: ["p2"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const resumed = from.stage === "drop";
    /** which doors are done, one bit each */
    let mask = resumed ? from.num("mask", 0) : 0;
    const isDone = (i: number) => (mask & (1 << i)) !== 0;
    const count = () => DOORS.reduce((n, _, i) => n + (isDone(i) ? 1 : 0), 0);

    const st = stage(m);
    offDuty(m);
    const cinema = g.world.poi("cinema");
    // at the kerb, a few steps along from the door
    const bike = m.vehicle("bike", poseOf(cinema.x + 11, cinema.z - 2, Math.PI / 2), { color: PALETTE.tomato });
    sturdy(m, bike);

    /* the basket: a stack of lit boxes behind the seat, one for each order still to go */
    const boxGeo = st.keep(new THREE.BoxGeometry(0.3, 0.24, 0.3));
    const boxMat = st.keep(new THREE.MeshBasicMaterial());
    const basket = new THREE.InstancedMesh(boxGeo, boxMat, DOORS.length);
    basket.frustumCulled = false;
    const cell = new THREE.Matrix4();
    const tint = new THREE.Color();
    const stack = () => {
      let n = 0;
      for (let i = 0; i < DOORS.length; i++) {
        if (isDone(i)) continue;
        // two across, stacked up: the pile gets lower as the doors are done
        cell.makeTranslation((n % 2 ? 0.17 : -0.17) * (n === DOORS.length - 1 ? 0 : 1), 0.86 + Math.floor(n / 2) * 0.26, -0.78);
        basket.setMatrixAt(n, cell);
        basket.setColorAt(n, glow(TINTS[i], 1.7, tint));
        n++;
      }
      basket.count = n;
      basket.instanceMatrix.needsUpdate = true;
      if (basket.instanceColor) basket.instanceColor.needsUpdate = true;
    };
    stack();
    st.add(basket, bike.root);

    /* whoever ordered waits at their door */
    const rings = new Map<number, Marker>();
    const buyers = new Map<number, Ped>();
    const show = (i: number) => {
      if (isDone(i) || rings.has(i)) return;
      const [x, z, nx, nz, label] = DOORS[i];
      rings.set(i, m.marker(x, z, { radius: RING, color: PALETTE.sun, label, icon: "drop" }));
      buyers.set(i, m.ped(poseOf(x + nx * 2.1, z + nz * 2.1, Math.atan2(-nx, -nz)), { color: TINTS[i] }));
    };

    /** The nearest door still to do, from a point: its index, or -1. */
    const nearest = (x: number, z: number) => {
      let best = -1;
      let least = Infinity;
      for (const i of rings.keys()) {
        const d = Math.hypot(DOORS[i][0] - x, DOORS[i][1] - z);
        if (d < least) {
          least = d;
          best = i;
        }
      }
      return best;
    };
    /** What the clock is given to reach the nearest door from here. */
    const secondsFrom = (x: number, z: number, least: number) => {
      const i = nearest(x, z);
      if (i < 0) return 0;
      // the way by road: the canal and the long blocks make it a good deal more than the straight line here and there
      const road = g.world.roads.route(x, z, DOORS[i][0], DOORS[i][1]);
      let way = 0;
      for (let k = 1; k < road.length; k++) way += Math.hypot(road[k].x - road[k - 1].x, road[k].z - road[k - 1].z);
      way = Math.max(way, Math.abs(DOORS[i][0] - x) + Math.abs(DOORS[i][1] - z));
      return Math.max(least, Math.round(way / PACE) + 2);
    };

    if (!resumed) {
      void m.say(GIVER, "Seven orders, all of them getting cold. The scooter is at the kerb.");
      await board(m, bike, "Get on");
      void m.say(GIVER, "Any order you like. Ride through the ring: no need to stop and chat.");
    } else void m.say(GIVER, "Still warm. Carry on from that door.");

    for (let i = 0; i < FIRST; i++) show(i);
    if (count() >= FIRST) for (let i = FIRST; i < DOORS.length; i++) show(i);

    const clock = m.countdown(resumed ? Math.max(from.num("t", 0), secondsFrom(bike.x, bike.z, 12)) : secondsFrom(bike.x, bike.z, 10) + 6, { label: "Still hot", reason: "The orders went cold." });
    g.audio.sfx("go");
    const ride = rideObjective(m, bike, `Get back on the ${bike.spec.name}`);
    const tell = () => {
      const left = DOORS.length - count();
      ride.set(left > 2 || count() < FIRST ? "Deliver the orders, in any order" : left === 2 ? "Two more doors, far apart" : "One door to go", `Ride through a door's ring · ${hint(g, "boost")}`);
      m.progress("Orders", count(), DOORS.length);
    };
    tell();

    /* the GPS line goes to whichever door is nearest */
    let guide = -1;
    let look = 0;
    m.onEnd(() => g.nav.set(null));
    const steer = (force = false) => {
      const p = g.player.pos;
      const i = nearest(p.x, p.z);
      if (i < 0) return;
      const d = Math.hypot(DOORS[i][0] - p.x, DOORS[i][1] - p.z);
      if (i === guide && !force && (g.nav.dest !== null || d < 18)) return;
      guide = i;
      if (d >= 18) g.nav.set({ x: DOORS[i][0], z: DOORS[i][1] }, DOORS[i][4]);
    };
    steer(true);

    const hand = new THREE.Vector3();
    const door = new THREE.Vector3();
    const drop = (i: number) => {
      const [x, z, nx, nz, label] = DOORS[i];
      mask |= 1 << i;
      rings.get(i)?.remove();
      rings.delete(i);
      stack();
      const n = count();
      // each drop rings a little higher than the last
      g.audio.sfx("checkpoint", { rate: 0.9 + n * 0.07 });
      g.fx.burst(x, 1.2, z, TINTS[i], 22);
      // the box leaves the basket for the hands at the door
      const box = new THREE.Mesh(boxGeo, st.keep(new THREE.MeshBasicMaterial({ color: glow(TINTS[i], 1.7) })));
      const buyer = buyers.get(i);
      fling(m, st, box, hand.set(bike.x, bike.y + 1.2, bike.z), door.set(x + nx * 2.1, 1.3, z + nz * 2.1), 0.45, () => {
        buyer?.emote?.("ThumbsUp");
        buyer?.feel?.("heart", 3);
        g.fx.burst(x + nx * 2.1, 1.5, z + nz * 2.1, PALETTE.paper, 10);
      });
      if (n === FIRST) {
        for (let k = FIRST; k < DOORS.length; k++) show(k);
        g.ui.banner("info", "Two more orders", "One at each end of town");
        void m.say(GIVER, "Two late orders. Opposite ends of town, naturally.");
      } else if (n === 3) void m.say(GIVER, "There is a ramp over the canal arm. I'm only saying it exists.");
      if (n < DOORS.length) {
        const more = secondsFrom(x, z, 6);
        clock.add(more);
        g.ui.toast(`${label}: +${more} s`, "check", 2.2);
        mark(m, "drop", { mask, t: clock.seconds });
      }
      tell();
      steer(true);
    };

    m.each((dt) => {
      if (g.player.vehicle !== bike) return;
      for (const i of rings.keys()) {
        const dx = DOORS[i][0] - bike.x;
        const dz = DOORS[i][1] - bike.z;
        if (dx * dx + dz * dz < RING * RING) {
          drop(i);
          break;
        }
      }
      look += dt;
      if (look > 0.4) {
        look = 0;
        steer();
      }
    });

    await m.until(() => count() === DOORS.length);
    const left = Math.floor(clock.seconds);
    clock.stop();
    won(m);
    m.objective("All seven delivered");
    // what a good round has left: more than that is not paid twice
    const bonus = Math.min(left, 40) * 6;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${left} s to spare: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, left > 12 ? "Seven for seven, and still steaming. Nobody will believe the receipt." : "Seven for seven. The last one was warm enough. Just.", 3.4);
  },
};

export default hotBasket;
