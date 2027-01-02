/**
 * Live internet radio for the site: the guide of stations (from this site's own route, /api/radio), one player, and a
 * small memory of what the listener chose.
 *
 * The stations are real broadcasters' own streams, found through the open directory Radio Browser. The browser talks to
 * this site and to the broadcaster it listens to, and to nobody else. Nothing about the listener is stored by the site:
 * the memory below lives in the listener's own browser.
 *
 * Plain TypeScript with no dependencies, so that the home page and the game can share it. It may be imported on the
 * server: nothing here touches the browser until a function is called.
 */

export interface RadioStation {
  /** the directory's own id for the station */
  id: string;
  name: string;
  /** the stream itself: always https, MP3 or AAC */
  url: string;
  /** the country's name in English, and its two letters */
  country: string;
  countryCode: string;
  /** the languages it broadcasts in, as written in the directory ("Hindi", "English"); may be empty */
  language: string[];
  /** a few words about what it plays */
  tags: string[];
  codec: "MP3" | "AAC";
  /** kbit/s */
  bitrate: number;
  favicon?: string;
  homepage?: string;
}

export interface RadioGuide {
  /** where the listener is, as far as is known */
  country: { code: string; name: string } | null;
  /** English pop and hits stations from anywhere, most listened first */
  english: RadioStation[];
  /** music stations of the listener's country, most listened first */
  local: RadioStation[];
  /** the directory could not be reached: the lists are empty for now */
  down?: true;
}

export type RadioStatus = "idle" | "connecting" | "playing" | "stalled" | "error";

export interface RadioState {
  status: RadioStatus;
  /** the station that plays, is being reached, or has just failed */
  station: RadioStation | null;
  /** with "error": it never started, it broke off, or the browser wants a tap or a key first */
  reason?: "timeout" | "failed" | "blocked";
}

export interface RadioPlayer {
  readonly state: RadioState;
  /** 0 to 1 */
  volume: number;
  /** seconds of the stream heard since it started */
  readonly time: number;
  /** Tunes in. The only call that opens a stream. */
  play(station: RadioStation): void;
  /** Goes quiet and lets the stream go. */
  stop(): void;
  /** Call from a tap or key press: some browsers only let a page start sound later if it asked once then. */
  prime(): void;
  /** Hears every change of state. Returns the way to stop listening. */
  subscribe(listener: (state: RadioState) => void): () => void;
  dispose(): void;
}

const GUIDE_ROUTE = "/api/radio";
const CLICK_ROUTE = "/api/radio/click";
/** How long a station may take to start, or to come back after it broke off. */
const PATIENCE = 8000;
/** The guide is kept this long in the tab's own storage. */
const GUIDE_LIFE = 60 * 60 * 1000;
const GUIDE_KEY = "radio:guide:";
const MEMORY_KEY = "radio:v1";

/** A tenth of a second of silence as a sound file, for asking the browser's leave to play at all. */
let silence = "";
function silentClip(): string {
  if (silence) return silence;
  const n = 800;
  const wav = new DataView(new ArrayBuffer(44 + n));
  const put = (at: number, word: string) => [...word].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  // a WAV header: one channel of 8-bit samples, 8000 a second
  put(0, "RIFF");
  wav.setUint32(4, 36 + n, true);
  put(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, 8000, true);
  wav.setUint32(28, 8000, true);
  wav.setUint16(32, 1, true);
  wav.setUint16(34, 8, true);
  put(36, "data");
  wav.setUint32(40, n, true);
  // 128 is the middle of an 8-bit sample: no sound
  for (let i = 0; i < n; i++) wav.setUint8(44 + i, 128);
  silence = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
  return silence;
}

