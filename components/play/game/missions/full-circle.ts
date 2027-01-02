/**
 * Ticket 9, "Full Circle": the thrusters. Twelve rings of light wind up round the Studio's tower, from the pavement
 * to above its roof. The boots only fill again on something solid, so between every two rings there is a pad of hard
 * light on a beam: land on it and it carries Kit up to the height of the next ring while the fuel comes back. A fall
 * is caught by the last pad ridden. The last pad stops above the roof, with the whole city under it.
 */
import * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import { canvas2d } from "../draw";
import type { Game, InputApi, MissionDef } from "../types";
import { clamp, headingTo } from "../util";
import { glow, lend, mark, offDuty, recall, stage, won } from "./kit-a";
import { clearSpot, standOn } from "./lib";

const GIVER = WORDS.giver;
const RINGS = 12;
const PAD = 2.3;
const HOOP = 3.2;
/** how much a flight climbs from one pad to the next, and how fast a pad carries Kit up */
const HOP = 5.5;
const LIFT = 10;
/** where the first pad stops: one flight under the podium's roof */
const FIRST_TOP = 8;
/** seconds on the clock at the start, and what each ring adds */
const WINDOW = 32;
const PER_RING = 7;
const FLY: Record<InputApi["device"], string> = { keyboard: "Hold Space in the air to fly", gamepad: "Hold A in the air to fly", touch: "Hold Jump in the air to fly" };

