/**
 * Ticket 14, "House Call": three guests in the back of the sedan, three doors across the city, and a clock on every
 * door. A door only opens inside its window: too early means waiting in sight of it, too late means it has shut.
 * Each guest has a taste of their own (one hates bumps, one is in a hurry, one wants the road along the sea), and
 * how the drive suited them shows in three faces over the car.
 */
import * as THREE from "three";
import { mid } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef, Ped, Timer } from "../types";
import { clamp } from "../util";
import { canvas2d } from "../draw";
import { sturdy, won } from "./kit-a";
import { board, glow, mark, offDuty, recall, stage, thinTraffic, type Stage } from "./kit-b";
import { poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
const N = Math.PI;

interface Guest {
  name: string;
  color: string;
  /** what the HUD says about them */
  taste: string;
  /** their mood when they get in */
  mood: number;
}
const GUESTS: Guest[] = [
  { name: "Dot", color: "#ff8fb8", taste: "Dot hates bumps", mood: 80 },
  { name: "Zip", color: PALETTE.sun, taste: "Zip is in a hurry", mood: 70 },
  { name: "Skye", color: PALETTE.cyan, taste: "Skye wants the road by the sea", mood: 55 },
];

/** the roads the ticket uses, by their middles */
const HOME_ROAD = mid(16);
const ACADEMY_ROAD = mid(21);
const CROSS = mid(33);
const NORTH_RING = mid(18);
const EAST_RING = mid(57);
const UP = mid(42);

interface Leg {
  /** what the place is called, where the car stops, and where the door is */
  place: string;
  x: number;
  z: number;
  doorX: number;
  doorZ: number;
  /** the window, in seconds from the moment the leg starts */
  opens: number;
  shuts: number;
}
const LEGS: Leg[] = [
  { place: "the Academy", x: ACADEMY_ROAD + 2.6, z: -152, doorX: ACADEMY_ROAD + 7.5, doorZ: -152, opens: 16, shuts: 34 },
  { place: "the Studio", x: -4, z: CROSS - 3.4, doorX: -4, doorZ: CROSS - 8.6, opens: 20, shuts: 38 },
  { place: "the Grand Hotel", x: EAST_RING + 2.2, z: 248, doorX: EAST_RING + 7, doorZ: 248, opens: 56, shuts: 96 },
];
/** gates of light along the road by the sea, on the way to the last door: [x, z, heading of the road] */
const GATES: [number, number, number][] = [
  [UP, -230, N],
  [110, NORTH_RING, Math.PI / 2],
  [210, NORTH_RING, Math.PI / 2],
  [EAST_RING, -250, 0],
  [EAST_RING, -120, 0],
  [EAST_RING, 40, 0],
  [EAST_RING, 170, 0],
];
const STAGES = ["leg1", "leg2", "leg3"];

/** Three moods: 0 cross, 1 so-so, 2 pleased. */
const band = (mood: number) => (mood >= 65 ? 2 : mood >= 35 ? 1 : 0);
const BAND_WORD = ["is cross", "is not sure", "is pleased"];

const houseCall: MissionDef = {
  id: "house-call",
  title: "House Call",
  kind: "drive",
  giver: GIVER,
  brief: "Three guests, three doors, three clocks. All of them have opinions about driving.",
  at: "villa",
  needs: ["leap"],
  reward: 320,
  notes: ["p9", "p11"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const at = Math.max(0, STAGES.indexOf(from.name));
    const resumed = from.name !== "";
    const st = stage(m);
    offDuty(m);
    thinTraffic(m, 0.45);

    const villa = g.world.poi("villa");
    const car = m.vehicle("sedan", poseOf(HOME_ROAD - 2.5, villa.z + 9, N), { color: "#f4f1ea" });
    // a knock costs the mood in the back, which is enough
    sturdy(m, car);
    const moods = GUESTS.map((guest, i) => (resumed ? clamp(from.num(`m${i}`, guest.mood), 20, 100) : guest.mood));
    /** what each guest thought of the drive when they got out: -1 while they ride */
    const given = GUESTS.map((_, i) => (i < at ? clamp(from.num(`m${i}`, 60), 0, 100) : -1));

    /* ---------------------------------------------------------------- the guests */

    // they wait on the pavement beside the car: on a second try, beside wherever the car has been put back
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const peds: (Ped | null)[] = GUESTS.map((guest, i) => {
      if (i < at) return null;
      const along = (i - 1) * 1.5;
      return m.ped({ x: car.x + sin * along + cos * 2.6, z: car.z + cos * along - sin * 2.6, heading: car.heading - Math.PI / 2 }, { color: guest.color });
    });

    /* ------------------------------------------------------- the faces over the car */

    const faces = GUESTS.map((guest, i) => {
      const draw = (c: CanvasRenderingContext2D, w: number, h: number, mood: number) => {
        c.clearRect(0, 0, w, h);
        c.fillStyle = PALETTE.ink;
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.47, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = guest.color;
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = PALETTE.ink;
        for (const side of [-1, 1]) {
          c.beginPath();
          c.arc(w / 2 + side * w * 0.15, h * 0.42, w * 0.055, 0, Math.PI * 2);
          c.fill();
        }
        c.strokeStyle = PALETTE.ink;
        c.lineWidth = w * 0.07;
        c.lineCap = "round";
        c.beginPath();
        // the mouth: up, flat or down
        if (mood === 2) c.arc(w / 2, h * 0.52, w * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
        else if (mood === 1) {
          c.moveTo(w * 0.34, h * 0.67);
          c.lineTo(w * 0.66, h * 0.67);
        } else c.arc(w / 2, h * 0.82, w * 0.2, 1.15 * Math.PI, 1.85 * Math.PI);
        c.stroke();
      };
      let shown = band(moods[i]);
      const [canvas, c] = canvas2d(64, 64);
      draw(c, 64, 64, shown);
      const map = st.keep(new THREE.CanvasTexture(canvas));
      map.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(st.keep(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true })));
      sprite.scale.setScalar(0.78);
      sprite.renderOrder = 6;
      sprite.visible = false;
      st.add(sprite);
      return {
        sprite,
        set(mood: number) {
          if (mood === shown) return;
          shown = mood;
          draw(c, 64, 64, mood);
          map.needsUpdate = true;
        },
      };
    });
    const right = new THREE.Vector3();
    st.each(() => {
      // a row over the roof that always faces whoever is looking
      right.setFromMatrixColumn(g.camera.matrixWorld, 0);
      let slot = 0;
      let riding = 0;
      for (let i = 0; i < faces.length; i++) if (given[i] < 0 && peds[i]?.state === "ride") riding++;
      for (let i = 0; i < faces.length; i++) {
        const on = given[i] < 0 && peds[i]?.state === "ride";
        faces[i].sprite.visible = on;
        if (!on) continue;
        const k = slot++ - (riding - 1) / 2;
        faces[i].sprite.position.set(car.x + right.x * k * 0.86, car.y + 2.25, car.z + right.z * k * 0.86);
      }
    });

    /* ------------------------------------------------------------ doors and clocks */

    // the clock over each door: a hand that goes round once, and a green band where the door is open
    const dial = (leg: Leg) => {
      const SIZE = 128;
      const [canvas, c] = canvas2d(SIZE, SIZE);
      const map = st.keep(new THREE.CanvasTexture(canvas));
      map.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(st.keep(new THREE.SpriteMaterial({ map, transparent: true })));
      sprite.scale.setScalar(3.4);
      sprite.position.set(leg.doorX, 6.2, leg.doorZ);
      st.add(sprite);
      const round = leg.shuts * 1.12;
      const angle = (t: number) => -Math.PI / 2 + (t / round) * Math.PI * 2;
      let drawn = -1;
      return {
        sprite,
        show(t: number) {
          const tick = Math.floor(t * 5);
          if (tick === drawn) return;
          drawn = tick;
          const mid2 = SIZE / 2;
          c.clearRect(0, 0, SIZE, SIZE);
          c.fillStyle = PALETTE.ink;
          c.beginPath();
          c.arc(mid2, mid2, 62, 0, Math.PI * 2);
          c.fill();
          c.lineWidth = 15;
          c.strokeStyle = "#2b3150";
          c.beginPath();
          c.arc(mid2, mid2, 46, 0, Math.PI * 2);
          c.stroke();
          const open = t >= leg.opens && t < leg.shuts;
          c.strokeStyle = open ? "#5dffa6" : "#1f9b5c";
          c.beginPath();
          c.arc(mid2, mid2, 46, angle(leg.opens), angle(leg.shuts));
          c.stroke();
          c.strokeStyle = t >= leg.shuts ? PALETTE.tomato : "#ffffff";
          c.lineWidth = 7;
          c.lineCap = "round";
          const a = angle(Math.min(t, round));
          c.beginPath();
          c.moveTo(mid2, mid2);
          c.lineTo(mid2 + Math.cos(a) * 50, mid2 + Math.sin(a) * 50);
          c.stroke();
          c.fillStyle = "#ffffff";
          c.beginPath();
          c.arc(mid2, mid2, 7, 0, Math.PI * 2);
          c.fill();
          map.needsUpdate = true;
        },
      };
    };

    // gates of light on the road by the sea: only where this city has that road
    const gates: { x: number; z: number; heading: number; bar: THREE.MeshBasicMaterial; group: THREE.Group; taken: boolean }[] = [];
    if (at <= 2) buildGates(st, g.world.tile.bind(g.world), gates);

    /* ------------------------------------------------------------------ the start */

    if (!resumed) {
      void m.say(GIVER, "Three guests, three doors, three clocks. Not early, not late. Smooth.");
      await board(m, car);
    }
    for (const ped of peds) ped?.board(car);
    if (!resumed) {
      m.objective("Wait for the guests", "Three in the back");
      await m.race(
        m.until(() => peds.every((ped) => ped === null || ped.state === "ride")),
        m.wait(7),
      );
      void m.say(GIVER, "Dot hates bumps, Zip hates slow, Skye likes the sea. Drive accordingly.");
      mark(m, "leg1", { m0: moods[0], m1: moods[1], m2: moods[2] });
    }
    const ride = rideObjective(m, car, `Get back in the ${car.spec.name}`);

    /* ------------------------------------------------------------------- the moods */

    let leg = at;
    let calm = 0;
    let nearDoor = false;
    const shownBand = moods.map(band);
    const bump = (i: number, by: number) => {
      if (given[i] >= 0 || peds[i]?.state !== "ride") return;
      moods[i] = clamp(moods[i] + by, 0, 100);
    };
    const offCrash = g.events.on("vehicle:crash", (e) => {
      if (e.vehicle !== car || e.force < 1.5) return;
      calm = 0;
      // everybody minds a crash: the one who hates bumps minds it most
      bump(0, -(9 + e.force * 2.2));
      bump(1, -(2 + e.force * 0.5));
      bump(2, -(2 + e.force * 0.5));
      peds[0]?.rig.face("surprised");
    });
    m.onEnd(offCrash);
    const offProp = g.events.on("prop:hit", (e) => {
      if (e.by !== car) return;
      calm = 0;
      bump(0, -7);
    });
    m.onEnd(offProp);
    let wasAir = false;
    m.each((dt) => {
      if (g.player.vehicle !== car) return;
      const speed = Math.abs(car.speed);
      calm += dt;
      // bumps: a wheel in the air, or the tail sliding
      if (car.airborne && !wasAir) bump(0, -10);
      wasAir = car.airborne;
      if (Math.abs(car.slip) > 6) {
        bump(0, -9 * dt);
        calm = 0;
      }
      if (calm > 3 && speed > 4) bump(0, 2 * dt);
      // the one in a hurry: slow is bad, fast is good. Waiting in sight of a door is nobody's fault
      if (!nearDoor) bump(1, speed < 10 ? -3.2 * dt : speed > 19 ? 2.4 * dt : 0);
      // the one who wants the sea: the town wears on her once it is her turn
      if (leg === 2) bump(2, -0.32 * dt);

      let sum = 0;
      let count = 0;
      for (let i = 0; i < GUESTS.length; i++) {
        if (given[i] >= 0) continue;
        sum += moods[i];
        count++;
        const now = band(moods[i]);
        faces[i].set(now);
        if (now !== shownBand[i]) {
          g.ui.toast(`${GUESTS[i].name} ${BAND_WORD[now]}`, now === 2 ? "star" : "info", 2);
          if (now < shownBand[i]) g.audio.sfx("message", { volume: 0.6 });
          shownBand[i] = now;
          peds[i]?.rig.face(now === 2 ? "neutral" : now === 1 ? "sad" : "angry");
        }
        if (moods[i] <= 0) m.fail(`${GUESTS[i].name} got out and walked. Nobody rates that five stars.`);
      }
      if (count) m.progress("Mood", Math.round(sum / count), 100);
    });

    /* -------------------------------------------------------------------- the legs */

    for (; leg < LEGS.length; leg++) {
      const here = LEGS[leg];
      const guest = GUESTS[leg];
      const ped = peds[leg];
      const ring = m.marker(here.x, here.z, { radius: 6, color: PALETTE.sun, label: here.place });
      const clock = dial(here);
      if (leg === 1 && at === 1) void m.say(GIVER, "Two guests left. Zip first: the Studio, and he is counting.");
      if (leg === 2 && at === 2) void m.say(GIVER, "Skye, for the Grand Hotel. By the sea, she said. Twice.");
      if (leg === 2) for (const gate of gates) gate.group.visible = true;

      let t = 0;
      let open = false;
      let timer: Timer = m.countdown(here.opens, {
        label: "Door opens",
        onEnd: () => {
          open = true;
          g.audio.sfx("checkpoint");
          g.ui.toast(`${here.place}: the door is open`, "check", 2.4);
          timer = m.countdown(here.shuts - here.opens, { label: "Door closes", reason: `The door at ${here.place} shut. ${guest.name} was late.` });
        },
      });
      const stop = m.each((dt) => {
        t += dt;
        clock.show(t);
        nearDoor = Math.hypot(car.x - here.x, car.z - here.z) < 36;
        const inside = Math.hypot(car.x - here.x, car.z - here.z) < 6;
        ride.set(
          open ? `Drop ${guest.name} at ${here.place}` : inside ? `Early: wait for the door` : `Take ${guest.name} to ${here.place}`,
          open ? "The door is open: stop in the ring" : inside ? "Waiting in sight of the door is fine" : `The dial over the door says when · ${guest.taste}`,
        );
      });
      if (leg === 2) {
        // the gates: each one she sees the sea through
        const watch = m.each(() => {
          for (const gate of gates) {
            if (gate.taken || Math.hypot(car.x - gate.x, car.z - gate.z) > 7.5) continue;
            gate.taken = true;
            bump(2, 9);
            glow("#5dffa6", 2.6, gate.bar.color);
            g.audio.sfx("chip");
            g.fx.burst(gate.x, 3, gate.z, PALETTE.cyan, 14);
            ped?.feel?.("heart", 1.6);
          }
        });
        m.onEnd(watch);
        if (gates.length) void m.say(GIVER, "The gates are her idea of a road. It is longer. The clock knows.", 3.4);
      }

      await m.until(() => open && g.player.vehicle === car && Math.hypot(car.x - here.x, car.z - here.z) < 6 && Math.abs(car.speed) < 0.8);
      stop();
      timer.stop();
      ring.remove();
      nearDoor = true;

      // out she gets: what she thought of it is what she leaves behind
      given[leg] = Math.round(moods[leg]);
      const liked = band(moods[leg]);
      g.audio.sfx("door", { x: car.x, z: car.z });
      if (ped) {
        ped.alight();
        ped.rig.face(liked === 0 ? "angry" : liked === 1 ? "sad" : "neutral");
        ped.feel?.(liked === 2 ? "heart" : liked === 1 ? "dots" : "angry", 3);
        void ped.walkTo(here.doorX, here.doorZ).then(() => ped.emote?.(liked === 2 ? "ThumbsUp" : liked === 1 ? "Wave" : "No"), () => {});
      }
      g.fx.burst(here.x, 1.4, here.z, guest.color, 22);
      g.ui.banner("info", `${guest.name}: ${liked === 2 ? "five stars" : liked === 1 ? "three stars" : "one star"}`, `On time at ${here.place}`, 2);
      g.audio.sfx(liked === 2 ? "checkpoint" : "message");
      clock.sprite.visible = false;
      if (leg < LEGS.length - 1) {
        await m.wait(0.9);
        mark(m, STAGES[leg + 1], { m0: given[0] >= 0 ? given[0] : moods[0], m1: given[1] >= 0 ? given[1] : moods[1], m2: moods[2] });
      }
    }

    /* ------------------------------------------------------------------ the rating */

    won(m);
    const average = Math.round((given[0] + given[1] + given[2]) / 3);
    const bonus = average >= 80 ? 160 : average >= 60 ? 80 : 0;
    ride.set("All three delivered", `Mood ${average} of 100`);
    m.progress("Mood", average, 100);
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`Mood ${average}: +${money(bonus)}`, "cash", 5);
    }
    if (average >= 80) for (let k = 0; k < 3; k++) g.fx.fireworks(car.x + (k - 1) * 12, car.z - 14, 1);
    await m.say(GIVER, average >= 80 ? "Three doors, three clocks, three smiles. You should drive more often." : average >= 60 ? "All three on time, and mostly in one mood. That ships." : "On time, all three. They will talk about the drive. It ships.", 3.6);
  },
};

/** The gates of light along the road by the sea: two thin pillars and a bar, with nothing solid to hit. */
function buildGates(st: Stage, tile: (x: number, z: number) => string, out: { x: number; z: number; heading: number; bar: THREE.MeshBasicMaterial; group: THREE.Group; taken: boolean }[]) {
  const pillar = st.keep(new THREE.BoxGeometry(0.22, 5.6, 0.22));
  const beam = st.keep(new THREE.BoxGeometry(12.4, 0.24, 0.24));
  for (const [x, z, heading] of GATES) {
    const kind = tile(x, z);
    if (kind !== "road" && kind !== "bridge") continue;
    const bar = st.keep(new THREE.MeshBasicMaterial({ color: glow(PALETTE.cyan, 2.2) }));
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = heading;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(pillar, bar);
      post.position.set(side * 6.2, 2.8, 0);
      group.add(post);
    }
    const top = new THREE.Mesh(beam, bar);
    top.position.y = 5.6;
    group.add(top);
    group.visible = false;
    st.add(group);
    out.push({ x, z, heading, bar, group, taken: false });
  }
}

export default houseCall;
