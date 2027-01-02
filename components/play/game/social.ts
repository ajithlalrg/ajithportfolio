/**
 * The city as company. Any robot in the street can be talked to: it is somebody (people.ts), it has things to say
 * about where it is and what Kit has just done (lines.ts), and every chat ends in something: a rumour on the map, a
 * small gift, a joke, a dance, or a favour to run (favours.ts). Kit has gestures of its own, and the street answers
 * them (gestures.ts). Robots Kit has met remember it, and five friends bring a pal that tags along (pal.ts).
 *
 * The bubbles themselves are drawn by the HUD (ui/hud/Social.tsx) from `bubbles`: this part only says who speaks,
 * what, and where their head is.
 */
import { NEST_SITES } from "./combat/nests";
import { COLLECT, money, PALETTE, WORDS } from "./config";
import { createFavours, type FavourKind, type Plan } from "./social/favours";
import { createGestures } from "./social/gestures";
import { createGlow } from "./social/glow";
import { AGAIN, BYE, CALL, DANCE, DISTRICT, draw, fill, FRIEND, GIFT, GREET, HOUR, JOB, JOKES, LEFT, NEWS, RUMOUR, WEATHER } from "./social/lines";
import { createPal } from "./social/pal";
import { person, PER_COLOR, type Person } from "./social/people";
import { gone, letGo, take, taken, type Speaker, type Town } from "./social/town";
import type { Blip, BlipIcon, ModuleFactory, Ped, SocialApi, SpeechBubble } from "./types";
import { clamp, dist, headingTo, pick, seeded, turn } from "./util";

/** as near as this, a robot can be talked to; further than LEAVE, the chat is over */
const REACH = 2.7;
const LEAVE = 4.8;
/** friends at which something is handed over, and what */
const REWARDS: readonly (readonly [number, number])[] = [
  [5, 100],
  [15, 250],
  [30, 600],
];
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const one = (kind: string) => (COLLECT[kind]?.label ?? kind).replace(/s$/, "");

type Outcome =
  | { kind: "bye" | "joke" | "dance" }
  | { kind: "gift"; what: "cash" | "health" | "boost"; amount: number }
  | { kind: "rumour"; x: number; z: number; icon: BlipIcon; label: string }
  | { kind: "favour"; plan: Plan };

