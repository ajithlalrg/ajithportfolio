/**
 * Ticket 3, "Clean Tables": the Depot's yard is crawling with bugs. Three waves, fought with the blaster,
 * fists and the yard itself: barrels that fly when punched and burst where they land, stacks of
 * crates to get above the swarm for a breather, pickups between waves. Kit's Charge is the only clock.
 */
import * as THREE from "three";
import { PALETTE, WORDS } from "../config";
import type { Enemy, EnemyKind, Game, MissionDef } from "../types";
import { seeded, turn } from "../util";
import { crateFace } from "./crates";
import { fists, hint, scenery } from "./lib";

const GIVER = WORDS.giver;
const STAGES = ["wave2", "wave3"];
const CRATE = 1.2;
const CRATE_H = 0.9;
const BARREL_R = 0.42;
const BARREL_H = 1.05;
/** a punched barrel: how fast it leaves, how long it flies, and how far its burst reaches */
const FLY_SPEED = 14;
const FLY_SECONDS = 0.5;
const BURST_R = 5.5;
const BURST_DAMAGE = 80;
/** what the burst is to everything else, Kit included: a sting, not a knock-down */
const BURST_STING = 12;

/** Where things stand in the yard: metres to the east of the Depot's door and metres in from it. */
type Spot = [side: number, deep: number];
/** Two stacks to climb: [side, deep, how many crates high]. */
const STACKS: [number, number, number][] = [
  [11.4, 16.2, 1],
  [12.6, 16.2, 2],
  [13.8, 16.2, 3],
  [12.6, 17.4, 1],
  [13.8, 17.4, 2],
  [-5.6, 20.4, 1],
  [-4.4, 20.4, 2],
  [-3.2, 20.4, 1],
];
const BARRELS: Spot[] = [
  [6, 9.5],
  [-4, 12.5],
  [9.5, 13],
  [1.5, 18.5],
  [-9, 9],
  [16, 10.5],
];
const LAMPS: Spot[] = [
  [-10.5, 21.2],
  [8, 21.2],
  [18.5, 6],
];
/**
 * What each wave sends, in groups: the next group comes when the one before is nearly gone. A Gnat goes down to one
 * bolt or one good punch, so they come in numbers; a Stinger takes a few and shoots back; the Carrier keeps letting out more.
 */
const WAVES: [EnemyKind, Spot][][][] = [
  [
    [
      ["swarmer", [-5, 17]],
      ["swarmer", [8, 17]],
      ["swarmer", [2, 19]],
    ],
    [
      ["swarmer", [-8, 7]],
      ["swarmer", [3, 19]],
      ["swarmer", [13, 8]],
      ["swarmer", [-6, 18]],
    ],
    [
      ["swarmer", [-9, 15]],
      ["swarmer", [-2, 19]],
      ["swarmer", [7, 19]],
      ["swarmer", [15, 13]],
      ["swarmer", [11, 18]],
    ],
  ],
  [
    [
      ["shooter", [-8, 19]],
      ["swarmer", [-2, 15]],
      ["swarmer", [6, 17]],
      ["swarmer", [11, 12]],
    ],
    [
      ["shooter", [15, 15]],
      ["swarmer", [-7, 8]],
      ["swarmer", [10, 9]],
      ["swarmer", [2, 18]],
    ],
    [
      ["shooter", [3, 19]],
      ["swarmer", [-9, 12]],
      ["swarmer", [-3, 19]],
      ["swarmer", [8, 19]],
      ["swarmer", [16, 9]],
      ["swarmer", [12, 17]],
    ],
  ],
  [
    [
      ["bomber", [1, 19]],
      ["swarmer", [-6, 14]],
      ["swarmer", [8, 14]],
      ["swarmer", [13, 18]],
    ],
    [
      ["shooter", [-8, 18]],
      ["shooter", [14, 17]],
      ["swarmer", [-8, 8]],
      ["swarmer", [15, 9]],
      ["swarmer", [6, 19]],
      ["swarmer", [-3, 18]],
      ["swarmer", [10, 12]],
    ],
  ],
];

/**
 * One more group at the end of the first two waves, for whoever is hardly scratched by then. Anyone who has been
 * having a hard time of it is spared: the fight leans on those it has not touched yet, and only on them.
 */
