/**
 * The contract every part of the game is built against.
 *
 * Conventions (they hold everywhere):
 * - Units are metres, seconds and radians. Y is up. The street is at y = 0; the sea surface is a little below.
 * - A heading h turns about Y so that "ahead" is (sin h, 0, cos h). An Object3D with rotation.y = h points its +Z ahead.
 * - "Left" of a heading is (cos h, 0, -sin h). Traffic keeps to the left.
 * - A module is made by a factory that gets the game and returns one or more of the game's parts (see Modules).
 *   A factory may only use parts made before it (see the order in engine.ts); anything else waits for start().
 * - Nothing allocates in update() when it can be helped: scratch vectors are kept, arrays are reused.
 *
 * Changing this file: only add. Add optional members to the part you build, with Edit (never rewrite the file),
 * and never rename or remove what is here.
 */
import type * as THREE from "three";
import type { RadioGuide, RadioStation, RadioStatus } from "@/lib/radio";

export type Vec2 = { x: number; z: number };
export type Pose = { x: number; z: number; heading: number };
export type Rng = () => number;

/* ------------------------------------------------------------------ content */

/** One piece of the owner's real information. Notes are shown one at a time as rewards. */
export interface Note {
  id: string;
  group: "career" | "project" | "skills" | "extra";
  title: string;
  text: string;
  link?: { href: string; label: string };
}
/** Everything the game may say about the owner. It is built on the server from the site's own data. */
export interface GameContent {
  owner: { name: string; role: string; place: string; years: number };
  /** Story rewards. Ids are stable: see app/play/page.tsx. */
  notes: Note[];
  /** Skill chips reveal these, group by group. */
  skills: { group: string; items: string[] }[];
  /** Informant robots answer these. */
  faq: { question: string; answer: string }[];
  /** The phone's contacts. */
  contact: { label: string; text: string; href: string }[];
  links: { home: string; projects: string; career: string; skills: string; contact: string };
}

/* ------------------------------------------------------------------- kernel */

export interface Module {
  /** Called once after every module exists. */
  start?(): void | Promise<void>;
  /** Called every frame while the game is not paused. dt is in game seconds (slow motion shortens it). */
  update?(dt: number): void;
  dispose?(): void;
}

export type CrashOther = "wall" | "prop" | "vehicle" | "ped" | "water";
export interface GameEvents {
  "vehicle:enter": { vehicle: Vehicle };
  "vehicle:exit": { vehicle: Vehicle };
  /** A vehicle hit something. force is the speed lost in m/s. */
  "vehicle:crash": { vehicle: Vehicle; force: number; other: CrashOther; with?: Vehicle; x: number; z: number };
  "vehicle:destroyed": { vehicle: Vehicle };
  "vehicle:water": { vehicle: Vehicle };
  /** A vehicle has left the game (its owner removed it, or its wreck was cleared away): drop every reference to it. */
  "vehicle:removed": { vehicle: Vehicle };
  /** The player's vehicle did something worth points: value is metres (jump), seconds (air, drift) or m/s (near miss). */
  stunt: { kind: "jump" | "air" | "drift" | "nearmiss" | "wheelie" | "flip"; value: number; x: number; z: number };
  "ped:hit": { ped: Ped; by: "player" | "vehicle" | "other"; vehicle?: Vehicle };
  /** The player's punch lands: whatever stands within reach in front of (x, z) along the heading takes it. */
  "player:punch": { x: number; z: number; heading: number };
  /** A horn sounds: pedestrians jump, drivers notice. */
  "vehicle:horn": { vehicle: Vehicle };
  "prop:hit": { kind: string; x: number; z: number; by?: Vehicle };
  "player:hurt": { amount: number; health: number; cause: string };
  "player:down": { cause: string };
  "player:respawn": { x: number; z: number };
  "heat:change": { level: number; prev: number };
  "heat:caught": Record<string, never>;
  "heat:lost": Record<string, never>;
  "mission:start": { id: string };
  "mission:pass": { id: string; reward: number };
  "mission:fail": { id: string; reason: string };
  "note:unlock": { id: string };
  collect: { kind: string; id: string; found: number; total: number };
  cash: { amount: number; total: number; reason: string };
  "enemy:down": { kind: string; x: number; z: number };
  /** Kit fired a tool. The combat part emits it, at most a few times a second while the trigger is held; robots nearby may react. */
  shot: { x: number; z: number; tool: string };
  /** Kit made a gesture (a wave, a dance, a thumbs-up). The social part emits it; anyone may react. */
  gesture: { clip: Clip; x: number; z: number };
  "boss:phase": { phase: number };
  "boss:down": Record<string, never>;
  "radio:change": { station: string };
  /** The player's own songs: the list has changed, or another song plays, or it was paused. current is the song's id. */
  "radio:tracks": { count: number; current: string | null };
  /** Live radio: the guide has arrived, a station connects, plays or has gone off air, or a star has changed. Read g.audio.live. */
  "radio:live": Record<string, never>;
  "time:phase": { phase: "dawn" | "day" | "dusk" | "night" };
  "weather:change": { weather: Weather };
  "district:enter": { id: string; name: string };
  "settings:change": { settings: Settings };
  "quality:change": { quality: Quality };
  "game:pause": { paused: boolean };
  /** A screen opened: "play" after "title" is the moment the player starts. */
  screen: { screen: Screen; prev: Screen };
  /** A menu key was pressed while a screen other than "play" is open: the screens of the UI listen to this for keyboard and gamepad. */
  "ui:action": { action: Action };
}
export interface Events {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]): void;
}

export type QualityLevel = "low" | "medium" | "high";
export interface Quality {
  level: QualityLevel;
  pixelRatio: number;
  shadows: boolean;
  shadowSize: number;
  bloom: boolean;
  /** how far buildings and props are drawn, in metres */
  drawDistance: number;
  /** most traffic cars and pedestrians alive at once */
  traffic: number;
  peds: number;
  /** multiplies particle counts: 0.4 low, 1 high */
  particles: number;
  /** the sea mirrors the sky and the city */
  reflections: boolean;
}

export interface Settings {
  quality: "auto" | QualityLevel;
  master: number;
  music: number;
  sfx: number;
  vibration: boolean;
  shake: boolean;
  invertY: boolean;
  showFps: boolean;
}

