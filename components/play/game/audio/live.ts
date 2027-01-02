/**
 * Live radio in the game: real stations from the internet, on the same dial as the city's own.
 *
 * A stream from a broadcaster cannot pass through the game's mixing desk (a browser hands a page no samples of a stream
 * from another site), so it plays through an audio element of its own and this file does by hand what the desk does for
 * the other stations: the level, the fades, and stepping aside. Nothing here knows about the game: audio.ts says each
 * frame whether the radio is to be heard and how loud, and is told when something changes.
 */
import { createRadioPlayer, loadRadioGuide, radioMemory, reportRadioClick, type RadioGuide, type RadioStation, type RadioStatus } from "@/lib/radio";

/** Broadcast sound is mastered far louder than the game's own stations: this brings it to about the same level. */
const TRIM = 0.5;
/** Fading in and out, in seconds. */
const FADE = 0.33;
/** How long a stream is kept, unheard, after Kit steps out: hopping from car to car does not tune in again. */
const LINGER = 20;
/** How many stations in a row may fail before the radio stops trying for now. */
const TRIES = 3;
/** What the player reads while a station is tuned and the sound is turned all the way down: no stream is opened then. */
const MUTED = "The volume is at 0: turn it up to hear the station.";
/** How many of each list the dial steps through when nothing is starred. */
const EACH = 5;

export interface LiveOpts {
  /** a test that starts from nothing: nothing is read from or written to the browser's storage, and no click is reported */
  quiet: boolean;
  /** does this player's radio start on a live station? */
  wanted: boolean;
  /** Something changed that the screens show. */
  changed(): void;
  /** A station was tuned in without the player asking: the first one, or the next after one that failed. */
  moved(to: RadioStation): void;
  /** Live radio has given up for now: the city's own stations must take over. `why` is for the player to read. */
  gaveUp(why: string): void;
  /** The listener stopped the radio from outside the game: the keyboard's media keys, a headset, the lock screen. */
  halted(): void;
  /** A line for the player. */
  say(text: string): void;
}

export interface Live {
  readonly guide: RadioGuide | null;
  readonly guideState: "loading" | "ready" | "down";
  readonly presets: readonly RadioStation[];
  readonly starred: readonly RadioStation[];
  readonly current: RadioStation | null;
  readonly status: RadioStatus;
  /** why live radio is not playing, for the player: empty when all is well */
  readonly note: string;
  /** seconds since the station was tuned in and has not played yet: 0 once it plays */
  readonly waited: number;
  /** seconds of the stream heard */
  readonly time: number;
  /** Tunes in, or with null lets the station go. */
  tune(station: RadioStation | null): void;
  star(station: RadioStation): void;
  /** Asks for the guide of a country by its two letters, or with "" for the one the listener is in. */
  region(code: string): void;
  /** Every frame: is the radio to be heard, and how loud (0 to 1)? */
  frame(heard: boolean, level: number): void;
  /** Stops at once, for a page that is being hidden: no frame will come to do it. */
  rest(): void;
  /** Called from a tap or key press: browsers that refused to start sound allow it then. */
  nudge(): void;
  dispose(): void;
}

