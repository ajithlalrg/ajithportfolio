/** The small map in the corner of the screen: it turns with the view, so that up is always where the player looks. */
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Blip, Game } from "../types";
import { clamp, clamp01, damp, TAU } from "../util";
import { createSheet, ICONS, type Sheet } from "./icons";
import { covered, drawArea, drawKit, join, joinRoute, onUnit, strokeRoute, type Picture } from "./shared";

type C = CanvasRenderingContext2D;

/** Metres from Kit to the top of the map: standing still, and at full speed. */
const NEAR = 105;
const FAR = 205;
/** Kit stands below the middle, because what lies ahead matters more than what lies behind. */
const KIT_Y = 0.64;
/** The corners the HUD's frame cuts off, as a share of the width: top left and bottom right. */
const CUT = 0.1;

export interface Small {
  draw(dt: number, time: number): void;
  /** the typeface for the N of the north mark */
  face(name: string): void;
  forget(): void;
}

/** The window's outline, moved in by m. */
function outline(c: C, w: number, h: number, m: number) {
  const k = w * CUT + m * 0.6;
  c.beginPath();
  c.moveTo(k + m, m);
  c.lineTo(w - m, m);
  c.lineTo(w - m, h - k - m);
  c.lineTo(w - k - m, h - m);
  c.lineTo(m, h - m);
  c.lineTo(m, k + m);
  c.closePath();
}

