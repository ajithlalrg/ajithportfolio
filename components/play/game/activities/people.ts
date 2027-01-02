/**
 * The robots that wait for Kit: the Help Desk, who answer questions, and the Team, who have run out of power all over
 * the city and move to the Studio once they are running again. Only the nearest few have a body at any time.
 */
import * as THREE from "three";
import { COLLECT, PALETTE } from "../config";
import type { Game, Rig } from "../types";
import { clamp, dampAngle, headingTo, turn } from "../util";
import { paid, type Finder } from "./finder";
import { SIGN, type Glow } from "./glow";
import type { Layout, Spot } from "./spots";

const SEEN = 80;
const MOST = 6;
const ASK_PAY = 25;
const TEAM_PAY = 30;
const HOLD = 1;
const ENOUGH = 8;
const LABEL = "Jump-start";
/** The seated pose is made for a chair: leant back and let down a little, it is a robot slumped on the pavement. */
const SIT_DROP = 0.07;
const SIT_LEAN = -0.4;
/** how far its feet are from the wall behind it, now that it leans */
const SIT_OFF = 0.3;
const NAMES = ["Pixel", "Ping", "Merge", "Widget", "Cron", "Echo", "Patch", "Query", "Delta", "Lint", "Vector", "Cache", "Token", "Fork", "Proxy", "Kernel", "Buffer", "Diff", "Stub", "Daemon"];
const TEAM_COLORS = [PALETTE.violet, PALETTE.tomato, "#35c9a0", "#ffb84a"];
const HELP_COLOR = "#4fd8ff";

interface Actor {
  kind: "bot" | "out" | "crew";
  index: number;
  at: Spot;
  color: string;
  rig: Rig | null;
  /** squared distance to Kit, when it was last worked out */
  near: number;
  heading: number;
  /** what it is busy with, and until when (game time) */
  act: "rest" | "once";
  until: number;
  waved: number;
  /** how far it has stepped out of a car's way, and where to */
  dodge: number;
  side: number;
  lift: number;
  lean: number;
}

export interface People {
  readonly team: number;
  update(dt: number): void;
  dispose(): void;
}

