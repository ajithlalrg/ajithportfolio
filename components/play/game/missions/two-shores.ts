/**
 * Ticket 8, "Two Shores": the buggy, from the pier along the beach, over the bridge, through the shallows, out along
 * the coast road and the causeway, once round the lighthouse and home along the dunes. The clock is the sea itself:
 * a tide line that creeps up the sand as the seconds run out and falls back a little at every flag gate. The way home
 * ends at the ramp over the mouth of the canal, which is far too wide to jump without the launch strip before it.
 */
import * as THREE from "three";
import { mid, N } from "../city";
import { money, PALETTE, WORDS } from "../config";
import type { MissionDef, Timer } from "../types";
import { clamp01, damp, headingTo, turn } from "../util";
import { board, glow, mark, offDuty, recall, stage, strip, sturdy, won, type Stage } from "./kit-a";
import { hint, poseOf, rideObjective } from "./lib";

const GIVER = WORDS.giver;
/**
 * The course: each gate, what the map calls it, and whether the ticket is picked up again from there. The straight
 * line from each to the next is clear of the palms, the umbrellas, the huts and the bug nest on the lighthouse's rock:
 * look at what stands on the beach before moving one.
 */
const GATES: readonly [x: number, z: number, label: string, save?: boolean][] = [
  [52, 322, "Pier foot"],
  [36, 300, "Bridge"],
  [-40, 295, "West bank"],
  [-78, 309, "The umbrellas"],
  [-102, 332, "Soft sand"],
  [-132, 337, "Soft sand", true],
  [-166, 354, "The shallows"],
  [-202, 374, "The shallows"],
  [-240, 412, "Low beach"],
  [-302, 404, "The dunes"],
  [-328, 388, "Coast road", true],
  [-446, 393, "The turn"],
  [-457, 416, "The causeway"],
  [-456, 512, "The causeway"],
  [-428, 566, "The lighthouse"],
  [-456, 583, "Behind the light"],
  [-484, 566, "The lighthouse", true],
  [-456, 512, "The causeway"],
  [-457, 416, "The causeway"],
  [-446, 393, "The turn"],
  [-328, 388, "Coast road"],
  [-302, 404, "The dunes"],
  [-240, 412, "Low beach"],
  [-202, 374, "The shallows"],
  [-166, 354, "The shallows"],
  [-132, 337, "Run-up", true],
];
/** the gates at which the objective changes: off the beach, at the lighthouse, and past it */
const OFF_BEACH = 9;
const AT_LIGHT = 14;
const HOMEWARD = 17;
const RADIUS = 7.5;
/** Each gate gives the seconds the buggy needs at this pace to come from the one before, and one more. */
const PACE = 16;
/** With this much on the clock the tide is right out; with nothing, the beach is gone. */
const FULL = 26;
/** The middle of the bay and how far out the water and the sand reach from it: the shape the beach was cut to. */
const BAY = { x: mid(38), z: mid(68), waterX: 13 * 16, waterZ: 8 * 16, sandX: 15.2 * 16, sandZ: 10.2 * 16 };
/** What the launch strip throws the buggy to, in m/s: the gap is some fifty metres. */
const LAUNCH = 47;
/** where the middle of the strip lies, in metres along the ramp's line from its foot, and how far each side of it counts */
const STRIP = -46;
const STRIP_REACH = 12;

const TIDE_VERTEX = /* glsl */ `
attribute float aLand;
varying vec3 vWorld;
varying float vLand;
#include <fog_pars_vertex>
void main() {
  vLand = aLand;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const TIDE_FRAGMENT = /* glsl */ `