/** What is kept between visits (localStorage). */
export interface SaveData {
  version: number;
  missionsDone: string[];
  notes: string[];
  /** collectibles found, by kind: chips, informants, jumps, traps, trials ... */
  collected: Record<string, string[]>;
  cash: number;
  owned: VehicleKind[];
  upgrades: Record<string, number>;
  stats: Record<string, number>;
  settings: Settings;
  /** where the player was, to carry on from */
  at: Pose | null;
  hour: number;
  /** the last lines said to Kit, newest last, so that the phone's messages are still there after a reload */
  messages?: { from: string; text: string }[];
  /** how many of those lines have not been read in the phone yet */
  unread?: number;
}
export interface SaveApi {
  data: SaveData;
  /** Writes soon (debounced). */
  commit(): void;
  reset(): void;
  stat(name: string, add?: number): number;
}

/* ----------------------------------------------------------------------- ui */

export type Screen = "title" | "loading" | "play" | "pause" | "phone" | "map" | "ending" | "unsupported";
export type PhoneApp = "home" | "missions" | "map" | "garage" | "profile" | "contacts" | "radio" | "stats" | "settings";
export type BannerKind = "shipped" | "failed" | "district" | "stunt" | "info" | "heat" | "unlock";
export interface MissionSummary {
  id: string;
  title: string;
  kind: string;
  brief: string;
  giver: string;
  reward: number;
  state: "locked" | "available" | "active" | "done";
  /** which Sprint of the story the ticket belongs to: 1, 2 or 3 */
  sprint?: number;
}
export interface NoteState extends Note {
  unlocked: boolean;
  /** how to unlock it, shown while it is locked */
  hint: string;
}
export interface GarageItem {
  kind: VehicleKind;
  name: string;
  price: number;
  owned: boolean;
  /** 0..1 bars for the shop card */
  speed: number;
  grip: number;
  strength: number;
}
/** State the React screens draw. Change it with ui.set: it is replaced, never mutated. Keep it to things that change a few times a second at most. */
export interface UiState {
  screen: Screen;
  loading: { progress: number; label: string };
  device: "keyboard" | "gamepad" | "touch";
  mode: "foot" | "vehicle";
  vehicleName: string | null;
  objective: { text: string; sub?: string } | null;
  progress: { label: string; value: number; max: number } | null;
  /** a countdown or stopwatch is showing; its seconds are in ui.fast.timer */
  timer: { label?: string; danger?: boolean; countUp?: boolean } | null;
  prompt: { key: string; text: string } | null;
  subtitle: { speaker: string; text: string; id: number } | null;
  banner: { kind: BannerKind; title: string; sub?: string; id: number } | null;
  /** a fact card is open (the game is paused behind it) */
  card: NoteState | null;
  /** a cutscene is playing: black bars, HUD hidden, "skip" offered */
  cinematic: boolean;
  /** a mission has just failed: the panel offers missions.retry() and missions.abort() */
  fail: { title: string; reason: string } | null;
  toasts: { id: number; text: string; icon?: string }[];
  /** whole levels 0..5 of police attention */
  heat: number;
  cash: number;
  clock: string;
  district: string;
  weather: Weather;
  /** title and artist: the song, while the player's own station is on (artist is empty when it is not known) */
  /** live: a real station from the internet, with its country; tuning: it has not started to play yet */
  radio: { station: string; on: boolean; title?: string; artist?: string; live?: boolean; country?: string; tuning?: boolean } | null;
  /** slot: which tool is in hand, 1 to 4, or 0 when it is put away; owned: the slots Kit has; color: the tool's own */
  weapon: { name: string; ready: boolean; slot?: number; owned?: number[]; color?: string } | null;
  boss: { name: string; health: number } | null;
  phone: { app: PhoneApp };
  /** what was said lately, newest last (every subtitle is kept here for the phone's messages) */
  messages: { id: number; from: string; text: string }[];
  /** the hero's rank, which climbs with the story */
  rank: string;
  missions: MissionSummary[];
  notes: NoteState[];
  collect: { kind: string; label: string; found: number; total: number }[];
  stats: { label: string; value: string }[];
  garage: GarageItem[];
  settings: Settings;
  /** share of everything done, 0..100 */
  completion: number;
  /** the style chain while it is alive: points not yet banked, the multiplier, and what was last added ("Drift", "Near miss") */
  flow?: { points: number; mult: number; label: string } | null;
  fps: number;
  error: string | null;
}
/** Values that change every frame. Systems write them; the HUD reads them in its own animation frame. */
export interface UiFast {
  /** km/h */
  speed: number;
  /** 0..1 */
  rpm: number;
  gear: number;
  boost: number;
  health: number;
  armor: number;
  /** vehicle damage 0 (new) .. 1 (wreck) */
  damage: number;
  /** police attention as a fraction, 0..5 */
  heat: number;
  timer: number;
  /** the player's place and heading, for the map */
  x: number;
  z: number;
  heading: number;
  /** the camera's yaw, so the map can turn with the view */
  camYaw: number;
  /** 0..1 pulse when the player is hurt */
  hurt: number;
  weaponHeat: number;
  /** thruster fuel 0..1 */
  fuel: number;
  /** how long the style chain has left before it banks, 1 (just fed) .. 0 */
  flow?: number;
}
export interface UiStore {
  get(): UiState;
  set(patch: Partial<UiState>): void;
  subscribe(fn: () => void): () => void;
  readonly fast: UiFast;
  /** A line across the screen for a few seconds. */
  banner(kind: BannerKind, title: string, sub?: string, seconds?: number): void;
  toast(text: string, icon?: string, seconds?: number): void;
  /** A line of speech at the bottom. Resolves when it has been shown long enough. */
  subtitle(speaker: string, text: string, seconds?: number): Promise<void>;
}

export type BlipIcon = "mission" | "target" | "drop" | "garage" | "paint" | "service" | "chip" | "informant" | "jump" | "trap" | "trial" | "fare" | "police" | "enemy" | "boss" | "waypoint" | "vehicle" | "friend" | "shop" | "view" | "dance";
export interface Blip {
  x: number;
  z: number;
  icon: BlipIcon;
  color?: string;
  label?: string;
  /** stays on the rim of the small map when it is out of range */
  pin?: boolean;
  /** shown on the big map only */
  bigOnly?: boolean;
  /** metres: draws a circle of this radius on the maps */
  radius?: number;
  remove(): void;
}
export interface BlipsApi {
  add(b: Omit<Blip, "remove">): Blip;
  readonly all: readonly Blip[];
}

