import type { Quality, QualityLevel, Settings } from "./types";

/** The map is a grid of square tiles this wide. A road is one tile wide. */
export const TILE = 16;
/** Across a road, from its middle: lane middle, kerb, middle of the pavement, edge of the tile. */
export const LANE = 2.5;
export const KERB = 5;
export const PAVEMENT = 6.5;
/** What can be stepped onto without jumping, on foot and on wheels. */
export const STEP_FOOT = 0.45;
export const STEP_WHEEL = 0.22;
export const GRAVITY = 24;
/** The sea surface. Anything below sinks and is brought back to land. */
export const SEA = -1.4;

export const SAVE_KEY = "deadline-save-v1";
export const SAVE_VERSION = 1;

/** The game's own words, in one place so every screen agrees. */
export const WORDS = {
  title: "Deadline",
  /** the city */
  city: "Port Uptime",
  passed: "Shipped",
  failed: "Rolled back",
  /** trying a failed ticket again, and the note that progress was saved */
  retry: "Redeploy",
  saved: "Committed",
  /** the police, their attention (levels 1 to 5), being stopped by them, and getting away */
  police: "Traffic Control",
  heat: "Escalation",
  caught: "Ticketed",
  lost: "All clear",
  /** the player knocked out, in the water, and a vehicle wrecked */
  down: "Rebooting",
  water: "Fished out",
  wrecked: "Stalled",
  /** health and boost */
  health: "Charge",
  boost: "Overclock",
  /** money: earned by shipping, spent in the garage */
  cash: "Story Points",
  cashShort: "SP",
  giver: "Ajith",
  /** the robot the player is */
  hero: "Kit",
  /** story missions, and the three acts they come in */
  mission: "ticket",
  act: "Sprint",
  /** the style chain, the station with the player's own songs, and the city once the story is over */
  flow: "Flow",
  myMusic: "My Music",
  dayShift: "Day Shift",
  /** what Kit does with any robot in the street, what they ask of Kit, and the small bot that tags along */
  talk: "Talk",
  favour: "Favour",
  friend: "Friend",
  pal: "Pal",
  /** Kit's four tools, the crates three of them wait in, and the target practice */
  blaster: "Blaster",
  push: "Force Push",
  cascade: "Cascade",
  bouncer: "Bouncer",
  crate: "Gadget",
  range: "Bug Bash",
};
/**
 * Everything in the city that can be found or done once, by the key it is kept under in the save (save.data.collected).
 * Whoever owns a kind builds exactly this many, and emits "collect" as each is found; the activities part adds them up.
 */
export const COLLECT: Record<string, { label: string; total: number }> = {
  chips: { label: "Skill chips", total: 50 },
  helpdesk: { label: "Help Desk bots", total: 8 },
  team: { label: "The Team", total: 20 },
  viewpoints: { label: "Viewpoints", total: 5 },
  floors: { label: "Dance floors", total: 4 },
  nests: { label: "Bug nests", total: 6 },
  leaps: { label: "Leaps", total: 13 },
  velocity: { label: "Velocity checks", total: 8 },
  vehicles: { label: "Hidden vehicles", total: 5 },
  dashes: { label: "Dashes", total: 5 },
  tests: { label: "Get Certified", total: 1 },
  friends: { label: "Friends", total: 30 },
  gadgets: { label: "Gadgets", total: 3 },
  bashes: { label: "Bug Bashes", total: 3 },
};

export const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} ${WORDS.cashShort}`;

export const QUALITY: Record<QualityLevel, Quality> = {
  low: { level: "low", pixelRatio: 1, shadows: false, shadowSize: 1024, bloom: false, drawDistance: 260, traffic: 8, peds: 8, particles: 0.4, reflections: false },
  medium: { level: "medium", pixelRatio: 1.25, shadows: true, shadowSize: 1024, bloom: true, drawDistance: 420, traffic: 14, peds: 14, particles: 0.7, reflections: false },
  high: { level: "high", pixelRatio: 1.75, shadows: true, shadowSize: 2048, bloom: true, drawDistance: 700, traffic: 22, peds: 22, particles: 1, reflections: true },
};

export const DEFAULT_SETTINGS: Settings = {
  quality: "auto",
  master: 0.8,
  music: 0.6,
  sfx: 0.9,
  vibration: true,
  shake: true,
  invertY: false,
  showFps: false,
};

/** One colour family for the whole game: the HUD, the lights of the city and the effects all draw from it. */
export const PALETTE = {
  ink: "#0a0d1c",
  night: "#070a18",
  paper: "#f7f5ff",
  tomato: "#ff4a2e",
  cobalt: "#2b3bff",
  sun: "#ffb800",
  green: "#00b67a",
  pink: "#ff2d95",
  cyan: "#20e3ff",
  violet: "#8a5bff",
  lamp: "#ffb45e",
  police: ["#ff2b2b", "#2b6bff"],
};