uniform float uLevel;
uniform float uTime;
uniform vec2 uMiddle;
uniform vec2 uWater;
uniform vec2 uSand;
uniform vec3 uWet;
uniform vec3 uFoam;
varying vec3 vWorld;
varying float vLand;
#include <fog_pars_fragment>
void main() {
  vec2 p = vWorld.xz - uMiddle;
  // 0 at the water's edge, 1 at the top of the beach
  float inner = max(length(p / uWater) - 1.0, 0.0);
  float outer = max(1.0 - length(p / uSand), 0.0);
  float up = inner / max(inner + outer, 0.0001);
  float swell = sin(vWorld.x * 0.21 + uTime * 1.3) * 0.014 + sin(vWorld.z * 0.17 - uTime * 0.9) * 0.014;
  float under = uLevel + swell - up;
  float wet = smoothstep(0.0, 0.035, under);
  // the line itself, and the one it left a moment ago
  float lace = (1.0 - smoothstep(0.0, 0.022, abs(under - 0.012))) * (0.65 + 0.35 * sin(vWorld.x * 1.7 + vWorld.z * 1.3 + uTime * 3.0));
  float old = (1.0 - smoothstep(0.0, 0.012, abs(under - 0.07 - 0.02 * sin(uTime * 0.8)))) * 0.45;
  float glint = wet * 0.12 * (0.5 + 0.5 * sin(vWorld.x * 0.9 - uTime * 2.0) * sin(vWorld.z * 1.1 + uTime * 1.6));
  float line = clamp(lace + old, 0.0, 1.0);
  vec3 colour = mix(uWet + uFoam * glint, uFoam, line);
  float alpha = max(wet * 0.58, line) * vLand * step(0.001, uLevel);
  gl_FragColor = vec4(colour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** The sheet the tide is drawn on: every tile of sand round the bay, fading out where a tile meets the water. */
function tideSheet(st: Stage, isSand: (i: number, j: number) => boolean, isWater: (i: number, j: number) => boolean) {
  const CUT = 4;
  const positions: number[] = [];
  const land: number[] = [];
  const i0 = Math.max(0, Math.floor(38 - 17));
  const i1 = Math.min(N - 1, Math.ceil(38 + 17));
  for (let j = 54; j <= Math.min(N - 1, 70); j++) {
    for (let i = i0; i <= i1; i++) {
      if (!isSand(i, j)) continue;
      const x0 = mid(i) - 8;
      const z0 = mid(j) - 8;
      /** is this corner of a cell on an edge that the sea is on the other side of? */
      const shore = (a: number, b: number) => (a === 0 && isWater(i - 1, j)) || (a === CUT && isWater(i + 1, j)) || (b === 0 && isWater(i, j - 1)) || (b === CUT && isWater(i, j + 1));
      const put = (a: number, b: number) => {
        positions.push(x0 + (a * 16) / CUT, 0, z0 + (b * 16) / CUT);
        land.push(shore(a, b) ? 0 : 1);
      };
      for (let b = 0; b < CUT; b++) {
        for (let a = 0; a < CUT; a++) {
          put(a, b);
          put(a, b + 1);
          put(a + 1, b);
          put(a + 1, b);
          put(a, b + 1);
          put(a + 1, b + 1);
        }
      }
    }
  }
  const geo = st.keep(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aLand", new THREE.Float32BufferAttribute(land, 1));
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uLevel: { value: 0 },
      uTime: { value: 0 },
      uMiddle: { value: new THREE.Vector2(BAY.x, BAY.z) },
      uWater: { value: new THREE.Vector2(BAY.waterX, BAY.waterZ) },
      uSand: { value: new THREE.Vector2(BAY.sandX, BAY.sandZ) },
      // wet sand is darker and a little blue; the foam is brighter than white so that the line glows at night
      uWet: { value: new THREE.Color("#1d3550") },
      uFoam: { value: new THREE.Color("#bff4ff").multiplyScalar(1.5) },
    },
  ]);
  const mat = st.keep(new THREE.ShaderMaterial({ uniforms, vertexShader: TIDE_VERTEX, fragmentShader: TIDE_FRAGMENT, transparent: true, depthWrite: false, fog: true }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.06;
  mesh.renderOrder = 1;
  // it lies round the whole bay: there is no one place to test against the view
  mesh.frustumCulled = false;
  st.add(mesh);
  return mat.uniforms as { uLevel: { value: number }; uTime: { value: number } };
}

/** Two poles with a pennant each at every gate, so that the course can be read from a long way off. */
function flagGates(st: Stage, first: number) {
  const count = GATES.length * 2;
  const poles = new THREE.InstancedMesh(st.keep(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 6).translate(0, 1.7, 0)), st.keep(new THREE.MeshStandardMaterial({ color: "#f3f0ff", roughness: 0.5, emissive: "#8f8aff", emissiveIntensity: 0.25 })), count);
  const cloth = st.keep(new THREE.BufferGeometry());
  cloth.setAttribute("position", new THREE.Float32BufferAttribute([0, 3.35, 0, 0, 2.55, 0, 1.25, 2.95, 0], 3));
  cloth.computeVertexNormals();
  const pennants = new THREE.InstancedMesh(cloth, st.keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), count);
  const cell = new THREE.Matrix4();
  const turnY = new THREE.Matrix4();
  const tint = new THREE.Color();
  /** where each flag stands and which way its gate is crossed */
  const at: { x: number; z: number; h: number }[] = [];
  GATES.forEach(([x, z], n) => {
    const from = n === 0 ? { x: 60, z: 358 } : { x: GATES[n - 1][0], z: GATES[n - 1][1] };
    const h = headingTo(from.x, from.z, x, z);
    for (const side of [-1, 1]) at.push({ x: x + Math.cos(h) * side * (RADIUS + 0.4), z: z - Math.sin(h) * side * (RADIUS + 0.4), h });
  });
  at.forEach((f, k) => {
    cell.makeTranslation(f.x, 0, f.z);
    poles.setMatrixAt(k, cell);
  });
  poles.castShadow = true;
  poles.frustumCulled = pennants.frustumCulled = false;
  st.add(poles);
  st.add(pennants);
  let shown = -2;
  const paint = (next: number) => {
    if (next === shown) return;
    shown = next;
    for (let k = 0; k < count; k++) {
      const n = k >> 1;
      pennants.setColorAt(k, glow(n < next ? PALETTE.green : n === next ? PALETTE.sun : PALETTE.pink, n === next ? 2.6 : n < next ? 1.1 : 1.5, tint));
    }
    if (pennants.instanceColor) pennants.instanceColor.needsUpdate = true;
  };
  paint(first);
  return {
    paint,
    /** The pennants swing in a wind that comes off the sea. */
    wave(time: number) {
      for (let k = 0; k < at.length; k++) {
        const f = at[k];
        turnY.makeRotationY(f.h + Math.PI / 2 + Math.sin(time * 2.3 + k * 1.7) * 0.35);
        cell.makeTranslation(f.x, 0, f.z).multiply(turnY);
        pennants.setMatrixAt(k, cell);
      }
      pennants.instanceMatrix.needsUpdate = true;
    },
  };
}