export interface Interactable {
  x: number;
  z: number;
  radius: number;
  /** what the prompt says after the key: "Get in", "Talk", "Start: Hotfix" */
  label: string;
  onUse(): void;
  /** on foot, in a vehicle, or both (default: both) */
  mode?: "foot" | "vehicle" | "any";
  when?(): boolean;
  /** higher wins when two are in reach (default 0; missions use 10) */
  priority?: number;
}
export interface InteractApi extends Module {
  add(i: Interactable): () => void;
  /** Immediate mode: call every frame while the offer stands. The best offer of the frame gets the prompt. */
  offer(label: string, onUse: () => void, priority?: number): void;
}

/** The GPS line to a place. */
export interface NavApi extends Module {
  dest: Vec2 | null;
  /** road points from the player to dest, refreshed about once a second */
  path: Vec2[];
  set(dest: Vec2 | null, label?: string): void;
}
export interface NotesApi {
  has(id: string): boolean;
  /** Unlocks a note, saves it and shows its card. Resolves when the card is closed (at once if it was already unlocked). */
  unlock(id: string, hint?: string): Promise<void>;
  /** Tells the profile app how a locked note is earned. */
  hint(id: string, text: string): void;
  /** Shows any card with the same ceremony (the game waits behind it), without keeping it as a note: answers, skill groups. */
  show(card: { title: string; text: string; link?: { href: string; label: string } }): Promise<void>;
}
export interface WalletApi {
  readonly cash: number;
  add(amount: number, reason: string): void;
  /** false, and nothing changes, when there is not enough */
  spend(amount: number, reason: string): boolean;
}

/* -------------------------------------------------------------------- input */

export type Action =
  | "interact"
  | "jump"
  | "fire"
  | "melee"
  | "horn"
  | "phone"
  | "map"
  | "pause"
  | "radio"
  | "camera"
  | "lookBack"
  | "weapon"
  | "confirm"
  | "back"
  | "up"
  | "down"
  | "left"
  | "right"
  | "skip"
  | "gesture";
export interface InputApi extends Module {
  /** on foot: strafe and walk, -1..1 (x: right is positive, y: forward is positive) */
  moveX: number;
  moveY: number;
  /** driving: 0..1, 0..1, -1 (right) .. 1 (left: a positive steer turns towards the left, which raises the heading) */
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  boost: boolean;
  sprint: boolean;
  /** camera orbit this frame, in radians (mouse drag, right stick, touch drag) */
  lookX: number;
  lookY: number;
  /** true for the one frame in which the action was pressed */
  pressed(a: Action): boolean;
  held(a: Action): boolean;
  device: "keyboard" | "gamepad" | "touch";
  /** Shake the gamepad: strength 0..1 for each motor. */
  rumble(strong: number, weak: number, ms: number): void;
  /** The touch controls on the page feed their state here. */
  touch: {
    stick(x: number, y: number): void;
    look(dx: number, dy: number): void;
    button(name: "gas" | "brake" | "handbrake" | "boost" | "sprint" | Action, down: boolean): void;
  };
  /** Menus are open: gameplay values read as zero, menu actions still work. */
  menu: boolean;
  /** The controls, row by row, for the help screen. */
  bindings?: { action: string; keyboard: string; gamepad: string }[];
  /**
   * Which number key gave "weapon" this frame: 1 to 4. It is 0 when a gamepad or a touch button did, which means "the
   * next one", and -1 when the mouse wheel turned back, which means "the one before".
   */
  weaponSlot?: number;
}

/* -------------------------------------------------------------------- world */

export type TileKind = "road" | "lot" | "park" | "plaza" | "water" | "sand" | "dock" | "bridge" | "rail";
export interface District {
  id: string;
  name: string;
  /** a tint for the map and for this district's lights */
  color: string;
}
export interface Lot {
  id: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  district: string;
  kind: "building" | "park" | "plaza" | "parking" | "dock" | "beach" | "special";
  /** the landmark that stands here, by poi id */
  special?: string;
  /** which sides touch a road */
  faces: ("n" | "s" | "e" | "w")[];
}
export interface RoadNode {
  id: number;
  x: number;
  z: number;
  /** ids of the lanes that leave and arrive here */
  out: number[];
  in: number[];
  /** has traffic lights */
  signal: boolean;
}
/** One direction of one stretch of road between two nodes. (ax,az) to (bx,bz) is the middle of the lane: already moved to the left side and stopped short of the junctions. */
export interface Lane {
  id: number;
  from: number;
  to: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  length: number;
  heading: number;
  /** lanes that can be taken from the far end (no U-turn unless it is a dead end) */
  next: number[];
  /** m/s */
  limit: number;
}
export interface RoadGraph {
  nodes: RoadNode[];
  lanes: Lane[];
  nearestLane(x: number, z: number): { lane: Lane; t: number; dist: number } | null;
  nearestNode(x: number, z: number): RoadNode;
  /** Road points from a to b, both included. Empty when there is no way. */
  route(ax: number, az: number, bx: number, bz: number): Vec2[];
  /** The light a driver sees arriving at this node with this heading. Nodes without lights are always green. */
  signal(nodeId: number, heading: number): "green" | "amber" | "red";
}
export interface Poi extends Pose {
  id: string;
  label: string;
}
/** A wedge to jump from: the ground rises along the heading from 0 to height over length. */
export interface Ramp extends Pose {
  length: number;
  width: number;
  height: number;
}
export interface WorldApi extends Module {
  readonly root: THREE.Object3D;
  /** the square that holds all land */
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  readonly districts: District[];
  readonly lots: Lot[];
  readonly roads: RoadGraph;
  readonly ramps: Ramp[];
  readonly pois: Poi[];
  /** A named place. Never fails: an unknown id gives the spawn point and a console warning. */
  poi(id: string): Poi;
  tile(x: number, z: number): TileKind;
  districtAt(x: number, z: number): District;
  isWater(x: number, z: number): boolean;
  /** Height of the drivable ground: 0 on streets, rising on ramps. */
  ground(x: number, z: number): number;
  /** A place on a lane, for spawning: between min and max metres from (nearX, nearZ) when those are given. */
  randomLane(rng: Rng, nearX?: number, nearZ?: number, min?: number, max?: number): Pose | null;
  /** A place on a pavement. */
  randomPavement(rng: Rng, nearX?: number, nearZ?: number, min?: number, max?: number): Pose | null;
  /** The whole map drawn from above, north (−Z) up, for the small and big maps. */
  readonly mapCanvas: HTMLCanvasElement;
  /** pixels per metre of mapCanvas, and the world position of its top-left corner */
  readonly mapScale: number;
  readonly mapOrigin: Vec2;
}

