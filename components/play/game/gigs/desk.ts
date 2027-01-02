/** What the garage, the cameras, the jumps and the style chain share: the save, the rewards, and taking turns on the screen. */
import { COLLECT } from "../config";
import type { BannerKind, Game } from "../types";

export interface Desk {
  has(kind: string, id: string): boolean;
  count(kind: string): number;
  /** Keeps one as found, pays for it and tells everyone. Returns how many there are now, or 0 when it was found before. */
  take(kind: string, id: string, pay: number): number;
  /** Keeps a record when it is beaten. */
  best(name: string, value: number): boolean;
  /** A ticket, a job or a scene has the stage: rewards are still paid, but quietly. */
  busy(): boolean;
  /** A banner when the stage is free, in turn with the others of this part; a toast while a ticket or a job runs. */
  say(kind: BannerKind, title: string, sub: string, icon: string, seconds?: number): void;
  update(): void;
}

export function createDesk(g: Game): Desk {
  const queue: { kind: BannerKind; title: string; sub: string; icon: string; seconds: number; at: number }[] = [];
  let shownAt = -9;
  const list = (kind: string) => (g.save.data.collected[kind] ??= []);
  const busy = () => g.missions.active !== null || g.jobs.active !== null || g.cam.inCutscene || g.ui.get().screen !== "play";
  return {
    has: (kind, id) => list(kind).includes(id),
    count: (kind) => list(kind).length,
    take(kind, id, pay) {
      const found = list(kind);
      if (found.includes(id)) return 0;
      found.push(id);
      g.save.commit();
      if (pay > 0) g.wallet.add(pay, kind);
      g.events.emit("collect", { kind, id, found: found.length, total: COLLECT[kind].total });
      return found.length;
    },
    best(name, value) {
      const was = g.save.data.stats[name] ?? 0;
      if (value <= was) return false;
      g.save.stat(name, value - was);
      return true;
    },
    busy,
    say(kind, title, sub, icon, seconds = 2.6) {
      if (queue.length < 4) queue.push({ kind, title, sub, icon, seconds, at: g.time });
    },
    update() {
      const next = queue[0];
      if (!next) return;
      if (busy()) {
        queue.shift();
        g.ui.toast(`${next.title}: ${next.sub}`, next.icon);
        return;
      }
      // the banner before gets a moment to be read, and news that has gone stale is dropped
      const other = g.ui.get().banner;
      if (other && other.kind !== "district" && g.time - next.at < 2.5 && g.time - shownAt < 1.6) return;
      queue.shift();
      if (g.time - next.at > 5) return;
      shownAt = g.time;
      g.ui.banner(next.kind, next.title, next.sub, next.seconds);
    },
  };
}
