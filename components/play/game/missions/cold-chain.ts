/**
 * Ticket 15, "Cold Chain": a refrigerated truck that must never drop under 50 km/h once it is rolling, from the North
 * quay through the Docklands and Downtown to the Depot in the Old Quarter. Traffic Control has three roads shut on
 * the way, and each block has one way round that has to be found without lifting: a gap beside the parked units, a
 * side street, and, with every bridge closed, the ramp over the canal.
 */
import * as THREE from "three";
import { mid } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef, Ramp, Vehicle } from "../types";
import { clamp01, turn } from "../util";
import { sturdy, won } from "./kit-a";
import { board, fence, fontsOf, glow, mark, offDuty, paint, picture, recall, stage, thinTraffic, type Stage } from "./kit-b";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
/** the speed the cargo needs, in km/h and in m/s */
const FLOOR_KMH = 50;
const FLOOR = FLOOR_KMH / 3.6;
/** the gauge: points lost each second under the speed, and won back each second over it */
const DRAIN = 8;
const REFILL = 6;
/** what the pad before the ramp brings the truck up to, in m/s: enough to carry five tonnes over the water */
const PAD_SPEED = 41;
/** how far before the lip of the ramp the truck is taken over it: its nose reaches 3.6 m ahead, and it covers 1.4 m in a slow frame */
const LEAD = 6.5;
/** how far past the lip it is put down in the air: its tail has to be clear of the wall as well */
const CLEAR = 4.2;
const STAGES = ["go", "gap", "street", "bank"];

/** the docks road the truck sets out on, the street it turns down, the street across Downtown, and the one that ends at the canal */
const DOCKS = mid(28);
const DOWN = mid(47);
const CROSS = mid(38);
const LAST = mid(36);

