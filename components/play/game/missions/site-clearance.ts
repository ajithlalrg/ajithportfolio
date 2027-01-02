/**
 * Ticket 13, "Site Clearance": the big truck and a dock yard full of dummy walls, crate stacks and sheds that are
 * there to be driven through. When enough of it is flat the crane lowers four letter blocks, and the truck's nose has
 * to push each one onto its own footing. When all four stand, the word lights up.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { Blip, MissionDef, Vehicle } from "../types";
import { clamp, clamp01, damp, seeded, turn } from "../util";
import { sturdy, won } from "./kit-a";
import { board, fence, fontsOf, glow, inCar, keepClear, lightBoxes, mark, offDuty, paint, picture, recall, stage, thinTraffic, type Boxes } from "./kit-b";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
/** how many pieces must be knocked flat, and how long there is to do it */
const TARGET = 100;
const WINDOW = 75;

/** Dummy walls: [x, z, heading of the wall's run, bricks along]. Three courses high. */
const WALLS: readonly [number, number, number, number][] = [
  [304, -40, 0, 6],
  [322, -40, 0, 6],
  [338, -40, 0, 6],
  [352, -24, 0, 6],
  [344, -9, Math.PI / 2, 6],
];
/** Pyramids of crates: three, two, one. [x, z, heading] */
const STACKS: readonly [number, number, number][] = [
  [296, -40, 0],
  [313, -40, 0.3],
  [330, -40, -0.2],
  [328, -24, 0],
  [340, -25, 0.5],
  [359, -3, 0.4],
  [330, 1, -0.3],
  [374, -30, 0],
  [374, 2, 0.2],
];
/** Sheds: four thin walls and a roof. [x, z, heading] */
const SHEDS: readonly [number, number, number][] = [
  [306, -24, 0],
  [351, -1, 0.3],
  [293.5, 4, 0],
  [374, -14, 0],
];
const TINTS = [PALETTE.sun, PALETTE.tomato, "#f3ead6", PALETTE.cyan, "#f3ead6", PALETTE.pink];

/** The word, its colours, where each block is lowered, and the footing it belongs on (they read from the north). */
const WORD = "SHIP";
const INKS = [PALETTE.pink, PALETTE.sun, PALETTE.cyan, "#3dff9c"];
const DROPS: readonly [number, number][] = [
  [334, -7],
  [356, -10],
  [345, 3],
  [372, -38],
];
const FOOT_Z = 20;
const FOOT_X = [355.5, 348, 340.5, 333];
const SIDE = 2.6;
const ROUND = 1.42;
/** how near its footing a block must come to be taken by it */
const TAKE = 1.25;
const FRICTION = 10;
/** the yard: a block that leaves it is lowered in again */
const YARD = { x0: 289, x1: 381, z0: -47, z1: 47 };

interface Block {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  yaw: number;
  yawRate: number;
  /** seconds it has been held against a wall with nobody pushing */
  stuck: number;
  locked: boolean;
  /** how brightly its letter burns, and what that is heading for */
  lit: number;
  want: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  blip: Blip | null;
  foot: THREE.Mesh;
}