export interface Contact {
  /** unit normal pointing out of the obstacle, and how deep the circle was in it */
  nx: number;
  nz: number;
  depth: number;
  /** what was hit, as given when it was added */
  tag: string;
}
/** Static obstacles. Every box and circle has a top: anything whose feet are above top − step walks over it. */
export interface PhysicsApi extends Module {
  addBox(minX: number, minZ: number, maxX: number, maxZ: number, top: number, tag?: string): number;
  addCircle(x: number, z: number, r: number, top: number, tag?: string): number;
  remove(id: number): void;
  /** Moves p out of every obstacle taller than y + step. Returns the deepest contact, or null. */
  resolve(p: Vec2, r: number, y: number, step: number): Contact | null;
  /** The highest top not above y + step under (x, z): the height to stand on. At least world.ground(x, z). */
  support(x: number, z: number, y: number, step: number): number;
  /** First obstacle taller than y on the way from a to b: t is 0..1 along it. */
  ray(ax: number, az: number, bx: number, bz: number, y: number): { t: number; nx: number; nz: number; tag: string } | null;
  clear(ax: number, az: number, bx: number, bz: number, y: number): boolean;
}

/** Buildings, landmarks, trees and street furniture: everything that stands on the map. */
export interface DressApi extends Module {
  readonly root: THREE.Object3D;
  /** Roofs that can be reached on foot (outside stairs, stacked crates): a spot to stand on each, for things to find. */
  rooftops?: { x: number; y: number; z: number; district: string }[];
}
/** Things that can be knocked over: cones, bins, lamp posts, hydrants, crates, barrels, signs. */
export interface PropsApi extends Module {
  add(kind: string, x: number, z: number, heading?: number): void;
  /** A moving circle hits whatever props are in its way. Returns the speed it should lose, in m/s. */
  sweep(x: number, z: number, r: number, vx: number, vz: number, mass: number, by?: Vehicle): number;
  /** Props near a point, for cover or targets. */
  near(x: number, z: number, r: number): { kind: string; x: number; z: number }[];
  /** Takes away what add() placed within r of a point (where it stands now, or where it was put). Returns how many. */
  remove?(x: number, z: number, r: number): number;
}

