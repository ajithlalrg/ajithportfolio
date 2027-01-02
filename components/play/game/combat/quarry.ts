/** Whoever the bugs are after: Kit on foot, or the vehicle Kit is in. Worked out once a frame, and how to hurt it. */
import type { Game } from "../types";
import { clamp, damp } from "../util";

export interface Quarry {
  x: number;
  /** the height to aim at */
  y: number;
  z: number;
  /** the height of its feet or wheels */
  foot: number;
  vx: number;
  vz: number;
  driving: boolean;
  /** it can be hunted: not down, not in a scene */
  fair: boolean;
  update(dt: number): void;
  /** Does a ball of radius r at (x, y, z) touch it? */
  touches(x: number, y: number, z: number, r: number): boolean;
  /** Hurts it: a vehicle takes the blow and passes a part of it on to Kit. */
  strike(amount: number, cause: string, x: number, z: number): void;
}

export function createQuarry(g: Game): Quarry {
  let px = NaN;
  let pz = 0;
  const q: Quarry = {
    x: 0,
    y: 0,
    z: 0,
    foot: 0,
    vx: 0,
    vz: 0,
    driving: false,
    fair: true,
    update(dt) {
      const p = g.player;
      const v = p.vehicle;
      q.driving = v !== null;
      q.x = p.pos.x;
      q.z = p.pos.z;
      q.foot = p.pos.y;
      q.y = q.foot + (v ? 0.8 : 0.95);
      const far = Number.isNaN(px) || Math.abs(q.x - px) + Math.abs(q.z - pz) > 8;
      const inv = dt > 0.0001 && !far ? 1 / dt : 0;
      q.vx = far ? 0 : damp(q.vx, (q.x - px) * inv, 14, dt);
      q.vz = far ? 0 : damp(q.vz, (q.z - pz) * inv, 14, dt);
      px = q.x;
      pz = q.z;
      q.fair = p.health > 0 && !p.frozen && !g.cam.inCutscene;
    },
    touches(x, y, z, r) {
      const dx = x - q.x;
      const dz = z - q.z;
      const v = g.player.vehicle;
      if (!v) return dx * dx + dz * dz < (0.42 + r) ** 2 && y > q.foot - r && y < q.foot + 1.75 + r;
      const s = Math.sin(v.heading);
      const c = Math.cos(v.heading);
      const side = dx * c - dz * s;
      const along = dx * s + dz * c;
      const hw = v.spec.width / 2;
      const hl = v.spec.length / 2;
      const ox = side - clamp(side, -hw, hw);
      const oz = along - clamp(along, -hl, hl);
      return ox * ox + oz * oz < r * r && y > v.y - r && y < v.y + (v.spec.open ? 1.7 : 1.45) + r;
    },
    strike(amount, cause, x, z) {
      const v = g.player.vehicle;
      if (!v) {
        g.player.hurt(amount, cause, x, z);
        return;
      }
      if (!g.player.safe) v.damage(amount * 0.8, cause);
      // the blow may have been the vehicle's last, and then Kit is on foot already
      g.player.hurt(Math.max(1, Math.round(amount * (v.spec.open ? 0.6 : 0.3))), cause, x, z);
    },
  };
  return q;
}