/* ------------------------------------------------------------------ checks */

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const secure = (v: unknown) => (typeof v === "string" && v.length <= 300 && /^https:\/\//i.test(v) ? v : undefined);
const words = (v: unknown) => (Array.isArray(v) ? v.filter((w): w is string => typeof w === "string").slice(0, 6) : []);

/** Whatever came over the wire or out of storage, as a station: null when it is not one. */
function station(v: unknown): RadioStation | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const url = secure(o.url);
  const id = text(o.id, 64);
  const name = text(o.name, 80);
  if (!url || !id || !name) return null;
  const made: RadioStation = {
    id,
    name,
    url,
    country: text(o.country, 60),
    countryCode: text(o.countryCode, 2).toUpperCase(),
    language: words(o.language),
    tags: words(o.tags),
    codec: o.codec === "AAC" ? "AAC" : "MP3",
    bitrate: typeof o.bitrate === "number" && Number.isFinite(o.bitrate) ? o.bitrate : 0,
  };
  const favicon = secure(o.favicon);
  const homepage = secure(o.homepage);
  if (favicon) made.favicon = favicon;
  if (homepage) made.homepage = homepage;
  return made;
}
const stations = (v: unknown) => (Array.isArray(v) ? v.map(station).filter((s): s is RadioStation => s !== null) : []);
function guide(v: unknown): RadioGuide | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const c = o.country as Record<string, unknown> | null | undefined;
  const code = c && typeof c === "object" ? text(c.code, 2).toUpperCase() : "";
  const made: RadioGuide = { country: code.length === 2 ? { code, name: text(c?.name, 60) || code } : null, english: stations(o.english), local: stations(o.local) };
  if (o.down === true) made.down = true;
  return made;
}

/* ------------------------------------------------------------------- guide */

const guides = new Map<string, Promise<RadioGuide>>();

/** The two letters of the country in the browser's own language setting ("en-IN" gives "IN"): null when it has none. */
export function regionOfBrowser(): string | null {
  if (typeof navigator === "undefined") return null;
  const list = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of list) {
    try {
      const region = new Intl.Locale(tag).region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    } catch {
      // not a language tag: the next one
    }
  }
  // a language without a country ("de", "hi") still points at the country most of its speakers live in
  try {
    const guess = new Intl.Locale(list[0] ?? "").maximize().region;
    if (guess && /^[A-Z]{2}$/.test(guess)) return guess;
  } catch {
    // no guess
  }
  return null;
}