export type Weather = "clear" | "rain" | "fog" | "storm";
export interface EnvApi extends Module {
  /** 0..24 */
  hour: number;
  /** game hours per real second (0 stops the clock) */
  rate: number;
  weather: Weather;
  setHour(h: number): void;
  setWeather(w: Weather, fadeSeconds?: number): void;
  /** 0 by day .. 1 at night: street lamps, windows and headlights follow it */
  readonly night: number;
  /** 0 dry .. 1 soaked: roads get shinier and grip drops a little */
  readonly wet: number;
  /** unit vector towards the sun or the moon, whichever lights the scene */
  readonly sunDir: THREE.Vector3;
}
export interface PostApi extends Module {
  /** Draws the frame. */
  render(dt: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** 0..1: blurs and stretches the edges of the picture with speed */
  speed: number;
  /** A short full-screen flash: hits, pickups, lightning. */
  flash(color: string, strength: number, seconds: number): void;
  /** 0..1: drains colour and darkens (knocked out, paused) */
  fade: number;
}

/* ----------------------------------------------------------------- vehicles */

export type VehicleKind =
  | "compact"
  | "sedan"
  | "sports"
  | "muscle"
  | "super"
  | "van"
  | "truck"
  | "bike"
  | "taxi"
  | "police"
  | "interceptor"
  | "buggy";
export interface VehicleSpec {
  kind: VehicleKind;
  name: string;
  length: number;
  width: number;
  /** relative: a compact is 1 */
  mass: number;
  /** m/s */
  topSpeed: number;
  /** m/s² from rest */
  accel: number;
  brake: number;
  /** how quickly sideways speed dies: 4 slides, 10 sticks */
  grip: number;
  /** rad/s at low speed */
  steer: number;
  /** seconds of boost in a full tank */
  boost: number;
  health: number;
  seats: number;
  price: number;
  /** no roof: the rider is seen sitting at seat (x, y, z in the vehicle's own space) */
  open?: boolean;
  seat?: [number, number, number];
}
export interface Controls {
  /** 0..1 */
  throttle: number;
  brake: number;
  /** -1 right .. 1 left */
  steer: number;
  handbrake: boolean;
  boost: boolean;
}
export interface Vehicle {
  readonly id: number;
  readonly kind: VehicleKind;
  readonly spec: VehicleSpec;
  readonly root: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vy: number;
  vz: number;
  /** signed speed along the heading, m/s */
  readonly speed: number;
  readonly airborne: boolean;
  /** sideways speed, m/s: how hard it is sliding */
  readonly slip: number;
  /** engine speed 0..1 and gear 1.., for the dials and the engine sound */
  readonly rpm: number;
  readonly gear: number;
  health: number;
  readonly dead: boolean;
  /** 0..1 */
  boostTank: number;
  controls: Controls;
  driver: "player" | "ai" | "none";
  /** Moved by its owner (traffic on its lane): dynamics are skipped until something hits it, which clears the flag. */
  kinematic: boolean;
  /** game time of the last hit taken, for whoever owns it */
  bumpedAt: number;
  /** free labels: "traffic", "police", "mission", "parked", "rival", "owned" */
  tags: Set<string>;
  color: string;
  /** anything its owner wants to keep with it */
  data: Record<string, unknown>;
  passengers: Ped[];
  setLights(on: boolean): void;
  setSiren(on: boolean): void;
  horn(): void;
  damage(amount: number, cause?: string): void;
  repair(): void;
  teleport(x: number, z: number, heading: number): void;
  remove(): void;
}
export interface VehiclesApi extends Module {
  readonly specs: Record<VehicleKind, VehicleSpec>;
  readonly all: readonly Vehicle[];
  spawn(kind: VehicleKind, x: number, z: number, heading: number, opts?: { color?: string; tags?: string[]; driver?: Vehicle["driver"]; kinematic?: boolean }): Vehicle;
  nearest(x: number, z: number, maxDist: number, filter?: (v: Vehicle) => boolean): Vehicle | null;
  /** A model of this kind on its own, for the garage and the title screen. */
  model(kind: VehicleKind, color?: string): THREE.Object3D;
}

/* --------------------------------------------------------------- characters */

export type Clip = "Idle" | "Walking" | "Running" | "Dance" | "Death" | "Sitting" | "Standing" | "Jump" | "Yes" | "No" | "Wave" | "Punch" | "ThumbsUp" | "WalkJump";
/** One robot body with its animations. */
export interface Rig {
  readonly root: THREE.Object3D;
  /** Cross-fades to a clip. once: plays it through and holds the last frame. */
  play(clip: Clip, opts?: { fade?: number; once?: boolean; speed?: number }): void;
  readonly clip: Clip;
  /** true once a "once" clip has finished */
  readonly done: boolean;
  face(expression: "neutral" | "angry" | "surprised" | "sad"): void;
  tint(color: string): void;
  update(dt: number): void;
  dispose(): void;
  /** Stands, walks or runs to suit a ground speed in m/s, with the feet in step. Call it every frame in place of play(). */
  move?(speed: number): void;
}
export interface RigsApi extends Module {
  /** Resolves when the robot model has loaded. */
  readonly ready: Promise<void>;
  create(opts?: { color?: string; scale?: number }): Rig;
}
/** What the robot learns as the story goes: each is granted by a mission and kept in the save (save.data.upgrades). */
export type Ability = "blaster" | "thrusters" | "push" | "cascade" | "bouncer";
export interface PlayerApi extends Module {
  readonly root: THREE.Object3D;
  /** Where the player is: their vehicle's place when driving. */
  readonly pos: THREE.Vector3;
  heading: number;
  readonly mode: "foot" | "vehicle";
  readonly vehicle: Vehicle | null;
  readonly speed: number;
  readonly grounded: boolean;
  health: number;
  armor: number;
  /** Cutscenes: the player neither moves nor is moved by input. */
  frozen: boolean;
  /** cannot be hurt (cutscenes, just after a respawn) */
  safe: boolean;
  enter(v: Vehicle, instant?: boolean): void;
  exit(instant?: boolean): void;
  teleport(x: number, z: number, heading?: number): void;
  hurt(amount: number, cause: string, fromX?: number, fromZ?: number): void;
  heal(amount: number): void;
  /** Plays a clip once on the player's body (waves, thumbs up, dances). */
  emote(clip: Clip): void;
  /** Turns the player to face a point at once (the blaster aims for them). */
  aim(x: number, z: number): void;
  grant(ability: Ability): void;
  can(ability: Ability): boolean;
  /** the clip of the gesture Kit is in the middle of (a wave, a dance, sitting down), or null */
  readonly emoting?: Clip | null;
  /** Throws Kit upwards at this speed in m/s, wherever it is (the kick of a tool fired in the air). */
  lift?(up: number): void;
}
export interface Ped {
  readonly id: number;
  readonly rig: Rig;
  x: number;
  z: number;
  heading: number;
  state: "walk" | "idle" | "flee" | "down" | "follow" | "ride" | "scripted";
  /** belongs to a mission: it is never despawned by the crowd system */
  scripted: boolean;
  data: Record<string, unknown>;
  walkTo(x: number, z: number, run?: boolean): Promise<void>;
  follow(target: { x: number; z: number } | null): void;
  /** Gets into a vehicle (it must be within a few metres) and rides along. */
  board(v: Vehicle): void;
  alight(): void;
  knock(fromX: number, fromZ: number, force: number): void;
  remove(): void;
  /** Stops for a moment, plays a clip once (a thumbs-up, a wave), then carries on with what it was doing. */
  emote?(clip: Clip): void;
  /** height of the feet: it may be set, to stand a robot on a roof or a stage (it stays on whatever is under it) */
  y?: number;
  /** Shows a small sign over its head for a moment: surprise, a question, a heart, a greeting. */
  feel?(icon: "bang" | "note" | "dots" | "heart" | "angry" | "tick" | "ask" | "hello", seconds?: number): void;
  /**
   * Stops where it is and keeps turned to a point until it is let go with null (a chat, a dance beside Kit). With a
   * clip it holds that pose meanwhile: "Dance", "Sitting". Frights and knocks still happen to it.
   */
  attend?(to: Vec2 | null, clip?: Clip): void;
  /** game time until which the crowd leaves this robot in the city, in sight or not: somebody has business with it */
  held?: number;
}
export interface PedsApi extends Module {
  readonly all: readonly Ped[];
  /** 0..1 of the crowd the quality setting allows */
  density: number;
  spawn(x: number, z: number, opts?: { color?: string; scripted?: boolean; heading?: number }): Ped;
  /** Removes the crowd (not scripted peds) within r of a point. */
  clear(x: number, z: number, r: number): void;
  /**
   * Names a place where the crowd gathers whenever the player is near: dancers round a dance floor, a knot of robots
   * talking, a row of watchers looking south (+Z). Returns a function that ends it. Call it from start() or later.
   */
  gather?(x: number, z: number, opts?: { mood?: "dance" | "chat" | "sit" | "watch"; count?: number; radius?: number }): () => void;
}

/* ----------------------------------------------------------------------- ai */

export type DrivePlan =
  | { mode: "wander" }
  | { mode: "goto"; x: number; z: number; speed?: number; stopAt?: boolean }
  | { mode: "route"; points: Vec2[]; speed?: number; loop?: boolean }
  | { mode: "chase"; target: () => Vec2; speed?: number; ram?: boolean }
  | { mode: "flee"; from: () => Vec2; speed?: number }
  | { mode: "stop" };
export interface Driver {
  readonly vehicle: Vehicle;
  plan: DrivePlan;
  /** true when a goto or a route without loop has arrived */
  readonly arrived: boolean;
  /** 0 careful .. 1 reckless: lights, overtaking, cutting corners */
  aggression: number;
  release(): void;
}
export interface TrafficApi extends Module {
  /** 0..1 of the traffic the quality setting allows */
  density: number;
  /** Puts an AI driver in a vehicle (rivals, targets, convoys, police). It drives with real dynamics. */
  drive(v: Vehicle, plan: DrivePlan, aggression?: number): Driver;
  /** Something stands here for good: no car is ever parked within r metres of it. */
  reserve?(x: number, z: number, r: number): void;
  /** Removes ambient traffic and parked cars within r of a point. */
  clear(x: number, z: number, r: number): void;
}
export interface HeatApi extends Module {
  /** police attention, 0..5 with fractions; whole levels are what the player sees */
  level: number;
  /** Adds attention: about 1 for a crash into a car, 0.3 for a knocked prop, 2 for ramming the police. */
  add(points: number, reason?: string): void;
  clear(): void;
  /** Missions can switch the police off, or pin a level that cannot be lost until released. */
  enabled: boolean;
  pin: number | null;
  readonly units: readonly Vehicle[];
  /** true while a unit can see the player */
  readonly seen: boolean;
  /** the share of the search time that is left, 1 .. 0, while they look for a player out of sight; 0 when they are not searching */
  readonly searching?: number;
  /**
   * Something Kit did at (x, z) that only counts when a unit saw it (a shot at a robot or a car). Adds the points and
   * returns true when one did.
   */
  report?(x: number, z: number, points: number): boolean;
  /** Knocks a unit's circuits out for a few seconds: it rolls to a stop, sees nothing, and then carries on. */
  stun?(v: Vehicle, seconds: number): void;
}

/* ------------------------------------------------------------------- combat */

export type EnemyKind = "swarmer" | "shooter" | "bomber" | "turret";
export interface Enemy {
  readonly id: number;
  readonly kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  health: number;
  readonly dead: boolean;
  hit(amount: number): void;
  remove(): void;
}
export interface Boss {
  health: number;
  readonly phase: number;
  readonly dead: boolean;
  remove(): void;
}
export interface CombatApi extends Module {
  readonly enemies: readonly Enemy[];
  /** The player carries the blaster (missions hand it out; free roam gets it once unlocked). */
  armed: boolean;
  spawn(kind: EnemyKind, x: number, z: number, opts?: { y?: number; leash?: number }): Enemy;
  spawnBoss(x: number, z: number): Boss;
  /** Health, armour or boost cells that lie on the ground until walked or driven over. */
  pickup(kind: "health" | "armor" | "boost" | "cash", x: number, z: number, amount?: number): { remove(): void };
  /** Everything within r of a point takes damage, with a blast to match. */
  blast(x: number, y: number, z: number, r: number, damage: number): void;
  clear(): void;
}

/* ----------------------------------------------------------------- missions */

export interface Marker {
  x: number;
  z: number;
  radius: number;
  move(x: number, z: number): void;
  remove(): void;
}
export interface Timer {
  /** seconds left (or passed, for a stopwatch) */
  readonly seconds: number;
  add(seconds: number): void;
  stop(): void;
}
export interface Shot {
  /** where the camera is and what it looks at; either may glide to a second point over the shot */
  from: [number, number, number];
  to?: [number, number, number];
  look: [number, number, number] | (() => THREE.Vector3);
  lookTo?: [number, number, number];
  seconds: number;
  fov?: number;
}
/** What a mission script works with. Everything it makes here is cleaned up when the mission ends, however it ends. */
export interface MissionCtx {
  readonly g: Game;
  readonly rng: Rng;
  /** One line from a speaker, as a subtitle. Resolves when it has been read. */
  say(speaker: string, text: string, seconds?: number): Promise<void>;
  objective(text: string, sub?: string): void;
  progress(label: string, value: number, max: number): void;
  /** A ring of light on the ground and a blip on the map. */
  marker(x: number, z: number, opts?: { radius?: number; color?: string; label?: string; icon?: BlipIcon; tall?: boolean }): Marker;
  /** Resolves when the player is inside. inVehicle: true for any vehicle, or one vehicle. stop: must be almost still. */
  reach(m: Marker | Vec2, opts?: { radius?: number; onFoot?: boolean; inVehicle?: boolean | Vehicle; stop?: boolean }): Promise<void>;
  /** A countdown on screen. When it runs out the mission fails with this reason, unless onEnd is given. */
  countdown(seconds: number, opts?: { label?: string; reason?: string; onEnd?: () => void }): Timer;
  stopwatch(label?: string): Timer;
  wait(seconds: number): Promise<void>;
  /** Resolves on the first frame the test is true. */
  until(test: () => boolean): Promise<void>;
  /** Resolves with the index of whichever comes first. */
  race(...waits: Promise<unknown>[]): Promise<number>;
  /** Runs every frame until the mission ends or the returned function is called. */
  each(fn: (dt: number) => void): () => void;
  vehicle(kind: VehicleKind, at: Pose, opts?: { color?: string; tags?: string[] }): Vehicle;
  ped(at: Pose, opts?: { color?: string }): Ped;
  enemy(kind: EnemyKind, x: number, z: number, opts?: { y?: number; leash?: number }): Enemy;
  driver(v: Vehicle, plan: DrivePlan, aggression?: number): Driver;
  blip(x: number, z: number, icon: BlipIcon, label?: string): Blip;
  cutscene(shots: Shot[]): Promise<void>;
  /** Ends the mission as failed. */
  fail(reason: string): never;
  /** Anything else to undo at the end. */
  onEnd(fn: () => void): void;
  /** A place to restart from after failing: the text is the objective shown then. */
  checkpoint(name: string): void;
  readonly lastCheckpoint: string | null;
  /**
   * Two things fail a mission by themselves: the player going down ("down"), and the mission vehicle the player drives
   * being wrecked or sunk ("wreck"). A script that wants to deal with one itself says so here.
   */
  allow?(what: "down" | "wreck"): void;
  /**
   * For scenery the player may be standing on when the mission is passed (a roof, a stack of crates): undo is called
   * like onEnd when the mission fails, is dropped or is tried again, but after a pass only once the player has left
   * the place behind or another mission starts. each, when given, is called every frame from now until undo is.
   */
  onLeave?(undo: () => void, each?: (dt: number) => void): void;
}
export interface MissionDef {
  id: string;
  title: string;
  /** shown on the map and in the phone: "drive", "chase", "race", "cargo", "fight", "climb", "boss", "story" */
  kind: string;
  giver: string;
  /** one or two lines, in the giver's voice */
  brief: string;
  /** where it starts: a poi id */
  at: string;
  /** missions that must be done first */
  needs: string[];
  /** also needed: at least count of these (the last act opens after any six tickets of the second) */
  needsCount?: { of: string[]; count: number };
  reward: number;
  /** notes to unlock when it is passed */
  notes: string[];
  run(m: MissionCtx): Promise<void>;
}
export interface MissionsApi extends Module {
  readonly defs: readonly MissionDef[];
  readonly active: MissionDef | null;
  state(id: string): MissionSummary["state"];
  register(def: MissionDef): void;
  /** Starts a mission wherever the player is (the phone's "start"): it fades, moves the player to its start, and runs. */
  begin(id: string): void;
  abort(): void;
  /** For tests: ends the active mission as passed. */
  pass(): void;
  /** After a failure: starts the mission again from its last checkpoint. */
  retry(): void;
}
export interface ActivitiesApi extends Module {
  /** share of everything in the game that is done, 0..100 */
  readonly completion: number;
  /** how many of the twenty teammates are running again and stand at the Studio. It is a number; whoever reads it may also be ready for a list of their ids. */
  readonly team?: number | readonly string[];
}
export interface GarageApi extends Module {
  readonly items: GarageItem[];
  buy(kind: VehicleKind): boolean;
  /** Has an owned vehicle brought to the nearest piece of road. */
  call(kind: VehicleKind): Vehicle | null;
  /** Repairs and repaints the player's vehicle: the police lose track of it. */
  respray(): boolean;
}

/** Paid side work with a start and an end: Dashes, Lifts, Backlog runs, the driving test. One runs at a time, never during a mission. */
export interface JobsApi extends Module {
  /** the id of the job that is running, or null */
  readonly active: string | null;
  /** Stops the running job without pay (a mission starts, the player is ticketed). */
  abort(): void;
}

/** One speech bubble over a robot's head. The HUD draws up to three; the social part moves and rewrites them in place. */
export interface SpeechBubble {
  /** false: the slot is empty */
  on: boolean;
  /** goes up whenever who speaks or what is said changes: the HUD writes the words again only then */
  rev: number;
  /** who speaks and what they do for a living, for the bubble's tab */
  name: string;
  job: string;
  text: string;
  /** a call in passing (a greeting, a grumble): smaller, with no tab */
  small: boolean;
  /** there is more to come on the interact key */
  more: boolean;
  /** where the speaker's head is */
  x: number;
  y: number;
  z: number;
  /** real seconds since it opened, for the letters that type themselves */
  age: number;
}
/** Kit's gestures, as the strip on the HUD shows them. */
export interface GestureWheel {
  open: boolean;
  /** which one is lit */
  at: number;
  readonly items: readonly { clip: Clip; label: string }[];
}
/**
 * The city as company: talking to any robot, the favours they ask, Kit's gestures and how the street answers them,
 * and the friends Kit makes. Nothing of it runs in a cutscene, and no favour starts during a ticket or a side job.
 */
export interface SocialApi extends Module {
  /** Tickets may switch the chatting off: no "Talk" prompt, no favours, no greetings. It is on again when the ticket ends. */
  enabled: boolean;
  /** Starts a chat with a robot of the crowd. false when it cannot talk now (down, fleeing, riding, scripted, too far). */
  talk(ped: Ped): boolean;
  /** the robot Kit is talking to, or null */
  readonly talking: Ped | null;
  /** The chat moves on one bubble, as the interact key does. */
  next(): void;
  /** the favour that is running ("parcel", "race", "escort", "drone", "photo"), or null */
  readonly favour: string | null;
  /** Ends the chat and drops the favour, without pay. */
  abort(): void;
  /** how many friends Kit has made */
  readonly friends: number;
  /** Kit makes a gesture, and the robots around answer it. */
  gesture(clip: Clip): void;
  readonly wheel: GestureWheel;
  /** Opens or closes the gesture strip (the touch button; the keyboard and the gamepad hold "gesture"). */
  openWheel(on: boolean): void;
  readonly bubbles: readonly SpeechBubble[];
  /** when the last photo was taken (performance.now), for the frame the HUD flashes; 0 before the first */
  readonly snap?: number;
}

/* ------------------------------------------------------------- fx and sound */

export interface FxApi extends Module {
  smoke(x: number, y: number, z: number, opts?: { size?: number; dark?: boolean; rise?: number }): void;
  sparks(x: number, y: number, z: number, dirX: number, dirZ: number, count?: number): void;
  dust(x: number, z: number, count?: number): void;
  splash(x: number, z: number, size?: number): void;
  /** A tyre mark on the road between two points. */
  skid(ax: number, az: number, bx: number, bz: number, width?: number): void;
  explosion(x: number, y: number, z: number, size?: number): void;
  fireworks(x: number, z: number, count?: number): void;
  burst(x: number, y: number, z: number, color: string, count?: number): void;
  /** A bolt from a to b that fades at once (the blaster, turrets). */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: string): void;
  flame(x: number, y: number, z: number, dirX: number, dirZ: number): void;
  /** Slow motion for a while: scale 0.3 is a third of normal speed. */
  slowmo(scale: number, seconds: number): void;
  /** How many particles are alive, for tests. */
  live?(): number;
}
export type CameraMode = "chase" | "foot" | "cinematic" | "orbit";
export interface CameraApi extends Module {
  readonly mode: CameraMode;
  /** where the view points, as a heading: on-foot movement is relative to it */
  readonly yaw: number;
  shake(amount: number): void;
  /** Plays shots one after another with black bars, then gives the view back. */
  cutscene(shots: Shot[]): Promise<void>;
  /** Circles a point until released: the title screen, endings, the garage. */
  orbit(target: () => THREE.Vector3, radius: number, height: number, speed?: number): () => void;
  /** Next chase distance: near, far, bonnet. */
  cycle(): void;
  readonly inCutscene: boolean;
}
export type Sfx =
  | "click"
  | "back"
  | "phone"
  | "message"
  | "pickup"
  | "chip"
  | "cash"
  | "shipped"
  | "failed"
  | "checkpoint"
  | "countdown"
  | "go"
  | "crash"
  | "scrape"
  | "glass"
  | "prop"
  | "splash"
  | "horn"
  | "door"
  | "step"
  | "jump"
  | "land"
  | "punch"
  | "hurt"
  | "down"
  | "blaster"
  | "zap"
  | "explosion"
  | "boost"
  | "siren"
  | "heat"
  | "thunder"
  | "alarm"
  | "boss"
  | "firework"
  | "robot"
  | "talk"
  | "shove"
  | "chain"
  | "lob"
  | "target";
