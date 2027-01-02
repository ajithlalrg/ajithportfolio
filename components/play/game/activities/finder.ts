/** What every kind of thing to find has in common: the list in the save, the reward, and its marks on the maps. */
import { money } from "../config";
import type { Blip, BlipIcon, Game } from "../types";

export interface Mark {
  x: number;
  z: number;
  district: string;
  icon: BlipIcon;
  label: string;
  /** metres within which it shows on the small map */
  near: number;
  /** nothing left to find here */
  done(): boolean;
  /** known from the start: always on the big map */
  known?: boolean;
  blip: Blip | null;
  big: boolean;
}
export interface Finder {
  list(kind: string): string[];
  has(kind: string, id: string): boolean;
  /** Keeps one as found, pays for it and tells everyone. Returns how many there are now. false when it was found before. */
  take(kind: string, id: string, pay: number): number | false;
  mark(m: Omit<Mark, "blip" | "big">): void;
  /** A ticket, a job or a scene has the stage. */
  busy(): boolean;
  /** A card that must not interrupt a ticket: shown as soon as the streets are quiet. */
  later(show: () => void): void;
  update(dt: number): void;
  dispose(): void;
}

export function createFinder(g: Game, total: (kind: string) => number): Finder {
  const marks: Mark[] = [];
  const waiting: (() => void)[] = [];
  let due = 0;
  const list = (kind: string) => (g.save.data.collected[kind] ??= []);
  const busy = () => g.missions.active !== null || g.jobs.active !== null || g.cam.inCutscene || g.ui.get().screen !== "play";

  const show = (m: Mark, state: "off" | "big" | "on") => {
    const big = state === "big";
    if (m.blip && (state === "off" || m.big !== big)) {
      m.blip.remove();
      m.blip = null;
    }
    if (state === "off" || m.blip) return;
    m.big = big;
    m.blip = g.blips.add({ x: m.x, z: m.z, icon: m.icon, label: m.label, bigOnly: big });
  };

  return {
    list,
    has: (kind, id) => list(kind).includes(id),
    take(kind, id, pay) {
      const found = list(kind);
      if (found.includes(id)) return false;
      found.push(id);
      g.save.commit();
      if (pay > 0) g.wallet.add(pay, kind);
      g.events.emit("collect", { kind, id, found: found.length, total: total(kind) });
      due = 0;
      return found.length;
    },
    mark: (m) => void marks.push({ ...m, blip: null, big: false }),
    busy,
    later: (fn) => void waiting.push(fn),
    update(dt) {
      if (waiting.length && !busy() && !g.ui.get().card && !g.player.frozen && g.player.health > 0) waiting.shift()?.();
      due -= dt;
      if (due > 0) return;
      due = 0.25;
      const p = g.player.pos;
      const seen = list("viewpoints");
      for (const m of marks) {
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        // a little slack, so that nothing flickers at the edge
        const near = d < m.near + (m.blip && !m.big ? 8 : 0);
        show(m, m.done() ? "off" : near ? "on" : m.known || seen.some((id) => DISTRICT_OF.get(id) === m.district) ? "big" : "off");
      }
    },
    dispose() {
      for (const m of marks) m.blip?.remove();
      marks.length = waiting.length = 0;
    },
  };
}

/** Which district each viewpoint opens up, filled in when the viewpoints are placed. */
export const DISTRICT_OF = new Map<string, string>();
export const paid = (pay: number) => `+${money(pay)}`;