const coldChain: MissionDef = {
  id: "cold-chain",
  title: "Cold Chain",
  kind: "cargo",
  giver: GIVER,
  brief: "Cold cargo for the Depot. Keep it above 50. Traffic Control picked tonight for roadblocks.",
  at: "quay-north",
  needs: ["leap"],
  reward: 400,
  notes: ["p10"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const at = Math.max(0, STAGES.indexOf(from.name));
    const resumed = from.name !== "";
    const st = stage(m);
    const fonts = await fontsOf(g);
    offDuty(m);
    thinTraffic(m, 0.35);
    const was = g.audio.tension;
    m.onEnd(() => {
      g.audio.tension = was;
    });

    const quay = g.world.poi("quay-north");
    const depot = g.world.poi("depot");
    const truck = m.vehicle("truck", poseOf(quay.x + 2, quay.z - 19, -Math.PI / 2), { color: "#eaf6ff" });
    const name = truck.spec.name;
    dressTruck(st, truck);
    // a knock costs speed, and so the cold: the truck itself holds
    sturdy(m, truck);

    // the ramp at the end of the last street, and the water beyond it. A city without one still gets its pad: the
    // truck is then run down a flat street, and the ticket can be finished all the same
    let ramp: Ramp = { x: LAST, z: mid(44) - 4, heading: 0, length: 11, width: 6, height: 3.2 };
    let least = Infinity;
    for (const r of g.world.ramps) {
      const d = Math.hypot(r.x - LAST, r.z - mid(44));
      if (Math.abs(turn(r.heading, 0)) < 0.2 && d < least) {
        least = d;
        ramp = r;
      }
    }
    const lip = ramp.z + ramp.length;
    let bank = lip + 34;
    for (let z = lip + 2, wet = false; z < lip + 90; z++) {
      const water = g.world.isWater(ramp.x, z);
      if (water) wet = true;
      else if (wet) {
        bank = z;
        break;
      }
    }

    /* ---------------------------------------------------------- the three blocks */

    const units: Vehicle[] = [];
    const unit = (x: number, z: number, heading: number) => {
      const v = m.vehicle("police", poseOf(x, z, heading));
      v.setSiren(true);
      v.setLights(true);
      units.push(v);
    };
    const cones: [number, number][] = [];
    const cone = (x: number, z: number) => {
      g.props.add("cone", x, z, 0);
      cones.push([x, z]);
    };
    m.onEnd(() => {
      for (const [x, z] of cones) g.props.remove?.(x, z, 0.6);
    });
    const probe = { x: 0, z: 0 };
    const free = (x: number, z: number, r: number) => {
      probe.x = x;
      probe.z = z;
      return !g.physics.resolve(probe, r, 0, 0.25);
    };

    /** Two units nose to nose across a street that runs east-west. gap: they leave the north pavement open. */
    const block = (x: number, z: number, gap: boolean) => {
      if (gap) {
        unit(x, z - 1, 0);
        unit(x, z + 3.8, Math.PI);
        return;
      }
      unit(x, z - 2.6, 0);
      unit(x, z + 2.4, Math.PI);
      fence(st, [
        [x, z - 8, x, z - 5.1],
        [x, z + 5.1, x, z + 8],
      ]);
    };

    // one: on the docks road. The units cover the road and the near pavement: the far pavement is the gap
    let gapX = DOWN + 130;
    for (const x of [DOWN + 130, DOWN + 138, DOWN + 122, DOWN + 146, DOWN + 114]) {
      if (free(x, DOCKS - 5.9, 1.5) && free(x - 9, DOCKS - 5.9, 1.5) && free(x + 9, DOCKS - 5.9, 1.5)) {
        gapX = x;
        break;
      }
    }
    block(gapX, DOCKS, true);
    for (let k = 0; k < 7; k++) cone(gapX + 17 - k * 1.9, DOCKS + 6 - k * 1.45);

    // two: the same road further on, shut from wall to wall. The street that turns off just before it is open
    const shutX = DOWN - 44;
    block(shutX, DOCKS, false);
    for (let k = 0; k < 6; k++) cone(shutX + 8, DOCKS - 4.5 + k * 1.8);

    // three: the street across Downtown, shut just past the turning for the canal
    const lastX = LAST - 19;
    block(lastX, CROSS, false);
    for (let k = 0; k < 6; k++) cone(lastX + 7, CROSS - 4.5 + k * 1.8);

    // the pad: lit chevrons down the last street that run the truck up to the speed the ramp needs
    const padFrom = ramp.z - 52;
    const padTo = ramp.z - 6;
    const chevrons = picture(st, 64, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = "#ffffff";
      c.lineWidth = 9;
      c.lineJoin = "miter";
      for (const y of [44, 20]) {
        c.beginPath();
        c.moveTo(8, y + 12);
        c.lineTo(w / 2, y - 10);
        c.lineTo(w - 8, y + 12);
        c.stroke();
      }
    });
    chevrons.wrapS = chevrons.wrapT = THREE.RepeatWrapping;
    chevrons.repeat.set(1, (padTo - padFrom) / 5);
    paint(st, ramp.x, (padFrom + padTo) / 2, 0, 5, padTo - padFrom, { map: chevrons, color: PALETTE.cyan, strength: 2.2 });
    st.each((dt) => {
      // the chevrons run towards the ramp
      chevrons.offset.y = (chevrons.offset.y + dt * 1.6) % 1;
    });
    const sign = picture(st, 256, 64, (c, w, h) => {
      c.fillStyle = PALETTE.ink;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = PALETTE.cyan;
      c.lineWidth = 6;
      c.strokeRect(5, 5, w - 10, h - 10);
      c.fillStyle = "#ffffff";
      c.font = `800 34px ${fonts.display}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(`${WORDS.boost.toUpperCase()} PAD`, w / 2, h / 2 + 2, w - 30);
    });
    const board3 = new THREE.Mesh(st.keep(new THREE.BoxGeometry(5.4, 1.35, 0.2)), st.keep(new THREE.MeshStandardMaterial({ map: sign, emissive: "#ffffff", emissiveMap: sign, emissiveIntensity: 1.8 })));
    board3.position.set(ramp.x + 7, 3.4, padFrom + 2);
    const pole = new THREE.Mesh(st.keep(new THREE.BoxGeometry(0.2, 3.4, 0.2)), st.keep(new THREE.MeshStandardMaterial({ color: "#20263c" })));
    pole.position.set(ramp.x + 7, 1.7, padFrom + 2);
    st.add(board3);
    st.add(pole);

    /* ------------------------------------------------------------------ the start */

    if (!resumed) {
      void m.say(GIVER, "Cold cargo for the Depot. Once it rolls, it never drops under 50. Not once.");
      await board(m, truck);
      mark(m, "go", { cold: 100 });
    }
    const ride = rideObjective(m, truck, `Get back in the ${name}`);

    /* ------------------------------------------------------------------ the gauge */

    let cold = resumed ? Math.max(45, from.num("cold", 100)) : 100;
    /** the rule holds from the first time the truck is over the speed, and is lifted at the Depot's door */
    let armed = false;
    let lifted = false;
    let alarm = 0;
    let mist = 0;
    let wasUnder = false;
    m.progress("Cold", Math.round(cold), 100);
    m.each((dt) => {
      const speed = Math.abs(truck.speed);
      mist -= dt;
      if (mist <= 0 && speed > 2) {
        mist = 0.16;
        // cold air falls off the back of the box
        const sin = Math.sin(truck.heading);
        const cos = Math.cos(truck.heading);
        g.fx.smoke(truck.x - sin * 3.6, truck.y + 1.5, truck.z - cos * 3.6, { size: 0.55, rise: 0.25 });
      }
      if (lifted) return;
      if (!armed) {
        if (speed >= FLOOR + 0.5 && g.player.vehicle === truck) {
          armed = true;
          g.ui.banner("info", `Over ${FLOOR_KMH}`, "Now keep it there", 1.8);
          g.audio.sfx("go");
        }
        return;
      }
      const under = speed < FLOOR;
      cold = under ? cold - DRAIN * dt : Math.min(100, cold + REFILL * dt);
      g.audio.tension = under ? 1 : 0.55;
      if (under !== wasUnder) {
        wasUnder = under;
        if (under) g.post.flash(PALETTE.cyan, 0.25, 0.3);
      }
      if (under) {
        alarm -= dt;
        if (alarm <= 0) {
          alarm = 0.9;
          g.audio.sfx("alarm", { volume: 0.7 });
        }
      } else alarm = 0;
      m.progress("Cold", Math.max(0, Math.round(cold)), 100);
      if (cold <= 0) m.fail("The cold chain broke: the truck dropped under 50 for too long.");
    });
    const tell = (text: string, sub: string) => ride.set(text, sub);
    const rule = `Never under ${FLOOR_KMH} km/h · ${hint(g, "boost")}`;

    // the blocks are swept clear of traffic as the truck comes up to each
    const sweeps: [number, number, number][] = [
      [gapX, DOCKS, 44],
      [shutX, DOCKS, 40],
      [lastX + 12, CROSS, 40],
      [ramp.x, ramp.z - 20, 70],
    ];
    let sweepT = 0;
    m.each((dt) => {
      sweepT -= dt;
      if (sweepT > 0) return;
      sweepT = 8;
      for (const [x, z, r] of sweeps) if (Math.hypot(truck.x - x, truck.z - z) < 300) g.traffic.clear(x, z, r);
    });

    /* -------------------------------------------------------------- one: the gap */

    if (at < 1) {
      tell("Get rolling: west along the docks road", `Get over ${FLOOR_KMH} km/h, then stay there`);
      const ring = m.marker(gapX - 60, DOCKS, { radius: 9, label: "Docks road" });
      void m.say(GIVER, "West along the docks road. Traffic Control is doing audits tonight.");
      await m.until(() => armed || truck.x < gapX + 74);
      tell("Keep it rolling west", rule);
      await m.until(() => truck.x < gapX + 72);
      void m.say(GIVER, "Roadblock. They always leave a gap somewhere. Find it. Do not lift.");
      tell("Roadblock: find the gap", rule);
      await m.until(() => truck.x < gapX - 14);
      ring.remove();
      g.audio.sfx("checkpoint");
      g.ui.toast("Through the gap", "check", 2.2);
      mark(m, "gap", { cold });
    }

    /* ------------------------------------------------------ two: the side street */

    if (at < 2) {
      if (at === 1) void m.say(GIVER, "Same cargo, same rule. Carry on west.");
      tell("Carry on west", rule);
      const ahead = m.marker(shutX - 36, DOCKS, { radius: 9, label: "Docks road" });
      await m.until(() => truck.x < shutX + 125);
      void m.say(GIVER, "That one is shut wall to wall. Side street, on your left. Commit.");
      tell("Shut ahead: take the side street", rule);
      // off the docks road, or somehow past the block
      await m.until(() => Math.abs(truck.z - DOCKS) > 34 || truck.x < shutX - 12);
      ahead.remove();
      g.audio.sfx("checkpoint");
      g.ui.toast("Round the block", "check", 2.2);
      const ring = m.marker(LAST, CROSS, { radius: 10, label: "The last left" });
      tell("South, then west across Downtown", rule);
      await m.until(() => Math.abs(truck.z - CROSS) < 14 && truck.x < DOWN - 20);
      void m.say(GIVER, "Every bridge is shut. Left at the marker, down to the canal. Flat out.");
      tell("Left at the marker: down to the canal", rule);
      // on the last street, pointing at the water, with room to get going again
      await m.until(() => Math.abs(truck.x - ramp.x) < 5 && truck.z > CROSS + 6 && truck.z < padFrom + 6 && Math.abs(turn(truck.heading, 0)) < 0.5);
      ring.remove();
      mark(m, "street", { cold });
    }

    /* --------------------------------------------------------- three: the ramp */

    let flew = false;
    if (at < 3) {
      if (at === 2) void m.say(GIVER, "Straight down the chevrons and over. The truck knows what to do.");
      tell("Ride the pad onto the ramp", "Stay on the chevrons · do not lift");
      const ring = m.marker(ramp.x, bank + 14, { radius: 9, color: PALETTE.green, label: "The far bank" });
      let fired = false;
      let wet = 0;
      m.each((dt) => {
        wet = g.world.isWater(truck.x, truck.z) && !truck.airborne ? wet + dt : 0;
        if (g.player.vehicle !== truck || truck.airborne) return;
        if (Math.abs(truck.x - ramp.x) > 3.4 || truck.z < padFrom || truck.z > lip) return;
        if (Math.abs(turn(truck.heading, 0)) > 0.45 || truck.speed < 5) return;
        // the pad: it takes hold of the truck, lines it up with the ramp and runs it up to the speed that carries it over
        const hold = 1 - Math.exp(-3.2 * dt);
        truck.x += (ramp.x - truck.x) * hold;
        truck.heading += turn(truck.heading, 0) * hold;
        const sin = Math.sin(truck.heading);
        const cos = Math.cos(truck.heading);
        const across = truck.vx * cos - truck.vz * sin;
        truck.vx -= cos * across * hold;
        truck.vz += sin * across * hold;
        const along = truck.vx * sin + truck.vz * cos;
        if (along < PAD_SPEED) {
          const more = Math.min(PAD_SPEED - along, 46 * dt);
          truck.vx += sin * more;
          truck.vz += cos * more;
        }
        // the top of a ramp is shut at the back with a wall that is low enough for a car's nose to clear as it climbs.
        // A truck's nose is too far ahead of its wheels for that: it is carried over the last metres, at the moment the
        // view cuts to the far bank
        if (truck.z > lip - LEAD && along > PAD_SPEED - 8) {
          truck.z = lip + CLEAR;
          truck.x = ramp.x;
        }
        g.fx.flame(truck.x - sin * 3.7 + cos * 0.7, truck.y + 0.7, truck.z - cos * 3.7 - sin * 0.7, -sin, -cos);
        g.fx.flame(truck.x - sin * 3.7 - cos * 0.7, truck.y + 0.7, truck.z - cos * 3.7 + sin * 0.7, -sin, -cos);
        if (!fired) {
          fired = true;
          g.audio.sfx("boost", { x: truck.x, z: truck.z });
          g.post.flash(PALETTE.cyan, 0.3, 0.35);
          g.cam.shake(0.35);
          void m.say(GIVER, "You remember the canal. The truck is about to.", 3);
        }
      });
      for (;;) {
        await m.until(() => g.player.vehicle === truck && truck.z > lip - 0.5 && truck.z < bank && Math.abs(truck.x - ramp.x) < ramp.width / 2 + 1 && truck.speed > 8);
        g.fx.slowmo(0.4, 2);
        tell("Hold on", "Five tonnes, no wings");
        const eye = new THREE.Vector3();
        const midZ = (lip + bank) / 2;
        const shot = g.cam.cutscene([{ from: [ramp.x + 26, 7.5, midZ + 20], to: [ramp.x + 15, 5, midZ + 24], look: () => eye.set(truck.x, truck.y + 1.4, truck.z), seconds: 1.7, fov: 42 }]);
        shot.catch(() => {});
        const result = await m.race(
          m.until(() => truck.z > bank + 1 && !truck.airborne && truck.y > -0.5 && !g.world.isWater(truck.x, truck.z)),
          m.until(() => wet > 0.15),
          m.wait(7),
        );
        if (result === 0) break;
        if (result === 1) m.fail("Five tonnes of cold cargo went into the canal.");
        fired = false;
      }
      flew = true;
      ring.remove();
      g.fx.slowmo(0.45, 1.1);
      g.fx.dust(truck.x, truck.z, 18);
      for (let k = 0; k < 4; k++) g.fx.fireworks(ramp.x + (k % 2 ? 14 : -14), bank + 30 + k * 12, 1);
      g.audio.sfx("checkpoint");
      void m.say(GIVER, "It flew. A truck. Keep it over 50: the Depot is round the corner.");
      // the checkpoint waits until the truck is straight and clear of the ramp it came down on
      await m.until(() => !truck.airborne && truck.z > bank + 22);
      mark(m, "bank", { cold });
    }

    /* ------------------------------------------------------------------ the Depot */

    const doorZ = mid(58) - 1.5;
    tell("South, then right to the Depot", rule);
    if (at === 3) void m.say(GIVER, "Last stretch. South, then right. Keep it cold.");
    const ring = m.marker(depot.x, doorZ, { radius: 7, color: PALETTE.green, label: "The Depot" });
    await m.until(() => Math.hypot(truck.x - depot.x, truck.z - doorZ) < 75);
    lifted = true;
    g.audio.tension = 0.3;
    g.ui.banner("info", "Cold held", "Bring it in", 1.8);
    g.audio.sfx("checkpoint");
    tell("Stop at the Depot", "The rule is off: you may brake now");
    await m.reach(ring, { inVehicle: truck, stop: true });
    ring.remove();
    won(m);
    g.fx.burst(depot.x, 1.4, doorZ, PALETTE.cyan, 28);
    const kept = Math.round(clamp01(cold / 100) * 100);
    const bonus = Math.round(kept * 2) + (flew && at === 0 ? 100 : 0);
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(flew && at === 0 ? `Cold ${kept}%, in one run: +${money(bonus)}` : `Cold ${kept}%: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, kept > 70 ? "Still frozen solid. Nobody at the Depot will know it flew." : "Cold enough. Just. Nobody at the Depot will know it flew.", 3.6);
  },
};