export function createSmall(g: Game, canvas: HTMLCanvasElement, picture: Picture): Small {
  // the picture covers every pixel, so the canvas need not be see-through: that is cheaper to put on the page
  const c = canvas.getContext("2d", { alpha: false });
  let font = "system-ui";
  let w = 0;
  let h = 0;
  /** drawing pixels per pixel of the page */
  let u = 1;
  let icon = 18;
  let sheet: Sheet | null = null;
  let shade: HTMLCanvasElement | null = null;
  let north: HTMLCanvasElement | null = null;
  const alarm: HTMLCanvasElement[] = [];
  let reach = NEAR;

  /** Gives the memory of the prepared pictures back at once, rather than whenever the browser gets to it. */
  const clear = () => {
    sheet?.free();
    for (const old of [shade, north, ...alarm]) if (old) old.width = old.height = 0;
    sheet = null;
    shade = north = null;
    alarm.length = 0;
  };

  /** Everything that only changes with the size is drawn once: the shade round the edge, the alarm lights, the north mark. */
  const prepare = () => {
    clear();
    w = canvas.width;
    h = canvas.height;
    u = canvas.clientWidth > 0 ? w / canvas.clientWidth : 1;
    icon = Math.max(13.5 * u, w * 0.1);
    sheet = createSheet(icon);

    const [dark, d] = canvas2d(w, h);
    const fade = d.createRadialGradient(w / 2, h * 0.55, w * 0.34, w / 2, h * 0.55, w * 0.78);
    fade.addColorStop(0, "rgba(7,10,24,0)");
    fade.addColorStop(1, "rgba(7,10,24,0.72)");
    d.fillStyle = fade;
    d.fillRect(0, 0, w, h);
    // the light Kit's view throws ahead
    const ky = h * KIT_Y;
    const beam = d.createRadialGradient(w / 2, ky, 0, w / 2, ky, h * 0.52);
    beam.addColorStop(0, "rgba(150,240,255,0.34)");
    beam.addColorStop(1, "rgba(150,240,255,0)");
    d.fillStyle = beam;
    d.beginPath();
    d.moveTo(w / 2, ky);
    d.arc(w / 2, ky, h * 0.52, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    d.closePath();
    d.fill();
    outline(d, w, h, u * 0.75);
    d.strokeStyle = PALETTE.ink;
    d.lineWidth = u * 3;
    d.stroke();
    shade = dark;

    for (const flip of [0, 1]) {
      const [lit, a] = canvas2d(w, h);
      const two = a.createLinearGradient(0, 0, w, 0);
      two.addColorStop(0, PALETTE.police[flip]);
      two.addColorStop(0.42, PALETTE.police[flip]);
      two.addColorStop(0.58, PALETTE.police[1 - flip]);
      two.addColorStop(1, PALETTE.police[1 - flip]);
      a.strokeStyle = two;
      a.lineJoin = "round";
      // a few strokes, each wider and fainter, make a glow without a blur
      for (let k = 18; k >= 1; k--) {
        outline(a, w, h, 0);
        a.globalAlpha = 0.05;
        a.lineWidth = w * (0.03 + 0.011 * k);
        a.stroke();
      }
      outline(a, w, h, 0);
      a.globalAlpha = 1;
      a.lineWidth = w * 0.04;
      a.stroke();
      alarm.push(lit);
    }

    const s = Math.ceil(icon * 1.15);
    const [mark, n] = canvas2d(s, s);
    n.translate(s / 2, s / 2);
    n.beginPath();
    n.arc(0, 0, s * 0.44, 0, TAU);
    n.fillStyle = PALETTE.ink;
    n.fill();
    n.lineWidth = s * 0.07;
    n.strokeStyle = PALETTE.tomato;
    n.stroke();
    n.fillStyle = "#ffffff";
    n.font = `800 ${Math.round(s * 0.56)}px ${font}`;
    n.textAlign = "center";
    n.textBaseline = "alphabetic";
    const box = n.measureText("N");
    n.fillText("N", 0, (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
    north = mark;
  };

  /* where the world falls on the canvas this frame */
  let kx = 0;
  let kz = 0;
  let scale = 1;
  let cos = 1;
  let sin = 0;
  let midX = 0;
  let midY = 0;
  const px = (x: number, z: number) => midX + ((x - kx) * cos - (z - kz) * sin) * scale;
  const py = (x: number, z: number) => midY + ((x - kx) * sin + (z - kz) * cos) * scale;
  /** How much of the way from Kit to (x, y) lies inside the window moved in by m: 1 when all of it does. */
  const inside = (x: number, y: number, m: number) => {
    const dx = x - midX;
    const dy = y - midY;
    let t = 1;
    if (dx > 0) t = Math.min(t, (w - m - midX) / dx);
    else if (dx < 0) t = Math.min(t, (m - midX) / dx);
    if (dy > 0) t = Math.min(t, (h - m - midY) / dy);
    else if (dy < 0) t = Math.min(t, (m - midY) / dy);
    const sum = dx + dy;
    const k = w * CUT + m * 1.5;
    if (sum < 0) t = Math.min(t, (k - midX - midY) / sum);
    else if (sum > 0) t = Math.min(t, (w + h - k - midX - midY) / sum);
    return t;
  };

  const blip = (b: Blip, time: number) => {
    if (!c || !sheet || b.bigOnly) return;
    if (b.icon === "police" && (b.radius || onUnit(g, b))) return;
    if (b.icon === "waypoint" && covered(g.blips.all, b)) return;
    let x = px(b.x, b.z);
    let y = py(b.x, b.z);
    const info = ICONS[b.icon] ?? ICONS.target;
    // room for the icon, and for the tooth that points out of the map
    const m = icon * (0.38 * info.size + 0.42);
    const t = inside(x, y, m);
    if (t < 1) {
      if (!b.pin) {
        // just past the edge it is still cut off by the frame, rather than popping out of sight
        if (x < -icon || y < -icon || x > w + icon || y > h + icon) return;
        if (!b.radius) sheet.icon(c, b.icon, b.color, x, y, 1);
        return;
      }
      const dx = x - midX;
      const dy = y - midY;
      x = midX + dx * t;
      y = midY + dy * t;
      // a small tooth pointing the way out
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      const r = icon * info.size * 0.44;
      c.beginPath();
      c.moveTo(x + ux * (r + icon * 0.36), y + uy * (r + icon * 0.36));
      c.lineTo(x + ux * r * 0.7 - uy * r * 0.62, y + uy * r * 0.7 + ux * r * 0.62);
      c.lineTo(x + ux * r * 0.7 + uy * r * 0.62, y + uy * r * 0.7 - ux * r * 0.62);
      c.closePath();
      c.strokeStyle = PALETTE.ink;
      c.lineWidth = icon * 0.16;
      c.stroke();
      c.fillStyle = b.color || info.color;
      c.fill();
      sheet.icon(c, b.icon, b.color, x, y, 0.86);
      return;
    }
    if (info.rank === 3) {
      // what matters now sends out a ring
      const beat = (time * 0.8) % 1;
      c.globalAlpha = (1 - beat) * 0.8;
      c.strokeStyle = b.color || info.color;
      c.lineWidth = icon * 0.1;
      c.beginPath();
      c.arc(x, y, icon * (0.45 + beat * 0.75), 0, TAU);
      c.stroke();
      c.globalAlpha = 1;
    }
    // a pin stands on its tip
    sheet.icon(c, b.icon, b.color, x, b.icon === "waypoint" ? y - icon * 0.55 : y, 1);
  };

  return {
    face(name) {
      font = name;
      w = 0;
    },
    forget: clear,
    draw(dt, time) {
      if (!c || canvas.width < 8 || canvas.height < 8) return;
      if (canvas.width !== w || canvas.height !== h || !sheet || !shade || !north) prepare();
      if (!sheet || !shade || !north) return;
      const fast = g.ui.fast;
      kx = fast.x;
      kz = fast.z;
      reach = damp(reach, NEAR + (FAR - NEAR) * clamp01((Math.abs(fast.speed) - 15) / 165), 1.6, dt);
      scale = (h * KIT_Y) / reach;
      midX = w / 2;
      midY = h * KIT_Y;
      const yaw = fast.camYaw;
      // turned so that the way the camera looks, (sin yaw, cos yaw) on the picture, points up
      cos = -Math.cos(yaw);
      sin = -Math.sin(yaw);

      const bounds = g.world.bounds;
      const see = reach * 1.15;
      const far = kx - see < bounds.minX || kx + see > bounds.maxX || kz - see < bounds.minZ || kz + see > bounds.maxZ;
      c.fillStyle = "#0a2440";
      c.fillRect(0, 0, w, h);
      c.setTransform(cos * scale, sin * scale, -sin * scale, cos * scale, midX - (kx * cos - kz * sin) * scale, midY - (kx * sin + kz * cos) * scale);
      c.imageSmoothingQuality = "medium";
      picture.draw(c, far, false);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(shade, 0, 0);

      const all = g.blips.all;
      for (let i = 0; i < all.length; i++) {
        const b = all[i];
        if (!b.radius || b.bigOnly) continue;
        const x = px(b.x, b.z);
        const y = py(b.x, b.z);
        const r = b.radius * scale;
        if (x + r < 0 || y + r < 0 || x - r > w || y - r > h) continue;
        drawArea(c, x, y, r, b.color || ICONS[b.icon]?.color || PALETTE.sun, b.icon === "police", time, 2 * u);
      }

      const path = g.nav.path;
      if (g.nav.dest && path.length > 1) {
        joinRoute(path, kx, kz);
        c.beginPath();
        c.moveTo(midX, midY);
        c.lineTo(px(join.x, join.z), py(join.x, join.z));
        for (let i = join.next; i <= join.last; i++) c.lineTo(px(path[i].x, path[i].z), py(path[i].x, path[i].z));
        const goal = path[path.length - 1];
        c.lineTo(px(join.endX, join.endZ), py(join.endX, join.endZ));
        c.lineTo(px(goal.x, goal.z), py(goal.x, goal.z));
        strokeRoute(c, Math.max(2.6 * u, w * 0.017), time);
      }

      if (fast.heat >= 1) {
        // the two lights change sides, softly, and quicker the higher the level
        const beat = 0.5 + 0.5 * Math.sin(time * (5 + fast.heat * 1.4));
        c.globalAlpha = 0.25 + 0.75 * beat;
        c.drawImage(alarm[0], 0, 0);
        c.globalAlpha = 1 - 0.75 * beat;
        c.drawImage(alarm[1], 0, 0);
        c.globalAlpha = 1;
      }

      // north is (0, -1) on the picture; its mark lies under the icons, which matter more
      const nx = midX + sin * w * 2;
      const ny = midY - cos * w * 2;
      const t = inside(nx, ny, icon * 0.66);
      const s = north.width;
      c.drawImage(north, midX + (nx - midX) * t - s / 2, midY + (ny - midY) * t - s / 2);

      for (let rank = 0; rank < 4; rank++) {
        for (let i = 0; i < all.length; i++) if ((ICONS[all[i].icon]?.rank ?? 3) === rank) blip(all[i], time);
        if (rank !== 2) continue;
        const units = g.heat.units;
        for (let i = 0; i < units.length; i++) {
          const v = units[i];
          if (v.dead) continue;
          const x = px(v.x, v.z);
          const y = py(v.x, v.z);
          const t = clamp(inside(x, y, icon * 0.5), 0, 1);
          const red = (Math.floor(time * 5) + i) % 2 === 0;
          // one that is out of sight is a smaller arrow on the rim
          sheet.unit(c, red, midX + (x - midX) * t, midY + (y - midY) * t, yaw - v.heading, t < 1 ? 0.7 : 1);
        }
      }

      drawKit(c, midX, midY, yaw - fast.heading, Math.max(7.5 * u, w * 0.046), time);
    },
  };
}