const siteClearance: MissionDef = {
  id: "site-clearance",
  title: "Site Clearance",
  kind: "cargo",
  giver: GIVER,
  brief: "A yard of dummy walls has to go before the new sign goes up. Take the big truck.",
  at: "warehouse",
  needs: ["leap"],
  reward: 350,
  notes: ["p8"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const resumed = from.name !== "";
    const second = from.name === "blocks";
    let mask = second ? from.num("mask", 0) : 0;
    let bonus = second ? from.num("bonus", 0) : 0;

    const st = stage(m, true);
    const fonts = await fontsOf(g);
    offDuty(m);
    thinTraffic(m, 0.5);
    keepClear(m, 340, -10, 56);
    const rng = seeded(7713);

    const door = g.world.poi("warehouse");
    const truck = m.vehicle("truck", poseOf(door.x + 3.1, door.z - 13, Math.PI), { color: PALETTE.sun });
    // what a wall on the quay costs is seconds: the truck is the one thing in the yard that is not to be flattened
    sturdy(m, truck);
    const name = truck.spec.name;

    /* ------------------------------------------------------------ the dummy yard */

    // the quay is open to the water on three sides: a site fence keeps a truck that is not being gentle out of it
    fence(st, [
      [381.6, -46.4, 381.6, 46.4],
      [303, -46.6, 381.6, -46.6],
      [303, 46.6, 381.6, 46.6],
    ]);

    const boxes: Boxes = lightBoxes(m, st, 170, 5521);
    const tintOf = () => TINTS[Math.floor(rng() * TINTS.length)];
    for (const [x, z, heading, count] of WALLS) {
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      const colour = tintOf();
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < count; k++) {
          // every other course is half a brick along, as a wall is laid
          const s = (k - (count - 1) / 2) * 1.32 + (row % 2 ? 0.33 : -0.33);
          boxes.add(x + sin * s, row * 0.72, z + cos * s, 0.56, 0.7, 1.3, heading, row === 1 ? "#f3ead6" : colour);
        }
      }
    }
    for (const [x, z, heading] of STACKS) {
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      let row = 0;
      for (const count of [3, 2, 1]) {
        for (let k = 0; k < count; k++) {
          const s = (k - (count - 1) / 2) * 1.16;
          boxes.add(x + cos * s, row * 1.1, z - sin * s, 1.08, 1.08, 1.08, heading + (rng() - 0.5) * 0.2, tintOf());
        }
        row++;
      }
    }
    for (const [x, z, heading] of SHEDS) {
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      const colour = tintOf();
      const half = 1.3;
      boxes.add(x + sin * half, 0, z + cos * half, 2.74, 2.3, 0.14, heading, colour);
      boxes.add(x - sin * half, 0, z - cos * half, 2.74, 2.3, 0.14, heading, colour);
      boxes.add(x + cos * half, 0, z - sin * half, 0.14, 2.3, 2.74, heading, colour);
      boxes.add(x - cos * half, 0, z + sin * half, 0.14, 2.3, 2.74, heading, colour);
      boxes.add(x, 2.3, z, 3.1, 0.14, 3.1, heading, "#2a2f48");
    }

    /* -------------------------------------------------------- the letter blocks */

    const cube = st.keep(new THREE.BoxGeometry(SIDE, SIDE, SIDE));
    const blocks: Block[] = [];
    for (let i = 0; i < WORD.length; i++) {
      const ink = INKS[i];
      const face = picture(st, 256, 256, (c, w, h) => {
        c.fillStyle = PALETTE.ink;
        c.fillRect(0, 0, w, h);
        // a chamfered frame in the letter's colour
        c.strokeStyle = ink;
        c.lineWidth = 14;
        c.beginPath();
        c.moveTo(44, 18);
        c.lineTo(w - 18, 18);
        c.lineTo(w - 18, h - 44);
        c.lineTo(w - 44, h - 18);
        c.lineTo(18, h - 18);
        c.lineTo(18, 44);
        c.closePath();
        c.stroke();
        c.fillStyle = ink;
        c.font = `800 190px ${fonts.display}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(WORD[i], w / 2, h / 2 + 12);
      });
      const mat = st.keep(new THREE.MeshStandardMaterial({ map: face, emissive: "#ffffff", emissiveMap: face, emissiveIntensity: 0.35, roughness: 0.55, metalness: 0.1 }));
      const mesh = new THREE.Mesh(cube, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.name = `letter ${WORD[i]}`;
      st.add(mesh);
      // the footing: the same letter on the ground, amber until its block stands on it
      const ground = picture(st, 128, 128, (c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.strokeStyle = "#ffffff";
        c.lineWidth = 10;
        c.setLineDash([22, 10]);
        c.strokeRect(9, 9, w - 18, h - 18);
        c.setLineDash([]);
        c.fillStyle = "rgba(255,255,255,0.16)";
        c.fillRect(14, 14, w - 28, h - 28);
        c.fillStyle = "#ffffff";
        c.font = `800 84px ${fonts.display}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(WORD[i], w / 2, h / 2 + 6);
      });
      // it reads from the north, where the truck works
      const foot = paint(st, FOOT_X[i], FOOT_Z, 0, 3.6, 3.6, { map: ground, color: PALETTE.sun, strength: 1.5 });
      foot.visible = false;
      blocks.push({ x: DROPS[i][0], z: DROPS[i][1], y: 0, vx: 0, vz: 0, vy: 0, yaw: 0, yawRate: 0, stuck: 0, locked: false, lit: 0.35, want: 0.35, mesh, mat, blip: null, foot });
    }
    const placed = () => blocks.reduce((k, b) => k + (b.locked ? 1 : 0), 0);

    const lock = (i: number, quiet = false) => {
      const b = blocks[i];
      b.locked = true;
      b.x = FOOT_X[i];
      b.z = FOOT_Z;
      b.vx = b.vz = b.yawRate = 0;
      b.yaw = Math.round(b.yaw / (Math.PI / 2)) * (Math.PI / 2);
      b.want = 0.9;
      (b.foot.material as THREE.MeshBasicMaterial).color.copy(glow(PALETTE.cyan, 1.6));
      b.blip?.remove();
      b.blip = null;
      st.box(b.x - SIDE / 2, b.z - SIDE / 2, b.x + SIDE / 2, b.z + SIDE / 2, SIDE, "wall");
      mask |= 1 << i;
      if (quiet) return;
      g.audio.sfx("checkpoint", { rate: 0.9 + placed() * 0.1 });
      g.fx.burst(b.x, 1.4, b.z, PALETTE.cyan, 26);
      g.fx.dust(b.x, b.z, 10);
    };
    /** The crane lowers a block in: from high up, onto its own spot. */
    const lower = (i: number, height = 15) => {
      const b = blocks[i];
      b.x = DROPS[i][0];
      b.z = DROPS[i][1];
      b.y = height;
      b.vx = b.vz = b.vy = b.yawRate = 0;
      b.stuck = 0;
      b.mesh.visible = true;
      b.foot.visible = true;
    };

    const local = { ahead: 0, left: 0 };
    const probe = { x: 0, z: 0 };
    let active = false;
    /** The truck's body against one block: the block is moved out of it and takes its speed. */
    const shove = (b: Block, v: Vehicle, dt: number) => {
      const halfL = v.spec.length / 2;
      const halfW = v.spec.width / 2;
      inCar(v, b.x, b.z, local);
      const ca = clamp(local.ahead, -halfL, halfL);
      const cl = clamp(local.left, -halfW, halfW);
      let da = local.ahead - ca;
      let dl = local.left - cl;
      let d = Math.hypot(da, dl);
      if (d >= ROUND) return false;
      if (d < 0.001) {
        // its middle is inside the body: out by the nose or the tail, whichever is nearer
        da = local.ahead >= 0 ? 1 : -1;
        dl = 0;
        d = 0.001;
      } else {
        da /= d;
        dl /= d;
      }
      const sin = Math.sin(v.heading);
      const cos = Math.cos(v.heading);
      const nx = da * sin + dl * cos;
      const nz = da * cos - dl * sin;
      const depth = ROUND - d;
      const closing = (v.vx - b.vx) * nx + (v.vz - b.vz) * nz;
      b.x += nx * depth;
      b.z += nz * depth;
      if (closing > 0) {
        if (closing > 3.5) {
          // a real blow: the two share the speed, and the truck feels it
          const share = v.spec.mass / (v.spec.mass + 3.2);
          v.vx -= nx * closing * (1 - share);
          v.vz -= nz * closing * (1 - share);
          b.vx += nx * closing * share * 1.05;
          b.vz += nz * closing * share * 1.05;
          g.fx.sparks(b.x - nx * ROUND, 0.9, b.z - nz * ROUND, nx, nz, 8);
          g.events.emit("prop:hit", { kind: "crate", x: b.x, z: b.z, by: v });
        } else {
          b.vx += nx * closing;
          b.vz += nz * closing;
        }
        // caught off its middle, it turns
        b.yawRate += clamp((local.left / halfW) * closing * 0.4 * Math.sign(local.ahead), -1.2, 1.2) * dt;
        // the flat of the nose cradles it: it drifts towards the middle, so that a push can be steered
        if (da > 0.7) {
          const ease = clamp(-local.left, -1, 1) * 1.6 * dt;
          b.x += cos * ease;
          b.z -= sin * ease;
        }
        // pushing is work: the truck cannot run away with it
        const speed = Math.hypot(v.vx, v.vz);
        if (speed > 7) {
          const k = Math.exp(-2.2 * dt);
          v.vx *= k;
          v.vz *= k;
        }
      }
      return true;
    };

    const step = (b: Block, i: number, dt: number) => {
      if (!b.mesh.visible) return;
      if (b.y > 0 || b.vy !== 0) {
        // coming down on the crane's hook: a fall with a thud at the end
        b.vy -= 30 * dt;
        b.y += b.vy * dt;
        if (b.y <= 0) {
          b.y = 0;
          b.vy = 0;
          g.fx.dust(b.x, b.z, 16);
          g.audio.sfx("land", { x: b.x, z: b.z, volume: 1 });
          if (Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z) < 60) g.cam.shake(0.35);
        }
      } else if (!b.locked) {
        const v = g.player.vehicle;
        let pushed = false;
        if (v) pushed = shove(b, v, dt);
        const speed = Math.hypot(b.vx, b.vz);
        if (speed > 0.01) {
          const slow = Math.max(0, speed - FRICTION * dt) / speed;
          b.vx *= slow;
          b.vz *= slow;
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          if (speed > 2 && rng() < dt * 14) g.fx.dust(b.x - (b.vx / speed) * 1.2, b.z - (b.vz / speed) * 1.2, 2);
        }
        b.yaw += b.yawRate * dt;
        b.yawRate *= Math.exp(-4 * dt);
        // the other blocks are in the way
        for (const o of blocks) {
          if (o === b || !o.mesh.visible || o.y > SIDE) continue;
          const dx = b.x - o.x;
          const dz = b.z - o.z;
          const d = Math.hypot(dx, dz);
          if (d >= ROUND * 2 || d < 0.001) continue;
          const nx = dx / d;
          const nz = dz / d;
          const depth = ROUND * 2 - d;
          if (o.locked) {
            b.x += nx * depth;
            b.z += nz * depth;
            const into = b.vx * nx + b.vz * nz;
            if (into < 0) {
              b.vx -= into * nx;
              b.vz -= into * nz;
            }
          } else {
            b.x += nx * depth * 0.5;
            b.z += nz * depth * 0.5;
            o.x -= nx * depth * 0.5;
            o.z -= nz * depth * 0.5;
            const into = (b.vx - o.vx) * nx + (b.vz - o.vz) * nz;
            if (into < 0) {
              b.vx -= into * nx * 0.5;
              b.vz -= into * nz * 0.5;
              o.vx += into * nx * 0.5;
              o.vz += into * nz * 0.5;
            }
          }
        }
        // and so is everything that stands on the dock
        probe.x = b.x;
        probe.z = b.z;
        const wall = g.physics.resolve(probe, SIDE / 2, 0, 0.3);
        if (wall) {
          b.x = probe.x;
          b.z = probe.z;
          const into = b.vx * wall.nx + b.vz * wall.nz;
          if (into < 0) {
            b.vx -= into * wall.nx;
            b.vz -= into * wall.nz;
          }
          // held against a wall, the truck cannot drive through it either
          if (v && pushed) {
            inCar(v, b.x, b.z, local);
            const halfL = v.spec.length / 2;
            const halfW = v.spec.width / 2;
            const da = local.ahead - clamp(local.ahead, -halfL, halfL);
            const dl = local.left - clamp(local.left, -halfW, halfW);
            const d = Math.hypot(da, dl);
            if (d < ROUND && d > 0.001) {
              const sin = Math.sin(v.heading);
              const cos = Math.cos(v.heading);
              const nx = (da * sin + dl * cos) / d;
              const nz = (da * cos - dl * sin) / d;
              v.x -= nx * (ROUND - d);
              v.z -= nz * (ROUND - d);
              const vn = v.vx * nx + v.vz * nz;
              if (vn > 0) {
                v.vx -= vn * nx;
                v.vz -= vn * nz;
              }
            }
          }
          b.stuck += pushed ? dt * 0.4 : dt;
        } else b.stuck = Math.max(0, b.stuck - dt * 2);
        const out = b.x < YARD.x0 || b.x > YARD.x1 || b.z < YARD.z0 || b.z > YARD.z1 || g.world.isWater(b.x, b.z);
        if (out || b.stuck > 2.6) {
          // out of reach: the crane picks it up and sets it down again where it first stood
          g.fx.burst(b.x, 1.4, b.z, INKS[i], 14);
          lower(i, 9);
          if (st.live) g.ui.toast("The crane put a block back", "info", 2.5);
        } else if (active && Math.hypot(b.x - FOOT_X[i], b.z - FOOT_Z) < TAKE && speed < 9) lock(i);
      } else {
        // on its footing: it slides the last of the way and squares itself up
        b.x = damp(b.x, FOOT_X[i], 10, dt);
        b.z = damp(b.z, FOOT_Z, 10, dt);
      }
      b.lit = damp(b.lit, b.want, 6, dt);
      b.mat.emissiveIntensity = b.lit;
      b.mesh.position.set(b.x, b.y + SIDE / 2, b.z);
      b.mesh.rotation.y = b.locked ? b.mesh.rotation.y + turn(b.mesh.rotation.y, b.yaw) * clamp01(dt * 10) : b.yaw;
      if (b.blip) {
        b.blip.x = b.x;
        b.blip.z = b.z;
      }
    };
    st.each((dt) => {
      if (dt <= 0) return;
      for (let i = 0; i < blocks.length; i++) step(blocks[i], i, dt);
      // on foot a block is simply in the way
      const p = g.player;
      if (p.mode !== "foot") return;
      for (const b of blocks) {
        if (!b.mesh.visible || b.y > 2) continue;
        const dx = p.pos.x - b.x;
        const dz = p.pos.z - b.z;
        const d = Math.hypot(dx, dz);
        const reach = SIDE / 2 + 0.45;
        if (d >= reach || d < 0.001 || p.pos.y > SIDE - 0.3) continue;
        p.pos.x += (dx / d) * (reach - d);
        p.pos.z += (dz / d) * (reach - d);
      }
    });

    /* ------------------------------------------------------------------ part one */

    if (!resumed) {
      void m.say(GIVER, "The old yard has to go before the new sign goes up. The big truck is by the door.");
      await board(m, truck);
      mark(m, "yard");
    }
    const ride = rideObjective(m, truck, `Get back in the ${name}`);

    if (!second) {
      void m.say(GIVER, "Everything in that yard is a dummy. Drive through all of it. Do not be gentle.");
      ride.set("Flatten the dummy yard", `Drive through the walls, stacks and sheds · ${hint(g, "boost")}`);
      const clock = m.countdown(WINDOW, { label: "Clearance window", reason: "The yard was still standing when the window closed." });
      const ring = m.marker(320, -24, { radius: 7, color: PALETTE.sun, label: "The yard" });
      let told = 0;
      boxes.onKnock = (_i, x, z) => {
        const n = boxes.knocked;
        m.progress("Flattened", Math.min(n, TARGET), TARGET);
        if (n === 1) ring.remove();
        if (n % 20 === 0 && n > told && n < TARGET) {
          told = n;
          g.ui.banner("stunt", ["Timber", "Flattened", "Levelled", "Clean sweep"][Math.min(3, n / 20 - 1)], `${n} of ${TARGET}`, 1.6);
          g.fx.burst(x, 2, z, PALETTE.sun, 16);
        }
      };
      m.progress("Flattened", 0, TARGET);
      await m.until(() => boxes.knocked >= TARGET);
      const left = Math.floor(clock.seconds);
      clock.stop();
      ring.remove();
      bonus = left * 2;
      g.audio.sfx("checkpoint");
      g.ui.banner("info", "Yard cleared", left > 0 ? `${left} s to spare` : undefined, 2);
      // whatever is flattened from here on is for fun, and for a little more
      boxes.onKnock = () => {
        bonus += 2;
      };
    } else boxes.onKnock = null;

    /* ------------------------------------------------------------------ part two */

    const eye = new THREE.Vector3(344, 3, -2);
    const intro = second
      ? null
      : m.cutscene([
          { from: [352, 11, -34], to: [347, 7.5, -26], look: [345, 2.5, 0], seconds: 3, fov: 46 },
          { from: [344.5, 2.6, 4], to: [344.5, 4.2, 8], look: [344.5, 0.4, FOOT_Z], seconds: 1.8, fov: 50 },
        ]);
    for (let i = 0; i < blocks.length; i++) {
      if (mask & (1 << i)) {
        blocks[i].mesh.visible = true;
        blocks[i].foot.visible = true;
        lock(i, true);
        blocks[i].yaw = 0;
        continue;
      }
      // one after another, so that each lands with its own thud
      lower(i, second ? 6 : 14 + i * 7);
      blocks[i].blip = m.blip(blocks[i].x, blocks[i].z, "target", `Block ${WORD[i]}`);
    }
    if (intro) {
      void m.say(GIVER, "Now the sign. Four letters, four footings. Nose them in. Gently, this time.", 4.4);
      await intro;
    } else void m.say(GIVER, "The letters are where the crane left them. Nose them onto their footings.");
    active = true;
    mark(m, "blocks", { mask, bonus });
    m.progress("Letters placed", placed(), WORD.length);
    const watch = m.stopwatch("Sign");
    ride.set("Push each letter onto its own footing", "Each footing shows its letter · a slow push steers best");
    let said = 0;
    m.each(() => {
      const k = placed();
      if (k === said) return;
      said = k;
      m.progress("Letters placed", k, WORD.length);
      if (k < WORD.length) mark(m, "blocks", { mask, bonus });
      if (k === 1) void m.say(GIVER, "That's one. A slow push goes straighter than a fast one.");
      else if (k === 3) void m.say(GIVER, "One letter to go. I can nearly read it from here.");
    });
    await m.until(() => placed() === WORD.length);
    const took = watch.seconds;
    watch.stop();

    /* -------------------------------------------------------- the word lights up */

    won(m);
    ride.set("Read the sign");
    // the truck backs off for the reveal, so that nothing stands between the camera and the word
    if (g.player.vehicle === truck) truck.teleport(344.5, FOOT_Z - 25, 0);
    const show = m.cutscene([{ from: [341, 2.2, FOOT_Z - 15.5], to: [348, 4.6, FOOT_Z - 17.5], look: () => eye.set(344.5, 1.7, FOOT_Z), seconds: 4.2, fov: 62 }]);
    show.catch(() => {});
    for (let i = 0; i < blocks.length; i++) {
      blocks[i].want = 2.8;
      g.audio.sfx("zap", { rate: 0.8 + i * 0.15 });
      g.fx.burst(blocks[i].x, SIDE + 0.6, blocks[i].z, INKS[i], 24);
      await m.wait(0.32);
    }
    for (let k = 0; k < 4; k++) g.fx.fireworks(326 + k * 12, FOOT_Z + 22 + (k % 2) * 6, 1);
    const quick = took < 75 ? 100 : took < 110 ? 50 : 0;
    const extra = bonus + quick;
    if (extra > 0) {
      g.wallet.add(extra, "bonus");
      g.ui.toast(quick > 0 ? `A tidy site, and quick with the sign: +${money(extra)}` : `A tidy site: +${money(extra)}`, "cash", 5);
    }
    await m.say(GIVER, "There it is. Four letters. It is the whole job, really.", 3.6);
  },
};

export default siteClearance;
