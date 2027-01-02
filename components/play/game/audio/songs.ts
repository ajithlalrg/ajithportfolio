/**
 * The player's own station: plays the songs of the library one after another through the music channel of the desk, so
 * the volume setting, the ducking and the fanfares treat it like any other station.
 *
 * The browser streams each file by itself (an audio element), because a long song written out in memory would weigh ten
 * times its file. Nothing here knows about the game: audio.ts says each frame whether the station is to be heard.
 */
import type { Library, SongInfo } from "./library";

/** Finished songs are mixed far louder than the game's own stations: this brings them to about the same level. */
const TRIM = 0.6;
/** Long enough not to click, short enough to feel immediate. */
const FADE = 0.03;

export interface Songs {
  readonly current: SongInfo | null;
  readonly shuffle: boolean;
  /** the player has pressed pause */
  halted: boolean;
  /** seconds into the song */
  readonly position: number;
  /** how long the song is, as far as is known */
  readonly length: number;
  readonly sounding: boolean;
  attach(ctx: AudioContext, out: AudioNode): void;
  /** Every frame: is the station to be heard? Anything else pauses it where it is. */
  frame(heard: boolean): void;
  /** Stops at once, for a page that is being hidden: no frame will come to do it. */
  rest(): void;
  /** Called from a tap or key press: browsers that refused to start sound allow it then. */
  nudge(): void;
  choose(id: string): void;
  step(by: 1 | -1): void;
  setShuffle(on: boolean): void;
  /** The library has changed: songs that are gone leave the running order, new ones join it. */
  sync(): void;
  dispose(): void;
}

