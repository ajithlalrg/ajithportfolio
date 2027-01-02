/**
 * The vehicles the side jobs lend: one waiting at each stand (the taxi, the van, the school's compact), and the ones
 * lent at a start pad to a player who came on foot. Like parked cars they only exist while Kit is near, and a lent
 * one that was left behind is taken back once it is out of sight.
 */
import type { Game, Pose, Vehicle, VehicleKind } from "../types";

export interface Stand extends Pose {
  kind: VehicleKind;
  color?: string;
  v: Vehicle | null;
}
export interface Fleet {
  stand(kind: VehicleKind, at: Pose, color?: string): Stand;
  /** A vehicle for the job: the one Kit sits in when it fits, else the one waiting near by, else a new one. Kit is at the wheel when this returns. */
  take(fits: (v: Vehicle) => boolean, kind: VehicleKind, at: Pose, color?: string): Vehicle;
  update(dt: number): void;
  dispose(): void;
}

const IN = 200;
const OUT = 250;

export function createFleet(g: Game): Fleet {
  const stands: Stand[] = [];
  /** lent, or driven away from a stand */
  const lent: Vehicle[] = [];
  let wait = 0;
  const away = (x: number, z: number) => Math.hypot(x - g.player.pos.x, z - g.player.pos.z);
  const spawn = (kind: VehicleKind, at: Pose, color?: string) => g.vehicles.spawn(kind, at.x, at.z, at.heading, { color, tags: ["parked", "job"], driver: "none" });
  const offs = [
    g.events.on("vehicle:removed", ({ vehicle }) => {
      for (const s of stands) if (s.v === vehicle) s.v = null;
      const i = lent.indexOf(vehicle);
      if (i >= 0) lent.splice(i, 1);
    }),
    g.events.on("vehicle:enter", ({ vehicle }) => {
      for (const s of stands) {
        if (s.v !== vehicle) continue;
        s.v = null;
        lent.push(vehicle);
      }
    }),
  ];
  return {
    stand(kind, at, color) {
      const s: Stand = { ...at, kind, color, v: null };
      stands.push(s);
      const spec = g.vehicles.specs[kind];
      g.traffic.reserve?.(at.x, at.z, spec.length / 2 + 0.8);
      return s;
    },
    take(fits, kind, at, color) {
      const now = g.player.vehicle;
      if (now && !now.dead && fits(now)) {
        now.teleport(at.x, at.z, at.heading);
        return now;
      }
      if (now) {
        g.player.exit(true);
        // the car Kit came in must not stand in the way of the start: it waits behind it
        now.teleport(at.x - Math.sin(at.heading) * 11, at.z - Math.cos(at.heading) * 11, at.heading);
      }
      const waiting = stands.find((s) => s.v && !s.v.dead && s.kind === kind && Math.hypot(s.v.x - at.x, s.v.z - at.z) < 60)?.v ?? null;
      const v = waiting ?? spawn(kind, at, color);
      if (waiting) v.teleport(at.x, at.z, at.heading);
      else lent.push(v);
      g.player.enter(v, true);
      return v;
    },
    update(dt) {
      wait -= dt;
      if (wait > 0) return;
      wait = 0.5;
      for (const s of stands) {
        const d = away(s.x, s.z);
        if (s.v) {
          if (d > OUT) {
            const v = s.v;
            s.v = null;
            v.remove();
          }
          continue;
        }
        // never out of thin air in front of the player, and never into another car
        if (d > IN || (d < 45 && g.time > 5) || g.vehicles.nearest(s.x, s.z, 5)) continue;
        s.v = spawn(s.kind, s, s.color);
      }
      for (let i = lent.length - 1; i >= 0; i--) {
        const v = lent[i];
        if (v === g.player.vehicle || v.driver !== "none" || v.tags.has("owned") || v.tags.has("mission")) continue;
        if (away(v.x, v.z) < 140) continue;
        lent.splice(i, 1);
        v.remove();
      }
    },
    dispose() {
      for (const off of offs) off();
      for (const s of stands) s.v?.remove();
      for (const v of lent.splice(0)) if (v !== g.player.vehicle) v.remove();
      stands.length = 0;
    },
  };
}