/** One of the player's own songs, on the station "My Music". */
export interface RadioTrack {
  readonly id: string;
  readonly title: string;
  /** empty when it is not known */
  readonly artist: string;
  /** 0 when it is not known */
  readonly seconds: number;
  /** in bytes */
  readonly size: number;
}
export interface AudioApi extends Module {
  /** Call from a tap or key press: browsers only start sound then. */
  unlock(): void;
  /** Plays a sound: at a place in the world when x and z are given, otherwise flat. */
  sfx(name: Sfx, opts?: { x?: number; z?: number; volume?: number; rate?: number }): void;
  readonly stations: string[];
  /** The radio: -1 is off. */
  station: number;
  nextStation(): void;
  /** Story moments set the music themselves: tension 0..1 thickens whatever is playing. */
  tension: number;
  /** Lowers everything but speech and menus (phone, pause). */
  duck(on: boolean): void;

  /*
   * "My Music": the player's own songs, from their own device. They stay in this browser and are never sent anywhere.
   * The station joins the end of `stations` while there is at least one song. Each change emits "radio:tracks".
   */
  readonly tracks?: readonly RadioTrack[];
  /** the song that plays, or that will play when the station is next heard */
  readonly track?: RadioTrack | null;
  /** Adds the files this browser can play and names the others in a toast. Resolves with how many were added. */
  addFiles?(files: readonly File[]): Promise<number>;
  /** files are being added: how far along */
  readonly adding?: { done: number; total: number } | null;
  removeTrack?(id: string): void;
  clearTracks?(): void;
  /** These four also tune in to the station. */
  playTrack?(id: string): void;
  nextTrack?(): void;
  prevTrack?(): void;
  /** true while the station is tuned in and not paused by the player; set it to pause or carry on */
  playing?: boolean;
  shuffle?: boolean;
  /** seconds into the song */
  readonly trackTime?: number;
  /** what the songs weigh together, in bytes, and how many of them are only here until the page closes */
  readonly trackBytes?: number;
  readonly tracksLoose?: number;

