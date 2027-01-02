/** The little pictures on the maps: one for every kind of blip, drawn once into a sheet and stamped from there. */
import { COLLECT, PALETTE, WORDS } from "../config";
import { canvas2d } from "../draw";
import type { BlipIcon } from "../types";
import { TAU } from "../util";

type C = CanvasRenderingContext2D;
/** Every picture is drawn in a box from -12 to 12, in its colour, with ink for the details. */
type Paint = (c: C, color: string) => void;

const INK = PALETTE.ink;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The colour a blip has when it names none, how big it is next to the others, what is drawn on top of what, and its line in the legend. */
export interface IconInfo {
  color: string;
  size: number;
  /** 0 lies lowest, 3 on top */
  rank: number;
  name: string;
}
export const ICONS: Record<BlipIcon, IconInfo> = {
  mission: { color: PALETTE.sun, size: 1.3, rank: 3, name: cap(WORDS.mission) },
  target: { color: PALETTE.sun, size: 1.1, rank: 3, name: "Objective" },
  drop: { color: PALETTE.sun, size: 1.1, rank: 3, name: "Drop-off" },
  boss: { color: PALETTE.pink, size: 1.35, rank: 3, name: "The Monolith" },
  waypoint: { color: PALETTE.cyan, size: 1.25, rank: 3, name: "Waypoint" },
  police: { color: PALETTE.police[1], size: 0.95, rank: 2, name: WORDS.police },
  enemy: { color: PALETTE.pink, size: 0.95, rank: 2, name: "Bugs" },
  fare: { color: "#ffd75e", size: 1, rank: 2, name: "Lift" },
  vehicle: { color: PALETTE.paper, size: 1, rank: 2, name: "Vehicle" },
  garage: { color: PALETTE.cyan, size: 1.05, rank: 1, name: "Garage" },
  paint: { color: "#ff8a3d", size: 1.05, rank: 1, name: "Hotfix Booth" },
  service: { color: "#22d493", size: 1.05, rank: 1, name: "Patch Bay" },
  shop: { color: "#b79bff", size: 1.05, rank: 1, name: "Shop" },
  view: { color: "#8fd0ff", size: 1, rank: 1, name: COLLECT.viewpoints.label },
  dance: { color: "#ff7ad0", size: 1, rank: 1, name: COLLECT.floors.label },
  trial: { color: "#8ea0ff", size: 1, rank: 1, name: cap(COLLECT.dashes.label) },
  trap: { color: "#b79bff", size: 0.95, rank: 1, name: COLLECT.velocity.label },
  jump: { color: "#ff7a5c", size: 0.95, rank: 1, name: COLLECT.leaps.label },
  informant: { color: "#7ff0ff", size: 1, rank: 1, name: COLLECT.helpdesk.label },
  friend: { color: "#22d493", size: 1, rank: 1, name: COLLECT.team.label },
  chip: { color: PALETTE.cyan, size: 0.85, rank: 0, name: COLLECT.chips.label },
};
export const ICON_ORDER = Object.keys(ICONS) as BlipIcon[];

/* --------------------------------------------------------------- the shapes */

const poly = (c: C, ...p: number[]) => {
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath();
};
const disc = (c: C, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
};
/** Fills the current path as a badge: a dark edge that lifts it off the map, the colour, and light falling on its upper half. */
const badge = (c: C, color: string) => {
  c.lineJoin = "round";
  c.lineWidth = 4;
  c.strokeStyle = INK;
  c.stroke();
  c.fillStyle = color;
  c.fill();
  const light = c.createLinearGradient(0, -11, 0, 11);
  light.addColorStop(0, "rgba(255,255,255,0.55)");
  light.addColorStop(0.5, "rgba(255,255,255,0)");
  light.addColorStop(1, "rgba(10,13,28,0.22)");
  c.fillStyle = light;
  c.fill();
  c.fillStyle = c.strokeStyle = INK;
  c.lineWidth = 2.4;
  c.lineCap = "round";
};
const round = (c: C, color: string) => {
  disc(c, 0, 0, 9.6);
  badge(c, color);
};
/** Places to go in: a square with two corners cut, like the game's own plates. */
const plate = (c: C, color: string) => {
  poly(c, -5, -9.5, 9.5, -9.5, 9.5, 5, 5, 9.5, -9.5, 9.5, -9.5, -5);
  badge(c, color);
};
const line = (c: C, ...p: number[]) => {
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
};

