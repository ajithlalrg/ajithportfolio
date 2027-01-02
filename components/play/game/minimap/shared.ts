/** What both maps draw the same way: the city's picture, the route, and Kit. */
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Blip, Game, Vec2 } from "../types";
import { TAU } from "../util";

type C = CanvasRenderingContext2D;

export interface Picture {
  /**
   * Draws the city with the canvas already turned and scaled so that one unit is one metre and (0, 0) is the world's
   * middle. far: the view reaches past the picture, so its edges are carried on outwards. tiny: shown much smaller than drawn.
   */
  draw(c: C, far: boolean, tiny: boolean): void;
  /** Gives back the memory of the copy it keeps. */
  free(): void;
}

/** How far past its edge the picture is carried on, in metres: more than any view can show. */
const BEYOND = 4000;

export function createPicture(g: Game): Picture {
  let half: HTMLCanvasElement | null = null;
  let from: HTMLCanvasElement | null = null;
  return {
    draw(c, far, tiny) {
      const { mapCanvas: full, mapScale, mapOrigin } = g.world;
      const w = full.width;
      const h = full.height;
      if (!w || !h) return;
      const x = mapOrigin.x;
      const z = mapOrigin.z;
      const mw = w / mapScale;
      const mh = h / mapScale;
      if (far) {
        // a strip two pixels wide along each side, and the corners, stretched out to sea: no seam, whatever the picture's sea looks like
        const B = BEYOND;
        const o = 1;
        c.drawImage(full, 1, 1, 2, 2, x - B, z - B, B + o, B + o);
        c.drawImage(full, w - 3, 1, 2, 2, x + mw - o, z - B, B + o, B + o);
        c.drawImage(full, 1, h - 3, 2, 2, x - B, z + mh - o, B + o, B + o);
        c.drawImage(full, w - 3, h - 3, 2, 2, x + mw - o, z + mh - o, B + o, B + o);
        c.drawImage(full, 1, 0, 2, h, x - B, z, B + o, mh);
        c.drawImage(full, w - 3, 0, 2, h, x + mw - o, z, B + o, mh);
        c.drawImage(full, 0, 1, w, 2, x, z - B, mw, B + o);
        c.drawImage(full, 0, h - 3, w, 2, x, z + mh - o, mw, B + o);
      }
      if (tiny) {
        // shrinking the big picture to a third straight away makes the thin streets crawl: a half-size copy does not
        if (!half || from !== full) {
          if (half) half.width = half.height = 0;
          const [copy, k] = canvas2d(w >> 1, h >> 1);
          k.imageSmoothingQuality = "high";
          k.drawImage(full, 0, 0, w >> 1, h >> 1);
          half = copy;
          from = full;
        }
        c.drawImage(half, x, z, mw, mh);
      } else c.drawImage(full, x, z, mw, mh);
    },
    free() {
      if (half) half.width = half.height = 0;
      half = from = null;
    },
  };
}

/**
 * Where on the route Kit is now. The route is only worked out about once a second, and it starts at a crossing that
 * may already lie behind, so the line is picked up at the nearest of its first stretches. The far end is the same: the
 * last crossing may lie past the goal, and then the line leaves the street beside the goal instead of driving by and back.
 * Draw from (x, z) through the points next..last, then (endX, endZ), then the last point of the route.
 */