/** What makes the truck a refrigerated one: a chiller on the box, a frost sign on each side and a cold strip of light. */
function dressTruck(st: Stage, truck: Vehicle) {
  const frost = picture(st, 128, 128, (c, w, h) => {
    c.fillStyle = "#0c2a4a";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#bfefff";
    c.lineWidth = 6;
    c.strokeRect(6, 6, w - 12, h - 12);
    c.translate(w / 2, h / 2);
    c.lineWidth = 7;
    c.lineCap = "round";
    // a snowflake: six arms, each with two barbs
    for (let k = 0; k < 6; k++) {
      c.rotate(Math.PI / 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -40);
      c.moveTo(0, -24);
      c.lineTo(-11, -35);
      c.moveTo(0, -24);
      c.lineTo(11, -35);
      c.stroke();
    }
  });
  const signGeo = st.keep(new THREE.PlaneGeometry(1.1, 1.1));
  const signMat = st.keep(new THREE.MeshStandardMaterial({ map: frost, emissive: "#ffffff", emissiveMap: frost, emissiveIntensity: 1.6, roughness: 0.6 }));
  const barGeo = st.keep(new THREE.BoxGeometry(0.05, 0.09, 4.8));
  const barMat = st.keep(new THREE.MeshBasicMaterial({ color: glow(PALETTE.cyan, 2.4) }));
  for (const side of [1, -1]) {
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(side * 1.232, 2.1, 0.85);
    sign.rotation.y = (side * Math.PI) / 2;
    st.add(sign, truck.root);
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set(side * 1.222, 1.12, -1);
    st.add(bar, truck.root);
  }
  const chiller = new THREE.Mesh(st.keep(new THREE.BoxGeometry(1.7, 0.42, 0.95)), st.keep(new THREE.MeshStandardMaterial({ color: "#dfe9f5", emissive: PALETTE.cyan, emissiveIntensity: 0.5, roughness: 0.5 })));
  chiller.position.set(0, 3.32, 0.9);
  chiller.castShadow = true;
  st.add(chiller, truck.root);
}

export default coldChain;