export function createSongs(lib: Library, opts: { shuffle: boolean; changed(): void; broken(song: SongInfo): void; lost(song: SongInfo): void }): Songs {
  let el: HTMLAudioElement | null = null;
  let source: MediaElementAudioSourceNode | null = null;
  let gain: GainNode | null = null;
  let ctx: AudioContext | null = null;
  let url = "";
  let order: string[] = [];
  let current: string | null = null;
  /** the song the audio element holds: it is only fetched once it is to be heard */
  let loaded: string | null = null;
  let ticket = 0;
  let going = false;
  let blocked = false;
  let misses = 0;
  let stopTimer = 0;
  let shuffle = opts.shuffle;
  let disposed = false;

  const find = (id: string | null) => (id ? (lib.songs.find((s) => s.id === id) ?? null) : null);
  const mix = (ids: string[]) => {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  };
  /** A new running order. Shuffled, it starts with the song that is playing, so that every other one comes before it returns. */
  const deal = () => {
    const ids = lib.songs.map((s) => s.id);
    order = shuffle ? [...ids.filter((id) => id === current), ...mix(ids.filter((id) => id !== current))] : ids;
  };
  const fade = (to: number) => {
    if (gain && ctx) gain.gain.setTargetAtTime(to, ctx.currentTime, FADE);
  };
  const release = () => {
    loaded = null;
    if (url) URL.revokeObjectURL(url);
    url = "";
  };

  function start() {
    if (!el) return;
    fade(TRIM);
    el.play().then(
      () => {
        blocked = false;
      },
      (err: unknown) => {
        // refused until the next tap or key. Anything else is a newer song taking over, or reported as an error below
        if (err instanceof DOMException && err.name === "NotAllowedError") blocked = true;
      },
    );
  }
  async function fetchSong() {
    const mine = ++ticket;
    const song = find(current);
    if (!song || !el) return;
    let blob: Blob | null = null;
    try {
      blob = await lib.file(song.id);
    } catch {
      // the store is in trouble: the same to us as a file that is gone
    }
    if (mine !== ticket || disposed || !el) return;
    if (!blob) {
      opts.lost(song);
      return;
    }
    release();
    url = URL.createObjectURL(blob);
    loaded = song.id;
    el.src = url;
    if (going) start();
  }
  /** Makes a song the one that plays, from its beginning. */
  function cue(id: string | null) {
    const same = id !== null && id === current && id === loaded;
    current = id;
    opts.changed();
    if (same && el) {
      el.currentTime = 0;
      if (going) start();
      return;
    }
    if (loaded !== null) fade(0);
    // while it is not to be heard, the file is left alone: frame() fetches it
    if (going) void fetchSong();
  }
  function step(by: 1 | -1) {
    if (!order.length) return;
    const at = current ? order.indexOf(current) : -1;
    if (shuffle && by === 1 && at === order.length - 1 && order.length > 1) {
      deal();
      return cue(order[1]);
    }
    cue(order[(at + by + order.length * 2) % order.length]);
  }

  const onEnded = () => {
    misses = 0;
    if (going) step(1);
  };
  const onError = () => {
    const song = find(loaded);
    if (!song) return;
    opts.broken(song);
    // a list of nothing but broken files must come to rest
    if (++misses >= order.length) {
      api.halted = true;
      opts.changed();
    } else step(1);
  };
  /** Headphones pulled out, or the browser's own controls: a pause that did not come from here counts as the player's. */
  const onPause = () => {
    if (!going || !el || !el.paused || el.ended || el.error || loaded !== current) return;
    api.halted = true;
    opts.changed();
  };

  const api: Songs = {
    get current() {
      return find(current);
    },
    get shuffle() {
      return shuffle;
    },
    halted: false,
    get position() {
      return el && loaded === current ? el.currentTime : 0;
    },
    get length() {
      const known = find(current)?.seconds ?? 0;
      return known || (el && loaded === current && Number.isFinite(el.duration) ? el.duration : 0);
    },
    get sounding() {
      return going && el !== null && !el.paused && loaded === current;
    },
    attach(context, out) {
      ctx = context;
      el = new Audio();
      el.preload = "auto";
      el.addEventListener("ended", onEnded);
      el.addEventListener("error", onError);
      el.addEventListener("pause", onPause);
      gain = context.createGain();
      gain.gain.value = 0;
      source = context.createMediaElementSource(el);
      source.connect(gain).connect(out);
    },
    frame(heard) {
      const go = heard && !api.halted && order.length > 0 && el !== null;
      if (go === going) return;
      going = go;
      clearTimeout(stopTimer);
      if (!go) {
        fade(0);
        stopTimer = window.setTimeout(() => el?.pause(), FADE * 5000);
      } else if (!current) cue(order[0]);
      else if (loaded !== current) void fetchSong();
      else start();
    },
    rest() {
      going = false;
      clearTimeout(stopTimer);
      fade(0);
      el?.pause();
    },
    nudge() {
      if (blocked && going && loaded === current) start();
    },
    choose(id) {
      if (find(id)) cue(id);
    },
    step,
    setShuffle(on) {
      shuffle = on;
      deal();
      opts.changed();
    },
    sync() {
      const at = current ? order.indexOf(current) : -1;
      const ids = new Set(lib.songs.map((s) => s.id));
      // what would have come after the song that has gone
      const after = at >= 0 ? [...order.slice(at + 1), ...order.slice(0, at)].find((id) => ids.has(id)) : undefined;
      if (shuffle) {
        order = order.filter((id) => ids.has(id));
        const known = new Set(order);
        const from = current ? order.indexOf(current) + 1 : 0;
        for (const s of lib.songs) if (!known.has(s.id)) order.splice(from + Math.floor(Math.random() * (order.length - from + 1)), 0, s.id);
      } else deal();
      if (current && !ids.has(current)) {
        ticket++;
        el?.pause();
        if (el) el.removeAttribute("src");
        release();
        if (after) return cue(after);
        current = null;
        going = false;
      }
      opts.changed();
    },
    dispose() {
      disposed = true;
      going = false;
      clearTimeout(stopTimer);
      if (el) {
        el.removeEventListener("ended", onEnded);
        el.removeEventListener("error", onError);
        el.removeEventListener("pause", onPause);
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      release();
      source?.disconnect();
      gain?.disconnect();
      el = null;
      source = gain = null;
      ctx = null;
    },
  };
  return api;
}

/**
 * Asks the browser whether it can play a file, and how long it is: null when it cannot. Only the start of the file is
 * read. A browser that will not say in time gets the benefit of the doubt.
 */
export function measure(file: Blob): Promise<number | null> {
  return new Promise((done) => {
    const probe = new Audio();
    const url = URL.createObjectURL(file);
    const give = (seconds: number | null) => {
      clearTimeout(timer);
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute("src");
      probe.load();
      URL.revokeObjectURL(url);
      done(seconds);
    };
    const timer = setTimeout(() => give(0), 8000);
    probe.onloadedmetadata = () => give(Number.isFinite(probe.duration) ? probe.duration : 0);
    probe.onerror = () => give(null);
    probe.preload = "metadata";
    probe.src = url;
  });
}