  /** Live internet radio: real stations, streamed straight from the broadcasters. Each change emits "radio:live". */
  readonly live?: RadioLive;
}
/**
 * The live half of the radio. The dial (`stations`, `station`, nextStation) runs through the presets here first, then
 * the city's own stations, then My Music.
 */
export interface RadioLive {
  /** the stations on offer: null until it has arrived */
  readonly guide: RadioGuide | null;
  readonly guideState: "loading" | "ready" | "down";
  /** what the dial steps through: the starred stations, or else the first few of each list */
  readonly presets: readonly RadioStation[];
  readonly starred: readonly RadioStation[];
  /** the live station that is tuned in (heard or not): null when a city station, My Music or nothing is */
  readonly current: RadioStation | null;
  /** what its stream is doing */
  readonly status: RadioStatus;
  /** why a city station plays instead, in words for the player: empty when all is well */
  readonly note: string;
  /** the city's own stations, and which of them is tuned in (-1 when another kind of station, or nothing, is) */
  readonly city: readonly string[];
  readonly cityAt: number;
  tune(station: RadioStation): void;
  tuneCity(index: number): void;
  /** Gives a station a star, or takes it away. Starred stations are the presets. */
  star(station: RadioStation): void;
  /** Asks for the guide of another country (two letters), or with "" for the one the player is in. */
  region(code: string): void;
}
/** Draws the small map on the HUD's canvas each frame, and the big map when it is open. */
export interface MinimapApi extends Module {
  /** The HUD hands over its canvases when they exist (null when they go away). */
  attach(small: HTMLCanvasElement | null, big: HTMLCanvasElement | null): void;
  /** Big map: the world position under a point of the canvas, to set a waypoint. */
  pick(canvasX: number, canvasY: number): Vec2 | null;
}

