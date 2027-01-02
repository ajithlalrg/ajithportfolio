/**
 * Favours: the small errands a robot asks of Kit at the end of a chat. One at a time, half a minute to a minute and
 * a half each, and never while a ticket or a side job runs. Whatever happens, the city is left as it was found.
 */
import type * as THREE from "three";
import { money, PALETTE, WORDS } from "../config";
import type { Blip, Ped, Vehicle } from "../types";
import { clamp, dist, headingTo } from "../util";
import { ASK, CALL, DONE, draw } from "./lines";
import { person, type Person } from "./people";
import { gone, letGo, take, type Town } from "./town";

export type FavourKind = "parcel" | "race" | "escort" | "drone" | "photo";
export interface Plan {
  kind: FavourKind;
  /** what the robot says when it asks */
  ask: string;
  x: number;
  z: number;
  /** who the parcel is for */
  to: Person | null;
}
export interface Favours {
  readonly active: FavourKind | null;
  /** real time of the last photo, for the frame the HUD flashes */
  readonly snap: number;
  /** where the running one leads */
  readonly at: { x: number; z: number } | null;
  /** May one start now? */
  free(): boolean;
  /** Makes one up for this robot: the next kind in turn, or the one asked for. */
  plan(ped: Ped, who: Person, kind?: FavourKind): Plan;
  start(plan: Plan, ped: Ped, who: Person): void;
  abort(): void;
  update(dt: number): void;
  dispose(): void;
}

const SHELLS = ["#4a5cff", "#17c98d", "#ff4fa8", "#38cfe8", "#b4e04a"];
const TURN: readonly FavourKind[] = ["parcel", "drone", "race", "escort", "photo"];

