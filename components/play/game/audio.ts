/**
 * All the sound of the game, made with oscillators and noise: there is not one sound file.
 *
 * This file is the part that knows the game: it listens to what happens and turns it into sounds, follows the
 * player's vehicle, the weather and the shore, runs the radio, and keeps the levels right under menus and speech.
 * The sounds themselves are in audio/: kit (voices), sfx (one-shots), music (the stations), drive (the engine),
 * air (the world around), graph (the mixing desk).
 *
 * The one exception to "no sound files" is the player's own music: songs (the station), library (where they are kept)
 * and tags (their names). Those files are the player's, and never leave the browser.
 *
 * And the radio is also a real radio: live (in audio/) tunes in real stations from the internet, streamed straight from
 * their broadcasters. They come first on the dial, before the city's four stations and the player's own.
 */
import { createAir, type Air, type AirState, type Passer } from "./audio/air";
import { createDrive, type Drive, type DriveState } from "./audio/drive";
import { buildGraph, type Graph } from "./audio/graph";
import { Glide, type Sink } from "./audio/kit";
import { createLibrary, type SongInfo } from "./audio/library";
import { createLive } from "./audio/live";
import { createMusic, STATIONS, stationName, type Music, type SongId } from "./audio/music";
import { costOf, gapOf, isSound, playSound, type SoundName } from "./audio/sfx";
import { createSongs, measure } from "./audio/songs";
import { readTags } from "./audio/tags";
import type { AudioApi, ModuleFactory, RadioLive, Sfx, Vehicle } from "./types";
import type { RadioStation } from "@/lib/radio";
import { clamp, clamp01 } from "./util";

/** How far ahead of the clock the music is written, in seconds: long enough to ride out a slow frame. */
const AHEAD = 0.22;
/** Sounds that are one thing to the ear: two of a group in the same moment play once. */
const GROUP: Partial<Record<SoundName, SoundName>> = { chip: "pickup", bossdown: "explosion" };
/** Sounds of things, which never come out quite the same twice. */
const VARY: ReadonlySet<SoundName> = new Set<SoundName>(["crash", "prop", "step", "land", "punch", "glass", "scrape", "splash", "door", "explosion", "bonk", "hurt"]);
/** Sounds that carry: how many times further than a footstep they are heard. */
const REACH: Partial<Record<SoundName, number>> = { explosion: 3.5, firework: 4, siren: 3, crash: 1.6, horn: 1.8, alarm: 2, splash: 1.4, blaster: 1.6, boost: 1.4 };
/** Sounds that the music makes room for, and for how long. */
const STING: Partial<Record<SoundName, number>> = { shipped: 1.7, failed: 1.1, heat: 0.5, boss: 1.4, bossdown: 2, unlock: 0.9, caught: 0.9, start: 0.45, allclear: 0.7 };
/** What a knocked-over thing is made of, as a pitch: light plastic rings high, a full barrel low. */
const PROP_PITCH: Record<string, number> = { cone: 1.5, sign: 1.3, crate: 1.1, bin: 0.9, hydrant: 0.8, barrel: 0.75, lamp: 0.7, post: 0.7, bench: 0.85 };

/** The player's own station: it comes after the built-in ones, and only while it has something to play. */
const MINE = STATIONS.length;
const MY_MUSIC = "My Music";
/** How long a live station may take to start before a city station fills the silence, in seconds. */
const FILL_AFTER = 2.5;

/** One place in the world for a sound to come from: its level with distance, its side, its share of the street's echo. */
interface Spot {
  gain: GainNode;
  pan: StereoPannerNode;
  wet: GainNode;
  busy: number;
}
interface Live {
  ctx: AudioContext;
  graph: Graph;
  music: Music;
  drive: Drive;
  air: Air;
  spots: Spot[];
  tap: AnalyserNode | null;
  loops: AudioBufferSourceNode[];
  musicGain: Glide;
  worldGain: Glide;
}

const near = (d: number, half: number) => 1 / (1 + (d / half) * (d / half));
/** The most voices at once. A weak device gets a few less: enough for a whole song and an engine, with less left over for the street. */
const voices = (level: "low" | "medium" | "high") => (level === "low" ? 36 : 40);

