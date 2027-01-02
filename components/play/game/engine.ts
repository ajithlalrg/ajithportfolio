/**
 * Boots the game and runs it: makes the renderer, loads every module (or its stand-in), and drives the frame loop.
 *
 * Address options, for building and testing one module at a time:
 *   ?debug          window.__game is the game and window.__dbg the helpers below (always on in development)
 *   ?only=world,fx  only these modules are the real ones: every other one is its stand-in from stubs.ts
 *   ?stub=traffic   these modules are stand-ins
 *   ?autostart      skips the title screen
 *   ?fresh          starts from nothing and leaves the saved game alone
 */
import * as THREE from "three";
import { QUALITY } from "./config";
import { createBlips, createEvents, createInteract, createNav, createNotes, createSave, createWallet, keepMessages } from "./core";
import { isStub, stubs, type StubName } from "./stubs";
import type { Action, Game, GameContent, Module, ModuleFactory, Modules, Quality, Screen, Settings, UiStore, VehicleKind, Weather } from "./types";
import { clockText, seeded } from "./util";

type Loader = () => Promise<{ default: ModuleFactory }>;
/** In the order they are made: a factory may use the parts made by those above it. */
const LOADERS: [name: StubName, label: string, load: Loader][] = [
  ["input", "Plugging in the controls", () => import("./input")],
  ["world", "Laying out the streets", () => import("./world")],
  ["env", "Hanging the sky", () => import("./env")],
  ["fx", "Packing the fireworks", () => import("./fx")],
  ["audio", "Tuning the radio", () => import("./audio")],
  ["dress", "Raising the buildings", () => import("./dress")],
  ["street", "Furnishing the streets", () => import("./street")],
  ["vehicles", "Fuelling the cars", () => import("./vehicles")],
  ["characters", "Waking the robots", () => import("./characters")],
  ["peds", "Filling the pavements", () => import("./peds")],
  ["traffic", "Starting the traffic", () => import("./traffic")],
  ["heat", "Briefing the police", () => import("./heat")],
  ["combat", "Charging the blaster", () => import("./combat")],
  ["camera", "Setting up the cameras", () => import("./camera")],
  ["minimap", "Drawing the map", () => import("./minimap")],
  ["activities", "Hiding things to find", () => import("./activities")],
  ["gigs", "Opening the garage", () => import("./gigs")],
  ["jobs", "Posting the side jobs", () => import("./jobs")],
  ["social", "Teaching the robots to talk", () => import("./social")],
  ["missions", "Writing the missions", () => import("./missions")],
];

/** The order of a frame. Input first, then whatever decides (missions, player, AI), then what moves, then what watches. */
const ORDER: (keyof Modules)[] = [
  "input",
  "env",
  "missions",
  "player",
  "peds",
  "traffic",
  "heat",
  "combat",
  "vehicles",
  "props",
  "activities",
  "garage",
  "jobs",
  "social",
  "world",
  "physics",
  "dress",
  "rigs",
  "fx",
  "cam",
  "audio",
  "minimap",
];
/** These also run while the game is paused (they get real seconds then). */
const ALWAYS: ReadonlySet<keyof Modules> = new Set<keyof Modules>(["input", "cam", "audio", "minimap"]);
const MENU: Action[] = ["up", "down", "left", "right", "confirm", "back"];
const HOLDS: ReadonlySet<Screen> = new Set<Screen>(["pause", "phone", "map"]);

/** Helpers on window.__dbg for tests and for trying things out. */
export interface Debug {
  /** which modules are real, which are stand-ins, which failed to load */
  modules: Record<string, "real" | "stub" | "failed">;
  warnings: string[];
  /** A snapshot that is safe to pass out of the page. */
  state(): Record<string, unknown>;
  tp(x: number, z: number, heading?: number): void;
  poi(id: string): void;
  /** Puts the player in a new vehicle where they stand. */
  car(kind?: VehicleKind): void;
  mission(id: string): void;
  pass(): void;
  hour(h: number): void;
  weather(w: Weather): void;
  heat(points: number): void;
  cash(amount: number): void;
  unlock(id: string): void;
  /** Overrides input values every frame until cleared with null: { throttle: 1, steer: 0.3 } or { moveY: 1, sprint: true }. */
  hold(values: Record<string, number | boolean> | null): void;
  /** Presses an action for one frame. */
  press(action: Action): void;
  show(screen: Screen): void;
}

export interface Running {
  game: Game;
  dispose(): void;
}

