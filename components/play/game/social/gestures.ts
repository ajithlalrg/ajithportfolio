/**
 * Kit's own gestures, and how the street answers them: a wave is waved back, a thumbs-up is cheered, a neighbour sits
 * down beside a sitting Kit, and a dance grows into a flash mob for as long as Kit keeps dancing.
 */
import type { Clip, GestureWheel, Ped } from "../types";
import { dist, headingTo } from "../util";
import { CALL } from "./lines";
import type { Person } from "./people";
import { gone, letGo, take, taken, type Town } from "./town";

export const GESTURES: readonly { clip: Clip; label: string }[] = [
  { clip: "Wave", label: "Wave" },
  { clip: "Dance", label: "Dance" },
  { clip: "ThumbsUp", label: "Cheer" },
  { clip: "Yes", label: "Nod" },
  { clip: "No", label: "Nope" },
  { clip: "Sitting", label: "Sit" },
];
/** how many dance along at most */
const MOB = 8;
/** where they stand round Kit: the angle from the way Kit faces, and how far out */
const SLOTS: readonly (readonly [number, number])[] = [
  [0.75, 2.6],
  [-0.75, 2.6],
  [1.55, 2.5],
  [-1.55, 2.5],
  [0, 3.6],
  [2.3, 2.8],
  [-2.3, 2.8],
  [3.14, 3.4],
];
/** the Dance clip, in seconds: everyone starts it again together */
const BAR = 3.33;

export interface Gestures {
  readonly wheel: GestureWheel;
  /** The touch button: the strip stays open until one is chosen. */
  open(on: boolean): void;
  play(clip: Clip): void;
  /** A robot has asked Kit to dance: it joins first, and is a friend once they have danced together. */
  invite(ped: Ped, who: Person): void;
  /** how many dance with Kit now */
  readonly mob: number;
  update(dt: number): void;
  dispose(): void;
}