const factory: ModuleFactory = (g) => {
  const rng = seeded(40127 + Math.floor(Math.random() * 1e6)); // what is said may differ every visit
  const kitAt = g.player.pos;
  const offs: (() => void)[] = [];

  /* ------------------------------------------------------------ the words */

  const words: Record<string, string> = {
    kit: WORDS.hero,
    city: WORDS.city,
    police: WORDS.police,
    heat: WORDS.heat,
    charge: WORDS.health,
    boost: WORDS.boost,
    failed: WORDS.failed,
    down: WORDS.down,
    spShort: WORDS.cashShort,
    name: "",
    job: "",
    district: "",
    rank: "",
    ticket: "",
    car: "",
    sp: "",
  };
  const line = (text: string, extra?: Record<string, string>) => fill(text, extra ? { ...words, ...extra } : words);

  /* ------------------------------------------------- who is met, who is a friend */

  const collected = g.save.data.collected;
  const metList = (collected.met ??= []);
  const friendList = (collected.friends ??= []);
  const met = new Set(metList);
  const friends = new Set(friendList);
  /** game time of the last chat with each, this visit */
  const lastTalk = new Map<string, number>();
  const gifted = new Set<string>();
  const known = (who: Person): 0 | 1 | 2 => (friends.has(who.key) ? 2 : met.has(who.key) ? 1 : 0);

  const embodied = (who: Person) => {
    const all = g.peds.all;
    for (let i = 0; i < all.length; i++) if (all[i].data.who === who) return true;
    return false;
  };
  function who(ped: Ped): Person {
    const have = ped.data.who as Person | undefined;
    if (have) return have;
    const district = g.world.districtAt(ped.x, ped.z).id;
    const color = typeof ped.data.color === "string" ? ped.data.color : PALETTE.violet;
    let chosen: Person | null = null;
    // people Kit knows are about in their own district: a robot that could be one of them often is
    if (ped.id % 5 < 3)
      for (let k = 0; k < PER_COLOR && !chosen; k++) {
        const c = person(district, color, k);
        if (known(c) && !embodied(c)) chosen = c;
      }
    for (let k = 0; k < PER_COLOR && !chosen; k++) {
      const c = person(district, color, ped.id + k);
      if (!embodied(c)) chosen = c;
    }
    chosen ??= person(district, color, ped.id);
    ped.data.who = chosen;
    return chosen;
  }
  const idle = (ped: Ped) => !ped.scripted && !gone(ped) && (ped.state === "walk" || ped.state === "idle") && ped.data.noTalk !== true;

  /* -------------------------------------------------------------- bubbles */

  const bubbles: SpeechBubble[] = [0, 1, 2].map(() => ({ on: false, rev: 0, name: "", job: "", text: "", small: false, more: false, x: 0, y: 0, z: 0, age: 0 }));
  const owner: (Speaker | null)[] = [null, null, null];
  const left = [0, 0, 0];
  let callAt = 0;

  function say(ped: Speaker, by: Person | null, text: string, seconds: number, small = false) {
    let i = -1;
    for (let k = 0; k < 3; k++) if (owner[k] === ped && bubbles[k].on) i = k;
    // the first slot is the chat's; calls in passing share the other two, and the older one gives way
    if (i < 0) i = !small && (!chat || chat.ped === ped) ? 0 : !bubbles[1].on || (bubbles[2].on && left[1] <= left[2]) ? 1 : 2;
    const b = bubbles[i];
    owner[i] = ped;
    left[i] = seconds;
    b.on = true;
    b.rev++;
    b.name = by?.name ?? "";
    b.job = by?.job ?? "";
    b.text = text;
    b.small = small;
    b.more = false;
    b.age = 0;
    hang(i);
    if (!small) g.audio.sfx("click", { volume: 0.45, rate: 1.45 });
    g.audio.sfx("talk", { x: ped.x, z: ped.z, volume: small ? 0.6 : 0.9, rate: by?.pitch ?? 1 });
  }
  /** Keeps a bubble over its speaker's head. */
  function hang(i: number) {
    const ped = owner[i];
    const b = bubbles[i];
    if (!ped) return;
    b.x = ped.x;
    b.z = ped.z;
    b.y = (ped.y ?? 0) + (ped.rig ? 1.98 * ped.rig.root.scale.y + 0.14 : 0.42);
  }
  function hush(ped: Speaker) {
    for (let k = 0; k < 3; k++)
      if (owner[k] === ped) {
        bubbles[k].on = false;
        owner[k] = null;
      }
  }
  function call(ped: Ped, list: readonly string[]) {
    if (g.time < callAt || (chat && chat.ped === ped)) return false;
    // the bubble is drawn over the picture: a voice from behind a house would show through its wall
    if (!g.physics.clear(kitAt.x, kitAt.z, ped.x, ped.z, Math.max(kitAt.y, ped.y ?? 0) + 1.4)) return false;
    callAt = g.time + 2.2;
    say(ped, who(ped), line(draw(rng, list)), 1.9, true);
    return true;
  }

  /* ------------------------------------------------------- things put off */

  const later: { at: number; run: () => void }[] = [];
  const soon = (seconds: number, run: () => void) => void later.push({ at: g.time + seconds, run });

  /* ----------------------------------------------------------------- flow */

  let flowPoints = 0;
  let flowLeft = 0;
  let flowShown: { points: number; mult: number; label: string } | null = null;
  function flow(points: number, label: string, mult = 1) {
    // the chain of the driving tricks is not ours to write over
    const now = g.ui.get().flow;
    if (now && now !== flowShown) return;
    flowPoints += Math.round(points);
    flowLeft = 4;
    flowShown = { points: flowPoints, mult, label };
    g.ui.fast.flow = 1;
    g.ui.set({ flow: flowShown });
  }
  function bank() {
    const pay = Math.round(flowPoints / 10);
    if (g.ui.get().flow === flowShown) {
      g.ui.fast.flow = 0;
      g.ui.set({ flow: null });
    }
    flowPoints = flowLeft = 0;
    flowShown = null;
    if (pay >= 2) g.wallet.add(pay, "flow");
  }

  /* -------------------------------------------------------------- friends */

  function remember(p: Person) {
    if (met.has(p.key)) return;
    met.add(p.key);
    metList.push(p.key);
    // the oldest faces fade: the list in the save stays short
    if (metList.length > 160) met.delete(metList.shift() as string);
  }
  function befriend(p: Person, ped?: Ped | null) {
    remember(p);
    if (friends.has(p.key)) return;
    const total = COLLECT.friends.total;
    if (friendList.length >= total) return;
    friends.add(p.key);
    friendList.push(p.key);
    g.save.commit();
    const n = friendList.length;
    g.events.emit("collect", { kind: "friends", id: p.key, found: n, total });
    g.ui.toast(`New ${WORDS.friend.toLowerCase()}: ${p.name}, ${p.job} (${n}/${total})`, "star");
    if (ped && !gone(ped)) {
      ped.feel?.("heart", 2.6);
      g.fx.burst(ped.x, (ped.y ?? 0) + 1.9, ped.z, PALETTE.pink, 10);
    }
    for (const [at, pay] of REWARDS) {
      if (n !== at) continue;
      g.wallet.add(pay, "friends");
      soon(1.4, () => g.ui.banner("unlock", `${at} ${COLLECT.friends.label}`, at === 5 ? `+${money(pay)}. And somebody small wants to tag along` : `+${money(pay)}. ${WORDS.city} knows your name`));
      if (at === 5) soon(3.2, () => pal.join());
      if (at === total) g.fx.fireworks(kitAt.x, kitAt.z, 8);
    }
  }

  const busy = () => g.missions.active !== null || g.jobs.active !== null || g.cam.inCutscene || g.ui.get().screen !== "play";
  function where(x: number, z: number) {
    const d = Math.max(10, Math.round(dist(kitAt.x, kitAt.z, x, z) / 10) * 10);
    // north is up the map: towards -Z
    const a = Math.round(Math.atan2(x - kitAt.x, kitAt.z - z) / (Math.PI / 4));
    return `about ${d} metres ${COMPASS[((a % 8) + 8) % 8]} of here`;
  }

  const town: Town = { g, rng, who, idle, line, say, call, hush, known, befriend, flow, busy, where, soon };
  const glow = createGlow(g.scene);
  const favours = createFavours(town, glow.marker, glow.drone);
  const gestures = createGestures(town);
  const pal = createPal(town, glow.pal);

  /* ------------------------------------------------ what has just happened */

  let crashAt = -99;
  let stuntAt = -99;
  let shotAt = -99;
  let rideAt = -99;
  let rideKind = "";
  let rideName = "";
  let shipAt = -99;
  let shipped = "";
  let reactAt = 0;
  offs.push(
    g.events.on("vehicle:crash", (e) => {
      if (e.vehicle === g.player.vehicle && e.force > 5) crashAt = g.time;
    }),
    g.events.on("stunt", (e) => {
      if (!((e.kind === "jump" && e.value > 9) || (e.kind === "drift" && e.value > 1.4) || e.kind === "flip")) return;
      stuntAt = g.time;
      if (!enabled) return;
      const p = nearest(e.x, e.z, 30);
      if (p) soon(0.5, () => !gone(p) && idle(p) && call(p, CALL.stunt));
    }),
    g.events.on("shot", (e) => {
      shotAt = g.time;
      if (!enabled || g.time < reactAt) return;
      reactAt = g.time + 1.6;
      // those close by start, turn and tell Kit what they think of it
      let n = 0;
      const all = g.peds.all;
      for (let i = 0; i < all.length && n < 3; i++) {
        const p = all[i];
        if (!idle(p) || taken(p) || dist(p.x, p.z, e.x, e.z) > 13) continue;
        const first = n++ === 0;
        soon(0.08 + n * 0.12, () => {
          if (gone(p) || !idle(p)) return;
          p.heading = headingTo(p.x, p.z, kitAt.x, kitAt.z);
          p.emote?.(first ? "No" : "Jump");
          p.feel?.("angry", 1.8);
          if (first) call(p, CALL.shot);
        });
      }
    }),
    g.events.on("vehicle:exit", ({ vehicle }) => {
      rideAt = g.time;
      rideKind = vehicle.kind;
      rideName = vehicle.spec.name;
    }),
    g.events.on("mission:pass", ({ id }) => {
      shipAt = g.time;
      shipped = g.missions.defs.find((d) => d.id === id)?.title ?? "";
    }),
    g.events.on("mission:start", () => cut()),
  );
  function nearest(x: number, z: number, r: number): Ped | null {
    let best: Ped | null = null;
    let least = r;
    const all = g.peds.all;
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      if (!idle(p) || taken(p)) continue;
      const d = dist(p.x, p.z, x, z);
      if (d < least) {
        least = d;
        best = p;
      }
    }
    return best;
  }

  /* -------------------------------------------------------------- rumours */

  const rumours: { blip: Blip; until: number }[] = [];
  function rumour(): Outcome | null {
    if (rumours.length >= 3) return null;
    const found: { x: number; z: number; icon: BlipIcon; label: string; d: number }[] = [];
    const told = (x: number, z: number) => rumours.some((r) => dist(r.blip.x, r.blip.z, x, z) < 4);
    for (const b of g.blips.all) {
      if (b.pin) continue;
      let label = "";
      if (b.icon === "jump" && b.bigOnly) label = `${one("leaps")} nobody has landed`;
      else if (b.icon === "trap" && !b.color) label = one("velocity");
      else if (b.icon === "chip") label = one("chips").toLowerCase();
      else continue;
      const d = dist(b.x, b.z, kitAt.x, kitAt.z);
      if (d > 30 && d < 520 && !told(b.x, b.z)) found.push({ x: b.x, z: b.z, icon: b.icon, label, d });
    }
    const cleared = collected.nests ?? [];
    // the bug nests, from the combat part's own list: a rumour may lead to one that still stands
    for (const n of NEST_SITES) {
      const d = dist(n.x, n.z, kitAt.x, kitAt.z);
      if (!cleared.includes(n.id) && d > 30 && d < 520 && !told(n.x, n.z)) found.push({ x: n.x, z: n.z, icon: "enemy", label: one("nests").toLowerCase(), d });
    }
    if (!found.length) return null;
    found.sort((a, b) => a.d - b.d);
    const f = found[Math.floor(rng() * Math.min(3, found.length))];
    return { kind: "rumour", x: f.x, z: f.z, icon: f.icon, label: f.label };
  }

  /* ----------------------------------------------------------------- chat */

  let enabled = true;
  let chat: { ped: Ped; who: Person; lines: string[]; i: number; t: number; hold: number; outcome: Outcome; done: boolean } | null = null;
  let chatLabel = "";
  /** whoever the prompt is about this frame */
  let cand: Ped | null = null;
  let candLabel = "";
  let candOf: Ped | null = null;

  const hour = () => {
    const h = g.env.hour;
    return h >= 17.5 || h < 1 ? HOUR.night : h < 5 ? HOUR.small : h < 8 ? HOUR.dawn : HOUR.day;
  };
  function small(p: Person): string {
    const r = rng();
    if (r < 0.36) return draw(rng, DISTRICT[p.district] ?? JOB);
    if (r < 0.5) return draw(rng, hour());
    if (r < 0.64) return draw(rng, WEATHER[g.env.weather] ?? WEATHER.clear);
    if (r < 0.84) return draw(rng, JOB);
    if (r < 0.92 && words.rank) return draw(rng, NEWS.rank);
    return draw(rng, shipped ? NEWS.shipped : NEWS.none);
  }
  /** The thing most worth a remark right now, or small talk when nothing is. */
  function topic(p: Person): string {
    const now = g.time;
    const news: (readonly string[])[] = [];
    if (g.heat.level >= 1) news.push(NEWS.heat, NEWS.heat);
    if (now - shotAt < 25 || (g.ui.get().weapon && rng() < 0.12)) news.push(NEWS.armed);
    if (now - crashAt < 25) news.push(NEWS.crash);
    if (now - stuntAt < 25) news.push(NEWS.stunt);
    if (g.player.health < 35) news.push(NEWS.low);
    if (now - rideAt < 30 && rideKind) news.push(rideKind === "super" || rideKind === "sports" || rideKind === "muscle" ? NEWS.fast : rideKind === "truck" || rideKind === "van" ? NEWS.big : rideKind === "bike" ? NEWS.bike : rideKind === "taxi" ? NEWS.taxi : NEWS.car);
    if (now - shipAt < 180 && shipped) news.push(NEWS.shipped);
    return news.length && rng() < 0.85 ? draw(rng, pick(rng, news)) : small(p);
  }

  function decide(ped: Ped, p: Person, again: boolean): Outcome {
    if (again) return { kind: rng() < 0.6 ? "joke" : "bye" };
    const can = enabled && favours.free();
    // the very first chat of a save ends in the quickest favour there is: a friend within ten seconds
    if (can && g.save.stat("social.chats") === 0) return { kind: "favour", plan: favours.plan(ped, p, "photo") };
    if (can && rng() < 0.45) return { kind: "favour", plan: favours.plan(ped, p) };
    const r = rng();
    if (r < 0.34) {
      const found = rumour();
      if (found) return found;
    }
    if (r < 0.62 && !gifted.has(p.key)) {
      gifted.add(p.key);
      const roll = rng();
      if (roll < 0.25 && g.player.health < 80) return { kind: "gift", what: "health", amount: 30 };
      if (roll < 0.45) return { kind: "gift", what: "boost", amount: 1 };
      return { kind: "gift", what: "cash", amount: 10 + Math.floor(rng() * 5) * 5 };
    }
    if (r < 0.76 && !busy()) return { kind: "dance" };
    return { kind: "joke" };
  }

  function canTalk(ped: Ped) {
    if (!enabled || chat || g.player.mode !== "foot" || g.cam.inCutscene || g.ui.get().screen !== "play" || g.player.health <= 0) return false;
    if (!idle(ped) || taken(ped)) return false;
    return dist(ped.x, ped.z, kitAt.x, kitAt.z) < REACH + 0.6 && Math.abs((ped.y ?? 0) - kitAt.y) < 1.4;
  }

  function begin(ped: Ped): boolean {
    if (!canTalk(ped)) return false;
    const p = who(ped);
    const before = known(p);
    const last = lastTalk.get(p.key);
    const again = last !== undefined && g.time - last < 90;
    const ui = g.ui.get();
    words.name = p.name;
    words.job = p.job;
    words.district = g.world.districtAt(ped.x, ped.z).name;
    words.rank = ui.rank;
    words.ticket = shipped;
    words.car = rideName.toLowerCase();
    const lines = [line(draw(rng, before === 2 ? FRIEND : before === 1 ? AGAIN : GREET[p.temper]))];
    const outcome = decide(ped, p, again);
    if (!again) {
      lines.push(line(topic(p)));
      if (outcome.kind !== "joke" && rng() < 0.35) lines.push(line(small(p)));
    }
    if (outcome.kind === "joke") {
      const [ask, answer] = draw(rng, JOKES);
      lines.push(line(ask), line(answer));
    } else if (outcome.kind === "gift") lines.push(line(draw(rng, GIFT[outcome.what]), { sp: money(outcome.amount) }));
    else if (outcome.kind === "rumour") lines.push(line(draw(rng, RUMOUR), { thing: `a ${outcome.label}`, where: where(outcome.x, outcome.z) }));
    else if (outcome.kind === "dance") lines.push(line(draw(rng, DANCE)));
    else if (outcome.kind === "favour") lines.push(outcome.plan.ask);
    else lines.push(line(draw(rng, BYE)));

    chat = { ped, who: p, lines, i: -1, t: 0, hold: 3, outcome, done: false };
    take(ped, "chat", g, 40);
    ped.attend?.(kitAt);
    ped.heading += turn(ped.heading, headingTo(ped.x, ped.z, kitAt.x, kitAt.z)) * 0.6;
    ped.emote?.(p.temper === "grumpy" ? "Yes" : p.temper === "keen" || before === 2 ? "Wave" : rng() < 0.5 ? "Wave" : "Yes");
    g.player.aim(ped.x, ped.z);
    show();
    return true;
  }

  /** The next bubble of the chat; on the last one, what the chat was leading up to is handed over. */
  function show() {
    const c = chat;
    if (!c) return;
    c.i++;
    c.t = 0;
    const text = c.lines[c.i];
    const last = c.i === c.lines.length - 1;
    c.hold = clamp(1.7 + text.length * 0.055, 2.8, 7);
    say(c.ped, c.who, text, 999);
    bubbles[0].more = !last || c.outcome.kind === "favour";
    chatLabel = !last ? "Go on" : c.outcome.kind === "favour" ? `Help ${c.who.first}` : "Bye";
    if (!last || c.done) return;
    c.done = true;
    const o = c.outcome;
    const ped = c.ped;
    if (o.kind === "joke") {
      ped.emote?.("Yes");
      ped.feel?.("note", 2);
      for (let k = 1; k <= 3; k++) soon(0.45 + k * 0.14, () => g.audio.sfx("talk", { x: ped.x, z: ped.z, volume: 0.7, rate: c.who.pitch * (1 + k * 0.14) }));
    } else if (o.kind === "gift") {
      ped.emote?.("ThumbsUp");
      if (o.what === "cash") g.wallet.add(o.amount, "gift");
      else {
        // a cell on the pavement between them: Kit only has to step on it
        const h = headingTo(kitAt.x, kitAt.z, ped.x, ped.z);
        g.combat.pickup(o.what, kitAt.x + Math.sin(h) * 0.9, kitAt.z + Math.cos(h) * 0.9, o.what === "health" ? o.amount : undefined);
      }
    } else if (o.kind === "rumour") {
      const blip = g.blips.add({ x: o.x, z: o.z, icon: o.icon, label: `Rumour: a ${o.label}`, pin: true, color: PALETTE.sun });
      rumours.push({ blip, until: g.time + 300 });
      g.ui.toast(`Rumour on the map: a ${o.label}`, "map");
      g.audio.sfx("message");
    } else if (o.kind === "favour") ped.feel?.("ask", 3);
  }

  function end(how: "done" | "left" | "cut") {
    const c = chat;
    if (!c) return;
    chat = null;
    const { ped, who: p } = c;
    hush(ped);
    const heard = how !== "cut" && (c.i >= 1 || c.lines.length === 1);
    if (heard) {
      // somebody Kit has come back to is a friend: the second chat, not the second minute
      const last = lastTalk.get(p.key);
      const back = known(p) === 1 && (last === undefined || g.time - last > 60);
      lastTalk.set(p.key, g.time);
      remember(p);
      // after the very first chat: the other half of this, said once
      if (g.save.stat("social.chats", 1) === 1) {
        const device = g.input.device;
        soon(6, () => g.ui.toast(`${device === "touch" ? "Tap the hand" : device === "gamepad" ? "Hold D-pad left" : "Hold G"} to wave, dance or sit: the street answers`, "star", 7));
      }
      g.save.commit();
      if (back && how === "done") befriend(p, ped);
    }
    if (gone(ped)) return;
    if (how === "done" && c.outcome.kind === "dance" && c.done) {
      gestures.invite(ped, p);
      return;
    }
    letGo(ped);
    // it has just spoken to Kit: no second greeting across the pavement for a while
    ped.data.hi = g.time + 50;
    if (how === "left" && idle(ped)) {
      ped.heading = headingTo(ped.x, ped.z, kitAt.x, kitAt.z);
      ped.emote?.("Wave");
      say(ped, p, line(draw(rng, LEFT)), 1.9, true);
    }
  }
  const cut = () => end("cut");

  function next() {
    const c = chat;
    if (!c) return;
    if (c.i < c.lines.length - 1) return show();
    const o = c.outcome;
    end("done");
    if (o.kind === "favour" && favours.free() && !gone(c.ped)) favours.start(o.plan, c.ped, c.who);
  }
  const useTalk = () => {
    if (cand) begin(cand);
  };

  function talking(dt: number) {
    const c = chat;
    if (!c) return;
    const ped = c.ped;
    if (gone(ped) || ped.state === "down" || ped.state === "flee" || ped.state === "ride" || g.player.mode !== "foot" || g.cam.inCutscene || g.player.health <= 0) return cut();
    if (dist(ped.x, ped.z, kitAt.x, kitAt.z) > LEAVE) return end("left");
    ped.held = g.time + 20;
    c.t += dt;
    const last = c.i === c.lines.length - 1;
    // a favour waits for an answer, though not for ever; everything else moves on by itself
    if (c.t > (last && c.outcome.kind === "favour" ? 14 : c.hold)) {
      if (last) end("done");
      else show();
      return;
    }
    g.interact.offer(chatLabel, next, 6);
  }

  /** Who the prompt is for: the nearest robot in reach, unless Kit is turned to a car door instead. */
  function offer() {
    cand = null;
    if (!enabled || g.player.mode !== "foot" || g.cam.inCutscene || g.player.frozen) return;
    let least = REACH;
    const all = g.peds.all;
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      const dx = p.x - kitAt.x;
      if (dx > REACH || dx < -REACH) continue;
      const d = Math.hypot(dx, p.z - kitAt.z);
      if (d >= least || !idle(p) || taken(p) || Math.abs((p.y ?? 0) - kitAt.y) > 1.4) continue;
      least = d;
      cand = p;
    }
    const ped = cand as Ped | null;
    if (!ped) return;
    if (candOf !== ped) {
      candOf = ped;
      const p = who(ped);
      candLabel = known(p) ? `${WORDS.talk} to ${p.first}` : WORDS.talk;
    }
    // a door and a robot both in reach: whichever Kit is turned to, but never a chat in place of a getaway or a ticket's own car
    let priority = 1.5;
    const car = g.vehicles.nearest(kitAt.x, kitAt.z, 3.4);
    if (car && !car.dead) {
      const h = g.player.heading;
      const toRobot = Math.abs(turn(h, headingTo(kitAt.x, kitAt.z, ped.x, ped.z)));
      const toCar = Math.abs(turn(h, headingTo(kitAt.x, kitAt.z, car.x, car.z)));
      if (toCar < toRobot || car.tags.has("mission") || g.heat.level >= 1) priority = 0.9;
    }
    g.interact.offer(candLabel, useTalk, priority);
  }

  /* ------------------------------------------- a city that knows Kit */

  let scanIn = 0;
  let greetAt = 0;
  let filmAt = 0;
  function scan() {
    const now = g.time;
    const v = g.player.vehicle;
    const speed = Math.abs(g.player.speed);
    const fancy = v !== null && (v.kind === "super" || v.kind === "sports" || v.kind === "muscle");
    const all = g.peds.all;
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      if (p.scripted || gone(p)) continue;
      const d = dist(p.x, p.z, kitAt.x, kitAt.z);
      if (d > 30) continue;
      // a car that sent it running: a fist after it once it has its feet again
      if (p.state === "flee") {
        if (v && speed > 4 && d < 12) p.data.fled = now;
        continue;
      }
      if (!idle(p) || taken(p)) continue;
      const fled = p.data.fled as number | undefined;
      if (fled !== undefined) {
        delete p.data.fled;
        if (now - fled < 6) {
          p.heading = headingTo(p.x, p.z, kitAt.x, kitAt.z);
          p.emote?.("No");
          p.feel?.("angry", 2);
          call(p, CALL.close);
          continue;
        }
      }
      if (d > 11) continue;
      if (fancy && speed < 9 && now > filmAt && !((p.data.filmed as number) > now)) {
        filmAt = now + 5;
        p.data.filmed = now + 60;
        p.heading = headingTo(p.x, p.z, kitAt.x, kitAt.z);
        p.emote?.("ThumbsUp");
        p.feel?.("heart", 2);
        call(p, CALL.wheels);
        continue;
      }
      if (v || d > 8 || d < 1.6 || speed > 6 || now < greetAt || chat) continue;
      // somebody Kit knows: a wave, and its name called across the pavement
      const k = known(who(p));
      if (!k || (p.data.hi as number) > now) continue;
      if (Math.abs(turn(p.heading, headingTo(p.x, p.z, kitAt.x, kitAt.z))) > 1.5) continue;
      p.data.hi = now + 50;
      greetAt = now + 4;
      p.heading = headingTo(p.x, p.z, kitAt.x, kitAt.z);
      p.emote?.("Wave");
      p.feel?.(k === 2 ? "heart" : "hello", 2);
      call(p, CALL.hello);
    }
    for (let i = rumours.length - 1; i >= 0; i--) {
      const r = rumours[i];
      if (now < r.until && dist(r.blip.x, r.blip.z, kitAt.x, kitAt.z) > 14) continue;
      r.blip.remove();
      rumours.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------- the part */

  let wasTicket = false;
  const api: SocialApi & { debug?: { favour(kind: FavourKind, ped: Ped): boolean; pal(): void; at(): { x: number; z: number } | null; befriend(ped: Ped): void; who(ped: Ped): Person } } = {
    get enabled() {
      return enabled;
    },
    set enabled(on) {
      enabled = on;
      if (!on) {
        cut();
        favours.abort();
      }
    },
    talk: begin,
    get talking() {
      return chat ? chat.ped : null;
    },
    next,
    get favour() {
      return favours.active;
    },
    abort() {
      cut();
      favours.abort();
    },
    get friends() {
      return friendList.length;
    },
    gesture: (clip) => gestures.play(clip),
    wheel: gestures.wheel,
    openWheel: (on) => gestures.open(on),
    bubbles,
    get snap() {
      return favours.snap;
    },
    update(dt) {
      if (dt <= 0) return;
      // a ticket that switched the talking off gets it back when it ends, however it ends
      const ticket = g.missions.active !== null;
      if (wasTicket && !ticket) enabled = true;
      wasTicket = ticket;

      for (let i = later.length - 1; i >= 0; i--) {
        const l = later[i];
        if (l.at > g.time) continue;
        later[i] = later[later.length - 1];
        later.pop();
        l.run();
      }
      if (chat) talking(dt);
      else offer();
      favours.update(dt);
      gestures.update(dt);
      pal.update(dt);
      if ((scanIn -= dt) <= 0) {
        scanIn = 0.3;
        if (enabled) scan();
      }
      if (flowLeft > 0) {
        flowLeft -= dt;
        if (g.ui.get().flow === flowShown) g.ui.fast.flow = Math.max(0, flowLeft / 4);
        if (flowLeft <= 0) bank();
      }
      for (let k = 0; k < 3; k++) {
        const b = bubbles[k];
        if (!b.on) continue;
        const ped = owner[k];
        if (!ped || gone(ped) || (left[k] -= dt) <= 0) {
          b.on = false;
          owner[k] = null;
          continue;
        }
        b.age += dt;
        hang(k);
      }
    },
    dispose() {
      cut();
      for (const off of offs) off();
      favours.dispose();
      gestures.dispose();
      pal.dispose();
      glow.dispose();
      for (const r of rumours) r.blip.remove();
      rumours.length = later.length = 0;
      if (g.ui.get().flow === flowShown && flowShown) g.ui.set({ flow: null });
      for (const b of bubbles) b.on = false;
    },
  };
  // the tests ask for one favour or another, and for the pal without making five friends first
  if (g.debug)
    api.debug = {
      favour(kind, ped) {
        if (!favours.free() || gone(ped)) return false;
        const p = who(ped);
        favours.start(favours.plan(ped, p, kind), ped, p);
        return true;
      },
      pal: () => pal.join(),
      at: () => favours.at,
      befriend: (ped) => befriend(who(ped), ped),
      who,
    };
  return { social: api };
};
export default factory;