function pickQuality(setting: Settings["quality"], renderer: THREE.WebGLRenderer): Quality {
  if (setting !== "auto") return { ...QUALITY[setting] };
  let chip = "";
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    chip = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  } catch {
    // no name, no matter
  }
  if (/swiftshader|llvmpipe|software/i.test(chip)) return { ...QUALITY.low };
  const phone = matchMedia("(pointer: coarse)").matches;
  const cores = navigator.hardwareConcurrency || 4;
  if (phone) return cores >= 8 ? { ...QUALITY.medium } : { ...QUALITY.low };
  return cores >= 8 ? { ...QUALITY.high } : { ...QUALITY.medium };
}

/** alive: asked between steps of the boot, so a page that has already gone away stops loading. */
export async function startGame(canvas: HTMLCanvasElement, content: GameContent, ui: UiStore, alive: () => boolean = () => true): Promise<Running> {
  const params = new URLSearchParams(location.search);
  const debug = params.has("debug") || process.env.NODE_ENV !== "production";
  const only = params.get("only")?.split(",");
  const stubbed = new Set(params.get("stub")?.split(",") ?? []);

  // throws where WebGL is missing: the page then shows everything as a plain list
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1400);
  camera.position.set(0, 6, -12);

  const warned = new Set<string>();
  const warnings: string[] = [];
  const warn = (where: string, err: unknown) => {
    if (warned.has(where)) return;
    warned.add(where);
    const text = `${where}: ${err instanceof Error ? err.message : String(err)}`;
    warnings.push(text);
    console.warn(`[game] ${text}`, err);
  };

  const events = createEvents(warn);
  const save = createSave(params.has("fresh"));
  const dropMessages = keepMessages(ui, save);
  let pauses = 0;
  let dead = false;
  let held = false;
  let releaseOrbit: (() => void) | null = null;

  const g = {
    canvas,
    renderer,
    scene,
    camera,
    content,
    events,
    ui,
    save,
    quality: pickQuality(save.data.settings.quality, renderer),
    time: 0,
    realDt: 0,
    frame: 0,
    timeScale: 1,
    rng: seeded(20161003),
    debug,
    get paused() {
      return pauses > 0;
    },
    pause(on: boolean) {
      const before = pauses > 0;
      pauses = Math.max(0, pauses + (on ? 1 : -1));
      if (before !== pauses > 0) events.emit("game:pause", { paused: pauses > 0 });
    },
    show,
    configure,
    warn,
  } as unknown as Game;
  const kernel = g as unknown as Record<string, unknown>;
  kernel.blips = createBlips();
  kernel.interact = createInteract(g);
  kernel.nav = createNav(g);
  const notes = createNotes(g, content);
  kernel.notes = notes;
  kernel.wallet = createWallet(g);
  ui.set({ settings: save.data.settings, screen: "loading" });

  function setQuality(q: Quality) {
    g.quality = q;
    renderer.shadowMap.enabled = q.shadows;
    resize();
    events.emit("quality:change", { quality: q });
  }
  function configure(patch: Partial<Settings>) {
    const settings = { ...save.data.settings, ...patch };
    save.data.settings = settings;
    save.commit();
    ui.set({ settings });
    events.emit("settings:change", { settings });
    if (patch.quality) setQuality(pickQuality(settings.quality, renderer));
  }
  function show(screen: Screen) {
    const prev = ui.get().screen;
    if (prev === screen) return;
    const hold = HOLDS.has(screen);
    if (hold !== held) {
      held = hold;
      g.pause(hold);
    }
    if (g.input) g.input.menu = screen !== "play";
    if (releaseOrbit) {
      releaseOrbit();
      releaseOrbit = null;
      g.player.frozen = false;
    }
    if ((screen === "title" || screen === "ending") && g.cam) {
      // the city turns slowly behind the title: around a viewpoint when the world names one, else around the player
      const view = g.world.pois.find((p) => p.id === (screen === "title" ? "title" : "ending"));
      const at = new THREE.Vector3();
      g.player.frozen = true;
      releaseOrbit = g.cam.orbit(() => (view ? at.set(view.x, 2, view.z) : at.copy(g.player.pos).setY(g.player.pos.y + 1.2)), view ? 60 : 9, view ? 26 : 3.2, 0.1);
    }
    try {
      g.audio?.duck(hold);
    } catch (err) {
      warn("audio.duck", err);
    }
    ui.set(screen === "phone" ? { screen, phone: { app: "home" } } : { screen });
    events.emit("screen", { screen, prev });
  }

  const box = canvas.parentElement ?? canvas;
  function resize() {
    const w = Math.max(1, box.clientWidth);
    const h = Math.max(1, box.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, g.quality.pixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    try {
      g.post?.resize(w, h, ratio);
    } catch (err) {
      warn("post.resize", err);
    }
  }
  renderer.shadowMap.enabled = g.quality.shadows;
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(box);

  /* ---------------------------------------------------------------- modules */

  const report: Debug["modules"] = {};
  const made: Module[] = [];
  for (let i = 0; i < LOADERS.length; i++) {
    const [name, label, load] = LOADERS[i];
    ui.set({ loading: { progress: i / LOADERS.length, label } });
    let parts: Partial<Modules> | null = null;
    const real = (only ? only.includes(name) : true) && !stubbed.has(name);
    if (real) {
      try {
        const factory = (await load()).default;
        parts = await factory(g);
        report[name] = isStub(factory) ? "stub" : "real";
      } catch (err) {
        warn(`load ${name}`, err);
        report[name] = "failed";
      }
    }
    if (!parts) {
      parts = await stubs[name](g);
      report[name] ??= "stub";
    }
    // counted before asking whether the page is still there: a part made while it was going away must be disposed too
    Object.assign(g, parts);
    made.push(...(Object.values(parts) as Module[]));
    if (!alive()) dead = true;
    if (dead) break;
  }
  if (!dead) {
    for (const part of made) {
      try {
        await part.start?.();
      } catch (err) {
        warn("start", err);
      }
      if (!alive()) dead = true;
      if (dead) break;
    }
  }

  /* ------------------------------------------------------------------ debug */

  let forced: Record<string, number | boolean> | null = null;
  const presses = new Set<Action>();
  let pressNow = new Set<Action>();
  const dbg: Debug = {
    modules: report,
    warnings,
    state: () => ({
      screen: ui.get().screen,
      paused: g.paused,
      time: +g.time.toFixed(2),
      frame: g.frame,
      fps,
      quality: g.quality.level,
      player: {
        x: +g.player.pos.x.toFixed(2),
        y: +g.player.pos.y.toFixed(2),
        z: +g.player.pos.z.toFixed(2),
        heading: +g.player.heading.toFixed(3),
        mode: g.player.mode,
        speed: +g.player.speed.toFixed(2),
        health: g.player.health,
        frozen: g.player.frozen,
        vehicle: g.player.vehicle?.kind ?? null,
      },
      heat: +g.heat.level.toFixed(2),
      mission: g.missions.active?.id ?? null,
      missionsDone: [...save.data.missionsDone],
      notes: [...save.data.notes],
      cash: save.data.cash,
      hour: +g.env.hour.toFixed(2),
      weather: g.env.weather,
      vehicles: g.vehicles.all.length,
      peds: g.peds.all.length,
      enemies: g.combat.enemies.length,
      objective: ui.get().objective?.text ?? null,
      prompt: ui.get().prompt?.text ?? null,
      card: ui.get().card?.id ?? null,
      district: ui.get().district,
      modules: report,
      warnings,
    }),
    tp: (x, z, heading) => g.player.teleport(x, z, heading),
    poi(id) {
      const p = g.world.poi(id);
      g.player.teleport(p.x, p.z, p.heading);
    },
    car(kind = "sports") {
      if (g.player.vehicle) g.player.exit(true);
      const p = g.player.pos;
      g.player.enter(g.vehicles.spawn(kind, p.x, p.z, g.player.heading), true);
    },
    mission: (id) => g.missions.begin(id),
    pass: () => g.missions.pass(),
    hour: (h) => g.env.setHour(h),
    weather: (w) => g.env.setWeather(w, 1),
    heat: (points) => g.heat.add(points, "debug"),
    cash: (amount) => g.wallet.add(amount, "debug"),
    unlock: (id) => void g.notes.unlock(id),
    hold(values) {
      forced = values;
    },
    press(action) {
      presses.add(action);
    },
    show,
  };
  if (debug && !dead) {
    const w = window as unknown as { __game?: Game; __dbg?: Debug };
    w.__game = g;
    w.__dbg = dbg;
    // a press made through the helpers counts like a real one
    const pressed = g.input.pressed.bind(g.input);
    g.input.pressed = (a) => pressNow.has(a) || pressed(a);
  }

  /* ------------------------------------------------------------------- loop */

  const broken = new Map<string, number>();
  let raf = 0;
  let last = performance.now();
  let fps = 60;
  let window_ = 0;
  let frames = 0;
  let slow = 0;
  let glue = 0;
  let saved = 0;
  let district = "";

  function stepDown() {
    const q = g.quality;
    if (q.pixelRatio > 1) setQuality({ ...q, pixelRatio: Math.max(1, q.pixelRatio - 0.4) });
    else if (q.level === "high") setQuality({ ...QUALITY.medium, pixelRatio: 1 });
    else if (q.level === "medium") setQuality({ ...QUALITY.low });
  }

  function keys() {
    const screen = ui.get().screen;
    const i = g.input;
    if (screen === "play") {
      if (g.paused || ui.get().card || g.cam.inCutscene) return;
      if (i.pressed("pause")) show("pause");
      else if (i.pressed("phone")) show("phone");
      else if (i.pressed("map")) show("map");
      return;
    }
    for (const action of MENU) if (i.pressed(action)) events.emit("ui:action", { action });
    if (!HOLDS.has(screen)) return;
    if (i.pressed("pause") || (screen === "phone" && i.pressed("phone")) || (screen === "map" && i.pressed("map"))) show("play");
  }

  /** Small jobs that belong to no module: the clock on the HUD, the district name, and remembering where the player is. */
  function housekeeping(dt: number) {
    glue += dt;
    if (glue < 0.5) return;
    glue = 0;
    const clock = clockText(g.env.hour);
    const state = ui.get();
    if (clock !== state.clock || g.env.weather !== state.weather) ui.set({ clock, weather: g.env.weather });
    const p = g.player.pos;
    const here = g.world.districtAt(p.x, p.z);
    if (here.id !== district) {
      const first = district === "";
      district = here.id;
      ui.set({ district: here.name });
      events.emit("district:enter", { id: here.id, name: here.name });
      if (!first && ui.get().screen === "play" && !g.missions.active) ui.banner("district", here.name);
    }
    saved += 0.5;
    if (saved >= 5 && !g.missions.active && g.player.grounded && !g.world.isWater(p.x, p.z)) {
      saved = 0;
      save.data.at = { x: p.x, z: p.z, heading: g.player.heading };
      save.data.hour = g.env.hour;
      save.commit();
    }
  }

  function tick(now: number) {
    raf = requestAnimationFrame(tick);
    const real = Math.min(0.1, Math.max(0.0001, (now - last) / 1000));
    last = now;
    const paused = pauses > 0;
    // below 30 frames a second the game slows down, so that nothing takes steps too long to be safe
    const dt = paused ? 0 : Math.min(real, 1 / 30) * g.timeScale;
    g.realDt = real;
    g.frame++;
    g.time += dt;

    pressNow = new Set(presses);
    presses.clear();
    for (const name of ORDER) {
      const part = g[name] as Module | undefined;
      if (!part?.update || (paused && !ALWAYS.has(name))) continue;
      const fails = broken.get(name) ?? 0;
      if (fails >= 30) continue;
      try {
        part.update(paused ? real : dt);
        if (fails) broken.set(name, 0);
      } catch (err) {
        broken.set(name, fails + 1);
        warn(`update ${name}`, err);
        if (fails + 1 === 30) warn(`${name} is switched off`, err);
      }
      if (name === "input" && forced) Object.assign(g.input, forced);
    }
    try {
      keys();
      if (!paused) {
        g.interact.update?.(dt);
        g.nav.update?.(dt);
        housekeeping(dt);
      }
      notes.tick();
    } catch (err) {
      warn("kernel", err);
    }
    try {
      g.post.render(paused ? 0 : dt);
    } catch (err) {
      warn("render", err);
      renderer.render(scene, camera);
    }

    frames++;
    window_ += real;
    if (window_ >= 2) {
      fps = Math.round(frames / window_);
      frames = 0;
      window_ = 0;
      if (save.data.settings.showFps || debug) ui.set({ fps });
      const watching = save.data.settings.quality === "auto" && !paused && !document.hidden && ui.get().screen === "play";
      slow = watching && fps < 40 ? slow + 1 : 0;
      if (slow >= 2) {
        slow = 0;
        stepDown();
      }
    }
  }

  const onHide = () => {
    if (document.hidden && ui.get().screen === "play" && !g.paused) show("pause");
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    ui.set({ error: "The graphics stopped. Reload the page to carry on: your progress is saved." });
  };
  document.addEventListener("visibilitychange", onHide);
  canvas.addEventListener("webglcontextlost", onLost);

  if (!dead) {
    const at = save.data.at ?? g.world.poi("spawn");
    g.player.teleport(at.x, at.z, at.heading);
    g.env.setHour(save.data.hour);
    ui.set({ loading: { progress: 1, label: "" } });
    show("title");
    if (params.has("autostart")) show("play");
    raf = requestAnimationFrame(tick);
  }

  let disposed = false;
  return {
    game: g,
    dispose() {
      if (disposed) return;
      disposed = dead = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      canvas.removeEventListener("webglcontextlost", onLost);
      dropMessages();
      for (const part of made.reverse()) {
        try {
          part.dispose?.();
        } catch (err) {
          warn("dispose", err);
        }
      }
      const w = window as unknown as { __game?: Game; __dbg?: Debug };
      if (w.__game === g) {
        delete w.__game;
        delete w.__dbg;
      }
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