interface Pad {
  x: number;
  z: number;
  /** where its top is now, where it waits and where it stops */
  y: number;
  low: number;
  high: number;
  solid: number;
  rising: boolean;
}
interface Hoop {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** How wide the tower is at each height: half its width along +X from its axis, from the top step down. */
function measure(g: Game, x0: number, z0: number, x1: number, z1: number) {
  const high = (x: number, z: number) => g.physics.support(x, z, 4000, 0);
  let top = 0;
  for (let z = z0 + 2; z <= z1 - 2; z += 2) for (let x = x0 + 2; x <= x1 - 2; x += 2) top = Math.max(top, high(x, z));
  // the axis: the middle of whatever reaches that height
  let ax0 = Infinity;
  let ax1 = -Infinity;
  let az0 = Infinity;
  let az1 = -Infinity;
  for (let z = z0 + 1; z <= z1 - 1; z += 1) {
    for (let x = x0 + 1; x <= x1 - 1; x += 1) {
      if (high(x, z) < top - 0.5) continue;
      ax0 = Math.min(ax0, x);
      ax1 = Math.max(ax1, x);
      az0 = Math.min(az0, z);
      az1 = Math.max(az1, z);
    }
  }
  const cx = top > 1 ? (ax0 + ax1) / 2 : (x0 + x1) / 2;
  const cz = top > 1 ? (az0 + az1) / 2 : (z0 + z1) / 2;
  const steps: { r: number; top: number }[] = [];
  let last = high(cx, cz);
  // only as far as the edge of its own plot: the tower next door is not part of this one
  for (let d = 0.25; cx + d <= x1; d += 0.25) {
    const h = high(cx + d, cz);
    if (h < last - 0.5) steps.push({ r: d - 0.125, top: last });
    last = h;
  }
  return {
    cx,
    cz,
    top,
    /** half the tower's width at this height: never less than a few metres, so that the spiral has a middle */
    radius(y: number) {
      let r = 6;
      for (const s of steps) if (s.top > y) r = Math.max(r, s.r);
      return r;
    },
  };
}

const fullCircle: MissionDef = {
  id: "full-circle",
  title: "Full Circle",
  kind: "climb",
  giver: GIVER,
  brief: "New boots. Twelve rings wind up round the Studio, over the roof. Don't look down.",
  at: "hq",
  needs: ["leap"],
  reward: 360,
  notes: ["p4"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    /** the pad Kit was last carried up by: -1 before the first */
    let home = from.stage === "pad" ? clamp(from.num("n", 0), 0, RINGS - 2) : -1;
    const resumed = home >= 0;
    offDuty(m);
    const hq = g.world.poi("hq");
    const lot = g.world.lots.find((l) => l.special === "hq");
    const tower = lot ? measure(g, lot.x0, lot.z0, lot.x1, lot.z1) : measure(g, hq.x - 24, hq.z - 50, hq.x + 24, hq.z - 2);
    const sinH = Math.sin(hq.heading);
    const cosH = Math.cos(hq.heading);

    /* where the pads stand: the first on the ground by the door, the rest an eighth of a turn apart round the tower */
    const spot = clearSpot(g, hq.x + cosH * 12 - sinH * 5.5, hq.z - sinH * 12 - cosH * 5.5, PAD, [
      [0, 0],
      [3, 0],
      [0, 2],
      [3, 3],
      [-26, 0],
    ]);
    const roof = Math.max(tower.top + 6, FIRST_TOP + (RINGS - 1) * (HOP + 3));
    const lift = (roof - FIRST_TOP - (RINGS - 1) * HOP) / (RINGS - 1);
    const pads: Pad[] = [];
    for (let i = 0; i < RINGS; i++) {
      const low = i === 0 ? 0.25 : FIRST_TOP + (i - 1) * (HOP + lift) + HOP;
      const high = i === 0 ? FIRST_TOP : low + lift;
      let x = spot.x;
      let z = spot.z;
      if (i > 0) {
        // the first of them is the corner nearest the door; the tower is square, so a corner is further out than a side
        const a = hq.heading + Math.PI / 4 + (i - 1) * (Math.PI / 4);
        const r = tower.radius(low - 0.5);
        const d = r / Math.max(Math.abs(Math.sin(a - hq.heading)), Math.abs(Math.cos(a - hq.heading))) + PAD + 0.8;
        x = tower.cx + Math.sin(a) * d;
        z = tower.cz + Math.cos(a) * d;
      }
      pads.push({ x, z, y: low, low, high, solid: 0, rising: false });
    }
    /** each ring hangs half-way to its pad, where a flight from the pad before is at its height */
    const hoops: Hoop[] = pads.map((p, i) => {
      if (i === 0) return { x: (hq.x + p.x) / 2, y: 2.5, z: (hq.z + p.z) / 2, heading: headingTo(hq.x, hq.z, p.x, p.z) };
      const q = pads[i - 1];
      return { x: (q.x + p.x) / 2, y: q.high + HOP + 1, z: (q.z + p.z) / 2, heading: headingTo(q.x, q.z, p.x, p.z) };
    });

    /* what it is all made of: five draw calls for the lot */
    const st = stage(m, true);
    const padGeo = st.keep(new THREE.CylinderGeometry(PAD, PAD * 0.82, 0.32, 6).translate(0, -0.16, 0));
    const decks = new THREE.InstancedMesh(padGeo, st.keep(new THREE.MeshStandardMaterial({ color: "#20244a", roughness: 0.45, metalness: 0.4, emissive: "#3a2f8a", emissiveIntensity: 0.5 })), RINGS);
    const rims = new THREE.InstancedMesh(st.keep(new THREE.TorusGeometry(PAD * 0.93, 0.085, 6, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 6)), st.keep(new THREE.MeshBasicMaterial()), RINGS);
    const [fade, c] = canvas2d(4, 64);
    const grad = c.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.25, "#5a5a5a");
    grad.addColorStop(1, "#000000");
    c.fillStyle = grad;
    c.fillRect(0, 0, 4, 64);
    const fadeMap = st.keep(new THREE.CanvasTexture(fade));
    const beams = new THREE.InstancedMesh(
      st.keep(new THREE.CylinderGeometry(PAD * 0.62, PAD * 0.5, 18, 18, 1, true).translate(0, -9.3, 0)),
      st.keep(new THREE.MeshBasicMaterial({ map: fadeMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })),
      RINGS,
    );
    const loops = new THREE.InstancedMesh(st.keep(new THREE.TorusGeometry(HOOP, 0.14, 8, 44)), st.keep(new THREE.MeshBasicMaterial({ fog: false })), RINGS);
    const halos = new THREE.InstancedMesh(
      st.keep(new THREE.TorusGeometry(HOOP, 0.5, 6, 44)),
      st.keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
      RINGS,
    );
    for (const mesh of [decks, rims, beams, loops, halos]) {
      // they stand from the street to above the roof: no one box to test against the view
      mesh.frustumCulled = false;
      st.add(mesh);
    }
    beams.renderOrder = 3;
    halos.renderOrder = 4;
    decks.castShadow = true;

    const cell = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const size = new THREE.Vector3();
    const where = new THREE.Vector3();
    const tint = new THREE.Color();
    const placePad = (i: number) => {
      const p = pads[i];
      cell.makeTranslation(p.x, p.y, p.z);
      decks.setMatrixAt(i, cell);
      rims.setMatrixAt(i, cell);
      beams.setMatrixAt(i, cell);
      decks.instanceMatrix.needsUpdate = rims.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
    };
    const placeHoop = (i: number, scale: number) => {
      const h = hoops[i];
      cell.compose(where.set(h.x, h.y, h.z), quat.setFromAxisAngle(up, h.heading), size.setScalar(scale));
      loops.setMatrixAt(i, cell);
      halos.setMatrixAt(i, cell);
      loops.instanceMatrix.needsUpdate = halos.instanceMatrix.needsUpdate = true;
    };
    /** Sets a pad on its beam at a height: the solid thing under Kit's feet is a column that ends there. */
    const setPad = (i: number, y: number) => {
      const p = pads[i];
      if (p.solid) st.unbox(p.solid);
      p.y = y;
      p.solid = st.post(p.x, p.z, PAD, y, "pad");
      placePad(i);
    };
    /** rings passed so far: the next one to fly through is ring "passed" */
    let passed = resumed ? home + 1 : 0;
    const paint = () => {
      for (let i = 0; i < RINGS; i++) {
        const state = i < passed ? 0 : i === passed ? 1 : 2;
        const ring = state === 0 ? PALETTE.green : state === 1 ? PALETTE.sun : PALETTE.violet;
        loops.setColorAt(i, glow(ring, state === 1 ? 3.2 : state === 0 ? 1.5 : 1.1, tint));
        halos.setColorAt(i, glow(ring, state === 1 ? 2 : 0.8, tint));
        // a pad is lit for the ring that leads to it
        const lit = i <= home ? 0 : i === passed || i === passed - 1 ? 1 : 2;
        const padTint = lit === 0 ? PALETTE.green : lit === 1 ? PALETTE.sun : PALETTE.violet;
        rims.setColorAt(i, glow(padTint, lit === 1 ? 3 : 1.4, tint));
        beams.setColorAt(i, glow(padTint, lit === 1 ? 0.55 : 0.28, tint));
      }
      for (const mesh of [loops, halos, rims, beams]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    // all of it stands before anything is waited for: after a failure Kit is put back on a pad, and it must be there
    for (let i = 0; i < RINGS; i++) {
      setPad(i, i <= home ? pads[i].high : pads[i].low);
      placeHoop(i, 1);
    }
    paint();

    // for whoever tries the ticket out by script: where everything is, and how far it has got
    if (g.debug) st.root.userData.course = { pads, hoops, state: () => ({ passed, home }) };

    const kit = g.player;
    const blip = m.blip(hoops[Math.min(passed, RINGS - 1)].x, hoops[Math.min(passed, RINGS - 1)].z, "target", "Next ring");
    const clock = m.countdown(resumed ? Math.max(from.num("t", 0), WINDOW - 6) : WINDOW + 10, { label: "Flight window", reason: "The flight window closed." });
    const tell = () => {
      m.progress("Rings", passed, RINGS);
      if (passed >= RINGS) m.objective("Land on the last pad", "Above the roof");
      else if (home >= passed - 1 && passed > 0) m.objective(`Fly through ring ${passed + 1} of ${RINGS}`, `${FLY[g.input.device]} · pads refill the boots`);
      else if (passed === 0) m.objective("Walk through the first ring", "Rings count in order: amber is next");
      else m.objective("Land on the pad", "It carries you up while the boots refill");
      const next = hoops[Math.min(passed, RINGS - 1)];
      const to = passed > home + 1 ? pads[Math.min(passed - 1, RINGS - 1)] : next;
      blip.x = to.x;
      blip.z = to.z;
    };
    tell();

    lend(m, "thrusters", "full-circle");
    if (!resumed) {
      void m.say(GIVER, "New boots. Hold jump in the air and they fly. They refill on anything solid.");
      // the way up, from the street: Kit is turned to the first ring meanwhile, and the view comes back behind it
      kit.heading = headingTo(hq.x, hq.z, pads[0].x, pads[0].z);
      await m.cutscene([{ from: [hq.x + sinH * 34 + cosH * 26, 2.2, hq.z + cosH * 34 - sinH * 26], to: [hq.x + sinH * 40 + cosH * 14, 9, hq.z + cosH * 40 - sinH * 14], look: [tower.cx, 14, tower.cz], lookTo: [tower.cx, tower.top * 0.62, tower.cz], seconds: 3, fov: 62 }]);
      g.ui.banner("unlock", "Thrusters fitted", FLY[g.input.device], 3.5);
    } else void m.say(GIVER, "Caught you. The pads remember where you were: carry on up.");

    /** Puts Kit back on the pad last ridden: what a fall costs is the seconds it took. */
    let toldAt = -99;
    const caught = (why: string) => {
      const p = pads[home];
      const next = hoops[Math.min(passed, RINGS - 1)];
      standOn(g, p.x, p.y, p.z, headingTo(p.x, p.z, next.x, next.z));
      g.post.flash(PALETTE.cyan, 0.35, 0.3);
      g.audio.sfx("zap", { rate: 1.4 });
      g.fx.burst(p.x, p.y + 1, p.z, PALETTE.cyan, 16);
      if (g.time - toldAt > 5) {
        toldAt = g.time;
        g.ui.toast(why, "bolt", 2.6);
      }
    };

    let done = false;
    let beat = 0;
    m.each((dt) => {
      const pos = kit.pos;
      beat += g.realDt;
      // the ring to fly through next breathes
      if (passed < RINGS) placeHoop(passed, 1 + Math.sin(beat * 4.2) * 0.05);

      // through the next ring: near its middle, whichever way Kit comes
      if (passed < RINGS) {
        const h = hoops[passed];
        if ((pos.x - h.x) ** 2 + (pos.y + 0.9 - h.y) ** 2 + (pos.z - h.z) ** 2 < (HOOP + 0.6) ** 2) {
          placeHoop(passed, 1);
          passed++;
          clock.add(PER_RING);
          g.audio.sfx("checkpoint", { rate: 0.8 + passed * 0.06 });
          g.fx.burst(h.x, h.y, h.z, PALETTE.sun, 24);
          g.post.flash(PALETTE.sun, 0.12, 0.15);
          paint();
          tell();
          if (passed === 2) void m.say(GIVER, "That's flying. Land on each pad: it lifts you while the boots refill.");
          else if (passed === 7) void m.say(GIVER, "Past half-way. The view gets better, and the excuses get thinner.");
          else if (passed === RINGS) void m.say(GIVER, "Last pad. Over the roof.");
        }
      }

      // pads: the one after the last ring passed takes Kit up; any other is not for standing on yet
      for (let i = home + 1; i < RINGS; i++) {
        const p = pads[i];
        if (p.rising) {
          // never more in one frame than Kit's feet can follow
          setPad(i, Math.min(p.high, p.y + Math.min(LIFT * dt, 0.4)));
          if ((g.frame & 3) === 0) g.fx.burst(p.x, p.y - 0.4, p.z, PALETTE.sun, 2);
          if (p.y >= p.high) {
            p.rising = false;
            home = i;
            paint();
            tell();
            g.audio.sfx("pickup", { rate: 1.2 });
            if (i === RINGS - 1) done = true;
            else if (i % 3 === 2) mark(m, "pad", { n: i, t: clock.seconds });
          }
          continue;
        }
        if (!kit.grounded || kit.mode !== "foot" || Math.abs(pos.y - p.y) > 0.4 || (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2 > (PAD + 0.1) ** 2) continue;
        if (i < passed) {
          p.rising = true;
          g.audio.sfx("boost", { volume: 0.7, rate: 1.3 });
          g.cam.shake(0.15);
        } else if (home >= 0) caught("Through the ring first");
      }

      // a fall: far below the pad last ridden, in the air or on whatever was down there
      if (home >= 0 && !done && pos.y < pads[home].y - 11) caught(`Caught by pad ${home + 1}`);
    });

    await m.until(() => done);
    const left = Math.floor(clock.seconds);
    clock.stop();
    won(m);
    m.objective("Above the roof");
    g.audio.sfx("chip");
    // hold it: round Kit in a slow quarter circle, with the city a long way under the pad
    const top = pads[RINGS - 1];
    const out = headingTo(tower.cx, tower.cz, top.x, top.z);
    const ox = Math.sin(out);
    const oz = Math.cos(out);
    const y = top.high;
    void m.say(GIVER, "There it is. The whole city, and every light in it still on.", 5);
    await m.cutscene([
      { from: [top.x + oz * 9 + ox * 3, y + 3.2, top.z - ox * 9 + oz * 3], to: [top.x + ox * 11, y + 5, top.z + oz * 11], look: [top.x, y + 1.2, top.z], seconds: 3.2, fov: 58 },
      { from: [top.x + ox * 11, y + 5, top.z + oz * 11], to: [top.x - oz * 9 + ox * 4, y + 7.5, top.z + ox * 9 + oz * 4], look: [top.x, y + 1.2, top.z], lookTo: [top.x - ox * 6, y - 6, top.z - oz * 6], seconds: 3.2, fov: 58 },
    ]);
    // a clean flight banks a lot of seconds: the bonus stops short of the ticket's own pay
    const bonus = Math.min(left, 60) * 4;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${left} s of the window left: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, "Full circle. The boots are yours now: the long way down is optional.", 3.4);
  },
};

export default fullCircle;