export function createFavours(t: Town, marker: THREE.Mesh, drone: THREE.Mesh): Favours {
  const { g, rng } = t;
  let run: {
    kind: FavourKind;
    ped: Ped;
    who: Person;
    x: number;
    z: number;
    to: Person | null;
    other: Ped | null;
    blip: Blip | null;
    t: number;
    limit: number;
    length: number;
    /** race: the robot is there. drone: the last signal shown. */
    there: boolean;
    signal: number;
    beep: number;
    fuss: number;
    over: boolean;
  } | null = null;
  let turnOf = Math.floor(rng() * TURN.length);
  let snap = 0;
  let restAt = 0;
  /** the receiver of a parcel stays a while after it is thanked, then goes when Kit has left */
  const guests: { ped: Ped; until: number }[] = [];
  const kitAt = g.player.pos;

  const free = () => run === null && g.missions.active === null && g.jobs.active === null && !g.cam.inCutscene && g.time >= restAt && g.heat.level < 1;

  function spot(x: number, z: number, min: number, max: number) {
    for (let k = 0; k < 6; k++) {
      const p = g.world.randomPavement(rng, x, z, min, max);
      if (p && !g.world.isWater(p.x, p.z) && g.world.tile(p.x, p.z) !== "bridge") return p;
    }
    return null;
  }

  function plan(ped: Ped, who: Person, want?: FavourKind): Plan {
    let kind = want ?? TURN[turnOf++ % TURN.length];
    let at = kind === "parcel" ? spot(ped.x, ped.z, 150, 300) : kind === "race" ? spot(ped.x, ped.z, 45, 75) : kind === "escort" ? spot(ped.x, ped.z, 90, 150) : kind === "drone" ? spot(ped.x, ped.z, 25, 55) : null;
    // nowhere to send Kit from here (a pier, a rock): a picture can be taken anywhere
    if (!at && kind !== "photo") kind = "photo";
    at ??= { x: ped.x, z: ped.z, heading: 0 };
    let to: Person | null = null;
    if (kind === "parcel") {
      const home = g.world.districtAt(at.x, at.z).id;
      for (let k = 0; k < 4 && (!to || to.key === who.key); k++) to = person(home, SHELLS[Math.floor(rng() * SHELLS.length)], Math.floor(rng() * 6));
    }
    const ask = t.line(draw(rng, ASK[kind]), { to: to?.name ?? "", where: t.where(at.x, at.z) });
    return { kind, ask, x: at.x, z: at.z, to };
  }

  /* the plates this favour has put on the HUD: only those are taken down again, never a ticket's own */
  let plate: { text: string; sub?: string } | null = null;
  let clock: { label?: string } | null = null;
  let bar: { label: string; value: number; max: number } | null = null;
  const objective = (text: string, sub?: string) => {
    plate = { text, sub };
    g.ui.set({ objective: plate });
  };
  function show(x: number, z: number, label: string, nav: boolean) {
    marker.position.set(x, g.world.ground(x, z), z);
    marker.visible = true;
    if (run) run.blip = g.blips.add({ x, z, icon: "drop", label, pin: true, color: PALETTE.sun });
    if (nav) g.nav.set({ x, z }, label);
  }

  function start(p: Plan, ped: Ped, who: Person) {
    if (run) return;
    const length = dist(ped.x, ped.z, p.x, p.z);
    run = { kind: p.kind, ped, who, x: p.x, z: p.z, to: p.to, other: null, blip: null, t: 0, limit: 90, length, there: false, signal: -1, beep: 0, fuss: 0, over: false };
    g.save.stat("social.favours.asked", 1);
    if (p.kind === "parcel") {
      const to = p.to ?? who;
      letGo(ped);
      run.limit = clamp(45 + length / 5, 60, 110);
      const shell = to.key.split(":")[1] ?? SHELLS[0];
      run.other = g.peds.spawn(p.x, p.z, { scripted: true, color: shell, heading: headingTo(p.x, p.z, ped.x, ped.z) });
      run.other.data.who = to;
      show(p.x, p.z, `Parcel for ${to.name}`, true);
      objective(`Take the parcel to ${to.name}`, `${WORDS.favour} for ${who.first}. On foot or on wheels`);
      g.ui.toast(`Parcel for ${to.name}`, "ticket");
    } else if (p.kind === "race") {
      take(ped, "favour", g, 120);
      ped.attend?.(null);
      run.limit = 45;
      show(p.x, p.z, "Finish", false);
      objective(`Race ${who.first} to the light`, "On foot. No wheels");
      g.audio.sfx("go");
      // a head start of half a second, for good manners
      void ped.walkTo(p.x, p.z, true).then(() => {
        if (run && run.ped === ped && run.kind === "race") run.there = true;
      });
    } else if (p.kind === "escort") {
      take(ped, "favour", g, 200);
      ped.attend?.(null);
      ped.follow(kitAt);
      run.limit = clamp(50 + length / 2, 80, 130);
      show(p.x, p.z, `${who.first}'s corner`, true);
      objective(`Walk ${who.first} to the light`, "Keep close, and keep the traffic off");
    } else if (p.kind === "drone") {
      letGo(ped);
      drone.position.set(p.x, g.world.ground(p.x, p.z) + 0.7, p.z);
      drone.visible = true;
      objective(`Find ${who.first}'s drone`, "Follow the beeps: faster is warmer");
    } else {
      take(ped, "favour", g, 30);
      picture(ped);
    }
    if (p.kind !== "photo") {
      clock = { label: WORDS.favour };
      g.ui.set({ timer: clock });
    }
  }

  /** The robot poses beside Kit, the camera comes round in front, and a frame flashes. */
  function picture(ped: Ped) {
    const kx = kitAt.x;
    const kz = kitAt.z;
    const mx = (kx + ped.x) / 2;
    const mz = (kz + ped.z) / 2;
    const across = headingTo(kx, kz, ped.x, ped.z) + Math.PI / 2;
    // from whichever side has the room, and the side the view is already on when both do
    const side = (g.camera.position.x - mx) * Math.sin(across) + (g.camera.position.z - mz) * Math.cos(across) >= 0 ? 1 : -1;
    let far = 2.6;
    let h = across + (side > 0 ? 0 : Math.PI);
    for (const flip of [0, Math.PI]) {
      const hit = g.physics.ray(mx, mz, mx + Math.sin(h + flip) * 5, mz + Math.cos(h + flip) * 5, 1);
      if (!hit || hit.t * 5 > 3) {
        h += flip;
        far = hit ? Math.max(2.6, hit.t * 5 - 0.5) : 4.4;
        break;
      }
    }
    const cx = mx + Math.sin(h) * far;
    const cz = mz + Math.cos(h) * far;
    const y = kitAt.y;
    g.player.heading = headingTo(kx, kz, cx, cz);
    ped.attend?.({ x: cx, z: cz });
    ped.heading = headingTo(ped.x, ped.z, cx, cz);
    g.player.emote("ThumbsUp");
    ped.emote?.("Wave");
    t.soon(0.75, () => {
      if (!run || run.kind !== "photo") return;
      snap = performance.now();
      g.post.flash("#ffffff", 0.9, 0.35);
      g.audio.sfx("click", { volume: 1, rate: 0.7 });
    });
    void g.cam
      .cutscene([{ from: [cx, y + 1.25, cz], to: [mx + Math.sin(h) * (far - 0.7), y + 1.3, mz + Math.cos(h) * (far - 0.7)], look: [mx, y + 1.05, mz], seconds: 1.5, fov: 40 }])
      .then(() => {
        if (run && run.kind === "photo" && run.ped === ped) finish(true, draw(rng, DONE.photo), 40);
      });
  }

  function clear() {
    if (!run) return;
    run.blip?.remove();
    run.blip = null;
    marker.visible = false;
    drone.visible = false;
    if (g.nav.dest && Math.abs(g.nav.dest.x - run.x) < 0.01 && Math.abs(g.nav.dest.z - run.z) < 0.01) g.nav.set(null);
    // a ticket that has just begun may have written its own plates over these: those stay
    const ui = g.ui.get();
    if (plate && ui.objective === plate) g.ui.set({ objective: null });
    if (clock && ui.timer === clock) {
      g.ui.set({ timer: null });
      g.ui.fast.timer = 0;
    }
    if (bar && ui.progress === bar) g.ui.set({ progress: null });
    plate = clock = bar = null;
  }
  /** The end of it: pay, a word from whoever is pleased, and a friend made. */
  function finish(won: boolean, words: string, pay: number, by?: Ped | null) {
    const r = run;
    if (!r || r.over) return;
    r.over = true;
    clear();
    run = null;
    restAt = g.time + 20;
    const speaker = by ?? r.ped;
    const alive = !gone(speaker);
    if (alive) t.say(speaker, by && r.to ? r.to : r.who, t.line(words, { from: r.who.first, name: r.who.name }), 4.5);
    if (!gone(r.ped)) {
      r.ped.follow(null);
      if (r.ped.state === "ride") r.ped.alight();
      letGo(r.ped);
      // it stays to say its piece, even when the race left Kit a street behind
      r.ped.held = g.time + 8;
      if (won && r.ped.state !== "down") r.ped.emote?.("ThumbsUp");
    }
    if (r.other) guests.push({ ped: r.other, until: g.time + 25 });
    if (!won) return;
    g.save.stat("social.favours", 1);
    g.wallet.add(pay, "favour");
    t.flow(120 + pay, WORDS.favour);
    g.ui.toast(`${WORDS.favour} done: +${money(pay)}`, "check");
    if (alive) {
      speaker.feel?.("heart", 2.4);
      g.fx.burst(speaker.x, (speaker.y ?? 0) + 1.6, speaker.z, PALETTE.sun, 10);
    }
    t.befriend(r.who, r.ped);
  }
  function fail(words: string) {
    const r = run;
    if (!r) return;
    const at = r.ped;
    finish(false, words, 0);
    if (!gone(at)) at.feel?.("dots", 2);
    g.ui.toast(`${WORDS.favour} dropped`, "close");
  }

  const offs = [
    g.events.on("mission:start", () => abort()),
    g.events.on("vehicle:enter", ({ vehicle }: { vehicle: Vehicle }) => {
      if (!run) return;
      if (run.kind === "race") fail("Wheels! That's not a race, that's a delivery.");
      else if (run.kind === "escort" && vehicle.spec.seats > 1 && run.ped.state !== "down") run.ped.board(vehicle);
    }),
    g.events.on("vehicle:exit", () => {
      if (!run || run.kind !== "escort" || gone(run.ped)) return;
      if (run.ped.state === "ride") run.ped.alight();
      run.ped.follow(kitAt);
    }),
    g.events.on("player:down", () => {
      if (run) fail("Oh dear. You rest. I'll manage.");
    }),
    g.events.on("heat:caught", () => abort()),
  ];

  function abort() {
    const r = run;
    if (!r) return;
    r.over = true;
    clear();
    run = null;
    restAt = g.time + 10;
    if (!gone(r.ped)) {
      r.ped.follow(null);
      if (r.ped.state === "ride") r.ped.alight();
      letGo(r.ped);
    }
    if (r.other && !gone(r.other)) r.other.remove();
  }

  function update(dt: number) {
    for (let i = guests.length - 1; i >= 0; i--) {
      const guest = guests[i];
      if (gone(guest.ped)) guests.splice(i, 1);
      else if (g.time > guest.until && dist(guest.ped.x, guest.ped.z, kitAt.x, kitAt.z) > 45) {
        guest.ped.remove();
        guests.splice(i, 1);
      }
    }
    const r = run;
    if (!r) return;
    if (r.kind === "photo") return;
    if (g.jobs.active !== null) return abort();
    r.t += dt;
    const left = r.limit - r.t;
    if (g.ui.get().timer === clock) g.ui.fast.timer = Math.max(0, left);
    if (left <= 0) return fail(draw(rng, DONE.late));
    if (gone(r.ped) && r.kind !== "parcel" && r.kind !== "drone") return abort();
    const kd = dist(kitAt.x, kitAt.z, r.x, r.z);
    const v = g.player.vehicle;
    if (marker.visible) marker.rotation.y += dt * 0.8;

    if (r.kind === "parcel") {
      const other = r.other;
      if (!other || gone(other)) return abort();
      if (kd < 30 && r.fuss <= 0) {
        r.fuss = 6;
        other.heading = headingTo(other.x, other.z, kitAt.x, kitAt.z);
        other.emote?.("Wave");
        other.feel?.("hello", 2);
      }
      r.fuss -= dt;
      if (kd < (v ? 7 : 3.4) && Math.abs(g.player.speed) < 5) {
        other.attend?.(kitAt);
        other.emote?.("ThumbsUp");
        finish(true, draw(rng, DONE.parcel), Math.round(40 + r.length / 5), other);
      }
    } else if (r.kind === "race") {
      if (r.ped.state === "down") return finish(true, draw(rng, DONE.raceWon), 60);
      if (kd < 3.2 && !v) return finish(true, draw(rng, DONE.raceWon), 60);
      if (r.there) return finish(true, draw(rng, DONE.raceLost), 15);
    } else if (r.kind === "escort") {
      const ped = r.ped;
      if (ped.state === "down") return fail(draw(rng, DONE.escortLost));
      const pd = dist(ped.x, ped.z, r.x, r.z);
      r.fuss -= dt;
      if (r.fuss <= 0 && ped.state !== "ride" && dist(ped.x, ped.z, kitAt.x, kitAt.z) > 11) {
        r.fuss = 7;
        t.say(ped, r.who, draw(rng, CALL.nervous), 1.8, true);
        ped.feel?.("bang", 1.2);
      }
      if (pd < 6 && kd < 9 && Math.abs(g.player.speed) < 5) finish(true, draw(rng, DONE.escort), Math.round(50 + r.length / 4));
    } else {
      // the drone: a beep that quickens, and a signal that fills as Kit closes in
      drone.rotation.y += dt * 2.2;
      drone.position.y = g.world.ground(r.x, r.z) + 0.7 + Math.sin(r.t * 3) * 0.12;
      r.beep -= dt;
      if (r.beep <= 0) {
        r.beep = clamp(kd / 28, 0.16, 1.5);
        g.audio.sfx("countdown", { x: r.x, z: r.z, volume: 0.55, rate: 1.5 });
      }
      const signal = Math.round(clamp(1 - kd / 60, 0, 1) * 10);
      if (signal !== r.signal) {
        const warmer = signal > r.signal;
        r.signal = signal;
        bar = { label: warmer ? "Signal: warmer" : "Signal: colder", value: signal, max: 10 };
        g.ui.set({ progress: bar });
      }
      if (kd < 2.4 && !v) {
        g.fx.burst(r.x, 1, r.z, PALETTE.cyan, 14);
        g.audio.sfx("pickup");
        finish(true, draw(rng, DONE.drone), 60);
      }
    }
  }

  return {
    get active() {
      return run ? run.kind : null;
    },
    get snap() {
      return snap;
    },
    get at() {
      return run;
    },
    free,
    plan,
    start,
    abort,
    update,
    dispose() {
      abort();
      for (const off of offs) off();
      for (const guest of guests) if (!gone(guest.ped)) guest.ped.remove();
      guests.length = 0;
    },
  };
}