export function createPeople(g: Game, layout: Layout, find: Finder, glow: Glow): People {
  const total = COLLECT.team.total;
  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.green).lerp(new THREE.Color("#ffffff"), 0.1);
  const pink = new THREE.Color(PALETTE.pink);
  const teamId = (i: number) => `t${i + 1}`;
  const offs: (() => void)[] = [];
  const pool: Rig[] = [];
  let gone = false;
  const actors: Actor[] = [];
  const make = (kind: Actor["kind"], index: number, at: Spot, color: string): Actor => ({ kind, index, at, color, rig: null, near: Infinity, heading: at.heading, act: "rest", until: 0, waved: -99, dodge: 0, side: 1, lift: 0, lean: 0 });
  // turned on by one every four, so that each knot at the Studio is a mix of colours
  const teamColor = (i: number) => TEAM_COLORS[(i + Math.floor(i / 4)) % TEAM_COLORS.length];

  layout.bots.forEach((s, i) => actors.push(make("bot", i, s, HELP_COLOR)));
  layout.team.forEach((spot, i) => {
    const s = { ...spot, x: spot.x + Math.sin(spot.heading) * SIT_OFF, z: spot.z + Math.cos(spot.heading) * SIT_OFF };
    const joined = find.has("team", teamId(i));
    actors.push(make(joined ? "crew" : "out", i, joined ? layout.crew[i % layout.crew.length] : s, teamColor(i)));
    find.mark({ x: s.x, z: s.z, district: g.world.districtAt(s.x, s.z).id, icon: "friend", label: "Teammate out of power", near: 150, done: () => find.has("team", teamId(i)) });
  });

  /* ------------------------------------------------------------ their bodies */

  const pose = (a: Actor) => {
    const rig = a.rig;
    if (!rig) return;
    a.act = "rest";
    if (a.kind === "out" && !find.has("team", teamId(a.index))) {
      rig.play("Sitting", { once: true, fade: 0, speed: 3 });
      rig.face("sad");
      a.lift = -SIT_DROP;
      a.lean = SIT_LEAN;
    } else {
      rig.play("Idle", { fade: 0.25 });
      rig.face("neutral");
    }
  };
  const embody = (a: Actor) => {
    const rig = pool.pop() ?? g.rigs.create({ color: a.color });
    rig.tint(a.color);
    a.rig = rig;
    a.heading = a.at.heading;
    a.dodge = 0;
    a.lift = a.lean = 0;
    pose(a);
    rig.root.position.set(a.at.x, a.at.y + a.lift, a.at.z);
    rig.root.rotation.set(a.lean, a.heading, 0, "YXZ");
    rig.root.visible = true;
    g.scene.add(rig.root);
  };
  const disembody = (a: Actor) => {
    const rig = a.rig;
    if (!rig) return;
    a.rig = null;
    rig.root.visible = false;
    rig.root.removeFromParent();
    if (pool.length + actors.filter((o) => o.rig).length < MOST) pool.push(rig);
    else rig.dispose();
  };
  /** One clip, once; then back to standing about. */
  const perform = (a: Actor, clip: "Wave" | "ThumbsUp" | "Yes" | "Jump" | "Dance", seconds: number) => {
    a.rig?.play(clip, { once: true, fade: 0.18 });
    a.act = "once";
    a.until = g.time + seconds;
  };

  let due = 0;
  const order: Actor[] = [];
  const cast = () => {
    const p = g.player.pos;
    order.length = 0;
    for (const a of actors) {
      const dx = a.at.x - p.x;
      const dz = a.at.z - p.z;
      a.near = dx * dx + dz * dz;
      const d = Math.sqrt(a.near);
      // whoever is there already has a head start, so that two at the same distance do not take turns
      if (d < SEEN + (a.rig ? 8 : 0)) {
        a.near = Math.max(0, d - (a.rig ? 6 : 0)) ** 2;
        order.push(a);
      } else if (a.rig) disembody(a);
      // one that has joined walks over to the Studio as soon as nobody is looking
      if (a.kind === "out" && !a.rig && find.has("team", teamId(a.index))) {
        a.kind = "crew";
        a.at = layout.crew[a.index % layout.crew.length];
      }
    }
    order.sort((a, b) => a.near - b.near);
    for (let i = MOST; i < order.length; i++) disembody(order[i]);
    // one new body a turn: making a robot takes a moment
    for (let i = 0; i < Math.min(MOST, order.length); i++) {
      if (order[i].rig) continue;
      embody(order[i]);
      if (i >= 2) break;
    }
  };

  /* ---------------------------------------------------------- the Help Desk */

  layout.bots.forEach((s, i) => {
    const entry = g.content.faq[i];
    const actor = actors[i];
    find.mark({ x: s.x, z: s.z, district: g.world.districtAt(s.x, s.z).id, icon: "informant", label: "Help Desk bot", near: 150, known: true, done: () => find.has("helpdesk", s.id) });
    offs.push(
      g.interact.add({
        x: s.x,
        z: s.z,
        radius: 2.6,
        label: "Ask",
        mode: "foot",
        priority: 2,
        when: () => !find.busy() && !g.ui.get().card,
        onUse() {
          const p = g.player.pos;
          actor.heading = headingTo(s.x, s.z, p.x, p.z);
          if (actor.rig) actor.rig.root.rotation.y = actor.heading;
          g.player.aim(s.x, s.z);
          g.audio.sfx("robot", { x: s.x, z: s.z });
          void g.notes.show({ title: entry.question, text: entry.answer }).then(() => {
            if (gone) return;
            perform(actor, "ThumbsUp", 1.6);
            actor.waved = g.time + 8;
            const n = find.take("helpdesk", s.id, ASK_PAY);
            if (n) g.ui.toast(`${n} of ${layout.bots.length} questions answered ${paid(ASK_PAY)}`, "info", 3);
          });
        },
      }),
    );
  });

  /* ---------------------------------------------------------------- the Team */

  let charge = 0;
  let charging: Actor | null = null;
  let shown = -1;
  let tick = 0;
  let grace = 0;
  const bar = (k: number) => {
    const value = Math.round(k * 20) * 5;
    if (value === shown) return;
    const now = g.ui.get().progress;
    if (now && now.label !== LABEL) return;
    shown = value;
    g.ui.set({ progress: value > 0 ? { label: LABEL, value, max: 100 } : null });
  };
  const unbar = () => {
    if (shown > 0 && g.ui.get().progress?.label === LABEL) g.ui.set({ progress: null });
    shown = -1;
    charge = 0;
    charging = null;
  };
  const teamNote = () => {
    if (!g.notes.has("team") && g.content.notes.some((n) => n.id === "team") && find.list("team").length >= ENOUGH) find.later(() => void g.notes.unlock("team"));
  };
  const wake = (a: Actor) => {
    unbar();
    const n = find.take("team", teamId(a.index), TEAM_PAY);
    if (!n) return;
    a.rig?.face("neutral");
    a.heading = headingTo(a.at.x, a.at.z, g.player.pos.x, g.player.pos.z);
    perform(a, n % 2 ? "Yes" : "ThumbsUp", 1.7);
    a.waved = g.time - 4;
    g.fx.burst(a.at.x, 1.1, a.at.z, "#35e8a6", 20);
    g.audio.sfx("robot", { x: a.at.x, z: a.at.z });
    g.input.rumble(0.3, 0.5, 140);
    g.ui.toast(`${NAMES[a.index % NAMES.length]} is running again: ${n} of ${total} on the team`, "power", 3.6);
    if (n === ENOUGH) teamNote();
  };
  teamNote();
  const tap = () => {
    // on a touch screen the prompt can only be tapped: three taps fill it
    charge += g.input.device === "touch" ? HOLD / 3 : 0.05;
    grace = 0.7;
  };
  const jumpStart = (dt: number) => {
    const p = g.player.pos;
    let best: Actor | null = null;
    const other = g.ui.get().progress;
    if (g.player.mode === "foot" && !g.player.frozen && g.player.health > 0 && !(other && other.label !== LABEL)) {
      let least = 2.1 * 2.1;
      for (const a of order) {
        if (a.kind !== "out" || find.has("team", teamId(a.index))) continue;
        const d = (a.at.x - p.x) ** 2 + (a.at.z - p.z) ** 2;
        if (d < least && p.y < 1.5) {
          least = d;
          best = a;
        }
      }
    }
    if (!best || best !== charging) {
      if (charging) unbar();
      charging = best;
      if (!best) return;
    }
    grace -= dt;
    g.interact.offer(g.input.device === "touch" ? LABEL : `Hold: ${LABEL}`, tap, 2);
    if (g.input.held("interact")) {
      charge += dt;
      tick -= dt;
      if (tick <= 0) {
        tick = 0.14;
        g.audio.sfx("click", { rate: 0.8 + charge * 0.9, volume: 0.5 });
        g.fx.sparks(best.at.x, 0.9, best.at.z, Math.sin(best.heading), Math.cos(best.heading), 4);
      }
    } else if (grace <= 0) charge = Math.max(0, charge - dt * 1.2);
    if (charge >= HOLD) wake(best);
    else bar(charge / HOLD);
  };

  /* -------------------------------------------------------------- every frame */

  const live = (a: Actor, dt: number) => {
    const rig = a.rig;
    if (!rig) return;
    const p = g.player.pos;
    const dx = p.x - a.at.x;
    const dz = p.z - a.at.z;
    const d = Math.hypot(dx, dz);
    const out = a.kind === "out" && !find.has("team", teamId(a.index));
    if (!out) {
      const calm = !g.player.frozen;
      // it looks round at whoever comes near, and greets once
      if (d < 11 && calm) a.heading = dampAngle(a.heading, Math.atan2(dx, dz), 5, dt);
      else a.heading = dampAngle(a.heading, a.at.heading, 2, dt);
      if (a.act === "once" && (g.time > a.until || rig.done)) pose(a);
      if (a.act === "rest" && calm && d < 9 && g.time - a.waved > 14 && Math.abs(turn(a.heading, Math.atan2(dx, dz))) < 0.8) {
        a.waved = g.time;
        perform(a, "Wave", 1.9);
      } else if (a.act === "rest" && a.kind === "crew" && d > 12 && g.time - a.waved > 20 + a.index) {
        a.waved = g.time;
        perform(a, a.index % 3 ? "Yes" : "Dance", a.index % 3 ? 1.7 : 3.3);
      }
      // a car that comes straight at it: a hop to the side
      const v = g.player.vehicle;
      if (v && Math.abs(v.speed) > 4 && d < 3 + Math.abs(v.speed) * 0.35) {
        const ahead = -(dx * v.vx + dz * v.vz) / Math.hypot(v.vx, v.vz);
        if (ahead > -2 && a.dodge < 0.2) {
          const across = dx * v.vz - dz * v.vx;
          a.side = across > 0 ? 1 : -1;
          if (Math.abs(across) / Math.hypot(v.vx, v.vz) < 2.2) {
            a.dodge = 1.6;
            a.heading = Math.atan2(v.vx, v.vz);
            perform(a, "Jump", 0.75);
          }
        }
      }
      a.dodge = Math.max(0, a.dodge - dt);
      a.lift -= a.lift * Math.min(1, dt * 7);
      a.lean -= a.lean * Math.min(1, dt * 7);
    }
    const root = rig.root;
    let ox = 0;
    let oz = 0;
    if (a.dodge > 0) {
      const k = clamp(Math.min((1.6 - a.dodge) * 4, a.dodge * 2), 0, 1);
      ox = Math.cos(a.heading) * a.side * -2.4 * k;
      oz = -Math.sin(a.heading) * a.side * -2.4 * k;
    }
    root.position.set(a.at.x + ox, a.at.y + a.lift, a.at.z + oz);
    root.rotation.set(a.lean, a.heading, 0, "YXZ");
    const night = g.env.night;
    if (a.kind === "bot") {
      const asked = find.has("helpdesk", layout.bots[a.index].id);
      glow.sign(a.at.x + ox, 2.02 + Math.sin(g.time * 2.2 + a.index) * 0.05, a.at.z + oz, 0.72, asked ? SIGN.tick : SIGN.ask);
      glow.ring(a.at.x, 0.235, a.at.z, 1.15, asked ? teal : amber, 0.55 + night * 0.4);
    } else if (out) {
      // the last cell of the battery blinks
      const on = charging === a && charge > 0 ? 1 : 0.62 + 0.38 * Math.sign(Math.sin(g.time * 5 + a.index));
      glow.sign(a.at.x, 1.35, a.at.z, 0.66, charging === a && charge > 0.66 ? SIGN.charging : SIGN.battery, on);
      glow.disc(a.at.x, 0.235, a.at.z, 1.3, pink, 0.3 + night * 0.3);
    }
  };

  return {
    get team() {
      return find.list("team").length;
    },
    update(dt) {
      due -= dt;
      if (due <= 0) {
        due = 0.2;
        cast();
      }
      jumpStart(dt);
      for (const a of order) live(a, dt);
    },
    dispose() {
      gone = true;
      for (const off of offs) off();
      unbar();
      for (const a of actors) a.rig?.dispose();
      for (const rig of pool) rig.dispose();
      pool.length = actors.length = order.length = 0;
    },
  };
}
