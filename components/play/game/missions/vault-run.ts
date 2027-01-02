/**
 * Ticket 10, "Vault Run": the Cascade. A slow armoured van carries the vault through Downtown to the Exchange and
 * drives itself; Kit goes beside it on the scooter or on foot. Gnats latch on to the van and circle it, draining the
 * vault while they live; Stingers fire down at it from roof height. Twice the road is shut by a gate that takes its
 * time to open, and the van can only wait there while a wave comes in. What is left of the vault is the score.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { Driver, Enemy, InputApi, MissionDef, Pose, Vec2 } from "../types";
import { clamp, clamp01, damp } from "../util";
import { glow, lend, mark, quiet, recall, stage, trafficAt, won } from "./kit-a";
import { poseOf } from "./lib";

const GIVER = WORDS.giver;
const FULL = 100;
/** the van's pace: Kit on foot can keep up with it */
const CRUISE = 7.5;
/** seconds a gate takes to open */
const HOLD = 26;
/** what one latched Gnat takes from the vault in a second, and one Stinger bolt */
const DRAIN = 0.75;
const BOLT = 3;
const FIRE: Record<InputApi["device"], string> = { keyboard: "Hold the left mouse button or K to fire", gamepad: "Hold the right trigger to fire", touch: "Hold Fire" };

type Wave = { at: number; latch: number; free: number; sting: number; carrier?: boolean };
interface Leg {
  /** the middle of the lane, point by point, to where the van stops */
  points: Vec2[];
  stop: Pose;
  /** the gate that shuts the road beyond the stop: the middle of the road there */
  gate: Vec2 | null;
  /** what comes at the van while it drives this stretch (seconds from when it sets off) and while it waits at the gate */
  road: Wave[];
  hold: Wave[];
}
const P = (x: number, z: number): Vec2 => ({ x, z });
const LEGS: Leg[] = [
  {
    points: [P(-120, -26.5), P(-40, -26.5), P(30, -26.5), P(37.5, -34), P(37.5, -48)],
    stop: poseOf(37.5, -48, Math.PI),
    gate: P(40, -58),
    road: [
      { at: 4, latch: 3, free: 0, sting: 0 },
      { at: 15, latch: 2, free: 1, sting: 1 },
    ],
    hold: [
      { at: 0.5, latch: 3, free: 1, sting: 0 },
      { at: 9, latch: 2, free: 1, sting: 1 },
      { at: 18, latch: 2, free: 1, sting: 0 },
    ],
  },
  {
    points: [P(37.5, -92), P(31, -101.5), P(-46, -101.5), P(-58.5, -113), P(-58.5, -130)],
    stop: poseOf(-58.5, -130, Math.PI),
    gate: P(-56, -140),
    road: [{ at: 5, latch: 3, free: 1, sting: 1 }],
    hold: [
      { at: 0.5, latch: 3, free: 1, sting: 1 },
      { at: 9, latch: 2, free: 1, sting: 1, carrier: true },
      { at: 18, latch: 3, free: 1, sting: 0 },
    ],
  },
  {
    points: [P(-58.5, -175), P(-65, -181.5), P(-97, -181.5)],
    stop: poseOf(-97, -181.5, -Math.PI / 2),
    gate: null,
    road: [{ at: 2, latch: 4, free: 0, sting: 1 }],
    hold: [],
  },
];
const SPAN = 10.6;
/** what comes when the air has been clear for a moment: whoever shoots well is kept busy, whoever does not is let be */
const MORE: Wave[] = [
  { at: 0, latch: 3, free: 1, sting: 0 },
  { at: 0, latch: 2, free: 2, sting: 1 },
];
const LULL = 2.5;

