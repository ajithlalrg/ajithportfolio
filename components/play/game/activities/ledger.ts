/** The ledger: how much of everything is done, and the numbers of the night for the phone. */
import { COLLECT, WORDS } from "../config";
import type { Game } from "../types";
import { clamp } from "../util";

/** What the story, the facts and everything that can be found are worth, out of 100. */
const STORY = 40;
const FACTS = 15;
const FINDS = 45;
/** seconds between two visits to the save, and between two updates of the phone */
const KEEP = 5;
const TELL = 15;

export interface Ledger {
  readonly completion: number;
  update(dt: number): void;
  dispose(): void;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 100000 ? 1 : 0)} km`);
const span = (s: number) => {
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
};

export function createLedger(g: Game, total: (kind: string) => number): Ledger {
  let completion = 0;
  let stale = true;
  let keep = KEEP;
  let tell = 0;
  // gathered here and handed to the save a few times a minute
  const since = { driven: 0, walked: 0, timePlayed: 0 };
  let top = 0;

  const count = () => {
    const kinds = Object.keys(COLLECT);
    const collect = kinds.map((kind) => ({ kind, label: COLLECT[kind].label, found: Math.min(total(kind), g.save.data.collected[kind]?.length ?? 0), total: total(kind) }));
    const defs = g.missions.defs;
    const shipped = defs.filter((d) => g.save.data.missionsDone.includes(d.id)).length;
    const notes = g.content.notes;
    const facts = notes.filter((n) => g.save.data.notes.includes(n.id)).length;
    // fifty chips are more work than five viewpoints, but not ten times the achievement: each kind weighs by its root
    let got = 0;
    let all = 0;
    for (const c of collect) {
      if (!c.total) continue;
      const weight = Math.sqrt(c.total);
      all += weight;
      got += (weight * c.found) / c.total;
    }
    const sum = (defs.length ? (STORY * shipped) / defs.length : 0) + (notes.length ? (FACTS * facts) / notes.length : 0) + (all ? (FINDS * got) / all : 0);
    completion = clamp(Math.round(sum * 10) / 10, 0, 100);
    g.ui.set({ completion, collect });
  };
  const most = (name: string, value: number) => {
    const was = g.save.stat(name);
    if (value > was) g.save.stat(name, value - was);
  };
  const flush = () => {
    for (const name of ["driven", "walked", "timePlayed"] as const) {
      if (since[name] > 0) g.save.stat(name, since[name]);
      since[name] = 0;
    }
    if (top > 0) most("topSpeed", top);
    top = 0;
  };
  const stats = () => {
    const s = (name: string) => g.save.stat(name);
    g.ui.set({
      stats: [
        { label: "Distance driven", value: km(s("driven")) },
        { label: "Distance on foot", value: km(s("walked")) },
        { label: "Top speed", value: `${Math.round(s("topSpeed") * 3.6)} km/h` },
        { label: `Longest ${COLLECT.leaps.label.replace(/s$/, "")}`, value: `${s("longestLeap").toFixed(1)} m` },
        { label: "Longest drift", value: `${s("longestDrift").toFixed(1)} s` },
        { label: "Near misses", value: String(s("nearMisses")) },
        { label: "Bugs cleared", value: String(s("bugs")) },
        { label: `${cap(WORDS.mission)}s ${WORDS.passed.toLowerCase()}`, value: String(g.save.data.missionsDone.length) },
        { label: "Time played", value: span(s("timePlayed")) },
      ],
    });
  };
  const dirty = () => {
    stale = true;
  };
  const offs = [
    g.events.on("collect", dirty),
    g.events.on("mission:pass", dirty),
    g.events.on("note:unlock", dirty),
    g.events.on("stunt", (e) => {
      if (e.kind === "jump") most("longestLeap", e.value);
      else if (e.kind === "drift") most("longestDrift", e.value);
      else if (e.kind === "nearmiss") g.save.stat("nearMisses", 1);
    }),
    g.events.on("enemy:down", () => void g.save.stat("bugs", 1)),
    // whoever opens the phone sees the numbers as they are now
    g.events.on("screen", ({ screen }) => {
      if (screen !== "phone" && screen !== "ending" && screen !== "pause") return;
      flush();
      count();
      stats();
    }),
  ];

  return {
    get completion() {
      return completion;
    },
    update(dt) {
      if (g.ui.get().screen === "play" && !g.cam.inCutscene) {
        since.timePlayed += g.realDt;
        const v = g.player.vehicle;
        const speed = Math.abs(v ? v.speed : g.player.speed);
        // a number that cannot be true (a vehicle put somewhere else) is no record
        if (speed > 0.2 && speed < 130) {
          if (v) {
            since.driven += speed * dt;
            if (speed > top) top = speed;
          } else since.walked += speed * dt;
        }
      }
      if (stale) {
        stale = false;
        count();
      }
      keep -= g.realDt;
      if (keep <= 0) {
        keep = KEEP;
        flush();
      }
      tell -= g.realDt;
      if (tell <= 0) {
        tell = TELL;
        // tickets are kept by the framework a moment after they ship: this catches up with whatever was missed
        count();
        stats();
      }
    },
    dispose() {
      flush();
      for (const off of offs) off();
    },
  };
}