const twoShores: MissionDef = {
  id: "two-shores",
  title: "Two Shores",
  kind: "race",
  giver: GIVER,
  brief: "The buggy, the beach, the lighthouse and back, with the tide coming in behind you.",
  at: "pier",
  needs: ["leap"],
  reward: 340,
  notes: ["p1"],
  async run(m) {
    const g = m.g;
    const from = recall(m);
    const resumed = from.stage === "gate";
    const first = resumed ? Math.min(GATES.length, Math.max(0, from.num("n", 0))) : 0;
    const st = stage(m);
    offDuty(m);
    // on the deck of the pier, a few lengths up from where Kit stands, nose to the beach
    const buggy = m.vehicle("buggy", poseOf(60, 358, Math.PI), { color: PALETTE.cyan });
    const name = buggy.spec.name;
    sturdy(m, buggy);

    /* the beach ramp: the one that points east along the sand, over the mouth of the canal */
    let ramp = g.world.ramps[0];
    let least = Infinity;
    for (const r of g.world.ramps) {
      const d = Math.hypot(r.x + 48, r.z - 328);
      if (d < least) {
        least = d;
        ramp = r;
      }
    }
    const sin = Math.sin(ramp.heading);
    const cos = Math.cos(ramp.heading);
    /** A point s metres along the ramp's line from its foot. */
    const along = (s: number) => ({ x: ramp.x + sin * s, z: ramp.z + cos * s });
    const reach = (x: number, z: number) => (x - ramp.x) * sin + (z - ramp.z) * cos;
    const off = (x: number, z: number) => (x - ramp.x) * cos - (z - ramp.z) * sin;
    // where the far bank begins
    let far = ramp.length + 52;
    for (let s = ramp.length + 2, wet = false; s < ramp.length + 110; s++) {
      const p = along(s);
      const water = g.world.isWater(p.x, p.z);
      if (water) wet = true;
      else if (wet) {
        far = s;
        break;
      }
    }

    /* the sea, the flags and the strip */
    const kind = (i: number, j: number) => g.world.tile(mid(i), mid(j));
    const tide = tideSheet(
      st,
      (i, j) => kind(i, j) === "sand",
      (i, j) => kind(i, j) === "water",
    );
    const flags = flagGates(st, first);
    const pad = along(STRIP);
    const launch = strip(st, pad.x, 0.09, pad.z, ramp.heading, 22, 5.5, PALETTE.sun);
    let level = 0;

    /** the tide only starts to come in once Kit is at the wheel */
    let clock: Timer | null = null;
    m.each((dt) => {
      // slow motion must not freeze the sea
      tide.uTime.value += g.realDt;
      level = damp(level, clock ? clamp01(1 - clock.seconds / FULL) * 1.08 : 0.04, 1.6, dt);
      tide.uLevel.value = level;
      flags.wave(g.time);
      launch.run(g.realDt);
    });

    if (!resumed) {
      // Kit is turned to the buggy and the beach while the view shows the way the flags go
      g.player.heading = Math.PI;
      void m.say(GIVER, "Low tide, for now. The buggy is on the pier: flags out to the lighthouse and back.");
      await m.cutscene([{ from: [46, 10, 298], to: [18, 7.5, 304], look: [-40, 0.5, 318], lookTo: [-90, 0.5, 322], seconds: 2.6, fov: 52 }]);
      await board(m, buggy);
      void m.say(GIVER, "Every flag pushes the tide back a little. Don't stop to build a sandcastle.");
    } else void m.say(GIVER, "The sea gave it back. Same flags, less paddling.");
    const tideClock = m.countdown(resumed ? Math.max(from.num("t", 0), 16) : 14, { label: "Tide", reason: "The tide took the beach." });
    clock = tideClock;
    g.audio.sfx("go");

    /** whatever is parked or driving round a gate is gone before the buggy comes near it */
    const sweep = (n: number) => {
      const gate = GATES[n];
      if (gate) g.traffic.clear(gate[0], gate[1], 15);
    };
    sweep(first);
    sweep(first + 1);

    const ride = rideObjective(m, buggy, `Get back in the ${name}`);
    for (let n = first; n < GATES.length; n++) {
      const [x, z, label, save] = GATES[n];
      flags.paint(n);
      m.progress("Flags", n, GATES.length + 1);
      sweep(n + 2);
      ride.set(n < OFF_BEACH ? "Follow the flags along the beach" : n < AT_LIGHT ? "Follow the flags out to the lighthouse" : n < HOMEWARD ? "Round the lighthouse" : "Follow the flags home", "Beat the tide: every flag pushes it back");
      const ring = m.marker(x, z, { radius: RADIUS, color: PALETTE.sun, label });
      // most of the way is not road: the line on the map would only lead astray
      g.nav.set(null);
      await m.reach(ring, { inVehicle: buggy });
      ring.remove();
      g.audio.sfx("checkpoint", { rate: 0.9 + (n % 6) * 0.05 });
      g.fx.burst(x, 1.2, z, PALETTE.sun, 18);
      const next = GATES[n + 1];
      if (next) tideClock.add(Math.round(Math.hypot(next[0] - x, next[1] - z) / PACE) + 1);
      if (save) mark(m, "gate", { n: n + 1, t: tideClock.seconds });
      if (n === OFF_BEACH + 1) void m.say(GIVER, "Out over the causeway. Once round the lighthouse, then home by the dunes.");
      else if (n === HOMEWARD - 1) void m.say(GIVER, "Halfway. The tide has noticed you.");
    }

    /* the way home is over the mouth of the canal */
    flags.paint(GATES.length);
    m.progress("Flags", GATES.length, GATES.length + 1);
    ride.set("Jump the mouth of the canal", `Hit the strip flat out · ${hint(g, "boost")}`);
    void m.say(GIVER, "The canal mouth is in the way. There is a ramp. Hit the strip and hold on.");
    tideClock.add(9);
    const land = along(far + 26);
    const target = m.marker(land.x, land.z, { radius: 10, color: PALETTE.green, label: "Home sand" });
    g.nav.set(null);

    let thrown = 0;
    let flew = false;
    let shot = false;
    const eye = new THREE.Vector3();
    const follow = () => eye.set(buggy.x, buggy.y + 0.8, buggy.z);
    m.each((dt) => {
      if (g.player.vehicle !== buggy) return;
      const s = reach(buggy.x, buggy.z);
      const side = off(buggy.x, buggy.z);
      const straight = Math.abs(turn(buggy.heading, ramp.heading)) < 0.5;
      // on the strip, going the right way: the buggy is thrown forward, and held at that speed as far as the lip
      if (thrown <= 0 && Math.abs(s - STRIP) < STRIP_REACH && Math.abs(side) < 3.8 && straight && buggy.speed > 8 && !buggy.airborne) {
        thrown = 1.6;
        buggy.boostTank = 1;
        g.audio.sfx("boost", { x: buggy.x, z: buggy.z, volume: 1, rate: 0.8 });
        g.post.flash(PALETTE.sun, 0.3, 0.25);
        g.cam.shake(0.5);
        g.fx.burst(buggy.x, 0.6, buggy.z, PALETTE.sun, 26);
        g.ui.banner("stunt", "Launch", "Hold on", 1.6);
      }
      if (thrown > 0) {
        thrown -= dt;
        if (!buggy.airborne && s < ramp.length) {
          // the strip lines the buggy up with the ramp: at this speed there is no time to do it by hand
          const hold = 1 - Math.exp(-4.5 * dt);
          buggy.x -= cos * side * hold;
          buggy.z += sin * side * hold;
          buggy.heading += turn(buggy.heading, ramp.heading) * hold;
          const h = buggy.heading;
          const speed = Math.max(LAUNCH, buggy.speed);
          buggy.vx = Math.sin(h) * speed;
          buggy.vz = Math.cos(h) * speed;
        }
        if ((g.frame & 1) === 0) g.fx.flame(buggy.x - Math.sin(buggy.heading) * 1.6, buggy.y + 0.5, buggy.z - Math.cos(buggy.heading) * 1.6, -Math.sin(buggy.heading), -Math.cos(buggy.heading));
      }
      if (buggy.airborne && s > ramp.length && g.world.isWater(buggy.x, buggy.z)) {
        flew = true;
        if (!shot && buggy.speed > 20) {
          shot = true;
          // the flight, seen from out over the bay: the buggy, the gap under it and the beach it left
          const a = along(ramp.length + (far - ramp.length) * 0.45);
          g.fx.slowmo(0.4, 2.2);
          g.cam.cutscene([{ from: [a.x - cos * 26, 5.5, a.z + sin * 26], to: [a.x - cos * 20 + sin * 12, 3.4, a.z + sin * 20 + cos * 12], look: follow, seconds: 2.1, fov: 44 }]).catch(() => {});
        }
      }
    });
    await m.until(() => flew && g.player.vehicle === buggy && !buggy.airborne && reach(buggy.x, buggy.z) > far + 1 && !g.world.isWater(buggy.x, buggy.z));
    target.remove();
    const left = Math.floor(tideClock.seconds);
    tideClock.stop();
    m.progress("Flags", GATES.length + 1, GATES.length + 1);
    won(m);
    m.objective("Dry wheels on the home sand");
    g.fx.slowmo(0.45, 1.2);
    g.fx.dust(buggy.x, buggy.z, 20);
    // the bay lights up over the water the buggy has just cleared
    let fired = 0;
    let since = 1;
    m.each(() => {
      if (fired >= 7) return;
      since += g.realDt;
      if (since < 0.36) return;
      since = 0;
      const p = along(ramp.length + 8 + fired * 6);
      g.fx.fireworks(p.x, p.z + 22 + (fired % 3) * 9, 1);
      fired++;
    });
    // what a good run has left: more than that is not paid twice
    const bonus = Math.min(left, 40) * 5;
    if (bonus > 0) {
      g.wallet.add(bonus, "bonus");
      g.ui.toast(`${left} s ahead of the tide: +${money(bonus)}`, "cash", 5);
    }
    await m.say(GIVER, left > 12 ? "Dry wheels on both shores. The lighthouse keeper waved, I think." : "Both shores, and the tide only just lost. That counts.", 3.4);
  },
};

export default twoShores;
