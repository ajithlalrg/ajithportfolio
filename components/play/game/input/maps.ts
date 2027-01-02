/**
 * The half of the controls that is plain arithmetic: which key means what, how a stick becomes a value,
 * when a held key repeats. Nothing here touches the page, so every function can be tested on its own.
 */
import type { Action } from "../types";

export const ACTIONS: readonly Action[] = [
  "interact",
  "jump",
  "fire",
  "melee",
  "horn",
  "phone",
  "map",
  "pause",
  "radio",
  "camera",
  "lookBack",
  "weapon",
  "confirm",
  "back",
  "up",
  "down",
  "left",
  "right",
  "skip",
  "gesture",
];
/** The place of each action in the arrays that hold one value for every action. */
export const SLOT = Object.fromEntries(ACTIONS.map((a, i) => [a, i])) as Record<Action, number>;
export const COUNT = ACTIONS.length;

/** Actions that belong to the street: a menu never hears them. */
const PLAY: readonly Action[] = ["interact", "jump", "fire", "melee", "horn", "radio", "camera", "lookBack", "weapon", "gesture"];
export const PLAY_ONLY: Uint8Array = (() => {
  const mask = new Uint8Array(COUNT);
  for (const a of PLAY) mask[SLOT[a]] = 1;
  return mask;
})();

/** The four directions, in the order of the repeat timers. */
export const DIRS: readonly Action[] = ["up", "down", "left", "right"];

/**
 * What each key presses. Keys are named by where they sit (the "code" of the event), so that the left hand
 * finds W, A, S and D in the same place on any keyboard layout.
 */
export const KEY_ACTIONS: Readonly<Record<string, readonly Action[]>> = {
  KeyW: ["up"],
  KeyS: ["down"],
  KeyA: ["left"],
  KeyD: ["right"],
  ArrowUp: ["up"],
  ArrowDown: ["down"],
  ArrowLeft: ["left"],
  ArrowRight: ["right"],
  Space: ["jump", "skip"],
  KeyF: ["interact"],
  KeyE: ["interact"],
  KeyK: ["fire"],
  KeyQ: ["melee"],
  KeyJ: ["melee"],
  KeyH: ["horn"],
  KeyR: ["radio"],
  KeyC: ["camera"],
  KeyV: ["lookBack"],
  KeyP: ["phone"],
  Tab: ["phone"],
  KeyM: ["map"],
  KeyG: ["gesture"],
  // Escape closes whatever is open: the engine hears "pause", a screen with levels hears "back"
  Escape: ["pause", "back", "skip"],
  Enter: ["confirm", "skip"],
  NumpadEnter: ["confirm", "skip"],
  Backspace: ["back"],
  Digit1: ["weapon"],
  Digit2: ["weapon"],
  Numpad1: ["weapon"],
  Numpad2: ["weapon"],
  Digit3: ["weapon"],
  Digit4: ["weapon"],
  Numpad3: ["weapon"],
  Numpad4: ["weapon"],
};
/** Keys that are held rather than pressed. */
export const HOLD_KEYS: ReadonlySet<string> = new Set(["ShiftLeft", "ShiftRight"]);
export const isGameKey = (id: string) => id in KEY_ACTIONS || HOLD_KEYS.has(id);

