/**
 * Who everybody is. A robot of the crowd is somebody: a name, a job, a temper and a voice, all of which follow from
 * where it lives, the colour of its shell and one small number. The same three always give the same person, so a
 * robot met on one visit is the same robot on the next.
 */

export type Temper = "sunny" | "dry" | "grumpy" | "shy" | "keen";
export interface Person {
  /** district, colour and number, joined: what is kept in the save for a friend */
  readonly key: string;
  readonly name: string;
  readonly first: string;
  readonly job: string;
  readonly temper: Temper;
  /** the rate its voice is played at */
  readonly pitch: number;
  readonly district: string;
}

const FIRST = [
  "Pixel", "Dot", "Sprocket", "Rivet", "Fuse", "Widget", "Ping", "Echo", "Nano", "Tick", "Gizmo", "Piston",
  "Cache", "Patch", "Query", "Delta", "Lumen", "Socket", "Relay", "Index", "Vector", "Buffer", "Toggle", "Latch",
  "Quill", "Ember", "Nova", "Moss", "Pebble", "Tango", "Zip", "Hex", "Kilo", "Ohm", "Watt", "Bolt",
  "Dash", "Flux", "Mica", "Pogo", "Ratchet", "Solder", "Tally", "Thimble", "Whirr", "Zinc", "Button", "Clamp",
];
const LAST = [
  "Coldstart", "Nightshift", "Tenfold", "Halfstep", "Longwire", "Quickboot", "Softlatch", "Gearwell", "Uplink", "Greenlight", "Tinfoot", "Loopwell",
  "Brightside", "Ampersand", "Overtime", "Lowbattery", "Sparkwell", "Ironside", "Copperpot", "Slowclap", "Hightide", "Underbyte", "Fairgear", "Springwind",
  "Oddsocket", "Threeply", "Crankshaw", "Dimmer", "Steadfast", "Wobbleton", "Pennywhistle", "Glowworth",
];
/** What they do, by where they live. */
const JOBS: Record<string, readonly string[]> = {
  oldtown: ["clock winder", "battery baker", "tram conductor", "lamp lighter", "tour guide", "bookbinder", "bell tuner", "cobble inspector"],
  downtown: ["queue manager", "lift operator", "meeting scheduler", "auditor", "receptionist", "spreadsheet gardener", "window polisher", "badge printer"],
  techpark: ["test pilot", "bug wrangler", "firmware tailor", "third-year intern", "cable untangler", "prototype sitter", "button designer", "update herald"],
  heights: ["hedge sculptor", "drone walker", "retired calculator", "street poet", "joint yoga teacher", "sunset collector", "sprinkler tuner", "committee chair"],
  docks: ["crane whisperer", "container counter", "ferry mechanic", "night welder", "knot inspector", "forklift referee", "tide clerk", "rope splicer"],
  boardwalk: ["oil-ice seller", "juggler", "lifeguard", "fortune printer", "arcade mechanic", "busker", "wheel attendant", "deckchair wrangler"],
  circuit: ["pit mechanic", "tyre taster", "flag waver", "lap counter", "track marshal", "commentator", "kerb painter", "stopwatch keeper"],
};
const ANYWHERE = ["street sweeper", "night watch", "parcel sorter", "signal minder"];
/** A shell's colour says something about who is in it: most of one colour share a temper, and a few do not. */
const BY_COLOR: Record<string, Temper> = {
  "#ff4a2e": "grumpy",
  "#4a5cff": "dry",
  "#17c98d": "sunny",
  "#ff4fa8": "keen",
  "#38cfe8": "shy",
  "#9a6bff": "dry",
  "#f1ecfa": "sunny",
  "#b4e04a": "keen",
};
const TEMPERS: readonly Temper[] = ["sunny", "dry", "grumpy", "shy", "keen"];
/** how many people of one colour live in one district */
export const PER_COLOR = 6;

/** A number from a word: the same word always gives the same number. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const known = new Map<string, Person>();
export function person(district: string, color: string, slot: number): Person {
  const key = `${district}:${color.toLowerCase()}:${slot % PER_COLOR}`;
  const have = known.get(key);
  if (have) return have;
  const h = hash(key);
  const first = FIRST[h % FIRST.length];
  const jobs = JOBS[district] ?? ANYWHERE;
  const made: Person = {
    key,
    first,
    name: `${first} ${LAST[(h >>> 8) % LAST.length]}`,
    job: jobs[(h >>> 14) % jobs.length],
    temper: (h >>> 20) % 10 < 7 ? (BY_COLOR[color.toLowerCase()] ?? TEMPERS[(h >>> 24) % TEMPERS.length]) : TEMPERS[(h >>> 24) % TEMPERS.length],
    pitch: 0.72 + ((h >>> 5) % 100) / 125,
    district,
  };
  known.set(key, made);
  return made;
}
/** The person a key from the save stands for, or null when the key is not one of ours. */
export function personOf(key: string): Person | null {
  const [district, color, slot] = key.split(":");
  if (!district || !color || !slot || !Number.isFinite(Number(slot))) return null;
  return person(district, color, Number(slot));
}