const PAINT: Record<BlipIcon, Paint> = {
  // a ticket with a bite out of each side
  mission(c, color) {
    poly(c, 0, -11, 11, 0, 0, 11, -11, 0);
    badge(c, color);
    c.beginPath();
    c.moveTo(-6, -4);
    c.lineTo(6, -4);
    c.lineTo(6, -1.7);
    c.arc(6, 0, 1.7, -Math.PI / 2, Math.PI / 2, true);
    c.lineTo(6, 4);
    c.lineTo(-6, 4);
    c.lineTo(-6, 1.7);
    c.arc(-6, 0, 1.7, Math.PI / 2, -Math.PI / 2, true);
    c.closePath();
    c.fill();
    c.fillStyle = color;
    c.fillRect(-2.6, -1.9, 5.2, 1.4);
    c.fillRect(-2.6, 0.7, 5.2, 1.4);
  },
  target(c, color) {
    round(c, color);
    disc(c, 0, 0, 5.4);
    c.lineWidth = 2.2;
    c.stroke();
    disc(c, 0, 0, 2.1);
    c.fill();
  },
  // an arrow going down into a tray
  drop(c, color) {
    round(c, color);
    c.fillRect(-1.5, -6.4, 3, 5);
    poly(c, -4.4, -2, 4.4, -2, 0, 2.8);
    c.fill();
    line(c, -5, 2.4, -5, 5.2, 5, 5.2, 5, 2.4);
  },
  // a slab with one eye
  boss(c, color) {
    poly(c, -6, -11, 6, -11, 11, -4, 11, 5, 6, 11, -6, 11, -11, 5, -11, -4);
    badge(c, color);
    poly(c, -4, -7.5, 4, -7.5, 5.2, 7.5, -5.2, 7.5);
    c.fill();
    c.fillStyle = "#ffffff";
    disc(c, 0, -2, 2.1);
    c.fill();
    c.fillRect(-3, 3.2, 6, 1.4);
  },
  // its tip is the place: the maps lift it so that it stands there
  waypoint(c, color) {
    c.beginPath();
    c.moveTo(0, 11);
    c.bezierCurveTo(-2, 6, -8, 3, -8, -3);
    c.arc(0, -3, 8, Math.PI, 0);
    c.bezierCurveTo(8, 3, 2, 6, 0, 11);
    c.closePath();
    badge(c, color);
    disc(c, 0, -3, 3.4);
    c.fill();
  },
  // a lamp on a roof, flashing
  police(c, color) {
    round(c, color);
    c.fillStyle = c.strokeStyle = "#ffffff";
    c.beginPath();
    c.arc(0, 2, 3.8, Math.PI, 0);
    c.closePath();
    c.fill();
    c.fillRect(-5.4, 2.8, 10.8, 2.4);
    c.lineWidth = 1.8;
    line(c, 0, -4.2, 0, -6.2);
    line(c, -4.3, -2.6, -5.6, -4);
    line(c, 4.3, -2.6, 5.6, -4);
  },
  // a beetle seen from above
  enemy(c, color) {
    c.lineCap = "round";
    for (const [w, tone] of [
      [5, INK],
      [2.2, color],
    ] as const) {
      c.lineWidth = w;
      c.strokeStyle = tone;
      for (const s of [-1, 1]) {
        line(c, s * 3, -3, s * 8, -6.5, s * 9, -9);
        line(c, s * 3, 1, s * 9.5, 1);
        line(c, s * 3, 4, s * 8, 7, s * 8.6, 9.6);
      }
    }
    c.beginPath();
    c.ellipse(0, 1, 5.6, 8, 0, 0, TAU);
    badge(c, color);
    c.lineWidth = 1.7;
    line(c, 0, -2, 0, 8);
    c.fillStyle = "#ffffff";
    disc(c, -2.3, -3.6, 1.3);
    c.fill();
    disc(c, 2.3, -3.6, 1.3);
    c.fill();
  },
  // someone waiting
  fare(c, color) {
    round(c, color);
    disc(c, 0, -3.2, 2.7);
    c.fill();
    c.beginPath();
    c.arc(0, 5.6, 4.9, Math.PI, 0);
    c.closePath();
    c.fill();
  },
  // a car from the front
  vehicle(c, color) {
    round(c, color);
    poly(c, -3.6, -5, 3.6, -5, 5, -0.8, 6.2, 0.2, 6.2, 4, -6.2, 4, -6.2, 0.2, -5, -0.8);
    c.fill();
    c.fillRect(-5.6, 3, 2.6, 2.8);
    c.fillRect(3, 3, 2.6, 2.8);
    c.fillStyle = color;
    poly(c, -2.7, -3.6, 2.7, -3.6, 3.5, -1, -3.5, -1);
    c.fill();
    c.fillRect(-4.9, 1, 2, 1.4);
    c.fillRect(2.9, 1, 2, 1.4);
  },
  // a roof over a shutter
  garage(c, color) {
    plate(c, color);
    poly(c, 0, -7, 7.2, -2.4, 7.2, 6.4, 4.6, 6.4, 4.6, -0.6, -4.6, -0.6, -4.6, 6.4, -7.2, 6.4, -7.2, -2.4);
    c.fill();
    c.fillRect(-3.4, 0.8, 6.8, 1.5);
    c.fillRect(-3.4, 3, 6.8, 1.5);
    c.fillRect(-3.4, 5.2, 6.8, 1.3);
  },
  // a flame: the hot in hotfix
  paint(c, color) {
    plate(c, color);
    c.beginPath();
    c.moveTo(0.8, -7.6);
    c.bezierCurveTo(1.6, -3.6, 5.8, -2, 5.4, 2.4);
    c.bezierCurveTo(5.2, 5.4, 2.8, 7, 0, 7);
    c.bezierCurveTo(-3, 7, -5.4, 5.2, -5.4, 2.2);
    c.bezierCurveTo(-5.4, 0, -4.4, -1.2, -3.4, -2.6);
    c.bezierCurveTo(-3, -1.4, -2.4, -0.8, -1.6, -0.6);
    c.bezierCurveTo(-1.8, -3.4, -0.8, -5.8, 0.8, -7.6);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(0, 4, 1.9, 2.3, 0, 0, TAU);
    c.fill();
  },
  service(c, color) {
    plate(c, color);
    c.fillRect(-2, -6.4, 4, 12.8);
    c.fillRect(-6.4, -2, 12.8, 4);
  },
  // a bag with a handle
  shop(c, color) {
    plate(c, color);
    poly(c, -5.4, -2.4, 5.4, -2.4, 6.4, 6.6, -6.4, 6.6);
    c.fill();
    c.beginPath();
    c.arc(0, -2.6, 3, Math.PI, 0);
    c.lineWidth = 1.9;
    c.stroke();
  },
  // a telescope on its three legs
  view(c, color) {
    round(c, color);
    poly(c, -6.4, -0.6, 4, -6, 6.4, -1.8, -5, 2.6);
    c.fill();
    c.lineWidth = 1.9;
    line(c, 0, 0.6, -3.4, 7);
    line(c, 0, 0.6, 3.4, 7);
  },
  // two notes on one beam
  dance(c, color) {
    round(c, color);
    poly(c, -3.6, -5.6, 5.4, -7, 5.4, -4.2, -3.6, -2.8);
    c.fill();
    c.lineWidth = 1.8;
    line(c, -2.8, -4, -2.8, 4.2);
    line(c, 4.6, -5, 4.6, 3);
    for (const [x, y] of [
      [-4.6, 4.4],
      [2.8, 3.2],
    ]) {
      disc(c, x, y, 2.3);
      c.fill();
    }
  },
  // a chequered flag
  trial(c, color) {
    round(c, color);
    c.lineWidth = 2;
    line(c, -4.8, -6, -4.8, 6.6);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) if ((i + j) % 2 === 0) c.fillRect(-4 + i * 2.5, -6 + j * 2.5, 2.5, 2.5);
    c.lineWidth = 0.9;
    c.strokeRect(-4, -6, 10, 7.5);
  },
  // a dial with its needle well over
  trap(c, color) {
    round(c, color);
    c.beginPath();
    c.arc(0, 2, 5.8, Math.PI * 0.95, Math.PI * 2.05);
    c.lineWidth = 2.3;
    c.stroke();
    line(c, 0, 2.2, 3.2, -1.8);
    disc(c, 0, 2.2, 1.9);
    c.fill();
  },
  // off a ramp and up
  jump(c, color) {
    round(c, color);
    poly(c, -6.4, 5.4, 4.6, 5.4, 4.6, 0.4);
    c.fill();
    c.beginPath();
    c.moveTo(-5, 0.6);
    c.quadraticCurveTo(-1, -1.2, 1.4, -4.2);
    c.stroke();
    poly(c, 5, -7.6, 3.8, -1.8, -1.2, -5.2);
    c.fill();
  },
  // a speech bubble with a question
  informant(c, color) {
    poly(c, -6.5, -10, 6.5, -10, 10, -6.5, 10, 2, 6.5, 5.5, 2, 5.5, -3.5, 11, -3, 5.5, -6.5, 5.5, -10, 2, -10, -6.5);
    badge(c, color);
    c.beginPath();
    c.arc(0, -4.4, 2.9, Math.PI, Math.PI * 2.35);
    c.quadraticCurveTo(0, -1, 0, 0.2);
    c.stroke();
    disc(c, 0, 3.1, 1.4);
    c.fill();
  },
  // a robot's head
  friend(c, color) {
    round(c, color);
    c.lineWidth = 1.8;
    line(c, 0, -4, 0, -6.6);
    poly(c, -4, -4.6, 4, -4.6, 6, -2.6, 6, 3.4, 4, 5.4, -4, 5.4, -6, 3.4, -6, -2.6);
    c.fill();
    c.fillStyle = color;
    disc(c, -2.5, -0.4, 1.5);
    c.fill();
    disc(c, 2.5, -0.4, 1.5);
    c.fill();
    c.fillRect(-2.4, 2.6, 4.8, 1.2);
  },
  // a chip with its legs
  chip(c, color) {
    for (const [w, tone] of [
      [5.4, INK],
      [2.2, color],
    ] as const) {
      c.lineWidth = w;
      c.lineCap = "butt";
      c.strokeStyle = tone;
      const end = w > 3 ? 10.8 : 9.6;
      for (const k of [-3.4, 3.4]) {
        line(c, k, -end, k, end);
        line(c, -end, k, end, k);
      }
    }
    poly(c, -6.4, -6.4, 6.4, -6.4, 6.4, 6.4, -6.4, 6.4);
    badge(c, color);
    poly(c, 0, -3.6, 3.6, 0, 0, 3.6, -3.6, 0);
    c.fill();
  },
};