export function createGestures(t: Town): Gestures {
  const { g, rng } = t;
  const kitAt = g.player.pos;
  const wheel = { open: false, at: 0, items: GESTURES };
  let holding = false;
  let sticky = 0;
  let armed = true;
  let froze = false;
  let lastPick = 0;

  /* the dance */
  let dancing = false;
  let danceT = 0;
  let barT = 0;
  let recruit = 0;
  let paid = 0;
  const mob: { ped: Ped; slot: number; there: boolean; in: boolean }[] = [];
  let guest: { ped: Ped; who: Person; until: number } | null = null;
  /* sitting */
  let sitter: Ped | null = null;

  const can = () => g.player.mode === "foot" && !g.cam.inCutscene && g.ui.get().screen === "play" && g.player.health > 0;

  function close() {
    wheel.open = false;
    holding = false;
    sticky = 0;
    // only what this strip froze is let go: a cutscene that began meanwhile keeps its own hold
    if (froze && !g.cam.inCutscene) g.player.frozen = false;
    froze = false;
  }

  /** The robots near enough to answer, nearest first, at most n of them. */
  const near: Ped[] = [];
  function gather(r: number, n: number) {
    near.length = 0;
    const all = g.peds.all;
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      if (!t.idle(p) || taken(p)) continue;
      const d = dist(p.x, p.z, kitAt.x, kitAt.z);
      if (d > r || Math.abs((p.y ?? 0) - kitAt.y) > 1.5) continue;
      p.data.gd = d;
      near.push(p);
    }
    near.sort((a, b) => (a.data.gd as number) - (b.data.gd as number));
    if (near.length > n) near.length = n;
    return near;
  }
  const face = (p: Ped) => {
    p.heading = headingTo(p.x, p.z, kitAt.x, kitAt.z);
  };

  function play(clip: Clip) {
    if (!can() || g.player.frozen) return;
    const i = GESTURES.findIndex((x) => x.clip === clip);
    if (i >= 0) lastPick = wheel.at = i;
    g.player.emote(clip);
    g.events.emit("gesture", { clip, x: kitAt.x, z: kitAt.z });
    g.save.stat("social.gestures", 1);
    if (clip === "Dance") return;
    if (clip === "Sitting") {
      if (sitter) return;
      const p = gather(7, 1)[0];
      if (!p) return;
      sitter = p;
      take(p, "sit", g, 90);
      // down beside Kit, on its left
      const h = g.player.heading;
      const x = kitAt.x + Math.cos(h) * 1.25;
      const z = kitAt.z - Math.sin(h) * 1.25;
      void p.walkTo(x, z, false).then(() => {
        if (sitter !== p || gone(p)) return;
        p.heading = h;
        p.attend?.({ x: p.x + Math.sin(h) * 4, z: p.z + Math.cos(h) * 4 }, "Sitting");
        t.call(p, CALL.sit);
      });
      return;
    }
    const list = gather(clip === "Wave" ? 12 : 9, clip === "Yes" || clip === "No" ? 2 : 4);
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      const first = k === 0;
      t.soon(0.25 + k * 0.18 + rng() * 0.2, () => {
        if (gone(p) || !t.idle(p) || taken(p)) return;
        face(p);
        if (clip === "Wave") {
          p.emote?.("Wave");
          p.feel?.(t.known(t.who(p)) ? "heart" : "hello", 1.8);
          if (first) t.call(p, t.known(t.who(p)) ? CALL.hello : CALL.wave);
        } else if (clip === "ThumbsUp") {
          p.emote?.(rng() < 0.6 ? "ThumbsUp" : "Yes");
          p.feel?.("heart", 1.8);
          if (first) t.call(p, CALL.cheer);
        } else {
          p.emote?.(clip === "Yes" ? "Yes" : "No");
          p.feel?.(clip === "Yes" ? "tick" : "ask", 1.6);
          if (first) t.call(p, CALL.nod);
        }
      });
    }
  }

  /* -------------------------------------------------------------- the mob */

  function join(p: Ped, known: boolean) {
    let slot = -1;
    const h = g.player.heading;
    for (let k = 0; k < SLOTS.length && slot < 0; k++) {
      if (mob.some((m) => m.slot === k)) continue;
      const x = kitAt.x + Math.sin(h + SLOTS[k][0]) * SLOTS[k][1];
      const z = kitAt.z + Math.cos(h + SLOTS[k][0]) * SLOTS[k][1];
      if (!g.world.isWater(x, z) && g.physics.clear(kitAt.x, kitAt.z, x, z, kitAt.y + 0.5)) slot = k;
    }
    if (slot < 0) return false;
    const m = { ped: p, slot, there: false, in: false };
    mob.push(m);
    take(p, "mob", g, 120);
    p.attend?.(null);
    p.feel?.("note", 2);
    if (!known) t.call(p, CALL.dance);
    const x = kitAt.x + Math.sin(h + SLOTS[slot][0]) * SLOTS[slot][1];
    const z = kitAt.z + Math.cos(h + SLOTS[slot][0]) * SLOTS[slot][1];
    void p.walkTo(x, z, true).then(() => {
      if (!mob.includes(m) || gone(p)) return;
      // it starts at once, and falls in step with everybody at the next bar
      m.there = m.in = true;
      p.attend?.(kitAt, "Dance");
    });
    return true;
  }
  function leave(i: number, cheer: boolean) {
    const m = mob[i];
    mob.splice(i, 1);
    if (gone(m.ped)) return;
    letGo(m.ped);
    if (cheer && m.ped.state !== "down" && m.ped.state !== "flee") {
      m.ped.emote?.(rng() < 0.5 ? "ThumbsUp" : "Wave");
      m.ped.feel?.("heart", 2);
    }
  }
  /** Everybody starts the dance again on the same beat. */
  function bar() {
    barT = 0;
    for (const m of mob) {
      if (!m.there || gone(m.ped)) continue;
      m.ped.attend?.(kitAt, "Dance");
      // played through once, as Kit's own is: a loop that is already running would not start again
      m.ped.rig.play("Dance", { once: true, fade: 0.15 });
    }
  }
  function stop() {
    dancing = false;
    const n = mob.filter((m) => m.in).length;
    for (let i = mob.length - 1; i >= 0; i--) leave(i, true);
    if (n >= 3) {
      g.ui.toast(`Flash mob of ${n + 1}`, "music");
      g.save.stat("social.mobs", 1);
      g.audio.sfx("firework", { x: kitAt.x, z: kitAt.z, volume: 0.5 });
      g.fx.burst(kitAt.x, kitAt.y + 2.2, kitAt.z, "#ff2d95", 14);
    }
    const best = g.save.stat("social.mob.best");
    if (n + 1 > best) g.save.stat("social.mob.best", n + 1 - best);
  }

  function dance(dt: number) {
    const clip = g.player.emoting;
    if (!dancing) {
      if (clip !== "Dance" || !can() || t.busy()) return;
      dancing = true;
      danceT = barT = paid = 0;
      recruit = 0.9;
      if (guest && !gone(guest.ped) && t.idle(guest.ped)) {
        letGo(guest.ped);
        join(guest.ped, true);
      }
    }
    if (clip !== "Dance") {
      // the clip ran out with Kit still standing there: the dance goes on. Anything else ends it
      const still = Math.hypot(g.input.moveX, g.input.moveY) < 0.3 && !g.input.held("jump") && !g.input.held("melee") && can() && !g.player.frozen && g.player.emoting === null;
      if (!still || barT < BAR - 0.4) return stop();
      g.player.emote("Dance");
      bar();
    }
    danceT += dt;
    barT += dt;
    // should Kit's own clip ever run long, the others still start theirs again in time
    if (barT > BAR + 0.5) bar();
    recruit -= dt;
    if (recruit <= 0 && mob.length < MOB) {
      recruit = 1.1;
      const p = gather(26, 1)[0];
      if (p) join(p, false);
    }
    let there = 0;
    for (let i = mob.length - 1; i >= 0; i--) {
      const m = mob[i];
      if (gone(m.ped) || m.ped.state === "down" || m.ped.state === "flee" || m.ped.state === "ride") {
        leave(i, false);
        continue;
      }
      if (m.in) there++;
      m.ped.held = g.time + 30;
    }
    // it pays the longer it lasts and the more have joined
    if (danceT - paid >= 1) {
      paid = danceT;
      t.flow(4 + there * 6, there >= 2 ? "Flash mob" : "Dance", Math.max(1, there + 1));
    }
    if (guest && danceT > 5 && mob.some((m) => m.ped === guest?.ped && m.in)) {
      t.befriend(guest.who, guest.ped);
      guest = null;
    }
  }

  function update(dt: number) {
    const input = g.input;
    const ok = can();
    if (wheel.open && !ok) close();
    if (!wheel.open && ok && !g.player.frozen && input.pressed("gesture")) {
      wheel.open = holding = true;
      wheel.at = lastPick;
      armed = true;
      froze = true;
      g.player.frozen = true;
    } else if (holding) {
      const mx = input.moveX;
      if (armed && Math.abs(mx) > 0.5) {
        armed = false;
        wheel.at = (wheel.at + (mx > 0 ? 1 : GESTURES.length - 1)) % GESTURES.length;
        g.audio.sfx("click", { volume: 0.5, rate: 1.2 });
      } else if (Math.abs(mx) < 0.25) armed = true;
      if (!input.held("gesture")) {
        const clip = GESTURES[wheel.at].clip;
        close();
        play(clip);
      }
    } else if (wheel.open && (sticky -= dt) <= 0) close();

    dance(dt);

    if (sitter) {
      const p = sitter;
      if (gone(p)) sitter = null;
      else if (p.state === "down" || p.state === "flee") {
        sitter = null;
        letGo(p);
      } else if (g.player.emoting !== "Sitting") {
        sitter = null;
        letGo(p);
      } else p.held = g.time + 30;
    }
    if (guest) {
      if (gone(guest.ped) || g.time > guest.until || dist(guest.ped.x, guest.ped.z, kitAt.x, kitAt.z) > 14) {
        if (!gone(guest.ped) && guest.ped.data.social === "chat" && !mob.some((m) => m.ped === guest?.ped)) letGo(guest.ped);
        if (!mob.some((m) => m.ped === guest?.ped)) guest = null;
      }
    }
  }

  return {
    wheel,
    open(on) {
      if (!on) return close();
      if (!can() || g.player.frozen) return;
      wheel.open = true;
      holding = false;
      sticky = 6;
      wheel.at = lastPick;
    },
    play(clip) {
      const open = wheel.open;
      if (open) close();
      play(clip);
    },
    invite(ped, who) {
      guest = { ped, who, until: g.time + 18 };
      take(ped, "chat", g, 30);
      ped.attend?.(kitAt);
      g.ui.toast(`${who.first} wants to dance: pick ${GESTURES[1].label} from your gestures`, "music");
    },
    get mob() {
      return mob.length;
    },
    update,
    dispose() {
      close();
      for (let i = mob.length - 1; i >= 0; i--) leave(i, false);
      if (sitter && !gone(sitter)) letGo(sitter);
      sitter = null;
      guest = null;
    },
  };
}