function kept(key: string): RadioGuide | null {
  try {
    const raw = sessionStorage.getItem(GUIDE_KEY + key);
    if (!raw) return null;
    const o = JSON.parse(raw) as { at?: number; guide?: unknown };
    if (typeof o.at !== "number" || Date.now() - o.at > GUIDE_LIFE) return null;
    const g = guide(o.guide);
    return g && g.english.length ? g : null;
  } catch {
    return null;
  }
}
function keep(key: string, g: RadioGuide) {
  try {
    sessionStorage.setItem(GUIDE_KEY + key, JSON.stringify({ at: Date.now(), guide: g }));
  } catch {
    // storage is blocked or full: the answer lives as long as the page
  }
}
async function ask(country: string | null, signal?: AbortSignal): Promise<RadioGuide> {
  const res = await fetch(country ? `${GUIDE_ROUTE}?country=${country}` : GUIDE_ROUTE, { signal, headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`radio guide: ${res.status}`);
  const g = guide(await res.json());
  if (!g) throw new Error("radio guide: not a guide");
  return g;
}

/**
 * The guide of stations. Without a country the site works it out where it is hosted (from the visitor's address, which
 * is neither kept nor passed on); where it cannot, the region of the browser's language setting is asked for instead.
 * Never rejects: a guide that could not be fetched comes back empty with `down` set, and is asked for again next time.
 */
export function loadRadioGuide(opts: { country?: string; signal?: AbortSignal } = {}): Promise<RadioGuide> {
  const want = opts.country && /^[A-Za-z]{2}$/.test(opts.country) ? opts.country.toUpperCase() : null;
  const key = want ?? "auto";
  const known = guides.get(key);
  if (known) return known;
  const fromTab = kept(key);
  if (fromTab) {
    const ready = Promise.resolve(fromTab);
    guides.set(key, ready);
    return ready;
  }
  const load = (async (): Promise<RadioGuide> => {
    try {
      let g = await ask(want, opts.signal);
      if (!want && !g.country && !g.down) {
        const region = regionOfBrowser();
        if (region) g = await ask(region, opts.signal);
      }
      if (g.down || !g.english.length) guides.delete(key);
      else keep(key, g);
      return g;
    } catch {
      guides.delete(key);
      return { country: null, english: [], local: [], down: true };
    }
  })();
  guides.set(key, load);
  return load;
}

/**
 * Tells the directory that a station was tuned in, which is how it ranks stations: it asks every player to. The call
 * goes through this site, so the listener's browser never meets the directory. Nothing comes back.
 */
export function reportRadioClick(id: string): void {
  if (typeof fetch === "undefined" || !/^[0-9a-f-]{36}$/i.test(id)) return;
  void fetch(`${CLICK_ROUTE}?id=${id}`, { method: "POST", keepalive: true }).catch(() => undefined);
}

/* ------------------------------------------------------------------ player */

/** Every player made here that may be sounding: starting one stops the others. */
const sounding = new Set<RadioPlayer>();

/**
 * One radio. The stream goes from the broadcaster straight to an audio element: it is never routed through Web Audio
 * (a stream from another site comes out silent there) and never asks for cross-origin access, which most stations refuse.
 */
export function createRadioPlayer(): RadioPlayer {
  let el: HTMLAudioElement | null = null;
  let state: RadioState = { status: "idle", station: null };
  let volume = 1;
  /** goes up with every play and stop, so that an answer that comes late is recognised as stale */
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let primed = false;
  let priming = false;
  let disposed = false;
  const listeners = new Set<(state: RadioState) => void>();

  const set = (next: RadioState) => {
    state = next;
    for (const l of [...listeners]) l(state);
  };
  const wait = (ms: number, then: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(then, ms);
  };
  /** Lets the stream go: an element that only pauses keeps its connection to the broadcaster open. */
  const release = () => {
    clearTimeout(timer);
    if (!el) return;
    el.pause();
    if (el.hasAttribute("src")) {
      el.removeAttribute("src");
      el.load();
    }
  };
  const fail = (reason: RadioState["reason"]) => {
    const failed = state.station;
    turn++;
    release();
    session(null);
    set({ status: "error", station: failed, reason });
  };
  /** The lock screen and the keyboard's media keys show the station, where the browser has them. */
  const session = (s: RadioStation | null) => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      // no picture: a station's icon would be fetched from yet another site, which would then know of the listener
      ms.metadata = s ? new MediaMetadata({ title: s.name, artist: s.country || "Live radio", album: "Live radio" }) : null;
      ms.playbackState = s ? "playing" : "none";
      ms.setActionHandler("pause", s ? () => api.stop() : null);
      ms.setActionHandler("stop", s ? () => api.stop() : null);
    } catch {
      // an older browser with half of it: the radio plays without
    }
  };

  function element() {
    if (el) return el;
    el = new Audio();
    el.preload = "none";
    el.volume = volume;
    el.addEventListener("playing", () => {
      if (priming || !state.station || state.status === "idle" || state.status === "error") return;
      clearTimeout(timer);
      if (state.status !== "playing") set({ status: "playing", station: state.station });
    });
    const starve = () => {
      if (priming || state.status !== "playing") return;
      const mine = turn;
      set({ status: "stalled", station: state.station });
      wait(PATIENCE, () => {
        if (mine === turn && state.status === "stalled") fail("timeout");
      });
    };
    el.addEventListener("waiting", starve);
    el.addEventListener("error", () => {
      if (!priming && (state.status === "connecting" || state.status === "playing" || state.status === "stalled")) fail("failed");
    });
    // a live stream has no end: one that ends has gone off air
    el.addEventListener("ended", () => {
      if (!priming && state.status !== "idle" && state.status !== "error") fail("failed");
    });
    return el;
  }

  const api: RadioPlayer = {
    get state() {
      return state;
    },
    get volume() {
      return volume;
    },
    set volume(v: number) {
      volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : volume;
      if (!el) return;
      el.volume = volume;
      // some phones let no page set the level: there, at least, nothing is nothing
      if (!priming) el.muted = volume === 0;
    },
    get time() {
      return el && state.status !== "idle" && state.status !== "error" ? el.currentTime : 0;
    },
    play(s) {
      if (disposed || typeof Audio === "undefined") return;
      for (const other of [...sounding]) if (other !== api) other.stop();
      sounding.add(api);
      const a = element();
      const mine = ++turn;
      priming = false;
      clearTimeout(timer);
      a.muted = volume === 0;
      a.volume = volume;
      a.src = s.url;
      set({ status: "connecting", station: s });
      session(s);
      wait(PATIENCE, () => {
        if (mine === turn && state.status === "connecting") fail("timeout");
      });
      a.play().then(
        () => {
          if (mine === turn) primed = true;
        },
        (err: unknown) => {
          if (mine !== turn) return;
          // the browser wants a tap or a key first; anything else is told by the element's own error
          if (err instanceof DOMException && err.name === "NotAllowedError") fail("blocked");
          else if (err instanceof DOMException && err.name === "NotSupportedError") fail("failed");
        },
      );
    },
    stop() {
      sounding.delete(api);
      if (state.status === "idle" && !priming) return;
      turn++;
      priming = false;
      release();
      session(null);
      if (state.status !== "idle") set({ status: "idle", station: null });
    },
    prime() {
      if (disposed || primed || priming || typeof Audio === "undefined" || state.status === "connecting" || state.status === "playing" || state.status === "stalled") return;
      const a = element();
      const mine = ++turn;
      priming = true;
      a.muted = true;
      a.src = silentClip();
      const done = (ok: boolean) => {
        if (mine !== turn) return;
        priming = false;
        primed = ok;
        release();
        a.muted = volume === 0;
      };
      a.play().then(
        () => done(true),
        () => done(false),
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      if (disposed) return;
      api.stop();
      disposed = true;
      listeners.clear();
      el = null;
    },
  };
  return api;
}

