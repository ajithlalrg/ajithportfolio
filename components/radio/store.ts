/**
 * The home page's radio: one for the whole visit. It is made when the bar's button is first pressed and then lives
 * in this module, so it plays on while the visitor scrolls and moves between the site's pages, and the panel of each
 * page draws the same radio. It opens no stream by itself: only `choose`, `toggle` and `step` do, and they are called
 * from a press or a key.
 */
import {
  createRadioPlayer,
  loadRadioGuide,
  radioMemory,
  reportRadioClick,
  type RadioGuide,
  type RadioPlayer,
  type RadioState,
  type RadioStation,
  type RadioStatus,
} from "@/lib/radio";
import { radioGlance } from "./bridge";

export type Dial = "english" | "local" | "starred";

export interface RadioView {
  /** null until the first answer */
  guide: RadioGuide | null;
  loading: boolean;
  /** the station on the dial: playing, or ready to */
  station: RadioStation | null;
  status: RadioStatus;
  /** which list is shown, and which language of the local one ("" for all) */
  dial: Dial;
  tongue: string;
  starred: RadioStation[];
  /** 0 to 1 */
  volume: number;
  /** what the listener should know: a station went off air, the browser held the sound back */
  note: string;
  /** the country the listener picked by hand, in two letters: null for the one they are in */
  region: string | null;
}

/** After this many stations in a row that do not answer, the radio stops trying. */
const MOST_MISSES = 3;

let view: RadioView = {
  guide: null,
  loading: false,
  station: radioMemory.last(),
  status: "idle",
  dial: "english",
  tongue: "",
  starred: radioMemory.starred(),
  volume: radioMemory.volume(),
  note: "",
  region: radioMemory.region(),
};
const ears = new Set<() => void>();
let player: RadioPlayer | null = null;
let misses = 0;
/** the station whose tuning-in the directory has been told of */
let counted = "";
let asked = 0;

const sounding = (s: RadioStatus) => s === "connecting" || s === "playing" || s === "stalled";

/** What the radio says by itself (a station went off air) gives the line back to the station after a while. */
const NOTE_LIFE = 15000;
let fading: ReturnType<typeof setTimeout> | undefined;

function set(change: Partial<RadioView>) {
  if (change.note !== undefined && change.note !== view.note) {
    clearTimeout(fading);
    if (change.note) fading = setTimeout(() => set({ note: "" }), NOTE_LIFE);
  }
  view = { ...view, ...change };
  radioGlance.set({ on: sounding(view.status), live: view.status === "playing", name: view.station?.name ?? "" });
  for (const hear of [...ears]) hear();
}

/** The stations of the list that is shown. */
export function shown(v: RadioView): RadioStation[] {
  if (v.dial === "starred") return v.starred;
  if (!v.guide) return [];
  if (v.dial === "english") return v.guide.english;
  return v.tongue ? v.guide.local.filter((s) => s.language.includes(v.tongue)) : v.guide.local;
}

/** The station `by` places after this one in the list that is shown, going round at its ends. */
function beside(from: RadioStation | null, by: 1 | -1): RadioStation | null {
  const list = shown(view);
  if (!list.length) return null;
  const at = from ? list.findIndex((s) => s.id === from.id) : -1;
  return list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length];
}

function hear(state: RadioState) {
  if (state.status !== "error") {
    if (state.status === "playing") {
      misses = 0;
      if (state.station && counted !== state.station.id) {
        counted = state.station.id;
        reportRadioClick(state.station.id);
      }
    }
    set({ status: state.status });
    return;
  }
  if (state.reason === "blocked") {
    set({ status: "idle", note: "Your browser held the sound back. Press play once more." });
    return;
  }
  const lost = state.station;
  // (a long name would push the message off its two lines)
  const name = lost ? (lost.name.length > 30 ? `${lost.name.slice(0, 28).trim()}…` : lost.name) : "That station";
  const next = beside(lost, 1);
  misses++;
  if (misses >= MOST_MISSES || !next || next.id === lost?.id) {
    const many = misses >= MOST_MISSES;
    misses = 0;
    set({
      status: "idle",
      note: many
        ? `${name} is off air too. ${MOST_MISSES} in a row did not answer: check your connection.`
        : `${name} is off air right now. Choose another station.`,
    });
    return;
  }
  set({ station: next, note: `${name} is off air right now. Moved on to the next station.` });
  tune(next);
}

function tune(station: RadioStation) {
  if (!player) {
    player = createRadioPlayer();
    player.subscribe(hear);
  }
  player.volume = view.volume;
  radioMemory.setLast(station);
  player.play(station);
}

function load() {
  const mine = ++asked;
  const region = view.region;
  set({ loading: true });
  void loadRadioGuide(region ? { country: region } : {}).then((guide) => {
    if (mine !== asked) return;
    const station = view.station ?? guide.english[0] ?? guide.local[0] ?? null;
    const local = !!station && guide.local.some((s) => s.id === station.id);
    set({ guide, loading: false, station, tongue: "", dial: view.guide ? view.dial : local ? "local" : view.dial });
  });
}

radioGlance.onHalt(() => player?.stop());

export const radio = {
  get: () => view,
  subscribe(listener: () => void) {
    ears.add(listener);
    return () => {
      ears.delete(listener);
    };
  },
  /** The panel is up: the guide is fetched if it is not here yet, or was not reached last time. */
  open() {
    if (!view.loading && (!view.guide || view.guide.down)) load();
  },
  retry: load,
  /** Tunes in to a station of a list. */
  choose(station: RadioStation) {
    misses = 0;
    set({ station, note: "" });
    tune(station);
  },
  /** Play, or stop. */
  toggle() {
    misses = 0;
    if (sounding(view.status)) {
      set({ note: "" });
      player?.stop();
    } else if (view.station) {
      set({ note: "" });
      tune(view.station);
    }
  },
  /** The next or the previous station of the list that is shown. It plays if the radio is playing. */
  step(by: 1 | -1) {
    const station = beside(view.station, by);
    if (!station) return;
    misses = 0;
    set({ station, note: "" });
    if (sounding(view.status)) tune(station);
  },
  setVolume(volume: number) {
    const v = Math.min(1, Math.max(0, volume));
    if (player) player.volume = v;
    radioMemory.setVolume(v);
    set({ volume: v });
  },
  star(station: RadioStation) {
    set({ starred: radioMemory.toggleStar(station) });
  },
  setDial(dial: Dial) {
    set({ dial });
  },
  setTongue(tongue: string) {
    set({ tongue });
  },
  /** Another country's stations; null for the one the visitor is in. */
  setCountry(code: string | null) {
    radioMemory.setRegion(code);
    set({ region: code, dial: "local" });
    load();
  },
};

/** Some phones let no page set the level of its sound: there the slider would do nothing. */
let levelSet: boolean | null = null;
export function canSetVolume(): boolean {
  if (levelSet === null) {
    try {
      const probe = new Audio();
      probe.volume = 0.5;
      levelSet = probe.volume === 0.5;
    } catch {
      levelSet = false;
    }
  }
  return levelSet;
}
