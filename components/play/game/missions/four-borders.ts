/**
 * Ticket 12, "Four Borders": three laps of Circuit Island against three rivals. The lap crosses four borders, each with
 * its own colours and its own rule for the road: drifts of sand that drag, a chicane of cones that cost Overclock when
 * they fall, a strip of pads that give Overclock away, and a pit lane every car has to drive through at the end of
 * lap one, where two seconds at a standstill buy a full tank and a repair.
 */
import * as THREE from "three";
import { mid } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { Driver, MissionDef, Vehicle } from "../types";
import { clamp, clamp01 } from "../util";
import { arch, fence, fontsOf, glow, keepClear, mark, offDuty, paint, picture, recall, stage, thinTraffic, type Arch } from "./kit-b";
import { sturdy, won } from "./kit-a";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
const BOOST = WORDS.boost;

/** the four roads of the circuit, by their middles, and where the line is painted on the south one */
const WEST = mid(54);
const EAST = mid(70);
const NORTH = mid(5);
const SOUTH = mid(10);
const LINE_X = 296;
const LAP = 2 * (EAST - WEST) + 2 * (SOUTH - NORTH);
const LAPS = 3;
/** half the width of the road */
const HALF = 7;

/** the pit lane, on the paddock side of the south straight: where it leaves the road, its box, and where it comes back */
const PIT_Z = SOUTH - 19;
const PIT_IN = 322;
const PIT_OUT = 412;
const BOX_X = 364;
const SHUT_X = 350;
const SERVICE = 2;

const E = Math.PI / 2;
/** the grid, east of where the pit lane comes back: three rivals, then Kit */
const GRID: [number, number][] = [
  [446, SOUTH - 3.4],
  [440, SOUTH + 3.4],
  [434, SOUTH - 3.4],
  [428, SOUTH + 3.4],
];
const RIVALS: { name: string; color: string; aggression: number }[] = [
  { name: "Magenta", color: PALETTE.pink, aggression: 0.9 },
  { name: "Cyan", color: PALETTE.cyan, aggression: 0.8 },
  { name: "Lime", color: "#7dff6a", aggression: 0.7 },
];

/** drifts of sand on the east side: each covers a little over half of the road, on alternate sides. [x, z] of the middle */
const DRIFTS: [number, number][] = [
  [EAST - 3.1, SOUTH - 24],
  [EAST + 3.1, SOUTH - 40],
  [EAST - 3.1, SOUTH - 56],
];
const DRIFT_W = 7.4;
const DRIFT_L = 9;
/** the chicane on the north straight: walls of cones from alternate sides. [x, z of the first cone, z of the last] */
const CHICANE: [number, number, number][] = [
  [420, NORTH - 6.6, NORTH + 1.4],
  [388, NORTH + 6.6, NORTH - 1.4],
  [356, NORTH - 6.6, NORTH + 1.4],
];
/** the pads on the west side: [x, z] of the middle */
const PADS: [number, number][] = [
  [WEST + 3, NORTH + 22],
  [WEST - 3, NORTH + 40],
  [WEST + 3, NORTH + 58],
];
const PAD_W = 5;
const PAD_L = 9;

interface Racer {
  v: Vehicle;
  name: string;
  /** where it is round the lap, and how far it still has to go */
  s: number;
  togo: number;
  done: boolean;
  driver: Driver | null;
  base: number;
  pitted: boolean;
  kicked: number;
}

/** How far round the lap a place is, counted from the line, and how far from the middle of the road. */
function lapAt(x: number, z: number, out: { s: number; off: number }) {
  let best = Infinity;
  const leg = (ax: number, az: number, bx: number, bz: number, from: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (len * len), 0, 1);
    const off = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (off < best) {
      best = off;
      out.s = from + t * len;
      out.off = off;
    }
  };
  leg(LINE_X, SOUTH, EAST, SOUTH, 0);
  leg(EAST, SOUTH, EAST, NORTH, EAST - LINE_X);
  leg(EAST, NORTH, WEST, NORTH, EAST - LINE_X + SOUTH - NORTH);
  leg(WEST, NORTH, WEST, SOUTH, 2 * EAST - LINE_X - WEST + SOUTH - NORTH);
  leg(WEST, SOUTH, LINE_X, SOUTH, LAP - (LINE_X - WEST));
  return out;
}

