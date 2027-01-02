/** What the controls are, for the title screen and the pause menu: taken from the input module when it says, else from the list below. */
import type { Game } from "../game/types";

export type Device = "keyboard" | "gamepad" | "touch";
export interface HelpRow {
  label: string;
  keys: string[];
  /** "On foot", "Driving", "Anywhere" */
  group: string;
}

const row = (group: string, label: string, ...keys: string[]): HelpRow => ({ group, label, keys });

/** Used until the input module lists its own keys (input.bindings). */
const FALLBACK: Record<Device, HelpRow[]> = {
  keyboard: [
    row("On foot", "Move", "W", "A", "S", "D"),
    row("On foot", "Look around", "Mouse"),
    row("On foot", "Run", "Shift"),
    row("On foot", "Jump", "Space"),
    row("On foot", "Punch", "J"),
    row("On foot", "Fire the blaster", "K"),
    row("Driving", "Steer, gas and brake", "W", "A", "S", "D"),
    row("Driving", "Handbrake", "Space"),
    row("Driving", "Boost", "Shift"),
    row("Driving", "Horn", "H"),
    row("Driving", "Change the radio", "R"),
    row("Driving", "Change the camera", "C"),
    row("Anywhere", "Get in, talk, use", "F"),
    row("Anywhere", "Phone", "Tab"),
    row("Anywhere", "Map", "M"),
    row("Anywhere", "Pause", "Esc"),
  ],
  gamepad: [
    row("On foot", "Move", "Left stick"),
    row("On foot", "Look around", "Right stick"),
    row("On foot", "Run", "L3"),
    row("On foot", "Jump", "A"),
    row("On foot", "Punch", "X"),
    row("On foot", "Fire the blaster", "RT"),
    row("Driving", "Steer", "Left stick"),
    row("Driving", "Gas and brake", "RT", "LT"),
    row("Driving", "Handbrake", "A"),
    row("Driving", "Boost", "X"),
    row("Driving", "Horn", "L3"),
    row("Anywhere", "Get in, talk, use", "Y"),
    row("Anywhere", "Phone", "Up"),
    row("Anywhere", "Map", "Select"),
    row("Anywhere", "Pause", "Start"),
  ],
  touch: [
    row("On foot", "Move", "Left thumb"),
    row("On foot", "Look around", "Drag on the right"),
    row("On foot", "Jump, run, punch, fire", "Buttons"),
    row("On foot", "Switch tool", "Tap the tool"),
    row("On foot", "Gestures", "The hand"),
    row("Driving", "Steer", "Left thumb"),
    row("Driving", "Gas, brake, handbrake, boost, horn", "Buttons"),
    row("Anywhere", "Get in, talk, use", "The prompt"),
    row("Anywhere", "Phone and pause", "Top corner"),
    row("Anywhere", "Map and radio", "In the phone"),
  ],
};

/** The few that fit on one line of the title screen. */
export const QUICK: Record<Device, { keys: string[]; text: string }[]> = {
  keyboard: [
    { keys: ["W", "A", "S", "D"], text: "Move and drive" },
    { keys: ["Shift"], text: "Run, boost" },
    { keys: ["Space"], text: "Jump, handbrake" },
    { keys: ["F"], text: "Get in, use" },
    { keys: ["Tab"], text: "Phone" },
  ],
  gamepad: [
    { keys: ["L"], text: "Move and steer" },
    { keys: ["RT"], text: "Gas, fire" },
    { keys: ["A"], text: "Jump, handbrake" },
    { keys: ["Y"], text: "Get in, use" },
    { keys: ["Start"], text: "Pause" },
  ],
  touch: [
    { keys: [], text: "Left thumb moves and steers" },
    { keys: [], text: "Right thumb looks around" },
    { keys: [], text: "Buttons appear as you need them" },
  ],
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter((s): s is string => s !== null) : text(v) ? [text(v) as string] : []);
const firstOf = (o: Record<string, unknown>, names: string[]): unknown => {
  for (const n of names) if (o[n] !== undefined && o[n] !== null) return o[n];
  return undefined;
};
const DEVICE_KEYS: Record<Device, string[]> = {
  keyboard: ["keyboard", "keys", "key", "kbd"],
  gamepad: ["gamepad", "pad", "button", "buttons"],
  touch: ["touch"],
};

/** One row from whatever shape the input module chose: the names it is likely to use are all tried. */
function readRow(v: unknown, device: Device): HelpRow | null {
  if (!isRecord(v)) return null;
  const label = text(firstOf(v, ["label", "text", "name", "title", "action"]));
  const keys = list(firstOf(v, DEVICE_KEYS[device]));
  if (!label || !keys.length) return null;
  return { label, keys, group: text(firstOf(v, ["group", "mode", "when", "section"])) ?? "Controls" };
}

/** The rows of the controls help for a device. */
export function helpRows(game: Game | null, device: Device): HelpRow[] {
  try {
    const given: unknown = game ? (game.input as unknown as { bindings?: unknown }).bindings : undefined;
    const source = isRecord(given) && Array.isArray(given[device]) ? given[device] : given;
    if (Array.isArray(source)) {
      const rows = source.map((r) => readRow(r, device)).filter((r): r is HelpRow => r !== null);
      if (rows.length >= 3) return rows;
    }
  } catch {
    // nothing usable: the list above will do
  }
  return FALLBACK[device];
}

/** The key that stands for one action on this device, if the input module names it: for the "skip" hint. */
export function keyFor(game: Game | null, device: Device, action: string, fallback: string): string {
  try {
    const given: unknown = game ? (game.input as unknown as { bindings?: unknown }).bindings : undefined;
    const source = isRecord(given) && Array.isArray(given[device]) ? given[device] : given;
    if (Array.isArray(source)) {
      for (const r of source) {
        if (!isRecord(r)) continue;
        const a = text(firstOf(r, ["action", "name", "label"]));
        if (!a || !a.toLowerCase().includes(action)) continue;
        // "Enter or Space" names two keys: the first is enough for a hint
        const first = list(firstOf(r, DEVICE_KEYS[device]))[0]
          ?.split(/\s+or\s+|,/)[0]
          ?.trim();
        if (first && first.length <= 8) return first;
      }
    }
  } catch {
    // as above
  }
  return fallback;
}