/* ------------------------------------------------------------------ memory */

interface Memory {
  last: RadioStation | null;
  starred: RadioStation[];
  volume: number;
  /** the country the listener picked by hand, in two letters */
  region: string | null;
}
const MOST_STARS = 12;

function recall(): Memory {
  const blank: Memory = { last: null, starred: [], volume: 0.8, region: null };
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    if (!raw) return blank;
    const o = JSON.parse(raw) as Record<string, unknown>;
    return {
      last: station(o.last),
      starred: stations(o.starred).slice(0, MOST_STARS),
      volume: typeof o.volume === "number" && o.volume >= 0 && o.volume <= 1 ? o.volume : blank.volume,
      region: typeof o.region === "string" && /^[A-Z]{2}$/.test(o.region) ? o.region : null,
    };
  } catch {
    // storage is blocked, or holds something else
    return blank;
  }
}
function remember(change: Partial<Memory>) {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify({ ...recall(), ...change }));
  } catch {
    // storage is blocked: the choice lasts as long as whoever holds it
  }
}

/**
 * What the listener chose, kept in their own browser and shared by every radio on the site. Whole stations are kept, not
 * ids, so that a starred station still plays when it is no longer in the guide. Everything works, and forgets, when
 * storage is blocked.
 */
export const radioMemory = {
  /** the station last listened to */
  last: (): RadioStation | null => recall().last,
  setLast: (s: RadioStation | null): void => remember({ last: s }),
  starred: (): RadioStation[] => recall().starred,
  /** Stars a station, or takes its star away. Returns the new list, newest last. */
  toggleStar(s: RadioStation): RadioStation[] {
    const now = recall().starred;
    const next = now.some((x) => x.id === s.id) ? now.filter((x) => x.id !== s.id) : [...now, s].slice(-MOST_STARS);
    remember({ starred: next });
    return next;
  },
  /** 0 to 1; 0.8 until the listener has chosen */
  volume: (): number => recall().volume,
  setVolume: (v: number): void => remember({ volume: Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.8)) }),
  /** the country the listener chose in a picker (pass it to loadRadioGuide): null until they have */
  region: (): string | null => recall().region,
  setRegion: (code: string | null): void => remember({ region: code && /^[A-Za-z]{2}$/.test(code) ? code.toUpperCase() : null }),
};