const MORE: [EnemyKind, Spot][][] = [
  [
    ["swarmer", [-7, 8]],
    ["swarmer", [11, 8]],
    ["swarmer", [-8, 17]],
    ["swarmer", [4, 19]],
    ["swarmer", [14, 15]],
    ["shooter", [2, 19]],
    ["shooter", [-9, 13]],
  ],
  [
    ["shooter", [-9, 16]],
    ["shooter", [14, 11]],
    ["shooter", [4, 19]],
    ["swarmer", [-6, 8]],
    ["swarmer", [11, 8]],
    ["swarmer", [-2, 19]],
    ["swarmer", [8, 19]],
  ],
];
/** the Charge lost in the whole fight up to which Kit counts as hardly scratched */
const SCRATCH = 25;

interface Yard {
  /** Puts every barrel back in its place. */
  restock(): void;
  /** A punch from (x, z) along a heading: the barrel in its way flies. */
  punch(x: number, z: number, heading: number): boolean;
  /** Moves the barrels in flight: bursts are reported through onBurst. */
  update(dt: number, bugs: readonly Enemy[]): void;
  /** The work lamps: amber while there is work, magenta for trouble, teal when it is done. */
  lamps(color: string): void;
  dispose(): void;
}

function buildYard(g: Game, at: (s: Spot) => { x: number; z: number }, onBurst: (x: number, z: number) => void): Yard {
  const rng = seeded(5913);
  const group = new THREE.Group();
  group.name = "clean-tables";
  const solids: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  // the crates: every level of every stack is one instance, and solid up to its top
  const levels: { x: number; z: number; y: number; turn: number }[] = [];
  for (const [side, deep, high] of STACKS) {
    const p = at([side, deep]);
    for (let i = 0; i < high; i++) levels.push({ x: p.x, z: p.z, y: i * CRATE_H, turn: (rng() - 0.5) * 0.12 });
    solids.push(g.physics.addBox(p.x - CRATE / 2, p.z - CRATE / 2, p.x + CRATE / 2, p.z + CRATE / 2, high * CRATE_H, "crate"));
  }
  const crateGeo = new THREE.BoxGeometry(CRATE, CRATE_H, CRATE).translate(0, CRATE_H / 2, 0);
  const crateMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.02 });
  const crates = new THREE.InstancedMesh(crateGeo, crateMat, levels.length);
  const tints = [PALETTE.sun, "#f1e7d0", PALETTE.tomato, "#4f7bff", "#f1e7d0"];
  levels.forEach((c, i) => {
    m.compose(v.set(c.x, c.y, c.z), q.setFromEuler(e.set(0, c.turn, 0)), one);
    crates.setMatrixAt(i, m);
    crates.setColorAt(i, color.set(tints[Math.floor(rng() * tints.length)]));
  });
  crates.castShadow = crates.receiveShadow = true;
  group.add(crates);
  let texture: THREE.Texture | null = null;
  let gone = false;
  void crateFace(g, "DEPOT").then((t) => {
    if (gone) {
      t.dispose();
      return;
    }
    texture = t;
    crateMat.map = t;
    crateMat.needsUpdate = true;
  });

  // the barrels: a drum and a band of amber light round it, which says "hit me"
  const drumGeo = new THREE.CylinderGeometry(BARREL_R, BARREL_R, BARREL_H, 16).translate(0, BARREL_H / 2, 0);
  const bandGeo = new THREE.CylinderGeometry(BARREL_R + 0.025, BARREL_R + 0.025, 0.2, 16, 1, true).translate(0, BARREL_H * 0.62, 0);
  const drumMat = new THREE.MeshStandardMaterial({ color: "#3d4f9a", roughness: 0.45, metalness: 0.35 });
  const bandMat = new THREE.MeshStandardMaterial({ color: "#3a2a10", emissive: PALETTE.sun, emissiveIntensity: 2.6, roughness: 0.6 });
  const drums = new THREE.InstancedMesh(drumGeo, drumMat, BARRELS.length);
  const bands = new THREE.InstancedMesh(bandGeo, bandMat, BARRELS.length);
  drums.castShadow = drums.receiveShadow = true;
  drums.frustumCulled = bands.frustumCulled = false;
  group.add(drums, bands);
  const barrels = BARRELS.map((spot) => {
    const p = at(spot);
    return { homeX: p.x, homeZ: p.z, x: p.x, y: 0, z: p.z, vx: 0, vz: 0, vy: 0, t: 0, spin: 0, state: "gone" as "stand" | "fly" | "gone", solid: 0 };
  });
  const place = (i: number) => {
    const b = barrels[i];
    if (b.state === "gone") m.makeScale(0, 0, 0);
    else m.compose(v.set(b.x, b.y, b.z), q.setFromEuler(e.set(b.spin, 0, b.spin * 0.4)), one);
    drums.setMatrixAt(i, m);
    bands.setMatrixAt(i, m);
    drums.instanceMatrix.needsUpdate = bands.instanceMatrix.needsUpdate = true;
  };

  // work lamps on stands: the light of the yard, and its mood
  const standGeo = new THREE.BoxGeometry(0.12, 2.6, 0.12).translate(0, 1.3, 0);
  const headGeo = new THREE.BoxGeometry(1.1, 0.5, 0.16).translate(0, 2.75, 0);
  const standMat = new THREE.MeshStandardMaterial({ color: "#2a3048", roughness: 0.6, metalness: 0.4 });
  const headMat = new THREE.MeshStandardMaterial({ color: "#1a1d2c", emissive: PALETTE.sun, emissiveIntensity: 3, roughness: 0.4 });
  const stands = new THREE.InstancedMesh(standGeo, standMat, LAMPS.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, LAMPS.length);
  const centre = at([2, 13]);
  LAMPS.forEach((spot, i) => {
    const p = at(spot);
    m.compose(v.set(p.x, 0, p.z), q.setFromEuler(e.set(0, Math.atan2(centre.x - p.x, centre.z - p.z), 0)), one);
    stands.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
    solids.push(g.physics.addCircle(p.x, p.z, 0.15, 2.6, "post"));
  });
  group.add(stands, heads);
  g.scene.add(group);

  const burst = (i: number, bugs: readonly Enemy[]) => {
    const b = barrels[i];
    b.state = "gone";
    place(i);
    // the combat part's blast is the spectacle, and a sting for whatever stands near (Kit too); the bugs get the
    // rest of it by hand, so that a barrel is worth the punch without knocking its thrower flat
    const near = bugs.filter((bug) => !bug.dead && Math.hypot(bug.x - b.x, bug.z - b.z) < BURST_R);
    g.combat.blast(b.x, 1.2, b.z, BURST_R, BURST_STING);
    for (const bug of near) {
      const d = Math.hypot(bug.x - b.x, bug.y - 1.2, bug.z - b.z);
      if (!bug.dead && d < BURST_R + 1.5) bug.hit(BURST_DAMAGE * (1 - 0.6 * Math.min(1, d / BURST_R)));
    }
    g.fx.burst(b.x, 1, b.z, PALETTE.sun, 26);
    onBurst(b.x, b.z);
  };

  return {
    restock() {
      barrels.forEach((b, i) => {
        if (b.state !== "gone") return;
        b.state = "stand";
        b.x = b.homeX;
        b.z = b.homeZ;
        b.y = b.spin = 0;
        b.solid = g.physics.addCircle(b.x, b.z, BARREL_R, BARREL_H, "barrel");
        place(i);
        g.fx.dust(b.x, b.z, 3);
      });
    },
    punch(x, z, heading) {
      let best = -1;
      let least = 2.4;
      barrels.forEach((b, i) => {
        if (b.state !== "stand") return;
        const d = Math.hypot(b.x - x, b.z - z);
        if (d >= least || Math.abs(turn(heading, Math.atan2(b.x - x, b.z - z))) > 1) return;
        least = d;
        best = i;
      });
      if (best < 0) return false;
      const b = barrels[best];
      g.physics.remove(b.solid);
      b.solid = 0;
      b.state = "fly";
      b.t = 0;
      b.vx = Math.sin(heading) * FLY_SPEED;
      b.vz = Math.cos(heading) * FLY_SPEED;
      b.vy = 5;
      g.fx.sparks(b.x, 0.8, b.z, Math.sin(heading), Math.cos(heading), 10);
      g.audio.sfx("prop", { x: b.x, z: b.z, rate: 0.8 });
      return true;
    },
    update(dt, bugs) {
      for (let i = 0; i < barrels.length; i++) {
        const b = barrels[i];
        if (b.state !== "fly") continue;
        const nx = b.x + b.vx * dt;
        const nz = b.z + b.vz * dt;
        b.t += dt;
        b.vy -= 20 * dt;
        b.y = Math.max(0, b.y + b.vy * dt);
        b.spin += dt * 11;
        // it goes off where it meets a bug, a wall, or the end of its flight
        let hit = b.t >= FLY_SECONDS || !g.physics.clear(b.x, b.z, nx, nz, 0.5);
        if (!hit) {
          b.x = nx;
          b.z = nz;
          // not in the first moment of its flight: it must get clear of the fist that sent it
          if (b.t > 0.14) for (const bug of bugs) if (!bug.dead && Math.hypot(bug.x - b.x, bug.z - b.z) < 1.6) hit = true;
        }
        if (hit) burst(i, bugs);
        else place(i);
      }
    },
    lamps(next) {
      headMat.emissive.set(next);
    },
    dispose() {
      gone = true;
      g.scene.remove(group);
      for (const id of solids) g.physics.remove(id);
      for (const b of barrels) if (b.solid) g.physics.remove(b.solid);
      for (const mesh of [crates, drums, bands, stands, heads]) mesh.dispose();
      for (const geo of [crateGeo, drumGeo, bandGeo, standGeo, headGeo]) geo.dispose();
      for (const mat of [crateMat, drumMat, bandMat, standMat, headMat]) mat.dispose();
      texture?.dispose();
    },
  };
}