const vaultRun: MissionDef = {
  id: "vault-run",
  title: "Vault Run",
  kind: "fight",
  giver: GIVER,
  brief: "The vault rides in a van that drives itself. Bugs will want it. So: a new tool for you.",
  at: "vault",
  needs: ["leap"],
  reward: 380,
  notes: ["p5"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const first = from.stage === "hold" ? clamp(from.num("k", 0), 0, 1) : -1;
    const resumed = first >= 0;
    let vault = resumed ? Math.max(from.num("vault", FULL), 55) : FULL;
    const st = stage(m);
    trafficAt(m, 0.2);
    quiet(m);
    // the scooter may be lost on the way: Kit carries on on foot
    m.allow?.("wreck");

    const start = resumed ? LEGS[first].stop : poseOf(-172, -26.5, Math.PI / 2);
    const van = m.vehicle("van", start, { color: "#d9a520" });
    const bikeAt = resumed ? poseOf(start.x + 4.6, start.z + 7, start.heading) : poseOf(-196, -20.2, Math.PI / 2);
    m.vehicle("bike", bikeAt, { color: PALETTE.cyan });
    /** A new driver for each stretch: bold enough not to sit at a red light with bugs on the roof, and slow all the same. */
    let driver: Driver | null = null;
    const setOff = (points: Vec2[]) => {
      driver?.release();
      driver = m.driver(van, { mode: "route", points, speed: CRUISE }, 0.6);
    };

    /* a new tool for the job: its spark jumps from bug to bug, and these come in bunches */
    const kit = g.player;
    const fresh = lend(m, "cascade", "vault-run");
    if (fresh && !resumed) {
      g.ui.banner("unlock", `${WORDS.cascade} fitted`, g.input.device === "keyboard" ? "Key 3: its spark jumps from bug to bug" : "Switch tools: its spark jumps from bug to bug", 3.5);
    }
    g.combat.armed = true;
    m.onEnd(() => {
      g.combat.armed = kit.can("blaster");
    });

    /* the two gates: posts with a lamp each and a bar of hard light between them */
    const gates = LEGS.filter((l) => l.gate).map((l) => l.gate as Vec2);
    const posts = new THREE.InstancedMesh(st.keep(new THREE.BoxGeometry(0.8, 3.6, 0.8).translate(0, 1.8, 0)), st.keep(new THREE.MeshStandardMaterial({ color: "#23264a", roughness: 0.6, metalness: 0.3 })), gates.length * 2);
    const lamps = new THREE.InstancedMesh(st.keep(new THREE.BoxGeometry(0.95, 0.5, 0.95).translate(0, 3.85, 0)), st.keep(new THREE.MeshBasicMaterial()), gates.length * 2);
    const bars = new THREE.InstancedMesh(st.keep(new THREE.BoxGeometry(SPAN, 1, 0.16).translate(0, 0.5, 0)), st.keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false })), gates.length * 2);
    const cell = new THREE.Matrix4();
    const tint = new THREE.Color();
    const solids: number[] = [];
    /** 0 shut .. 1 open, for each gate */
    const open: number[] = gates.map((_, k) => (resumed && k < first ? 1 : 0));
    const charge = gates.map(() => 0);
    const drawGate = (k: number) => {
      const at = gates[k];
      const lit = open[k] > 0 ? PALETTE.green : charge[k] > 0 && Math.sin(g.time * (6 + charge[k] * 14)) > 0 ? PALETTE.sun : PALETTE.pink;
      for (const side of [0, 1]) {
        cell.makeTranslation(at.x + (side ? 1 : -1) * (SPAN / 2 + 0.4), 0, at.z);
        posts.setMatrixAt(k * 2 + side, cell);
        lamps.setMatrixAt(k * 2 + side, cell);
        lamps.setColorAt(k * 2 + side, glow(lit, 3, tint));
        // two bars, one above the other: they sink into the road as the gate opens
        cell.makeScale(1, Math.max(0.001, 1 - open[k]), 1).setPosition(at.x, side ? 1.5 * (1 - open[k]) : 0.25, at.z);
        bars.setMatrixAt(k * 2 + side, cell);
        bars.setColorAt(k * 2 + side, glow(open[k] > 0 ? PALETTE.green : PALETTE.pink, 1.5, tint));
      }
      posts.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true;
      if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
      if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
    };
    gates.forEach((at, k) => {
      solids[k] = open[k] > 0 ? 0 : st.box(at.x - SPAN / 2, at.z - 0.4, at.x + SPAN / 2, at.z + 0.4, 3, "gate");
      drawGate(k);
    });
    posts.castShadow = true;
    bars.renderOrder = 2;
    for (const mesh of [posts, lamps, bars]) {
      mesh.frustumCulled = false;
      st.add(mesh);
    }

    /* the bugs: those on the van, those that shoot at it, and the rest, which are after Kit */
    const latched: { bug: Enemy; a: number; way: number; seed: number }[] = [];
    const snipers: { bug: Enemy; wait: number }[] = [];
    const all: Enemy[] = [];
    const alive = () => {
      let n = 0;
      for (const e of all) if (!e.dead) n++;
      return n;
    };
    const send = (w: Wave) => {
      // never a crowd so thick that the van cannot be saved
      const room = Math.max(0, 14 - alive());
      const sx = Math.sin(van.heading);
      const sz = Math.cos(van.heading);
      let sent = 0;
      for (let i = 0; i < w.latch && sent < room; i++, sent++) {
        const a = m.rng() * Math.PI * 2;
        const bug = m.enemy("swarmer", van.x + Math.sin(a) * 17, van.z + Math.cos(a) * 17, { y: 5 + m.rng() * 3 });
        latched.push({ bug, a, way: m.rng() < 0.5 ? -1 : 1, seed: m.rng() * 6 });
        all.push(bug);
      }
      for (let i = 0; i < w.sting && sent < room; i++, sent++) {
        // at the height of the roofs' edges, to either side of the street the van is in
        const side = (i + snipers.length) % 2 ? 1 : -1;
        const ahead = 6 + m.rng() * 16;
        const bug = m.enemy("shooter", van.x + sx * ahead + sz * side * 11, van.z + sz * ahead - sx * side * 11, { y: 9 + m.rng() * 2, leash: 14 });
        snipers.push({ bug, wait: 1.5 + m.rng() * 1.5 });
        all.push(bug);
      }
      for (let i = 0; i < w.free && sent < room; i++, sent++) {
        const a = m.rng() * Math.PI * 2;
        all.push(m.enemy("swarmer", kit.pos.x + Math.sin(a) * 20, kit.pos.z + Math.cos(a) * 20, { y: 3 }));
      }
      if (w.carrier && sent < room) all.push(m.enemy("bomber", van.x - sx * 24, van.z - sz * 24, { y: 4 }));
      if (sent > 0) g.audio.sfx("alarm", { volume: 0.5 });
    };

    let calm = 0;
    let extra = 0;
    /** Call it every frame while bugs may still come: it fills a lull. */
    const busy = (dt: number) => {
      calm = alive() ? 0 : calm + dt;
      if (calm < LULL) return;
      calm = 0;
      send(MORE[extra++ % MORE.length]);
    };

    let shown = -1;
    let flash = 0;
    let home = false;
    const hurt = (amount: number) => {
      if (home) return;
      vault = Math.max(0, vault - amount);
      flash = 1;
    };
    m.onEnd(
      g.events.on("vehicle:crash", (e) => {
        if (e.vehicle === van || e.with === van) hurt(Math.min(6, e.force * 0.4));
      }),
    );

    let zap = 0;
    let beam = 0;
    let warned = -99;
    m.each((dt) => {
      if (vault <= 0) m.fail("The vault was cracked open.");
      // the van itself is armour: what can be lost is what it carries
      if (van.health < van.spec.health) van.health = van.spec.health;
      // it drives itself: nobody takes it, not even Kit
      if (kit.vehicle === van) {
        kit.exit(true);
        g.ui.toast("The van drives itself: keep the bugs off it", "shield", 3);
      } else if (kit.mode === "foot" && (kit.pos.x - van.x) ** 2 + (kit.pos.z - van.z) ** 2 < 3.6 * 3.6) g.interact.offer("Knock on the van", () => van.horn(), 6);
      if (driver && van.driver !== "ai") van.driver = "ai";

      zap -= dt;
      beam -= dt;
      let draining = 0;
      for (let i = latched.length - 1; i >= 0; i--) {
        const l = latched[i];
        const bug = l.bug;
        if (bug.dead) {
          latched[i] = latched[latched.length - 1];
          latched.pop();
          continue;
        }
        // round and round the van, close in: the bug's own ideas are overruled every frame
        l.a += l.way * dt * 2.2;
        const tx = van.x + Math.sin(l.a) * 2.8;
        const tz = van.z + Math.cos(l.a) * 2.8;
        const ty = van.y + 1.7 + Math.sin(g.time * 3 + l.seed) * 0.4;
        bug.x = damp(bug.x, tx, 5, dt);
        bug.y = damp(bug.y, ty, 5, dt);
        bug.z = damp(bug.z, tz, 5, dt);
        if ((bug.x - van.x) ** 2 + (bug.z - van.z) ** 2 > 4.6 * 4.6) continue;
        draining++;
        if (beam <= 0 && (i & 1) === (g.frame & 1)) {
          beam = 0.14;
          g.fx.beam(bug.x, bug.y, bug.z, van.x, van.y + 1.5, van.z, PALETTE.pink);
        }
      }
      if (draining > 0) {
        hurt(draining * DRAIN * dt);
        if (zap <= 0) {
          zap = 0.55;
          g.audio.sfx("zap", { x: van.x, z: van.z, volume: 0.35, rate: 0.7 + draining * 0.08 });
          g.fx.sparks(van.x, van.y + 1.6, van.z, 0, 0, 4);
        }
        if (g.time - warned > 9) {
          warned = g.time;
          g.ui.toast("Bugs on the van: shoot them off", "blaster", 2.6);
        }
      }
      for (let i = snipers.length - 1; i >= 0; i--) {
        const s = snipers[i];
        if (s.bug.dead) {
          snipers[i] = snipers[snipers.length - 1];
          snipers.pop();
          continue;
        }
        s.wait -= dt;
        if (s.wait > 0 || (s.bug.x - van.x) ** 2 + (s.bug.z - van.z) ** 2 > 46 * 46) continue;
        s.wait = 2.3 + m.rng() * 0.8;
        g.fx.beam(s.bug.x, s.bug.y, s.bug.z, van.x, van.y + 1.6, van.z, PALETTE.tomato);
        g.fx.sparks(van.x, van.y + 1.7, van.z, s.bug.x - van.x, s.bug.z - van.z, 6);
        g.audio.sfx("zap", { x: van.x, z: van.z, volume: 0.5, rate: 1.25 });
        hurt(BOLT);
      }

      flash = Math.max(0, flash - dt * 3);
      const whole = Math.ceil(vault);
      if (whole !== shown) {
        shown = whole;
        m.progress("Vault", whole, FULL);
      }
      for (let k = 0; k < gates.length; k++) {
        if (open[k] > 0 && open[k] < 1) {
          open[k] = Math.min(1, open[k] + dt / 0.7);
          drawGate(k);
        } else if (charge[k] > 0 && open[k] === 0) drawGate(k);
      }
    });

    if (!resumed) {
      // the second line waits for the first to be read; neither holds the van up
      m.say(GIVER, "The van knows the way to the Exchange. You are what keeps the bugs off it.")
        .then(() => m.say(GIVER, fresh ? `There is a new tool in your kit: the ${WORDS.cascade}. Its spark jumps from bug to bug.` : "The blaster finds its own target. Hold the trigger; the scooter is yours too."))
        .catch(() => {});
    } else void m.say(GIVER, "Vault patched, gate still shut. Hold it again.");

    if (!resumed) {
      // the van waits for its escort, though not for long
      m.objective("Join the vault van", "It sets off when Kit is beside it");
      const ring = m.marker(van.x, van.z, { radius: 9, color: PALETTE.sun, label: "Vault van", icon: "vehicle" });
      g.nav.set(null);
      await m.race(m.reach(ring), m.wait(14));
      ring.remove();
      van.horn();
    }

    /** Waits until the van stands at the end of its stretch; a van that has got itself stuck is helped along. */
    const arrive = async (leg: Leg) => {
      let still = 0;
      let waves = 0;
      let sweep = 0;
      let t = 0;
      const tick = m.each((dt) => {
        t += dt;
        while (waves < leg.road.length && t >= leg.road[waves].at) send(leg.road[waves++]);
        // not at the very start, and not so late that they would spill into the gate's own waves
        // and not while the van is held up: that is no fault of whoever guards it
        if (waves > 0 && van.speed > 3 && (van.x - leg.stop.x) ** 2 + (van.z - leg.stop.z) ** 2 > 32 * 32) busy(dt);
        sweep -= dt;
        if (sweep <= 0) {
          sweep = 2;
          // the road ahead stays empty: a van behind a parked car is only drained, and nobody can help it
          g.traffic.clear(van.x + Math.sin(van.heading) * 26, van.z + Math.cos(van.heading) * 26, 20);
        }
        // backing to and fro at a corner is no progress either
        still = van.speed < 1 ? still + dt : Math.max(0, still - dt * 2);
        if (still > 4) {
          still = 0;
          // from where it stands now, the rest of the way
          const rest = leg.points.filter((p) => (p.x - leg.stop.x) ** 2 + (p.z - leg.stop.z) ** 2 < (van.x - leg.stop.x) ** 2 + (van.z - leg.stop.z) ** 2 - 4);
          setOff(rest.length ? rest : [leg.stop]);
          g.traffic.clear(van.x, van.z, 30);
        }
      });
      await m.until(() => Boolean(driver?.arrived) || ((van.x - leg.stop.x) ** 2 + (van.z - leg.stop.z) ** 2 < 7 * 7 && Math.abs(van.speed) < 0.6));
      tick();
      if (driver) driver.plan = { mode: "stop" };
    };

    for (let k = Math.max(0, first); k < LEGS.length; k++) {
      const leg = LEGS[k];
      if (!(resumed && k === first)) {
        m.objective(k === 2 ? "Escort the van to the Exchange" : "Escort the vault van", `Shoot what latches on · ${FIRE[g.input.device]}`);
        const end = m.blip(leg.stop.x, leg.stop.z, leg.gate ? "waypoint" : "drop", leg.gate ? "Road gate" : "The Exchange");
        g.traffic.clear(leg.stop.x, leg.stop.z, 45);
        setOff(leg.points);
        await arrive(leg);
        end.remove();
      }
      if (!leg.gate) break;

      /* the gate: shut, and in no hurry */
      mark(m, "hold", { k, vault });
      // short: the gate's own bar lies close above this line
      m.objective("Hold the gate", fresh ? (g.input.device === "keyboard" ? `Bugs in a bunch: key 3, the ${WORDS.cascade}` : `Bugs in a bunch: try the ${WORDS.cascade}`) : "Keep the bugs off the van");
      g.ui.banner("heat", "Road gate", "Hold here while it opens", 2.4);
      const drop = g.combat.pickup("health", van.x + Math.cos(van.heading) * 5, van.z - Math.sin(van.heading) * 5);
      m.onEnd(() => drop.remove());
      let t = 0;
      let waves = 0;
      let bar = -1;
      const hold = m.each((dt) => {
        t += dt;
        charge[k] = clamp01(t / HOLD);
        const share = Math.round(charge[k] * 50) / 50;
        if (share !== bar) {
          bar = share;
          g.ui.set({ boss: { name: "Gate", health: share } });
        }
        while (waves < leg.hold.length && t >= leg.hold[waves].at) send(leg.hold[waves++]);
        if (waves > 0 && t < HOLD - 4) busy(dt);
      });
      m.onEnd(() => g.ui.set({ boss: null }));
      await m.until(() => t >= HOLD);
      hold();
      g.ui.set({ boss: null });
      open[k] = 0.01;
      st.unbox(solids[k]);
      g.audio.sfx("checkpoint", { rate: 0.8 });
      g.fx.burst(leg.gate.x, 1.4, leg.gate.z, PALETTE.green, 26);
      g.ui.banner("info", "Gate open", k === 0 ? "One more to go" : "The Exchange is round the corner", 2);
      void m.say(GIVER, k === 0 ? "Gate one is open. The next is on the far side of the Studio." : "Last gate. The Exchange is round the corner: stay on it.");
    }

    home = true;
    won(m);
    m.objective("The vault is in");
    g.audio.sfx("chip");
    g.fx.fireworks(van.x, van.z, 2);
    // whatever is still on it lets go
    for (const e of all) if (!e.dead) e.hit(999);
    const whole = Math.ceil(vault);
    const bonus = whole * 3;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${whole}% of the vault intact: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, whole > 70 ? fresh ? `Every coin accounted for. Keep the ${WORDS.cascade}: you have earned the paperwork.` : "Every coin accounted for. The Exchange counted twice." : fresh ? `It's in. Lighter than it left, but it's in. The ${WORDS.cascade} is yours.` : "It's in. Lighter than it left, but it's in.", 3.4);
  },
};

export default vaultRun;