export const join = { next: 0, x: 0, z: 0, last: 0, endX: 0, endZ: 0 };
export function joinRoute(path: readonly Vec2[], x: number, z: number) {
  join.next = 0;
  let least = Infinity;
  const last = Math.min(path.length - 1, 5);
  for (let i = 0; i < last; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = dx * dx + dz * dz;
    const t = l > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l)) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(px - x, pz - z);
    // a later stretch wins when it is about as near: what was driven already is not shown again
    if (d < least + 7) {
      least = Math.min(least, d);
      join.next = i + 1;
      join.x = px;
      join.z = pz;
    }
  }
  const end = path.length - 1;
  const goal = path[end];
  join.last = end - 1;
  join.endX = goal.x;
  join.endZ = goal.z;
  if (join.next > end - 1) return;
  const ax = join.next === end - 1 ? join.x : path[end - 2].x;
  const az = join.next === end - 1 ? join.z : path[end - 2].z;
  const dx = path[end - 1].x - ax;
  const dz = path[end - 1].z - az;
  const l = dx * dx + dz * dz;
  const t = l > 0 ? ((goal.x - ax) * dx + (goal.z - az) * dz) / l : 1;
  if (t <= 0 || t >= 1 || Math.hypot(ax + dx * t - goal.x, az + dz * t - goal.z) > 30) return;
  join.last = end - 2;
  join.endX = ax + dx * t;
  join.endZ = az + dz * t;
}

const FLOW = [0, 0];
const SOLID: number[] = [];
/** Strokes the current path as the route: a dark bed, an amber line, and light running along it towards the goal. */
export function strokeRoute(c: C, width: number, time: number) {
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = PALETTE.ink;
  c.lineWidth = width * 1.9;
  c.stroke();
  c.strokeStyle = PALETTE.sun;
  c.lineWidth = width;
  c.stroke();
  FLOW[0] = width * 1.1;
  FLOW[1] = width * 3.4;
  c.setLineDash(FLOW);
  c.lineDashOffset = -((time * width * 7) % (width * 4.5));
  c.strokeStyle = "#fff6d6";
  c.lineWidth = width * 0.5;
  c.stroke();
  c.setLineDash(SOLID);
}

/** Kit: a white arrow in a cyan halo. angle is clockwise, 0 is up. size: pixels from its middle to its tip. */
export function drawKit(c: C, x: number, y: number, angle: number, size: number, time: number) {
  const beat = (time * 0.7) % 1;
  c.globalAlpha = (1 - beat) * 0.55;
  c.strokeStyle = PALETTE.cyan;
  c.lineWidth = size * 0.18;
  c.beginPath();
  c.arc(x, y, size * (0.9 + beat * 1.3), 0, TAU);
  c.stroke();
  c.globalAlpha = 1;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.78, size * 0.85);
  c.lineTo(0, size * 0.42);
  c.lineTo(-size * 0.78, size * 0.85);
  c.closePath();
  c.lineJoin = "round";
  c.strokeStyle = PALETTE.ink;
  c.lineWidth = size * 0.62;
  c.stroke();
  c.strokeStyle = PALETTE.cyan;
  c.lineWidth = size * 0.3;
  c.stroke();
  c.fillStyle = "#ffffff";
  c.fill();
  c.restore();
}

/** A circle on the ground. hunt: Traffic Control is searching it, so it beats red and blue. */
export function drawArea(c: C, x: number, y: number, r: number, color: string, hunt: boolean, time: number, width: number) {
  const tone = hunt ? PALETTE.police[Math.floor(time * 2.5) & 1] : color;
  const beat = 0.5 + 0.5 * Math.sin(time * (hunt ? 7 : 3));
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = tone;
  c.globalAlpha = 0.16 + beat * 0.1;
  c.fill();
  c.globalAlpha = 0.95;
  c.strokeStyle = tone;
  c.lineWidth = width;
  c.stroke();
  c.globalAlpha = 1;
}

/** A waypoint on top of another goal says nothing new: the goal's own icon is shown. */
export function covered(all: readonly Blip[], b: Blip) {
  for (const o of all) if (o !== b && o.icon !== "waypoint" && o.pin && !o.bigOnly && Math.abs(o.x - b.x) < 4 && Math.abs(o.z - b.z) < 4) return true;
  return false;
}
/** Traffic Control's cars are drawn from their own list: a blip on one of them would only hide it. */
export function onUnit(g: Game, b: Blip) {
  for (const v of g.heat.units) if (Math.abs(v.x - b.x) < 8 && Math.abs(v.z - b.z) < 8) return true;
  return false;
}