const fourBorders: MissionDef = {
  id: "four-borders",
  title: "Four Borders",
  kind: "race",
  giver: GIVER,
  brief: "Three laps, three rivals, four borders, and every border has its own rule. Win it.",
  at: "circuit",
  needs: ["leap"],
  reward: 300,
  notes: ["p7"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    /** the lap to start with: after a failure, the one that was being driven */
    const begun = from.name === "lap" ? clamp(Math.round(from.num("n", 2)), 2, LAPS) : 1;
    const second = begun > 1;
    const st = stage(m);
    const fonts = await fontsOf(g);
    offDuty(m);
    thinTraffic(m, 0.4);
    keepClear(m, (WEST + EAST) / 2, (NORTH + SOUTH) / 2, 190);
    g.traffic.clear((WEST + EAST) / 2, (NORTH + SOUTH) / 2, 190);

    // Traffic Control still sends its patrols past while it is off duty: none of them drives on the course
    m.each(() => {
      for (let i = g.vehicles.all.length - 1; i >= 0; i--) {
        const v = g.vehicles.all[i];
        if (!v.tags.has("police") || v.tags.has("mission") || v === g.player.vehicle) continue;
        if (Math.hypot(v.x - (WEST + EAST) / 2, v.z - (NORTH + SOUTH) / 2) < 190 && Math.hypot(v.x - g.player.pos.x, v.z - g.player.pos.z) > 45) v.remove();
      }
    });

    /* ------------------------------------------------------------------ the cars */

    // on a second try from the line, the rivals that were ahead stand ahead again, and the others behind
    const was = second ? clamp(Math.round(from.num("rank", 4)), 1, 4) : 4;
    const slots: [number, number][] = second
      ? RIVALS.map((_, i): [number, number] => (i < was - 1 ? [LINE_X + 11 * (was - 1 - i), SOUTH + (i % 2 ? 3.4 : -3.4)] : [LINE_X - 10 * (i - was + 2), SOUTH + (i % 2 ? 3.4 : -3.4)]))
      : GRID.slice(0, 3);
    const mine: [number, number] = second ? [LINE_X + 1, SOUTH + 3.4] : GRID[3];
    // Kit's car is made first: it is the one the ticket gives back after a failure
    const car = m.vehicle("sports", poseOf(mine[0], mine[1], E), { color: PALETTE.sun });
    // a race is lost by losing time: a wall costs that, not the car
    sturdy(m, car);
    const probe = { s: 0, off: 0 };
    const racer = (v: Vehicle, name: string, base: number): Racer => {
      lapAt(v.x, v.z, probe);
      // the first lap is the part of one that lies between the grid and the line
      const togo = (LAPS - begun + 1) * LAP - (second && probe.s > LAP / 2 ? probe.s - LAP : probe.s);
      return { v, name, s: probe.s, togo, done: false, driver: null, base, pitted: false, kicked: 0 };
    };
    const kit = racer(car, WORDS.hero, 0);
    const rivals = RIVALS.map((r, i) => {
      const v = m.vehicle("sports", poseOf(slots[i][0], slots[i][1], E), { color: r.color, tags: ["rival"] });
      v.controls.handbrake = true;
      return racer(v, r.name, r.aggression);
    });
    const all = [kit, ...rivals];
    if (g.player.vehicle !== car) g.player.enter(car, true);
    car.boostTank = second ? clamp01(from.num("tank", 100) / 100) : 1;

    /* --------------------------------------------------------------- the borders */

    // one: sand, on the east side
    const sand = picture(st, 128, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = "#f1cf8a";
      c.beginPath();
      c.ellipse(w / 2, h / 2, w * 0.47, h * 0.47, 0, 0, Math.PI * 2);
      c.fill();
      // ripples, as wind leaves them
      c.strokeStyle = "rgba(150,104,40,0.55)";
      c.lineWidth = 3;
      for (let y = 22; y < h - 14; y += 13) {
        c.beginPath();
        for (let x = 14; x <= w - 14; x += 6) c.lineTo(x, y + Math.sin(x * 0.11 + y) * 3.2);
        c.stroke();
      }
    });
    for (const [x, z] of DRIFTS) paint(st, x, z, Math.PI, DRIFT_W, DRIFT_L, { map: sand, color: "#ffffff", strength: 0.95, opacity: 0.96 });
    const gates: { arch: Arch; s: number; name: string; rule: string }[] = [];
    const border = (x: number, z: number, heading: number, a: string, b: string, name: string, rule: string) => {
      lapAt(x, z, probe);
      gates.push({ arch: arch(st, fonts, x, z, heading, HALF * 2 + 3.4, a, b, name), s: probe.s, name, rule });
    };
    border(EAST, SOUTH - 14, Math.PI, PALETTE.sun, "#7a4a12", "Sand", "The drifts drag: weave between them");

    // two: cones, on the north straight
    const cones: [number, number][] = [];
    const layCones = () => {
      for (const [x, z] of cones) g.props.remove?.(x, z, 0.7);
      cones.length = 0;
      for (const [x, a, b] of CHICANE) {
        const n = Math.round(Math.abs(b - a) / 1.6);
        for (let k = 0; k <= n; k++) {
          const z = a + ((b - a) * k) / n;
          g.props.add("cone", x, z, 0);
          cones.push([x, z]);
        }
      }
    };
    layCones();
    m.onEnd(() => {
      for (const [x, z] of cones) g.props.remove?.(x, z, 0.7);
      // a cone that was knocked lies somewhere else by now
      for (const [x, a, b] of CHICANE) g.props.remove?.(x, (a + b) / 2, 14);
    });
    border(EAST - 38, NORTH, -E, PALETTE.pink, "#ffffff", "Cones", `Every cone that falls costs ${BOOST}`);

    // three: pads, on the west side
    const chevrons = picture(st, 64, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = "#ffffff";
      c.lineWidth = 9;
      for (const y of [46, 22]) {
        c.beginPath();
        c.moveTo(8, y + 12);
        c.lineTo(w / 2, y - 10);
        c.lineTo(w - 8, y + 12);
        c.stroke();
      }
    });
    chevrons.wrapS = chevrons.wrapT = THREE.RepeatWrapping;
    chevrons.repeat.set(1, 2);
    for (const [x, z] of PADS) paint(st, x, z, 0, PAD_W, PAD_L, { map: chevrons, color: PALETTE.cyan, strength: 2.3 });
    st.each((dt) => {
      chevrons.offset.y = (chevrons.offset.y + dt * 1.8) % 1;
    });
    border(WEST, NORTH + 10, 0, PALETTE.cyan, PALETTE.ink, BOOST, `The pads give ${BOOST} away: hit all three`);

    // four: the pit lane. The straight is shut beside it, so every car that ends lap one goes through
    border(LINE_X + 12, SOUTH, E, "#3dff9c", PALETTE.ink, "Pit", `Pit lane: ${SERVICE} s at a stop in the box is a full tank. Your call`);
    fence(st, [[SHUT_X, SOUTH - HALF - 2.4, SHUT_X, SOUTH + HALF + 1.2]], "#3dff9c", PALETTE.ink);
    const arrow = picture(st, 128, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = "#ffffff";
      // a fat arrow that points up the picture
      c.beginPath();
      c.moveTo(w / 2, 4);
      c.lineTo(w - 22, 34);
      c.lineTo(w / 2 + 16, 34);
      c.lineTo(w / 2 + 16, h - 4);
      c.lineTo(w / 2 - 16, h - 4);
      c.lineTo(w / 2 - 16, 34);
      c.lineTo(22, 34);
      c.closePath();
      c.fill();
    });
    // arrows on the road that lean into the lane, and along it
    for (let k = 0; k < 3; k++) paint(st, PIT_IN - 4 + k * 8, SOUTH + 2 - k * 4.2, E + 0.75, 3.4, 5, { map: arrow, color: "#3dff9c", strength: 2 });
    for (const x of [BOX_X - 16, BOX_X + 16]) paint(st, x, PIT_Z, E, 3, 4.4, { map: arrow, color: "#3dff9c", strength: 1.6 });
    const boxSign = picture(st, 256, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = "#ffffff";
      c.lineWidth = 10;
      c.strokeRect(8, 8, w - 16, h - 16);
      c.fillStyle = "#ffffff";
      c.font = `800 76px ${fonts.display}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("PIT", w / 2, h / 2 + 5);
    });
    const boxPaint = paint(st, BOX_X, PIT_Z, Math.PI, 11, 5.5, { map: boxSign, color: "#3dff9c", strength: 1.8 });
    const boxMat = boxPaint.material as THREE.MeshBasicMaterial;

    // the lights over the grid: three reds, then green
    const lampGeo = st.keep(new THREE.SphereGeometry(0.42, 12, 8));
    const lamps: THREE.MeshBasicMaterial[] = [];
    const gantry = arch(st, fonts, GRID[0][0] + 9, SOUTH, E, HALF * 2 + 3.4, PALETTE.ink, "#ffffff", "Grid", { height: 6.8 });
    for (let k = 0; k < 3; k++) {
      const mat = st.keep(new THREE.MeshBasicMaterial({ color: "#2a0a10" }));
      lamps.push(mat);
      const lamp = new THREE.Mesh(lampGeo, mat);
      lamp.position.set((k - 1) * 1.5, 5.6, -0.2);
      gantry.group.add(lamp);
    }
    const lampsTo = (lit: number, hex: string) => {
      for (let k = 0; k < lamps.length; k++) glow(k < lit ? hex : "#2a0a10", k < lit ? 3 : 1, lamps[k].color);
    };

    /* ------------------------------------------------------------------ the start */

    const lane: { x: number; z: number }[] = [];
    const via = (x: number, z: number) => lane.push({ x, z });
    // the line the rivals drive: the road, and the pit lane where the straight is shut
    via(LINE_X + 4, SOUTH);
    via(PIT_IN, SOUTH - 2);
    via(PIT_IN + 12, PIT_Z + 7);
    via(PIT_IN + 22, PIT_Z);
    via(BOX_X, PIT_Z);
    via(PIT_OUT - 24, PIT_Z);
    via(PIT_OUT - 12, PIT_Z + 7);
    via(PIT_OUT + 2, SOUTH - 2);
    via(450, SOUTH);
    via(EAST - 14, SOUTH);
    via(EAST, SOUTH - 14);
    via(EAST, NORTH + 14);
    via(EAST - 14, NORTH);
    via(WEST + 14, NORTH);
    via(WEST, NORTH + 14);
    via(WEST, SOUTH - 14);
    via(WEST + 14, SOUTH);

    if (!second) {
      void m.say(GIVER, "Three laps, three rivals, four borders. Each border has its own rule.");
      m.objective("On the grid", "Fourth of four: the only way is up");
      await m.cutscene([
        { from: [GRID[0][0] + 16, 1.5, SOUTH - 5.5], to: [GRID[3][0] - 7, 2.6, SOUTH + 7.5], look: [GRID[1][0], 0.8, SOUTH], lookTo: [GRID[3][0] + 6, 0.8, SOUTH + 1], seconds: 3.4, fov: 46 },
      ]).catch(() => {});
      mark(m, "grid");
    } else void m.say(GIVER, `${begun === LAPS ? "Last lap" : "Lap two"}, from the line. You were P${was}. ${was > 1 ? "Fix that." : "Stay there."}`);

    g.player.frozen = true;
    m.onEnd(() => {
      g.player.frozen = false;
    });
    for (let k = 1; k <= 3; k++) {
      lampsTo(k, "#ff2a3c");
      g.ui.banner("info", String(4 - k), undefined, 0.7);
      g.audio.sfx("countdown");
      await m.wait(0.7);
    }
    lampsTo(3, "#3dff9c");
    g.player.frozen = false;
    g.ui.banner("info", "Go", begun === LAPS ? "One lap" : begun === 2 ? "Two laps" : "Three laps", 1.3);
    g.audio.sfx("go");
    for (const r of rivals) {
      r.v.controls.handbrake = false;
      r.driver = m.driver(r.v, { mode: "route", points: lane, loop: true }, r.base);
    }

    /* ------------------------------------------------------------------- the race */

    const ride = rideObjective(m, car, "Get back in the car");
    const laps = () => clamp(LAPS + 1 - Math.ceil(kit.togo / LAP), 1, LAPS);
    let rule = `Win from the back · ${hint(g, "boost")}`;
    const tell = () => ride.set(`Lap ${laps()} of ${LAPS}: take first place`, rule);
    tell();
    let rank = was;
    m.progress("Position", rank, 4);
    let finished = 0;
    let stopper: Racer | null = null;
    let served = false;
    let inBox = 0;
    let offT = 0;
    let dustT = 0;
    let coneT = 0;
    let lastGate = -1;
        const clock = m.stopwatch("Race");

    const offCone = g.events.on("prop:hit", (e) => {
      if (e.kind !== "cone" || e.by !== car) return;
      car.boostTank = Math.max(0, car.boostTank - 0.2);
      if (coneT > 0) return;
      coneT = 1.2;
      g.ui.toast(`Cone down: ${BOOST} lost`, "warn", 1.6);
    });
    m.onEnd(offCone);

    m.each((dt) => {
      coneT -= dt;
      dustT -= dt;
      for (const r of all) {
        const v = r.v;
        lapAt(v.x, v.z, probe);
        let ds = probe.s - r.s;
        if (ds < -LAP / 2) ds += LAP;
        else if (ds > LAP / 2) ds -= LAP;
        r.s = probe.s;
        // a leap of this size is a cut across the paddock: it counts for nothing
        if (Math.abs(ds) < 30 && !r.done) r.togo -= ds;
        r.kicked -= dt;
        const speed = Math.hypot(v.vx, v.vz);

        // the sand drags whatever is in it
        for (const [x, z] of DRIFTS) {
          if (Math.abs(v.x - x) > DRIFT_W / 2 || Math.abs(v.z - z) > DRIFT_L / 2 || speed < 13 || v.airborne) continue;
          const keep = Math.exp(-0.8 * dt);
          v.vx *= keep;
          v.vz *= keep;
          if (r === kit && dustT <= 0) {
            dustT = 0.08;
            g.fx.dust(v.x, v.z, 3);
          }
        }
        // a pad kicks whatever crosses it, and fills a third of the tank
        for (const [x, z] of PADS) {
          if (r.kicked > 0 || Math.abs(v.x - x) > PAD_W / 2 + 0.6 || Math.abs(v.z - z) > PAD_L / 2 || speed < 6 || v.airborne) continue;
          r.kicked = 0.9;
          const more = Math.min(9, Math.max(0, v.spec.topSpeed * 1.2 - speed));
          v.vx += (v.vx / speed) * more;
          v.vz += (v.vz / speed) * more;
          v.boostTank = Math.min(1, v.boostTank + 0.34);
          if (r === kit) {
            g.audio.sfx("boost", { volume: 0.8 });
            g.post.flash(PALETTE.cyan, 0.16, 0.25);
            g.fx.burst(v.x, 0.6, v.z, PALETTE.cyan, 10);
          }
        }

        if (!r.done && r.togo <= 0) {
          r.done = true;
          if (r !== kit) {
            finished++;
            g.ui.toast(`${r.name} is over the line`, "flag", 2.2);
          }
        }
      }

      // the rivals: they keep the race close, and the first of them into the pit lane stops for a tank
      for (const r of rivals) {
        const d = r.driver;
        if (!d) continue;
        const gap = kit.togo - r.togo;
        d.aggression = clamp(r.base + (gap > 70 ? -0.16 : gap > 35 ? -0.07 : gap < -40 ? 0.06 : 0), 0.5, 0.96);
        if (r.pitted || r.togo > (LAPS - 1) * LAP || Math.hypot(r.v.x - BOX_X, r.v.z - PIT_Z) > 7) continue;
        r.pitted = true;
        if (stopper) continue;
        stopper = r;
        d.plan = { mode: "stop" };
        let left = SERVICE + 0.2;
        const end = m.each((step) => {
          left -= step;
          if (left > 0) return;
          end();
          r.v.boostTank = 1;
          d.plan = { mode: "route", points: lane, loop: true };
        });
      }

      // Kit in the box
      const here = Math.abs(car.x - BOX_X) < 6 && Math.abs(car.z - PIT_Z) < 3.4;
      if (here && !served && kit.togo <= (LAPS - 1) * LAP && Math.abs(car.speed) < 1.2 && g.player.vehicle === car) {
        inBox += dt;
        glow("#ffffff", 1.6 + 2.2 * (inBox / SERVICE), boxMat.color);
        if (inBox >= SERVICE) {
          served = true;
          car.boostTank = 1;
          car.repair();
          g.audio.sfx("checkpoint");
          g.fx.burst(car.x, 1, car.z, "#3dff9c", 26);
          g.ui.banner("info", "Serviced", `Full ${BOOST}, good as new`, 1.5);
          glow("#3dff9c", 0.7, boxMat.color);
        }
      } else if (!served) {
        inBox = 0;
        glow("#3dff9c", 1.8, boxMat.color);
      }

      // where Kit stands
      let ahead = 0;
      for (const r of rivals) if (r.done || r.togo < kit.togo) ahead++;
      if (ahead + 1 !== rank) {
        if (ahead + 1 < rank) {
          g.audio.sfx("chip");
          g.ui.banner("stunt", `P${ahead + 1}`, ahead === 0 ? "Hold it" : "Next one", 1.1);
        }
        rank = ahead + 1;
        m.progress("Position", rank, 4);
      }

      // over the line there is nothing more to be told
      if (kit.done) return;

      // the border Kit has just come through gives the line under the objective
      lapAt(car.x, car.z, probe);
      for (let i = 0; i < gates.length; i++) {
        const d = probe.s - gates[i].s;
        if (d < 0 || d > 40 || lastGate === i || probe.off > 16) continue;
        lastGate = i;
        rule = gates[i].rule;
        tell();
        gates[i].arch.light(1);
        g.audio.sfx("checkpoint", { volume: 0.5 });
        g.ui.toast(`${gates[i].name} border`, "flag", 1.8);
      }
      for (let i = 0; i < gates.length; i++) if (i !== lastGate) gates[i].arch.light(0.35);

      // a car that leaves the island's road for long is out of the race
      offT = probe.off > 34 ? offT + dt : 0;
      if (offT > 5) m.fail("Off the circuit: the race went on without you.");
      if (finished >= 3 && !kit.done) m.fail("Fourth of four. The podium has three steps.");
    });

    // the line: the next lap begins, with the pit lane just beyond it
    for (let lap = begun + 1; lap <= LAPS; lap++) {
      const line = (LAPS + 1 - lap) * LAP;
      await m.until(() => kit.togo <= line + 260);
      if (lap === 2) void m.say(GIVER, "Pit lane after the line. Two seconds buys a full tank. Your call.");
      else if (lap === LAPS) void m.say(GIVER, rank === 1 ? "Last lap coming up. They can all see your tail lights." : "Last lap coming up. Whatever you were saving, spend it.");
      await m.until(() => kit.togo <= line);
      g.audio.sfx("checkpoint");
      g.ui.banner("info", lap === LAPS ? "Last lap" : `Lap ${lap} of ${LAPS}`, `P${rank}`, 1.4);
      mark(m, "lap", { n: lap, rank, tank: car.boostTank * 100 });
      // the chicane is stood up again for the next time through, while everybody is at the other end
      layCones();
      tell();
    }
    await m.until(() => kit.done);

    /* ------------------------------------------------------------------ the flag */

    won(m);
    const place = finished + 1;
    const time = clock.seconds;
    clock.stop();
    g.fx.slowmo(0.35, 1.6);
    g.audio.sfx("checkpoint");
    for (let k = 0; k < (place === 1 ? 6 : 2); k++) g.fx.fireworks(LINE_X + 10 + k * 9, SOUTH + (k % 2 ? 11 : -11), 1);
    const bonus = (place === 1 ? 250 : place === 2 ? 100 : 0);
    g.ui.banner("stunt", place === 1 ? "First" : place === 2 ? "Second" : "Third", `${time.toFixed(1)} s`, 2.4);
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`P${place}: +${money(bonus)}`, "cash", 5);
    }
    ride.set("Over the line", `P${place} of 4`);
    await m.say(GIVER, place === 1 ? "First, from the back of the grid. Four borders and not one excuse." : place === 2 ? "Second. One car short. It ships, with a note in the margin." : "Third. It ships. We will call it a soft launch.", 3.6);
  },
};

export default fourBorders;