/** Two more pictures that are not blips: a Traffic Control car, pointing up, and the same with its other lamp lit. */
const unit = (c: C, color: string) => {
  poly(c, 0, -10, 8, 8, 0, 4, -8, 8);
  badge(c, color);
};

/* ---------------------------------------------------------------- the sheet */

const COLS = 12;
const ROWS = 12;
/** how much wider than the picture its cell is, so that nothing touches the next one */
const ROOM = 30 / 24;

export interface Sheet {
  /** Stamps an icon with its middle at (x, y). scale 1 is its natural size on this map. */
  icon(c: C, icon: BlipIcon, color: string | undefined, x: number, y: number, scale: number): void;
  /** A Traffic Control car at an angle (clockwise, 0 is up). */
  unit(c: C, red: boolean, x: number, y: number, angle: number, scale: number): void;
  /** Gives the sheet's memory back at once: it is some megabytes, and a browser may be slow to collect a canvas nobody holds. */
  free(): void;
}

/** size: the drawing pixels across an icon of size 1. Pictures are added the first time they are asked for. */
export function createSheet(size: number): Sheet {
  // the biggest icon is drawn at its full size, so nothing is ever blown up
  const cell = Math.ceil(size * 1.4 * ROOM);
  const [canvas, sheet] = canvas2d(cell * COLS, cell * ROWS);
  const known = new Map<Paint, Map<string, number>>();
  let used = 0;
  const find = (paint: Paint, color: string, spare: string): number => {
    let byColor = known.get(paint);
    if (!byColor) known.set(paint, (byColor = new Map()));
    const has = byColor.get(color);
    if (has !== undefined) return has;
    // a caller that makes a new colour every frame must not fill the sheet for ever
    if (used >= COLS * ROWS - ICON_ORDER.length && color !== spare) return find(paint, spare, spare);
    const at = used++ % (COLS * ROWS);
    sheet.save();
    sheet.translate(((at % COLS) + 0.5) * cell, (Math.floor(at / COLS) + 0.5) * cell);
    sheet.scale(cell / 30, cell / 30);
    paint(sheet, color);
    sheet.restore();
    byColor.set(color, at);
    return at;
  };
  const stamp = (c: C, at: number, x: number, y: number, w: number) => {
    c.drawImage(canvas, (at % COLS) * cell, Math.floor(at / COLS) * cell, cell, cell, x - w / 2, y - w / 2, w, w);
  };
  return {
    icon(c, icon, color, x, y, scale) {
      const info = ICONS[icon] ?? ICONS.target;
      const at = find(PAINT[icon] ?? PAINT.target, color || info.color, info.color);
      stamp(c, at, x, y, size * info.size * ROOM * scale);
    },
    unit(c, red, x, y, angle, scale) {
      const at = find(unit, PALETTE.police[red ? 0 : 1], PALETTE.police[0]);
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      stamp(c, at, 0, 0, size * ROOM * scale);
      c.restore();
    },
    free() {
      canvas.width = canvas.height = 0;
    },
  };
}