export function createLive(opts: LiveOpts): Live {
  const player = createRadioPlayer();
  const keep = !opts.quiet;
  let guide: RadioGuide | null = null;
  let guideState: "loading" | "ready" | "down" = "loading";
  let starred: RadioStation[] = keep ? radioMemory.starred() : [];
  let presets: RadioStation[] = starred;
  let current: RadioStation | null = opts.wanted && keep ? radioMemory.last() : null;
  /** a first station is still owed: the guide had not arrived when the radio wanted one */
  let owed = opts.wanted && !current;
  let note = owed ? "Looking for live stations." : "";
  /** the browser wants a tap or a key before it plays anything */
  let blocked = false;
  /** a station is tuned and would be heard, but the volume is at nothing */
  let muted = false;
  let failures = 0;
  const dead = new Set<string>();
  const reported = new Set<string>();
  let fade = 0;
  let unheard = 0;
  let waited = 0;
  let last = 0;
  let ask = 0;
  let disposed = false;
  /** true while this file itself lets a stream go, to tell that apart from the listener's own pause key */
  let ours = false;
  const halt = () => {
    ours = true;
    player.stop();
    ours = false;
  };

  const deal = () => {
    presets = starred.length ? starred : guide ? [...guide.english.slice(0, EACH), ...guide.local.slice(0, EACH)] : [];
  };
  /** The next station worth trying after one that failed: down the presets, then down the whole guide. */
  function after(failed: RadioStation): RadioStation | null {
    const all = [...presets, ...(guide?.english ?? []), ...(guide?.local ?? [])];
    const from = all.findIndex((s) => s.id === failed.id);
    for (let i = 1; i <= all.length; i++) {
      const s = all[(from + i + all.length) % all.length];
      if (s.id !== failed.id && !dead.has(s.id)) return s;
    }
    return null;
  }

  const off = player.subscribe((state) => {
    if (disposed) return;
    const s = state.station;
    if (state.status === "idle" && !ours && current) {
      current = null;
      opts.halted();
    } else if (state.status === "playing" && s) {
      failures = 0;
      blocked = false;
      note = "";
      if (keep && !reported.has(s.id)) {
        reported.add(s.id);
        reportRadioClick(s.id);
      }
    } else if (state.status === "error" && s && current && s.id === current.id) {
      if (state.reason === "blocked") {
        // not the station's fault: it is tried again at the next tap or key
        blocked = true;
        note = "Press any key to start the radio.";
      } else {
        dead.add(s.id);
        failures++;
        const next = failures < TRIES ? after(s) : null;
        if (next) {
          opts.say(`${s.name} is off air. Trying ${next.name}.`);
          current = next;
          waited = 0;
          opts.moved(next);
        } else {
          current = null;
          failures = 0;
          note = `${s.name} is off air, and so were the stations after it.`;
          opts.gaveUp(note);
        }
      }
    }
    opts.changed();
  });

  function arrived(g: RadioGuide, mine: number) {
    if (disposed || mine !== ask) return;
    if (g.down || (!g.english.length && !g.local.length)) {
      guideState = "down";
      // the stations of an earlier answer are still good
      if (owed) {
        owed = false;
        note = "Live radio is out of reach right now.";
        opts.gaveUp(note);
      }
    } else {
      guide = g;
      guideState = "ready";
      deal();
      if (owed) {
        owed = false;
        const first = presets[0];
        if (first) {
          note = "";
          current = first;
          waited = 0;
          opts.moved(first);
        }
      }
    }
    opts.changed();
  }
  function fetchGuide(country?: string) {
    const mine = ++ask;
    guideState = "loading";
    void loadRadioGuide(country ? { country } : {}).then((g) => arrived(g, mine));
  }
  fetchGuide((keep && radioMemory.region()) || undefined);

  return {
    get guide() {
      return guide;
    },
    get guideState() {
      return guideState;
    },
    get presets() {
      return presets;
    },
    get starred() {
      return starred;
    },
    get current() {
      return current;
    },
    get status() {
      return current ? player.state.status : "idle";
    },
    get note() {
      return muted && current ? MUTED : note;
    },
    get waited() {
      return waited;
    },
    get time() {
      return player.time;
    },
    tune(s) {
      owed = false;
      failures = 0;
      if (s) note = "";
      if (s?.id === current?.id) return;
      current = s;
      waited = 0;
      // the stream of the station before is let go; the next frame that wants to hear the new one opens it
      halt();
      fade = 0;
      if (s && keep) radioMemory.setLast(s);
      opts.changed();
    },
    star(s) {
      if (keep) starred = radioMemory.toggleStar(s);
      else starred = starred.some((x) => x.id === s.id) ? starred.filter((x) => x.id !== s.id) : [...starred, s];
      deal();
      opts.changed();
    },
    region(code) {
      if (code && !/^[A-Za-z]{2}$/.test(code)) return;
      if (keep) radioMemory.setRegion(code || null);
      fetchGuide(code ? code.toUpperCase() : undefined);
      opts.changed();
    },
    frame(heard, level) {
      const now = performance.now();
      // real seconds: the radio plays on while the game stands still
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const want = heard && current !== null && level > 0.002;
      const silent = heard && current !== null && !want;
      if (silent !== muted) {
        // otherwise the station says it is tuning in for as long as the volume stays down
        muted = silent;
        opts.changed();
      }
      const status = player.state.status;
      if (want && current) {
        unheard = 0;
        if (status !== "playing") waited += dt;
        else waited = 0;
        const tuned = player.state.station?.id === current.id;
        if (!blocked && (status === "idle" || status === "error" || !tuned)) player.play(current);
      } else {
        unheard += dt;
        if (status !== "idle" && (unheard > LINGER || !current || status === "error")) halt();
      }
      const to = want && status === "playing" ? 1 : 0;
      fade = to > fade ? Math.min(to, fade + dt / FADE) : Math.max(to, fade - dt / FADE);
      player.volume = Math.min(1, level * TRIM) * fade;
    },
    rest() {
      fade = 0;
      last = 0;
      player.volume = 0;
      halt();
    },
    nudge() {
      if (blocked) {
        blocked = false;
        if (note.startsWith("Press")) note = "";
      } else player.prime();
    },
    dispose() {
      disposed = true;
      ask++;
      off();
      ours = true;
      player.dispose();
    },
  };
}
