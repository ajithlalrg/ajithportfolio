/**
 * The robots who live in the city: the crowd on the pavements, and the robots the missions send for.
 * robot.ts is one body and how it moves, crowd.ts is who is out and what they do; this file is what happens to them.
 */
import { createCrowd } from "./peds/crowd";
import { createIcons } from "./peds/icons";
import { Robot, type Host } from "./peds/robot";
import { buildWalks } from "./peds/walks";
import type { Clip, ModuleFactory, Ped, PedsApi, Vehicle } from "./types";
import { clamp, headingTo, pick, seeded, turn } from "./util";

/** as far as a fist lands: the same reach the player's own punch looks for */
const REACH = 2.1;
/** slower than this a vehicle only pushes */
const HARD = 3;

const factory: ModuleFactory = (g) => {
  const all: Robot[] = [];
  const rng = seeded(90817 + Math.floor(Math.random() * 1e6)); // a different crowd every visit
  const icons = createIcons(g);
  const offs: (() => void)[] = [];
  /** things that happen a moment after their cause: a cheer runs through a crowd, it does not go off at once */
  const later: { at: number; r: Robot; run: (r: Robot) => void }[] = [];
  const soon = (r: Robot, seconds: number, run: (r: Robot) => void) => later.push({ at: g.time + seconds, r, run });
  let nextWave = 0;
  let turnOf = 0;

  /* what the camera sees, read once a frame */
  let seenAt = -1;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let fx = 0;
  let fz = 1;
  let wide = 1;
  const eye = () => {
    if (seenAt === g.frame) return;
    seenAt = g.frame;
    const e = g.camera.matrixWorld.elements;
    cx = e[12];
    cy = e[13];
    cz = e[14];
    const h = Math.hypot(e[8], e[10]) || 1;
    fx = -e[8] / h;
    fz = -e[10] / h;
    // half the angle the picture covers from side to side, and some to spare
    wide = Math.atan(Math.tan((g.camera.fov * Math.PI) / 360) * g.camera.aspect) + 0.12;
  };

  let host: Host | null = null;
  let crowd: ReturnType<typeof createCrowd> | null = null;
  /** Everything here stands on the streets and the walls, so it is made when they are all in place. */
  const ready = () => {
    if (host && crowd) return { host, crowd };
    host = {
      g,
      walks: buildWalks(g),
      rng,
      all,
      drop(r) {
        const i = all.indexOf(r);
        if (i >= 0) all.splice(i, 1);
        crowd?.recycle(r);
      },
      hidden(x, z) {
        eye();
        const dx = x - cx;
        const dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (d < 3) return false;
        if (Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1)) > wide + 1 / d) return true;
        return !g.physics.clear(cx, cz, x, z, Math.max(1.9, cy * 0.5));
      },
    };
    crowd = createCrowd(host);
    return { host, crowd };
  };

  /* ------------------------------------------------------------ vehicles */

  const mine = (v: Vehicle) => v === g.player.vehicle;
  /** One robot and one vehicle: pushed aside, knocked flying, or warned in time. */
  function meet(r: Robot, v: Vehicle, dt: number) {
    const dx = r.x - v.x;
    const dz = r.z - v.z;
    const d2 = dx * dx + dz * dz;
    const s2 = v.vx * v.vx + v.vz * v.vz;
    if (d2 > 30 + s2 * 3) return;
    if (r.y - v.y > 1.7 || v.y - r.y > 1.5) return;
    const sin = Math.sin(v.heading);
    const cos = Math.cos(v.heading);
    const across = dx * cos - dz * sin;
    const along = dx * sin + dz * cos;
    const halfW = v.spec.width / 2 + 0.26;
    const halfL = v.spec.length / 2 + 0.26;
    const speed = Math.sqrt(s2);
    const reach = speed * dt;
    const going = v.vx * sin + v.vz * cos;
    if (Math.abs(across) < halfW && along < halfL + (going > 0 ? reach : 0) && along > -halfL - (going < 0 ? reach : 0)) {
      // a robot of a mission stands its ground against a car that is only parking beside it
      if (speed > (r.scripted ? 6 : HARD) && dx * v.vx + dz * v.vz > -speed * 0.8) {
        if (r.soft > g.time) return;
        const first = r.act !== "lie" && r.act !== "rise";
        const side = Math.sign(across) || 1;
        const out = clamp(speed * 0.22, 1, 5) * side;
        const keep = Math.min(speed * 0.72 + 1.5, 21) / speed;
        r.launch(v.vx * keep + cos * out, v.vz * keep - sin * out, clamp(3 + speed * 0.2, 3.4, 8.6) * (first ? 1 : 0.6), first ? speed : 4);
        g.audio.sfx("robot", { x: r.x, z: r.z, volume: clamp(0.5 + speed / 30, 0.5, 1), rate: 0.9 + rng() * 0.25 });
        g.fx.sparks(r.x, r.y + 0.8, r.z, v.vx, v.vz, 10);
        if (first) g.events.emit("ped:hit", { ped: r, by: "vehicle", vehicle: v });
        return;
      }
      if (r.act === "fly") return;
      // out by the nearest side
      const w = halfW - Math.abs(across);
      const l = halfL - Math.abs(along);
      const k = Math.min(1, dt * 14);
      if (w < l) {
        const s = (Math.sign(across) || 1) * w * k;
        r.x += cos * s;
        r.z -= sin * s;
      } else {
        const s = (Math.sign(along) || 1) * l * k;
        r.x += sin * s;
        r.z += cos * s;
      }
      return;
    }
    if (speed < 5 || r.down || r.seat) return;
    // will it pass through here? the traffic is trusted to keep to its lane, Kit is not
    const wild = mine(v) || !v.kinematic;
    const time = (dx * v.vx + dz * v.vz) / s2;
    if (time < 0 || time > (wild ? 1.2 : 0.7)) return;
    const miss = (dx * v.vz - dz * v.vx) / speed;
    if (Math.abs(miss) > v.spec.width / 2 + (wild ? (r.fear > 0 || r.act === "flee" ? 2.2 : 1.5) : 0.6)) return;
    r.fear += dt;
    if (r.act === "flee") {
      if (r.actLen - r.actT < 0.5) r.actLen += 0.3;
      return;
    }
    // some are quick on their feet, and some only stare
    if (r.fear < (r.scripted ? 0.05 : r.nerve) || r.stares) {
      if (r.fear - dt <= 0) r.look("surprised", 1.5);
      return;
    }
    if (r.firm) return;
    const side = Math.sign(miss) || 1;
    // across its path to the nearer side, and a little the way it is going
    r.flee((v.vz / speed) * side + (v.vx / speed) * 0.35, (-v.vx / speed) * side + (v.vz / speed) * 0.35, r.scripted ? 0.6 : 1.3 + rng() * 0.9);
  }

  /* ------------------------------------------------------------ each other */

  function apart(dt: number) {
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.seat || a.down || a.every > 2) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const dx = b.x - a.x;
        if (dx > 2.4 || dx < -2.4 || b.seat || b.down || Math.abs(a.y - b.y) > 1) continue;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 2.4 || d < 1e-4) continue;
        const nx = dx / d;
        const nz = dz / d;
        const min = 0.72 * Math.max(0.85, (a.size + b.size) / 2);
        if (d < min) {
          const push = (min - d) * Math.min(1, dt * 10);
          const ka = a.still ? (b.still ? 0.5 : 0) : b.still ? 1 : 0.5;
          a.x -= nx * push * ka;
          a.z -= nz * push * ka;
          b.x += nx * push * (1 - ka);
          b.z += nz * push * (1 - ka);
        }
        // coming towards each other: both keep left, as on the road
        const close = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (close < 0.5) continue;
        const aside = Math.min(1.3, close * 0.5) * (1 - d / 2.6);
        if (!a.still) {
          a.sideX += nz * aside;
          a.sideZ -= nx * aside;
        }
        if (!b.still) {
          b.sideX -= nz * aside;
          b.sideZ += nx * aside;
        }
      }
    }
  }

  function kit(dt: number) {
    const p = g.player;
    if (p.mode !== "foot") return;
    const pos = p.pos;
    const vx = Math.sin(p.heading) * p.speed;
    const vz = Math.cos(p.heading) * p.speed;
    for (const r of all) {
      if (r.seat || r.down) continue;
      const dx = r.x - pos.x;
      const dz = r.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 49 || Math.abs(r.y - pos.y) > 1.2) continue;
      const d = Math.sqrt(d2) || 0.01;
      const nx = dx / d;
      const nz = dz / d;
      const min = 0.4 + 0.34 * r.size;
      if (d < min) {
        const push = (min - d) * Math.min(1, dt * 16);
        const mineShare = p.frozen ? 0 : r.still ? 1 : 0.3;
        // the player part moves Kit from where it finds it, and keeps it out of walls: a nudge here is enough
        pos.x -= nx * push * mineShare;
        pos.z -= nz * push * mineShare;
        r.x += nx * push * (1 - mineShare);
        r.z += nz * push * (1 - mineShare);
        if (p.speed > 6 && vx * nx + vz * nz > 4 && !r.scripted && r.free && !r.still) {
          // run into at a sprint: a stagger, and a look
          r.vx += nx * 3.5;
          r.vz += nz * 3.5;
          r.startle(pos.x, pos.z);
        }
      }
      if (r.scripted || d > 3.4) {
        if (!r.scripted && r.every === 1) hello(r, d, pos.x, pos.z);
        continue;
      }
      const close = vx * nx + vz * nz;
      const miss = nx * vz - nz * vx;
      if (close > 1.5 && Math.abs(miss) < close * 0.6 && !r.still) {
        // Kit is in a hurry: to the side it is already on
        const side = miss >= 0 ? 1 : -1;
        const s = Math.hypot(vx, vz);
        const strength = (1 - d / 3.6) * clamp(close * 0.7, 1.6, 4.2);
        r.sideX += (vz / s) * side * strength;
        r.sideZ -= (vx / s) * side * strength;
      } else if (r.every === 1) hello(r, d, pos.x, pos.z);
    }
  }
  /** A wave for the newest courier in town. */
  function hello(r: Robot, d: number, x: number, z: number) {
    if (g.time < nextWave || g.time < r.greet || d < 1.4 || d > 6.5 || !r.free || r.cross > g.time || g.paused || g.player.speed > 5.5) return;
    if (r.rig.clip === "Sitting" || r.rig.clip === "Dance") return;
    // only if it has Kit in front of it
    if (Math.abs(turn(r.heading, headingTo(r.x, r.z, x, z))) > 0.9) return;
    nextWave = g.time + 2.5 + rng() * 3.5;
    r.greet = g.time + 30;
    r.heading = headingTo(r.x, r.z, x, z);
    r.emote("Wave");
    r.feel(rng() < 0.7 ? "hello" : "heart", 1.7);
  }

  /* -------------------------------------------------------------- events */

  /** Runs for every robot of the crowd that is free to react within r of a point. */
  const around = (x: number, z: number, r: number, run: (p: Robot, d: number) => void) => {
    for (const p of all) {
      if (p.scripted || p.seat || p.down) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < r) run(p, d);
    }
  };
  const cheer = (x: number, z: number, r: number, clips: Clip[]) =>
    around(x, z, r, (p) =>
      soon(p, rng() * 0.7, (q) => {
        if (!q.free) return;
        q.heading = headingTo(q.x, q.z, x, z);
        q.emote(pick(rng, clips));
        q.feel(rng() < 0.5 ? "heart" : "tick", 1.8);
      }),
    );
  const scare = (x: number, z: number, r: number, seconds: number) => around(x, z, r, (p, d) => soon(p, d * 0.015 + rng() * 0.15, (q) => q.flee(q.x - x, q.z - z, seconds * (0.8 + rng() * 0.5))));

  offs.push(
    g.events.on("vehicle:horn", ({ vehicle: v }) => {
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      around(v.x, v.z, 15, (p, d) => {
        const along = (p.x - v.x) * s + (p.z - v.z) * c;
        const across = (p.x - v.x) * c - (p.z - v.z) * s;
        // in its way: off, quickly. Beside it: a hop
        if (along > 0 && Math.abs(across) < 3.2) soon(p, 0.05 + rng() * 0.15, (q) => q.flee(c * (Math.sign(across) || 1) + s * 0.3, -s * (Math.sign(across) || 1) + c * 0.3, 1.2 + rng() * 0.6));
        else if (d < 11) soon(p, 0.05 + rng() * 0.25, (q) => q.startle(v.x, v.z));
      });
    }),
    g.events.on("player:punch", ({ x, z, heading }) => {
      let hit: Robot | null = null;
      let least = REACH;
      const y = g.player.pos.y;
      for (const r of all) {
        if (r.seat || r.down || Math.abs(r.y - y) > 1.4) continue;
        const d = Math.hypot(r.x - x, r.z - z);
        if (d >= least || (d > 0.3 && Math.abs(turn(heading, headingTo(x, z, r.x, r.z))) > 1)) continue;
        least = d;
        hit = r;
      }
      if (hit) {
        const h = least > 0.3 ? headingTo(x, z, hit.x, hit.z) : heading;
        hit.launch(Math.sin(h) * 6.4, Math.cos(h) * 6.4, 3.6, 6.4);
        hit.look("angry", 6);
        g.audio.sfx("robot", { x: hit.x, z: hit.z, volume: 0.8, rate: 1.1 });
        g.events.emit("ped:hit", { ped: hit, by: "player" });
      }
      around(x, z, hit ? 10 : 4.5, (p, d) => {
        if (p === hit || (!hit && Math.abs(turn(heading, headingTo(x, z, p.x, p.z))) > 1.2)) return;
        soon(p, 0.08 + d * 0.03 + rng() * 0.2, (q) => q.flee(q.x - x, q.z - z, 2 + rng() * 1.6));
      });
    }),
    g.events.on("stunt", (e) => {
      if (e.kind === "nearmiss") around(e.x, e.z, 14, (p) => soon(p, rng() * 0.2, (q) => q.startle(e.x, e.z)));
      else if (e.kind === "jump" && e.value > 9) cheer(e.x, e.z, 32, ["Wave", "ThumbsUp", "Yes"]);
      else if (e.kind === "drift" && e.value > 1.4) cheer(e.x, e.z, 20, ["ThumbsUp", "Yes", "Wave"]);
    }),
    g.events.on("mission:pass", () => cheer(g.player.pos.x, g.player.pos.z, 32, ["ThumbsUp", "ThumbsUp", "Wave", "Yes"])),
    g.events.on("vehicle:crash", (e) => {
      if (e.force > 7) around(e.x, e.z, 16, (p) => soon(p, rng() * 0.2, (q) => q.startle(e.x, e.z)));
    }),
    g.events.on("vehicle:destroyed", ({ vehicle: v }) => {
      for (const p of [...v.passengers]) {
        p.alight();
        p.knock(v.x, v.z, 7);
      }
      scare(v.x, v.z, 30, 3);
    }),
    // whoever was inside is put out before the vehicle is forgotten
    g.events.on("vehicle:removed", ({ vehicle: v }) => {
      for (const p of [...v.passengers]) p.alight();
    }),
    g.events.on("quality:change", () => crowd?.adjust()),
  );

  /** Bugs are bad company: whoever sees one near runs. */
  function bugs(r: Robot) {
    if (r.scripted || !(r.free || r.act === "emote")) return;
    for (const e of g.combat.enemies) {
      if (e.dead) continue;
      const dx = r.x - e.x;
      const dz = r.z - e.z;
      if (dx * dx + dz * dz < 130) {
        r.flee(dx, dz, 2.5);
        return;
      }
    }
  }

  const api: PedsApi = {
    get all(): readonly Ped[] {
      return all;
    },
    get density() {
      return crowd?.density ?? density;
    },
    set density(v) {
      density = v;
      if (crowd) crowd.density = v;
    },
    spawn(x, z, opts = {}) {
      const c = ready();
      if (!opts.scripted) return c.crowd.join(x, z, opts.heading ?? 0, opts.color);
      const rig = g.rigs.create({ color: opts.color ?? "#9a6bff" });
      g.scene.add(rig.root);
      const r = new Robot(c.host, rig, x, z, opts.heading ?? 0, true);
      all.push(r);
      return r;
    },
    clear(x, z, r) {
      crowd?.sweep(x, z, r);
    },
    gather(x, z, opts = {}) {
      return ready().crowd.gather(x, z, opts.mood ?? "dance", opts.count ?? 4, opts.radius ?? 2.3);
    },
    start() {
      ready().crowd.density = density;
    },
    update(dt) {
      const c = ready().crowd;
      c.populate(dt);
      eye();
      for (let i = later.length - 1; i >= 0; i--) {
        const l = later[i];
        if (l.at > g.time) continue;
        later[i] = later[later.length - 1];
        later.pop();
        if (!l.r.gone && !l.r.down && !l.r.seat) l.run(l.r);
      }
      const cars = g.vehicles.all;
      for (let i = 0; i < cars.length; i++) for (let j = 0; j < all.length; j++) if (!all[j].seat) meet(all[j], cars[i], dt);
      apart(dt);
      kit(dt);
      turnOf++;
      // on foot the camera stands a few metres behind Kit: how far that is, or 0 when there is no such line to keep clear
      const line = g.player.mode === "foot" && !g.player.frozen ? Math.min(9, (g.player.pos.x - cx) * fx + (g.player.pos.z - cz) * fz) : 0;
      icons.begin();
      // a robot may leave while it is being moved, so the list is read from its end
      for (let i = all.length - 1; i >= 0; i--) {
        const r = all[i];
        const dx = r.x - cx;
        const dz = r.z - cz;
        const d2 = dx * dx + dz * dz;
        const behind = dx * fx + dz * fz < -2;
        r.every = r.seat || r.down || r.act === "flee" ? 1 : behind ? (d2 < 225 ? 2 : 4) : d2 < 2500 ? 1 : d2 < 7000 ? 2 : 3;
        r.owed += dt;
        if (!r.scripted && !r.seat) {
          // nobody walks between the camera and Kit for long, and a head against the lens is not drawn at all
          const on = dx * fx + dz * fz;
          const off = dx * fz - dz * fx;
          if (on > -0.5 && on < line - 0.3 && Math.abs(off) < 1.25 && !r.still) {
            const aside = (off < 0 ? -1 : 1) * 2.4;
            r.sideX += fz * aside;
            r.sideZ -= fx * aside;
          }
          if (r.act !== "sunk") r.rig.root.visible = d2 > 1.7;
        }
        if ((turnOf + r.id) % 20 === 0) {
          bugs(r);
          r.shadow(d2 < 3600);
        }
        if ((turnOf + r.id) % r.every === 0) {
          // a long wait is walked in steps short enough for walls
          r.update(Math.min(0.14, r.owed));
          r.owed = 0;
        }
        const b = r.bubble;
        if (b && !behind && d2 < 1500 && !r.seat) icons.put(r.x, r.y + 1.98 * r.size, r.z, b);
      }
      icons.end();
    },
    dispose() {
      for (const off of offs) off();
      for (const r of [...all]) r.remove();
      crowd?.dispose();
      icons.dispose();
      later.length = 0;
    },
  };
  let density = 1;
  return { peds: api };
};
export default factory;