/* --------------------------------------------------------------------- game */

export interface Modules {
  input: InputApi;
  world: WorldApi;
  physics: PhysicsApi;
  dress: DressApi;
  props: PropsApi;
  env: EnvApi;
  post: PostApi;
  fx: FxApi;
  audio: AudioApi;
  vehicles: VehiclesApi;
  rigs: RigsApi;
  player: PlayerApi;
  peds: PedsApi;
  traffic: TrafficApi;
  heat: HeatApi;
  combat: CombatApi;
  activities: ActivitiesApi;
  garage: GarageApi;
  jobs: JobsApi;
  social: SocialApi;
  missions: MissionsApi;
  cam: CameraApi;
  minimap: MinimapApi;
}
export type ModuleFactory = (g: Game) => Partial<Modules> | Promise<Partial<Modules>>;

export interface Game extends Modules {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly content: GameContent;
  readonly events: Events;
  readonly ui: UiStore;
  readonly save: SaveApi;
  readonly blips: BlipsApi;
  readonly interact: InteractApi;
  readonly nav: NavApi;
  readonly notes: NotesApi;
  readonly wallet: WalletApi;
  quality: Quality;
  /** game seconds since the start (stops while paused, slows in slow motion) */
  time: number;
  /** real seconds of the last frame, whatever the time scale */
  realDt: number;
  frame: number;
  /** 1 is normal speed. fx.slowmo changes it. */
  timeScale: number;
  readonly paused: boolean;
  /** Seeded, so a visit plays the same way twice. */
  rng: Rng;
  /** true with ?debug in the address or in development: extra logs and window.__game */
  readonly debug: boolean;
  /** Pauses or resumes the world (menus, cards). Counted: two pauses need two resumes. */
  pause(on: boolean): void;
  /** Opens a screen and pauses or resumes to match. */
  show(screen: Screen): void;
  /** Changes settings: saves them, tells the UI, and emits settings:change (and quality:change when the quality moved). */
  configure(patch: Partial<Settings>): void;
  /** Reports a problem once, without stopping the game. */
  warn(where: string, err: unknown): void;
}