const NAMED: Readonly<Record<string, string>> = {
  " ": "Space",
  spacebar: "Space",
  shift: "ShiftLeft",
  escape: "Escape",
  esc: "Escape",
  enter: "Enter",
  backspace: "Backspace",
  tab: "Tab",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
};
/** The name a key goes by here: its place on the keyboard, or, for events that carry no place, its letter. */
export function keyId(code: string, key: string): string {
  if (code) return code;
  const k = key.toLowerCase();
  if (NAMED[k]) return NAMED[k];
  if (k.length === 1 && k >= "a" && k <= "z") return `Key${k.toUpperCase()}`;
  if (k.length === 1 && k >= "0" && k <= "9") return `Digit${k}`;
  return key;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * A stick with its slack taken out: nothing inside the inner ring, full by the outer one, and round
 * (a diagonal is not faster than straight ahead).
 */
export function stick(x: number, y: number, out: { x: number; y: number }, inner = 0.16, outer = 0.94): { x: number; y: number } {
  const m = Math.hypot(x, y);
  if (m <= inner) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const s = Math.min(1, (m - inner) / (outer - inner)) / m;
  out.x = x * s;
  out.y = y * s;
  return out;
}

/** Bends a -1..1 value so that small pushes are finer: power 1 is straight. */
export const curve = (v: number, power: number) => Math.sign(v) * Math.pow(Math.abs(v), power);

/** Seconds from the middle to full lock on the keyboard, and back again. */
export const STEER_IN = 0.12;
export const STEER_OUT = 0.07;
/**
 * Keyboard steering as if it were a stick: the value walks towards the key that is held, and walks back
 * to the middle faster than it left, so a tap is a nudge and letting go straightens up at once.
 */
export function easeSteer(now: number, target: number, dt: number): number {
  const leaving = target === 0 || now * target < 0 || Math.abs(target) < Math.abs(now);
  const step = dt / (leaving ? STEER_OUT : STEER_IN);
  if (now < target) return Math.min(target, now + step);
  if (now > target) return Math.max(target, now - step);
  return now;
}

/** A held direction presses again after this long, then this often (seconds). */
export const REPEAT_DELAY = 0.35;
export const REPEAT_EVERY = 0.12;
/** Whether a key held for "before" seconds at the last frame and "after" seconds now repeats in between. */
export function repeats(before: number, after: number): boolean {
  if (after < REPEAT_DELAY) return false;
  const was = before < REPEAT_DELAY ? -1 : Math.floor((before - REPEAT_DELAY) / REPEAT_EVERY);
  return Math.floor((after - REPEAT_DELAY) / REPEAT_EVERY) > was;
}

/** The buttons of a gamepad in the standard layout, by index. */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  select: 8,
  start: 9,
  l3: 10,
  r3: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

/** One reading of a gamepad, as the game's own values. */
export interface PadFrame {
  moveX: number;
  moveY: number;
  steer: number;
  throttle: number;
  brake: number;
  /** how hard the view is being turned, -1..1 (right and up are positive) */
  lookX: number;
  lookY: number;
  handbrake: boolean;
  /** the right bumper: boost on wheels, sprint on foot */
  shoulder: boolean;
  /** the left stick is pressed in */
  click: boolean;
  /** 1 for every action whose button is down, by SLOT */
  held: Uint8Array;
  /** something is pressed or pushed: somebody is holding this pad */
  active: boolean;
}
export const padFrame = (): PadFrame => ({
  moveX: 0,
  moveY: 0,
  steer: 0,
  throttle: 0,
  brake: 0,
  lookX: 0,
  lookY: 0,
  handbrake: false,
  shoulder: false,
  click: false,
  held: new Uint8Array(COUNT),
  active: false,
});

const scratch = { x: 0, y: 0 };
/** A trigger counts as a button from here. */
const PULL = 0.4;

/**
 * Turns the buttons (0..1 each) and axes of a standard gamepad into the game's values.
 * onFoot: the right trigger fires instead of accelerating. menu: the d-pad and the left stick only move the
 * selection, so that the buttons which share them (camera, map, weapon) stay quiet.
 */
export function mapPad(buttons: ArrayLike<number>, axes: ArrayLike<number>, onFoot: boolean, menu: boolean, out: PadFrame): PadFrame {
  const b = (i: number) => buttons[i] ?? 0;
  const on = (i: number) => b(i) > 0.5;
  const held = out.held;
  held.fill(0);

  const left = stick(axes[0] ?? 0, axes[1] ?? 0, scratch);
  out.moveX = left.x;
  // a stick reads "down" as positive; forward is positive here
  out.moveY = 0 - left.y;
  // a little curve: the first half of the stick's travel gives a third of the lock
  out.steer = 0 - curve(left.x, 1.6);
  const stickX = left.x;
  const stickY = left.y;

  const right = stick(axes[2] ?? 0, axes[3] ?? 0, scratch, 0.14);
  out.lookX = curve(right.x, 2);
  out.lookY = 0 - curve(right.y, 2);
  const looking = right.x !== 0 || right.y !== 0;

  out.throttle = clamp((b(PAD.rt) - 0.06) / 0.9, 0, 1);
  out.brake = clamp((b(PAD.lt) - 0.06) / 0.9, 0, 1);
  out.handbrake = on(PAD.a);
  out.shoulder = on(PAD.rb);
  out.click = on(PAD.l3);

  if (on(PAD.a)) held[SLOT.jump] = held[SLOT.confirm] = held[SLOT.skip] = 1;
  if (on(PAD.b)) held[SLOT.back] = 1;
  if (on(PAD.x)) held[SLOT.melee] = held[SLOT.horn] = 1;
  if (on(PAD.y)) held[SLOT.interact] = 1;
  if (on(PAD.lb)) held[SLOT.radio] = 1;
  if (on(PAD.select)) held[SLOT.phone] = 1;
  if (on(PAD.start)) held[SLOT.pause] = 1;
  if (on(PAD.r3)) held[SLOT.lookBack] = 1;
  if (onFoot && b(PAD.rt) > PULL) held[SLOT.fire] = 1;

  if (on(PAD.up)) held[SLOT.up] = 1;
  if (on(PAD.down)) held[SLOT.down] = 1;
  if (on(PAD.left)) held[SLOT.left] = 1;
  if (on(PAD.right)) held[SLOT.right] = 1;
  if (menu) {
    if (stickY < -0.6) held[SLOT.up] = 1;
    if (stickY > 0.6) held[SLOT.down] = 1;
    if (stickX < -0.6) held[SLOT.left] = 1;
    if (stickX > 0.6) held[SLOT.right] = 1;
  } else {
    if (on(PAD.up)) held[SLOT.camera] = 1;
    if (on(PAD.down)) held[SLOT.map] = 1;
    if (on(PAD.right)) held[SLOT.weapon] = 1;
    if (on(PAD.left)) held[SLOT.gesture] = 1;
  }

  let used = looking || Math.abs(stickX) > 0.3 || Math.abs(stickY) > 0.3 || b(PAD.rt) > 0.2 || b(PAD.lt) > 0.2;
  for (let i = 0; i < 17 && !used; i++) used = on(i);
  out.active = used;
  return out;
}

/** The controls, row by row, for the help screen. */
export const BINDINGS: { action: string; keyboard: string; gamepad: string }[] = [
  { action: "Move, steer", keyboard: "W A S D or the arrows", gamepad: "Left stick" },
  { action: "Look around", keyboard: "Mouse", gamepad: "Right stick" },
  { action: "Accelerate", keyboard: "W or Up", gamepad: "Right trigger" },
  { action: "Brake, reverse", keyboard: "S or Down", gamepad: "Left trigger" },
  { action: "Sprint, boost", keyboard: "Shift", gamepad: "Right bumper, or click the left stick" },
  { action: "Jump, handbrake", keyboard: "Space", gamepad: "A" },
  { action: "Use, get in, get out", keyboard: "F or E", gamepad: "Y" },
  { action: "Punch", keyboard: "Q or J", gamepad: "X" },
  { action: "Fire", keyboard: "Left mouse button or K", gamepad: "Right trigger, on foot" },
  { action: "Switch tool", keyboard: "1 to 4, or the mouse wheel", gamepad: "D-pad right" },
  { action: "Gestures", keyboard: "G, held: A and D choose", gamepad: "D-pad left, held: the left stick chooses" },
  { action: "Horn", keyboard: "H", gamepad: "X, when driving" },
  { action: "Radio", keyboard: "R", gamepad: "Left bumper" },
  { action: "Change the view", keyboard: "C", gamepad: "D-pad up" },
  { action: "Look back", keyboard: "V, held", gamepad: "Click the right stick, held" },
  { action: "Phone", keyboard: "P or Tab", gamepad: "Select" },
  { action: "Map", keyboard: "M", gamepad: "D-pad down" },
  { action: "Pause", keyboard: "Escape", gamepad: "Start" },
  { action: "Menus: choose, go back", keyboard: "Enter, Backspace", gamepad: "A, B" },
  { action: "Skip a scene", keyboard: "Enter or Space", gamepad: "A" },
];