const factory: ModuleFactory = (g) => {
  const builtIn = STATIONS.map((_, i) => stationName(i));
  const withMine = [...builtIn, MY_MUSIC];
  // like the save, the songs are left alone by a test that starts from nothing
  const params = new URLSearchParams(location.search);
  const fresh = params.has("fresh");
  const library = createLibrary(fresh);
  const stationsNow = () => (library.songs.length ? withMine : builtIn);
  // kept as the index plus two, so that a save that has never touched the dial reads as the first station
  const kept = g.save.data.stats.radio;
  const last = kept ? clamp(Math.round(kept) - 2, -1, MINE) : 0;
  // the player's own station can only be taken up again once the list of songs has been read
  let waiting = last === MINE;
  let station = waiting ? 0 : last;
  // live radio is where a radio starts, unless the player has chosen otherwise: another kind of station, off, or the
  // address option ?radio=city, for tests that want no stream from outside
  const liveWanted = params.get("radio") !== "city" && (g.save.data.stats.radioLive === undefined ? last !== -1 && last !== MINE : g.save.data.stats.radioLive === 1);
  let tension = 0;
  let ducked = false;
  let live: Live | null = null;
  let broken = false;
  let disposed = false;
  let hideTimer = 0;
  let stingUntil = 0;
  let musicTarget = 0;
  let roomOn = g.quality.level !== "low";

  const lastAt = new Map<SoundName, number>();
  const scratch: Sink = { kit: null as unknown as Sink["kit"], out: null as unknown as AudioNode, wet: null, vol: 1, rate: 1 };
  const rnd = () => (live ? live.graph.kit.rnd() : 0.5);

  /* ------------------------------------------------------------ the desk */

  function build() {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const graph = buildGraph(ctx, { limit: voices(g.quality.level) });
    const s = g.save.data.settings;
    graph.master.gain.value = document.hidden ? 0 : s.master;
    graph.sfx.gain.value = s.sfx;
    graph.music.gain.value = 0;
    const white = graph.kit.loop("white");
    const brown = graph.kit.loop("brown");
    const music = createMusic(graph.kit, graph.music);
    const drive = createDrive(graph.kit, graph.world, white, brown);
    const air = createAir(graph.kit, graph.world, graph.room, white, brown);
    const spots: Spot[] = [];
    for (let i = 0; i < 16; i++) {
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const wet = ctx.createGain();
      gain.connect(pan).connect(graph.world);
      if (graph.room) wet.connect(graph.room);
      spots.push({ gain, pan, wet, busy: 0 });
    }
    let tap: AnalyserNode | null = null;
    if (g.debug) {
      tap = ctx.createAnalyser();
      tap.fftSize = 2048;
      tap.smoothingTimeConstant = 0;
      graph.out.connect(tap);
    }
    scratch.kit = graph.kit;
    songs.attach(ctx, graph.music);
    live = { ctx, graph, music, drive, air, spots, tap, loops: [white, brown], musicGain: new Glide(graph.music.gain, 0.1), worldGain: new Glide(graph.world.gain, 0.06) };
  }

  function unlock() {
    if (disposed || broken) return;
    if (!live) {
      try {
        build();
      } catch (err) {
        // a browser without sound, or one that refuses: the game plays on in silence
        broken = true;
        g.warn("audio", err);
        return;
      }
    }
    const ctx = live?.ctx;
    if (ctx && ctx.state !== "running" && !document.hidden) void ctx.resume().catch(() => undefined);
    // the live radio asks the browser's leave in the same tap or key, so that the game may change station later
    onAir.nudge();
  }

  function levels() {
    if (!live) return;
    const s = g.save.data.settings;
    const now = live.ctx.currentTime;
    live.graph.master.gain.setTargetAtTime(document.hidden ? 0 : s.master, now, 0.04);
    live.graph.sfx.gain.setTargetAtTime(s.sfx, now, 0.04);
  }

  /** A tab nobody is looking at makes no sound: the level drops, then the clock itself is stopped. */
  const onVisible = () => {
    if (!live) return;
    clearTimeout(hideTimer);
    levels();
    if (document.hidden) songs.rest();
    if (document.hidden) onAir.rest();
    if (document.hidden) hideTimer = window.setTimeout(() => void live?.ctx.suspend().catch(() => undefined), 220);
    else void live.ctx.resume().catch(() => undefined);
  };
  const onGesture = () => {
    unlock();
    songs.nudge();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pointerdown", onGesture, { capture: true, passive: true });
  window.addEventListener("keydown", onGesture, { capture: true, passive: true });
  window.addEventListener("touchend", onGesture, { capture: true, passive: true });

  /* ------------------------------------------------------------ one-shots */

  /** Plays one sound: from a place when x and z are given, otherwise straight to the ears. */
  function fire(name: SoundName, x?: number, z?: number, volume = 1, rate = 1) {
    const L = live;
    if (!L || L.ctx.state !== "running" || document.hidden) return;
    const placed = x !== undefined && z !== undefined;
    // the world is silent while it stands still: what happens in it is not worth a voice
    if (placed && g.paused) return;
    const now = L.ctx.currentTime;
    const group = GROUP[name] ?? name;
    const last = lastAt.get(group);
    if (last !== undefined && now - last < gapOf(name)) return;
    const kit = L.graph.kit;
    const sting = STING[name];
    // a fanfare is worth playing thin; a footstep that finds the room full can be missed
    if (!sting && !kit.room(costOf(name))) return;
    const vol = clamp(volume, 0, 1.6);
    if (vol < 0.02) return;

    const sink = scratch;
    if (placed) {
      const e = g.camera.matrixWorld.elements;
      const dx = x - e[12];
      const dz = z - e[14];
      const d = Math.hypot(dx, dz);
      // the camera stands a few metres behind the player: those metres do not count
      const level = near(Math.max(0, d - 7), 26 * (REACH[name] ?? 1));
      if (level * vol < 0.02) return;
      const side = clamp((dx * e[0] + dz * e[2]) / Math.max(d, 5), -1, 1) * 0.85;
      // a place that has fallen silent is set at once; one that still rings is moved over quickly instead
      let spot = L.spots[0];
      for (let i = 0; i < L.spots.length; i++) {
        const sp = L.spots[i];
        if (sp.busy < spot.busy) spot = sp;
        if (sp.busy <= now) {
          spot = sp;
          break;
        }
      }
      const echo = Math.min(1, level * (1 + d / 40));
      if (spot.busy <= now) {
        spot.gain.gain.setValueAtTime(level, now);
        spot.pan.pan.setValueAtTime(side, now);
        spot.wet.gain.setValueAtTime(echo, now);
      } else {
        spot.gain.gain.setTargetAtTime(level, now, 0.004);
        spot.pan.pan.setTargetAtTime(side, now, 0.004);
        spot.wet.gain.setTargetAtTime(echo, now, 0.004);
      }
      spot.busy = now + (name === "thunder" ? 3.5 : costOf(name) > 6 ? 1.8 : 0.9);
      sink.out = spot.gain;
      sink.wet = roomOn && L.graph.room ? spot.wet : null;
    } else {
      sink.out = L.graph.flat;
      sink.wet = roomOn ? L.graph.room : null;
    }
    if (VARY.has(name)) rate *= 0.95 + kit.rnd() * 0.1;
    sink.vol = vol;
    sink.rate = rate;
    lastAt.set(group, now);
    playSound(name, sink, now + 0.004, L.music.key);
    if (sting) stingUntil = Math.max(stingUntil, now + sting);
  }
  /** A footstep on whatever is underfoot: sand and grass give, so they sound lower and softer. */
  const step = (x: number | undefined, z: number | undefined, volume: number, rate: number) => fire("step", x, z, soft ? volume * 0.75 : volume, soft ? rate * 0.72 : rate);
  const since = (name: SoundName) => (live ? live.ctx.currentTime - (lastAt.get(name) ?? -99) : 99);

  /* -------------------------------------------------------------- events */

  let soft = false;
  let green = false;
  let stepsGiven = false;
  const on = g.events.on;
  const offs = [
    on("vehicle:crash", (e) => {
      if (e.other === "water") return;
      const mine = e.vehicle.driver === "player" || e.with?.driver === "player";
      const hard = clamp01(e.force / 16);
      const vol = (0.25 + 0.95 * hard) * (mine ? 1 : 0.75);
      if (e.other === "ped") fire("prop", e.x, e.z, 0.4 + hard * 0.5, 0.8);
      // the thing that was hit speaks for itself (prop:hit): the car only adds its thud
      else if (e.other === "prop") fire("crash", e.x, e.z, vol * 0.5, 1.25);
      else {
        fire("crash", e.x, e.z, vol, 1.12 - 0.3 * hard);
        if (e.force > 11) fire("glass", e.x, e.z, clamp01((e.force - 7) / 14));
      }
    }),
    on("prop:hit", (e) => {
      fire("prop", e.x, e.z, e.by ? 1 : 0.7, PROP_PITCH[e.kind] ?? 1);
      if (e.kind === "lamp") fire("glass", e.x, e.z, 0.6);
      else if (e.kind === "hydrant") fire("splash", e.x, e.z, 0.5, 1.3);
    }),
    on("vehicle:enter", (e) => fire("door", e.vehicle.x, e.vehicle.z, 1, 1)),
    on("vehicle:exit", (e) => fire("door", e.vehicle.x, e.vehicle.z, 0.9, 0.92)),
    on("vehicle:water", (e) => fire("splash", e.vehicle.x, e.vehicle.z, 1.4, 0.85)),
    on("vehicle:destroyed", (e) => fire("explosion", e.vehicle.x, e.vehicle.z, 1.2)),
    on("vehicle:removed", (e) => {
      for (let i = 0; i < 2; i++) {
        if (passing[i] === e.vehicle) passing[i] = null;
        if (wailing[i] === e.vehicle) wailing[i] = null;
      }
    }),
    on("ped:hit", (e) => fire("bonk", e.ped.x, e.ped.z, e.by === "other" ? 0.7 : 1, e.by === "vehicle" ? 0.82 : 1)),
    on("mission:start", () => fire("start")),
    on("mission:pass", () => fire("shipped")),
    on("mission:fail", () => fire("failed")),
    // a card that comes with the fanfare lets the fanfare finish first
    on("note:unlock", () => fire("unlock", undefined, undefined, since("shipped") < 1.5 ? 0.55 : 1)),
    on("collect", (e) => fire(e.kind === "chips" ? "chip" : "pickup")),
    on("cash", (e) => {
      if (since("shipped") < 1.5) return;
      if (e.amount > 0) fire("cash", undefined, undefined, 0.7 + Math.min(0.5, e.amount / 600));
      else if (e.amount < 0) fire("spend");
    }),
    on("heat:change", (e) => {
      if (e.level > e.prev) fire("heat", undefined, undefined, 0.8 + 0.08 * e.level);
    }),
    on("heat:lost", () => fire("allclear")),
    on("heat:caught", () => fire("caught")),
    on("player:hurt", (e) => fire("hurt", undefined, undefined, 0.55 + Math.min(0.6, e.amount / 40))),
    on("player:down", () => fire("down")),
    on("player:respawn", () => fire("reboot")),
    on("enemy:down", (e) => fire("enemy", e.x, e.z)),
    on("boss:phase", () => fire("boss")),
    on("boss:down", () => fire("bossdown")),
    on("stunt", (e) => fire("whoop", undefined, undefined, e.kind === "nearmiss" ? 0.6 : 0.9)),
    on("screen", (e) => {
      if (e.screen === "phone") fire("phone");
      else if (e.screen === "pause" || e.screen === "map") fire("phone", undefined, undefined, 0.8, 0.75);
      else if (e.screen === "play" && e.prev === "title") fire("start");
      else if (e.screen === "play" && (e.prev === "phone" || e.prev === "pause" || e.prev === "map")) fire("back");
      else if (e.screen === "ending") fire("unlock");
    }),
    on("ui:action", (e) => {
      if (e.action === "back") fire("back");
      else if (e.action === "confirm") fire("click");
      else fire("click", undefined, undefined, 0.6, 1.25);
    }),
    on("settings:change", levels),
    on("quality:change", ({ quality }) => {
      roomOn = quality.level !== "low";
      if (live) live.graph.kit.limit = voices(quality.level);
    }),
  ];

  /* ------------------------------------------------------------ the radio */

  const nameOf = (i: number) => (i < 0 ? "" : withMine[i]);
  const radioState = () => {
    const on = onAir.current;
    if (on) return { station: on.name, on: true, live: true, country: on.country || on.countryCode, tuning: onAir.status !== "playing" };
    const song = station === MINE ? songs.current : null;
    return { station: nameOf(station), on: station >= 0, title: song?.title, artist: song?.artist };
  };
  /** Tunes to one of the game's own stations (or to none), leaving any live station. */
  function tune(to: number) {
    const next = clamp(Math.round(to), -1, stationsNow().length - 1);
    const wasLive = onAir.current !== null;
    waiting = false;
    // coming back to the songs means wanting to hear them
    if (next === MINE) songs.halted = false;
    if (next === station && !wasLive) return;
    station = next;
    if (wasLive) onAir.tune(null);
    g.save.data.stats.radio = station + 2;
    g.save.data.stats.radioLive = 0;
    g.save.commit();
    g.events.emit("radio:change", { station: nameOf(station) });
    if (wasInCar) g.ui.set({ radio: radioState() });
    fire("tune");
  }

  /* ------------------------------------------------------------ live radio */

  /** The city station that plays when a live one cannot: the one last chosen, or the first. */
  const fallback = () => (station >= 0 && station < MINE ? station : 0);
  /** why the city's stations play instead of live radio, still to be told */
  let unsaid = "";
  const showRadio = () => {
    if (disposed) return;
    g.events.emit("radio:live", {});
    if (wasInCar) g.ui.set({ radio: radioState() });
  };
  const onAir = createLive({
    quiet: fresh,
    wanted: liveWanted,
    changed: showRadio,
    moved(to) {
      g.events.emit("radio:change", { station: to.name });
    },
    gaveUp(why) {
      // never silence: the dial falls back on the city
      if (station < 0 || station === MINE) station = 0;
      g.events.emit("radio:change", { station: nameOf(station) });
      // said when there is a radio to hear it from: the guide may fail before Kit has sat in a car
      const line = `${why} ${nameOf(station)} is on instead.`;
      if (wasInCar) say(line);
      else unsaid = line;
    },
    halted() {
      // a pause key means the radio: it goes off, as if the dial had been turned there
      tune(-1);
    },
    say: (line) => say(line),
  });
  function tuneLive(to: RadioStation) {
    waiting = false;
    if (onAir.current?.id === to.id) return;
    // the city station underneath is kept: it is what plays if this one fails
    if (station < 0 || station === MINE) station = 0;
    onAir.tune(to);
    g.save.data.stats.radioLive = 1;
    g.save.commit();
    g.events.emit("radio:change", { station: to.name });
    if (wasInCar) g.ui.set({ radio: radioState() });
    fire("tune");
  }
  /** The live stations on the dial: the presets, and ahead of them a tuned station that is not one of them. */
  function liveDial(): readonly RadioStation[] {
    const now = onAir.current;
    return now && !onAir.presets.some((s) => s.id === now.id) ? [now, ...onAir.presets] : onAir.presets;
  }
  /** Where the dial stands among all its stations: the live ones first, then the game's own. */
  function dialAt() {
    const now = onAir.current;
    const list = liveDial();
    return now ? list.findIndex((s) => s.id === now.id) : station < 0 ? -1 : list.length + station;
  }
  function dialTo(i: number) {
    const list = liveDial();
    if (i >= 0 && i < list.length) tuneLive(list[i]);
    else tune(i < 0 ? -1 : i - list.length);
  }
  const radioLive: RadioLive = {
    get guide() {
      return onAir.guide;
    },
    get guideState() {
      return onAir.guideState;
    },
    get presets() {
      return onAir.presets;
    },
    get starred() {
      return onAir.starred;
    },
    get current() {
      return onAir.current;
    },
    get status() {
      return onAir.status;
    },
    get note() {
      return onAir.note;
    },
    city: builtIn,
    get cityAt() {
      return onAir.current || station < 0 || station >= MINE ? -1 : station;
    },
    tune: tuneLive,
    tuneCity(i) {
      tune(clamp(Math.round(i), 0, MINE - 1));
    },
    star(to) {
      onAir.star(to);
    },
    region(code) {
      onAir.region(code);
    },
  };

  /* ------------------------------------------------- the player's own songs */

  const quote = (s: SongInfo) => `\u201c${s.title}\u201d`;
  const count = (n: number) => (n === 1 ? "1 song" : `${n} songs`);
  const say = (text: string) => g.ui.toast(text, "music", 4.5);
  const songs = createSongs(library, {
    shuffle: g.save.data.stats.radioShuffle === 1,
    changed: tell,
    broken: (song) => say(`${quote(song)} would not play, so it was skipped.`),
    lost(song) {
      say(`${quote(song)} is no longer on this device.`);
      library.remove(song.id);
      listChanged();
    },
  });
  let adding: { done: number; total: number } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let named = "";

  function tell() {
    if (disposed) return;
    g.events.emit("radio:tracks", { count: library.songs.length, current: songs.current?.id ?? null });
    if (wasInCar && station === MINE) g.ui.set({ radio: radioState() });
  }
  function listChanged() {
    songs.sync();
    // the last song has gone: the dial cannot stay on a station that is not there
    if (station === MINE && !library.songs.length) {
      if (onAir.current) station = 0;
      else tune(0);
    }
  }
  /** On the road, a new song says its name once. */
  function nameSong() {
    const song = songs.current;
    if (!song || song.id === named || !songs.sounding) return;
    named = song.id;
    g.ui.toast(song.artist ? `${song.title}, by ${song.artist}` : song.title, "music");
  }

  async function addSongs(files: readonly File[]) {
    let added = 0;
    let twice = 0;
    let loose = 0;
    const bad: string[] = [];
    const total = files.length;
    adding = { done: 0, total };
    tell();
    try {
      // one at a time: a whole album at once would hold every file open together
      for (let i = 0; i < total && !disposed; i++) {
        const file = files[i];
        if (library.songs.some((s) => s.file === file.name && s.size === file.size)) twice++;
        else {
          const seconds = file.size ? await measure(file) : null;
          if (seconds === null) bad.push(file.name);
          else {
            const tags = await readTags(file, file.name);
            const at = Date.now();
            const id = `${at.toString(36)}-${i}-${Math.floor(Math.random() * 1e9).toString(36)}`;
            const how = await library.add(file.slice(0, file.size, file.type), { id, ...tags, seconds, size: file.size, file: file.name, added: at + i / 1000 });
            if (how === "loose") loose++;
            added++;
          }
        }
        adding = { done: i + 1, total };
        if (!disposed) listChanged();
      }
    } finally {
      adding = null;
      tell();
    }
    if (disposed) return added;
    if (bad.length) say(bad.length === 1 ? `This browser cannot play ${bad[0]}.` : `This browser cannot play ${bad[0]} and ${bad.length - 1} more.`);
    const note = loose === 0 ? "." : loose === added ? ", for this visit only." : `, ${loose} of them for this visit only.`;
    if (added) say(`${count(added)} added to ${MY_MUSIC}${note}`);
    else if (twice) say(twice === 1 ? `That song is already in ${MY_MUSIC}.` : `Those songs are already in ${MY_MUSIC}.`);
    return added;
  }

  /* songs can be dropped anywhere on the game */
  let room: HTMLElement | null = null;
  const carries = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  const onDragOver = (e: DragEvent) => {
    if (!carries(e) || !e.dataTransfer) return;
    // without this the browser would leave the game and open the file
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (room) room.dataset.drop = "";
  };
  const onDragLeave = (e: DragEvent) => {
    // moving from one thing on the screen to another is not leaving
    if (room && !(e.relatedTarget instanceof Node && room.contains(e.relatedTarget))) delete room.dataset.drop;
  };
  const onDrop = (e: DragEvent) => {
    if (room) delete room.dataset.drop;
    if (!carries(e) || !e.dataTransfer) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    if (files.length) void api.addFiles(files);
  };

  /* ------------------------------------------------------------ per frame */

  const ds: DriveState = { kind: null, rpm: 0, throttle: 0, speed: 0, slip: 0, air: false, boost: false, soft: false, wet: 0, thrust: false };
  const as: AirState = { night: 0, rain: 0, sea: 0, seaPan: 0, inside: false, green: false, speed: 0 };
  const pass: Passer = { on: false, pan: 0, dist: 0, speed: 0, closing: 0 };
  const passing: (Vehicle | null)[] = [null, null];
  const wailing: (Vehicle | null)[] = [null, null];
  const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: Math.sin((i * Math.PI) / 4), z: Math.cos((i * Math.PI) / 4) }));
  let wasInCar = false;
  let tank = 1;
  let fuel = 1;
  let lookIn = 0;
  let sea = 0;
  let seaX = 0;
  let seaZ = 0;
  let walked = 0;
  let stride = 0;
  let lastX = 0;
  let lastZ = 0;
  let frame = 0;

  /**
   * Keeps two slots on the two nearest vehicles of a list that pass a test. A slot stays with its vehicle while
   * that one is still in range, so a sound never jumps from one car to another.
   */
  function follow(slots: (Vehicle | null)[], list: readonly Vehicle[], mine: Vehicle | null, px: number, pz: number, reach: number, minSpeed: number) {
    const far = reach * reach;
    for (let i = 0; i < 2; i++) {
      const v = slots[i];
      if (!v) continue;
      const gone = v.dead || v === mine || (v.x - px) * (v.x - px) + (v.z - pz) * (v.z - pz) > far * 1.3 || Math.hypot(v.vx, v.vz) < minSpeed * 0.6;
      if (gone) slots[i] = null;
    }
    if (slots[0] && slots[1]) return;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v === mine || v.dead || v === slots[0] || v === slots[1]) continue;
      const d2 = (v.x - px) * (v.x - px) + (v.z - pz) * (v.z - pz);
      if (d2 > far || Math.hypot(v.vx, v.vz) < minSpeed) continue;
      if (!slots[0]) slots[0] = v;
      else if (!slots[1]) slots[1] = v;
      else return;
    }
  }
  /** Where a vehicle is to the ear: its side, its distance, and how fast it is coming. */
  function hear(v: Vehicle | null, px: number, pz: number, pvx: number, pvz: number) {
    if (!v) {
      pass.on = false;
      return pass;
    }
    const e = g.camera.matrixWorld.elements;
    const dx = v.x - px;
    const dz = v.z - pz;
    const d = Math.max(0.5, Math.hypot(dx, dz));
    pass.on = true;
    pass.dist = d;
    pass.pan = clamp((dx * e[0] + dz * e[2]) / Math.max(d, 4), -1, 1);
    pass.speed = Math.hypot(v.vx, v.vz);
    pass.closing = -((v.vx - pvx) * dx + (v.vz - pvz) * dz) / d;
    return pass;
  }

  function update(dt: number) {
    const player = g.player;
    const inCar = player.mode === "vehicle";
    const veh = inCar ? player.vehicle : null;
    const ui = g.ui.get();
    if (inCar !== wasInCar) {
      wasInCar = inCar;
      g.ui.set({ radio: inCar ? radioState() : null });
      if (inCar && unsaid) {
        say(unsaid);
        unsaid = "";
      }
    }
    if (inCar && !g.paused && ui.screen === "play" && g.input.pressed("radio")) api.nextStation();

    const L = live;
    if (!L || L.ctx.state !== "running") {
      // no sound yet (nothing has been pressed), or none any more: the live radio waits with the rest
      onAir.frame(false, 0);
      return;
    }
    const now = L.ctx.currentTime;
    frame++;

    /* the music: a station in a vehicle, the score on foot, the chase when Traffic Control is after Kit */
    const heat = g.heat.level;
    let want: SongId | null = null;
    // the phone's radio is a radio too: while it is open, what is tuned in can be heard on foot as well
    const real = onAir.current !== null;
    const tuned = (real || station >= 0) && (inCar || (ui.screen === "phone" && ui.phone.app === "radio"));
    const mine = tuned && !real && station === MINE;
    // a live station is one more station: the same rule says when it is heard. While it has not started, a moment of
    // tuning noise, and then the city station underneath fills in until it does.
    const onLive = tuned && real;
    const playsLive = onLive && onAir.status === "playing";
    const fill = onLive && !playsLive && onAir.waited > FILL_AFTER;
    // the radio is the player's: a station stays on through a chase and only plays harder. With the radio off, or on
    // foot, the game's own music takes over when Traffic Control closes in.
    if (ui.screen !== "loading" && ui.screen !== "unsupported") want = tuned ? (onLive ? (fill ? STATIONS[fallback()] : null) : mine ? null : STATIONS[station]) : heat >= 2 ? "chase" : inCar ? null : "score";
    L.music.play(want, now);
    songs.frame(mine && !document.hidden);
    if (mine && inCar && ui.screen === "play") nameSong();
    const push = heat >= 2 ? 0.55 + 0.15 * (heat - 2) : heat >= 1 ? 0.25 : 0;
    L.music.schedule(now, now + AHEAD, clamp01(Math.max(tension, push)));
    // it gives way to menus, to speech and to fanfares, quickly, and comes back slowly
    const quiet = want === "score" ? 0.75 : 1;
    const target = g.save.data.settings.music * quiet * (ducked ? 0.5 : 1) * (ui.subtitle ? 0.55 : 1) * (now < stingUntil ? 0.42 : 1);
    L.musicGain.to(target, now, target < musicTarget ? 0.05 : 0.3);
    musicTarget = target;
    // the stream does not pass through the desk, so it is given the same level by hand: music and master together
    onAir.frame(onLive && !document.hidden && ui.screen !== "loading" && ui.screen !== "unsupported", target * g.save.data.settings.master);
    if (onLive && (onAir.status === "connecting" || onAir.status === "stalled") && onAir.waited <= FILL_AFTER + 0.5) fire("static");
    L.worldGain.to(g.paused ? 0 : ducked ? 0.3 : 1, now);
    if (g.paused) return;

    const px = player.pos.x;
    const pz = player.pos.z;
    const pvx = veh ? veh.vx : dt > 0 ? (px - lastX) / dt : 0;
    const pvz = veh ? veh.vz : dt > 0 ? (pz - lastZ) / dt : 0;
    const moved = Math.hypot(px - lastX, pz - lastZ);
    lastX = px;
    lastZ = pz;

    /* now and then: what is underfoot, and how near the sea is */
    lookIn -= dt;
    if (lookIn <= 0) {
      lookIn = 0.4;
      const tile = g.world.tile(px, pz);
      soft = tile === "sand" || tile === "park";
      green = tile === "park";
      let n = 0;
      seaX = 0;
      seaZ = 0;
      for (let i = 0; i < 8; i++) {
        const r = RING[i];
        if (g.world.isWater(px + r.x * 22, pz + r.z * 22)) {
          n += 1;
          seaX += r.x;
          seaZ += r.z;
        }
        if (g.world.isWater(px + r.x * 52, pz + r.z * 52)) {
          n += 0.5;
          seaX += r.x * 0.5;
          seaZ += r.z * 0.5;
        }
      }
      sea = clamp01(n / 5);
    }

    /* the player's machine */
    ds.kind = veh ? veh.kind : null;
    ds.soft = soft;
    ds.wet = g.env.wet;
    if (veh) {
      const c = veh.controls;
      ds.rpm = veh.rpm;
      // backing up, the brake pedal is the one that makes it go
      ds.throttle = veh.dead ? 0 : veh.gear === 0 ? Math.max(c.throttle, c.brake) : c.throttle;
      ds.speed = veh.speed;
      ds.slip = veh.slip;
      ds.air = veh.airborne;
      // the tank only empties while the boost burns
      ds.boost = veh.boostTank < tank - 1e-5;
      tank = veh.boostTank;
      ds.thrust = false;
    } else {
      ds.speed = player.speed;
      ds.slip = 0;
      ds.boost = false;
      const left = g.ui.fast.fuel;
      ds.thrust = left < fuel - 1e-5;
      fuel = left;
    }
    L.drive.frame(now, dt, ds);

    /* the world around */
    const weather = g.env.weather;
    as.night = g.env.night;
    as.rain = weather === "storm" ? 1 : weather === "rain" ? 0.6 : 0;
    as.sea = sea;
    const e = g.camera.matrixWorld.elements;
    const seaLen = Math.hypot(seaX, seaZ);
    as.seaPan = seaLen > 0.3 ? (seaX * e[0] + seaZ * e[2]) / Math.max(1, seaLen) : 0;
    as.inside = veh !== null && !veh.spec.open && veh.kind !== "bike";
    as.green = green;
    as.speed = Math.abs(ds.speed);
    L.air.frame(now, dt, as);

    if ((frame & 1) === 0) {
      follow(passing, g.vehicles.all, veh, px, pz, 55, 5);
      follow(wailing, g.heat.units, veh, px, pz, 320, 0);
    }
    for (let i = 0; i < 2; i++) {
      L.air.passer(i, now, hear(passing[i], px, pz, pvx, pvz));
      L.air.siren(i, now, hear(wailing[i], px, pz, pvx, pvz));
    }

    /* footsteps, only while nobody else makes them: the player part calls its own, a stand-in does not */
    if (!stepsGiven && !inCar && player.grounded && moved > 0) {
      walked += moved;
      stride += moved;
      const speed = moved / Math.max(dt, 0.001);
      if (walked > 4 && stride > (speed > 5 ? 1.5 : 0.85)) {
        stride = 0;
        step(px, pz, 0.3 + Math.min(0.5, speed / 16), 0.9 + rnd() * 0.2);
      }
    }
  }

  /* ------------------------------------------------------------- the part */

  const tuneMine = () => {
    if (library.songs.length) tune(MINE);
  };
  const api: AudioApi & Required<Pick<AudioApi, "addFiles">> & { probe?: unknown } = {
    unlock,
    sfx(name: Sfx, opts) {
      if (!isSound(name)) return;
      const volume = opts?.volume ?? 1;
      const rate = opts?.rate ?? 1;
      if (name === "step") {
        stepsGiven = true;
        step(opts?.x, opts?.z, volume, rate);
      } else fire(name, opts?.x, opts?.z, volume, rate);
    },
    // the dial: the live presets first, then the city's own stations, then the player's songs
    get stations() {
      return [...liveDial().map((s) => s.name), ...stationsNow()];
    },
    get station() {
      return dialAt();
    },
    set station(i: number) {
      dialTo(Math.round(i));
    },
    nextStation() {
      const at = dialAt();
      dialTo(at >= liveDial().length + stationsNow().length - 1 ? -1 : at + 1);
    },
    live: radioLive,
    get tension() {
      return tension;
    },
    set tension(v: number) {
      tension = clamp01(Number.isFinite(v) ? v : 0);
    },
    duck(on) {
      ducked = on;
    },
    get tracks() {
      return library.songs;
    },
    get track() {
      return songs.current;
    },
    addFiles(files) {
      // one batch after another, so that the same file dropped twice is still noticed
      const batch = queue.then(() => addSongs(files));
      queue = batch.catch((err: unknown) => g.warn("audio.addFiles", err));
      return batch;
    },
    get adding() {
      return adding;
    },
    removeTrack(id) {
      library.remove(id);
      listChanged();
    },
    clearTracks() {
      library.clear();
      listChanged();
    },
    playTrack(id) {
      tuneMine();
      songs.choose(id);
    },
    nextTrack() {
      tuneMine();
      songs.step(1);
    },
    prevTrack() {
      tuneMine();
      songs.step(-1);
    },
    get playing() {
      return station === MINE && !onAir.current && !songs.halted;
    },
    set playing(on: boolean) {
      if (on) tuneMine();
      else if (station === MINE && !onAir.current) songs.halted = true;
      tell();
    },
    get shuffle() {
      return songs.shuffle;
    },
    set shuffle(on: boolean) {
      g.save.data.stats.radioShuffle = on ? 1 : 0;
      g.save.commit();
      songs.setShuffle(on);
    },
    get trackTime() {
      return songs.position;
    },
    get trackBytes() {
      return library.bytes;
    },
    get tracksLoose() {
      return library.loose;
    },
    start() {
      room = g.canvas.closest<HTMLElement>(".dl-game");
      room?.addEventListener("dragover", onDragOver);
      room?.addEventListener("dragleave", onDragLeave);
      room?.addEventListener("drop", onDrop);
      // not waited for: the game must not start later because of a slow disk
      library.load().then(
        () => {
          if (disposed) return;
          listChanged();
          if (waiting && library.songs.length && !onAir.current) {
            // as it was left: nobody touched the dial, so nothing is announced with a sound
            station = MINE;
            g.events.emit("radio:change", { station: MY_MUSIC });
            if (wasInCar) g.ui.set({ radio: radioState() });
          }
          waiting = false;
        },
        (err: unknown) => g.warn("audio.library", err),
      );
      // a visit that has already been clicked on (the title screen's button) may start sound without waiting
      if (navigator.userActivation?.hasBeenActive) unlock();
    },
    update,
    dispose() {
      disposed = true;
      clearTimeout(hideTimer);
      for (const off of offs) off();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", onGesture, { capture: true });
      window.removeEventListener("keydown", onGesture, { capture: true });
      window.removeEventListener("touchend", onGesture, { capture: true });
      if (g.ui.get().radio) g.ui.set({ radio: null });
      if (room) {
        delete room.dataset.drop;
        room.removeEventListener("dragover", onDragOver);
        room.removeEventListener("dragleave", onDragLeave);
        room.removeEventListener("drop", onDrop);
      }
      songs.dispose();
      onAir.dispose();
      library.close();
      const L = live;
      live = null;
      if (!L) return;
      for (const src of L.loops) {
        src.stop();
        src.disconnect();
      }
      L.drive.dispose();
      L.air.dispose();
      L.music.dispose();
      for (const s of L.spots) {
        s.gain.disconnect();
        s.pan.disconnect();
        s.wet.disconnect();
      }
      L.tap?.disconnect();
      L.graph.dispose();
      void L.ctx.close().catch(() => undefined);
    },
  };

  if (g.debug) {
    // for tests, which have no ears: what the desk puts out right now, and the same voices rendered offline
    const time = new Float32Array(2048);
    const freq = new Float32Array(1024);
    api.probe = {
      level() {
        const L = live;
        if (!L || !L.tap) return null;
        L.tap.getFloatTimeDomainData(time);
        L.tap.getFloatFrequencyData(freq);
        let peak = 0;
        let sum = 0;
        for (let i = 0; i < time.length; i++) {
          peak = Math.max(peak, Math.abs(time[i]));
          sum += time[i] * time[i];
        }
        let top = 0;
        let all = 0;
        const hz = L.ctx.sampleRate / 2048;
        for (let i = 1; i < freq.length; i++) {
          const mag = Math.pow(10, freq[i] / 20);
          top += mag * i * hz;
          all += mag;
        }
        return { peak, rms: Math.sqrt(sum / time.length), centroid: all > 0 ? top / all : 0 };
      },
      state() {
        const L = live;
        return {
          context: L ? L.ctx.state : "none",
          time: L ? L.ctx.currentTime : 0,
          voices: L ? L.graph.kit.live : 0,
          mostVoices: L ? L.graph.kit.most : 0,
          missedVoices: L ? L.graph.kit.missed : 0,
          voiceLimit: L ? L.graph.kit.limit : 0,
          song: L ? L.music.id : null,
          bpm: L ? L.music.bpm : 0,
          steps: L ? L.music.steps : 0,
          station,
          dial: dialAt(),
          live: { station: onAir.current?.name ?? null, status: onAir.status, at: onAir.time, note: onAir.note, guide: onAir.guideState, presets: onAir.presets.length },
          mine: { sounding: songs.sounding, at: songs.position, halted: songs.halted, id: songs.current?.id ?? null },
          ducked,
          tension,
          musicGain: L ? L.graph.music.gain.value : 0,
          worldGain: L ? L.graph.world.gain.value : 0,
          masterGain: L ? L.graph.master.gain.value : 0,
        };
      },
      fire,
      offline: () => import("./audio/probe"),
      tags: readTags,
    };
  }

  return { audio: api };
};

export default factory;