const cleanTables: MissionDef = {
  id: "clean-tables",
  title: "Clean Tables",
  kind: "fight",
  giver: GIVER,
  brief: "The Depot yard is crawling with bugs. Blaster, fists, barrels: whatever is to hand.",
  at: "depot",
  needs: ["hotfix"],
  reward: 150,
  notes: ["job2"],
  async run(m) {
    const g = m.g;
    const first = STAGES.indexOf(m.lastCheckpoint ?? "") + 1;
    const door = g.world.poi("depot");
    // the yard lies behind the door's marker: "in" is the way opposite to the way the door faces
    const sin = Math.sin(door.heading + Math.PI);
    const cos = Math.cos(door.heading + Math.PI);
    const at = ([side, deep]: Spot) => ({ x: door.x + cos * side + sin * deep, z: door.z - sin * side + cos * deep });
    const centre = at([2, 13]);

    const bugs: Enemy[] = [];
    const live = (b: Enemy) => !b.dead && g.combat.enemies.includes(b);
    /** bugs in the yard that this script did not send: a Carrier lets out its own */
    const strays = () => g.combat.enemies.filter((b) => !b.dead && !bugs.includes(b) && Math.hypot(b.x - centre.x, b.z - centre.z) < 45);

    let bursts = 0;
    const yard = buildYard(g, at, () => bursts++);
    // the crates may be under Kit's feet when the yard is clean: they stay until Kit has gone
    scenery(m, () => yard.dispose());
    yard.restock();
    m.each((dt) => yard.update(dt, g.combat.enemies));
    m.onEnd(g.events.on("player:punch", (e) => yard.punch(e.x, e.z, e.heading)));
    fists(m, () => g.combat.enemies);

    const tension = g.audio.tension;
    const crowd = g.peds.density;
    // a stray bolt over the fence is not a traffic matter: nobody is pulled over in the middle of a bug hunt
    const policed = g.heat.enabled;
    g.heat.enabled = false;
    m.onEnd(() => {
      g.audio.tension = tension;
      g.peds.density = crowd;
      g.heat.enabled = policed;
      // nothing the Carrier let out is left behind to bother the street
      for (const b of strays()) b.remove();
    });
    // the pavement's robots keep out of a fight
    g.peds.density = Math.min(crowd, 0.3);
    g.peds.clear(centre.x, centre.z, 32);

    const pickups: { remove(): void }[] = [];
    m.onEnd(() => {
      for (const p of pickups) p.remove();
    });
    const drop = (kind: "health" | "armor", spot: Spot, amount: number) => {
      const p = at(spot);
      pickups.push(g.combat.pickup(kind, p.x, p.z, amount));
      g.fx.burst(p.x, 0.8, p.z, PALETTE.green, 10);
    };

    const send = (kind: EnemyKind, spot: Spot) => {
      const p = at(spot);
      const bug = m.enemy(kind, p.x, p.z, { leash: 30 });
      bugs.push(bug);
      g.fx.burst(p.x, bug.y, p.z, PALETTE.pink, kind === "bomber" ? 30 : 12);
      return bug;
    };

    if (first === 0) {
      m.objective("Go into the Depot yard");
      void m.say(GIVER, "Bugs in the Depot yard. Blaster, fists, barrels: whatever is to hand.");
      const ring = m.marker(centre.x, centre.z, { radius: 7, color: PALETTE.pink, label: "The yard", icon: "enemy" });
      await m.reach(ring, { onFoot: true });
      ring.remove();
    }

    // a second try is never leant on: whoever was knocked out has had pressure enough
    let lost = first === 0 ? 0 : SCRATCH + 1;
    m.onEnd(g.events.on("player:hurt", (e) => (lost += e.amount)));
    const unhurt = () => lost <= SCRATCH;

    for (let w = first; w < WAVES.length; w++) {
      const groups = WAVES[w].slice();
      let total = groups.reduce((n, group) => n + group.length, 0);
      const from = bugs.length;
      const down = () => bugs.slice(from).filter((b) => !live(b)).length;
      g.audio.tension = [0.5, 0.75, 1][w];
      yard.restock();
      yard.lamps(w === 2 ? PALETTE.pink : PALETTE.sun);

      if (w === 2) {
        // the third wave is led in: the lamps turn, the alarm goes, and the camera finds the Carrier as it arrives
        g.audio.sfx("alarm", { x: centre.x, z: centre.z });
        const nest = at(groups[0][0][1]);
        const lens = at([7, 5]);
        const scene = m.cutscene([{ from: [lens.x, 1.1, lens.z], to: [lens.x - cos * 2.5, 1.6, lens.z + sin * 2.5 + cos * 2], look: [nest.x, 2.6, nest.z], seconds: 2.2, fov: 44 }]);
        void m.say(GIVER, "That's a Carrier. Break the nest and the rest stop coming.", 3.6);
        await m.race(scene, m.wait(0.5));
        for (const [kind, spot] of groups[0]) send(kind, spot);
        await scene;
      } else {
        for (const [kind, spot] of groups[0]) send(kind, spot);
        g.audio.sfx("zap", { x: centre.x, z: centre.z });
        if (w === 0) void m.say(GIVER, "Punch a barrel into them. It does the talking.");
        else void m.say(GIVER, "Stingers. They shoot back. Blast them, or punch a bolt home to its sender.");
      }
      m.objective(w === 2 ? "Break the Carrier and clear the yard" : `Clear the yard: wave ${w + 1} of ${WAVES.length}`, w === 0 ? `${hint(g, "fire")} · ${hint(g, "punch")}` : "Punch a barrel to send it flying");
      m.progress("Bugs", 0, total);
      const count = m.each(() => m.progress("Bugs", Math.min(total, down()), total));

      for (let k = 1; k < groups.length; k++) {
        // the next lot comes when the last is nearly gone, or has had its time; sooner while Kit is hardly scratched
        const sent = bugs.length;
        await m.race(
          m.until(() => bugs.slice(from, sent).filter(live).length <= (w < 2 && unhurt() ? 3 : 1)),
          m.wait(22),
        );
        if (k === WAVES[w].length - 1 && MORE[w] && unhurt()) {
          groups.push(MORE[w]);
          total += MORE[w].length;
        }
        for (const [kind, spot] of groups[k]) send(kind, spot);
        g.audio.sfx("zap", { x: centre.x, z: centre.z });
        if (w === 0) void m.say(GIVER, "More behind you. Up on the crates if you need a breather.");
      }
      await m.until(() => bugs.slice(from).every((b) => !live(b)));
      // what a Carrier let out does not outlast it for long: a few seconds to chase them down, then they fizzle out,
      // so that one Gnat stuck behind a crate cannot hold the yard up
      if (strays().length > 0) {
        m.objective("Mop up the stragglers");
        await m.race(
          m.until(() => strays().length === 0),
          m.wait(8),
        );
        for (const b of strays()) {
          g.fx.burst(b.x, b.y, b.z, PALETTE.pink, 10);
          b.remove();
        }
      }
      count();
      m.progress("Bugs", total, total);
      g.audio.sfx("checkpoint");

      if (w < WAVES.length - 1) {
        // a breath: something for the Charge, fresh barrels, and the place to pick up from
        yard.lamps(PALETTE.green);
        drop("health", w === 0 ? [-1, 11] : [5, 12], 50);
        drop(w === 0 ? "health" : "armor", w === 0 ? [6, 14] : [-3, 15], 50);
        m.checkpoint(STAGES[w]);
        m.objective("Catch your breath", "More are on the way");
        await m.race(m.wait(5), m.until(() => g.player.health >= 100));
      }
    }

    // the yard is clean: the moment stretches, the lamps go green and the sky over the Depot says so
    yard.lamps(PALETTE.green);
    g.audio.tension = tension;
    g.fx.slowmo(0.35, 1.1);
    g.fx.fireworks(centre.x, centre.z, 3);
    m.objective("Yard clear");
    if (bursts >= 3) g.ui.toast(`${bursts} barrels sent flying`, "star", 4);
    await m.say(GIVER, "Yard's clean. You'd be surprised how rare that is.", 3);
  },
};

export default cleanTables;
