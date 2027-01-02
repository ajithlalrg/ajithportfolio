/** The small services every module leans on: events, the UI store, the save file, map blips, prompts, GPS, notes and money. */
import { DEFAULT_SETTINGS, SAVE_KEY, SAVE_VERSION } from "./config";
import type {
  BannerKind,
  Blip,
  BlipsApi,
  Events,
  Game,
  GameContent,
  GameEvents,
  Interactable,
  InteractApi,
  NavApi,
  NotesApi,
  NoteState,
  SaveApi,
  SaveData,
  UiFast,
  UiState,
  UiStore,
  Vec2,
  WalletApi,
} from "./types";

export function createEvents(warn: (where: string, err: unknown) => void): Events {
  const lists = new Map<string, Set<(e: never) => void>>();
  return {
    on(type, fn) {
      let set = lists.get(type);
      if (!set) lists.set(type, (set = new Set()));
      set.add(fn as (e: never) => void);
      return () => void set.delete(fn as (e: never) => void);
    },
    emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]) {
      const set = lists.get(type);
      if (!set) return;
      for (const fn of [...set]) {
        try {
          (fn as (e: GameEvents[K]) => void)(e);
        } catch (err) {
          warn(`event ${type}`, err);
        }
      }
    },
  };
}

const firstState = (): UiState => ({
  screen: "title",
  loading: { progress: 0, label: "" },
  device: "keyboard",
  mode: "foot",
  vehicleName: null,
  objective: null,
  progress: null,
  timer: null,
  prompt: null,
  subtitle: null,
  banner: null,
  card: null,
  cinematic: false,
  fail: null,
  toasts: [],
  heat: 0,
  cash: 0,
  clock: "21:00",
  district: "",
  weather: "clear",
  radio: null,
  weapon: null,
  boss: null,
  phone: { app: "home" },
  messages: [],
  rank: "Trainee",
  missions: [],
  notes: [],
  collect: [],
  stats: [],
  garage: [],
  settings: DEFAULT_SETTINGS,
  completion: 0,
  fps: 0,
  error: null,
});

/** Made by the page before the game loads, so the first screen can draw at once. */
export function createUi(): UiStore {
  let state = firstState();
  let next = 1;
  const subs = new Set<() => void>();
  const fast: UiFast = { speed: 0, rpm: 0, gear: 1, boost: 1, health: 100, armor: 0, damage: 0, heat: 0, timer: 0, x: 0, z: 0, heading: 0, camYaw: 0, hurt: 0, weaponHeat: 0, fuel: 1 };
  const set = (patch: Partial<UiState>) => {
    state = { ...state, ...patch };
    for (const fn of [...subs]) fn();
  };
  return {
    get: () => state,
    set,
    subscribe(fn) {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    fast,
    banner(kind: BannerKind, title, sub, seconds = 3.2) {
      const id = next++;
      set({ banner: { kind, title, sub, id } });
      setTimeout(() => state.banner?.id === id && set({ banner: null }), seconds * 1000);
    },
    toast(text, icon, seconds = 3.5) {
      const id = next++;
      set({ toasts: [...state.toasts.slice(-3), { id, text, icon }] });
      setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), seconds * 1000);
    },
    subtitle(speaker, text, seconds = 1.4 + text.length * 0.05) {
      const id = next++;
      set({ subtitle: { speaker, text, id }, messages: [...state.messages.slice(-29), { id, from: speaker, text }] });
      return new Promise((done) =>
        setTimeout(() => {
          if (state.subtitle?.id === id) set({ subtitle: null });
          done();
        }, seconds * 1000),
      );
    },
  };
}

const freshSave = (): SaveData => ({
  version: SAVE_VERSION,
  missionsDone: [],
  notes: [],
  collected: {},
  cash: 0,
  owned: [],
  upgrades: {},
  stats: {},
  settings: { ...DEFAULT_SETTINGS },
  at: null,
  hour: 18.6,
});

/** fresh: start from nothing and leave the stored game alone (the address option ?fresh, for tests). */
export function createSave(fresh = false): SaveApi {
  let data = freshSave();
  try {
    const raw = fresh ? null : localStorage.getItem(SAVE_KEY);
    const old = raw ? (JSON.parse(raw) as Partial<SaveData>) : null;
    if (old && old.version === SAVE_VERSION) data = { ...data, ...old, settings: { ...DEFAULT_SETTINGS, ...old.settings } };
  } catch {
    // a blocked or broken store: the game still plays, it just does not remember
  }
  let timer = 0;
  const write = () => {
    if (fresh) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(api.data));
    } catch {
      // as above
    }
  };
  const api: SaveApi = {
    data,
    commit() {
      clearTimeout(timer);
      timer = window.setTimeout(write, 400);
    },
    reset() {
      api.data = { ...freshSave(), settings: api.data.settings };
      write();
    },
    stat(name, add = 0) {
      const v = (api.data.stats[name] ?? 0) + add;
      if (add) {
        api.data.stats[name] = v;
        api.commit();
      }
      return v;
    },
  };
  return api;
}

/** How many lines of what was said are kept, in the phone and in the save. */
const KEPT = 30;

/**
 * Keeps the phone's messages over a reload: they are put back from the save at the start, and every new line goes
 * into it. Returns what ends it. A new game starts with an empty phone.
 */
export function keepMessages(ui: UiStore, save: SaveApi): () => void {
  let data = save.data;
  const old = (Array.isArray(data.messages) ? data.messages : []).filter((m) => m && typeof m.from === "string" && typeof m.text === "string").slice(-KEPT);
  // below every id the store gives out, so that none of them counts as new
  if (old.length) ui.set({ messages: old.map((m, i) => ({ id: i - old.length, from: m.from, text: m.text })) });
  let seen = ui.get().messages;
  return ui.subscribe(() => {
    const now = ui.get().messages;
    if (save.data !== data) {
      // the save was wiped for a new game: what was said in the old one goes with it
      data = save.data;
      if (now.length && now === seen) {
        seen = [];
        ui.set({ messages: seen });
        return;
      }
    }
    if (now === seen) return;
    seen = now;
    data.messages = now.slice(-KEPT).map((m) => ({ from: m.from, text: m.text }));
    save.commit();
  });
}

export function createBlips(): BlipsApi {
  const all: Blip[] = [];
  return {
    all,
    add(b) {
      const blip: Blip = {
        ...b,
        remove() {
          const i = all.indexOf(blip);
          if (i >= 0) all.splice(i, 1);
        },
      };
      all.push(blip);
      return blip;
    },
  };
}

export function createInteract(g: Game): InteractApi {
  const fixed: Interactable[] = [];
  let offers: { label: string; onUse: () => void; priority: number }[] = [];
  let shown = "";
  let shownOn: Game["input"]["device"] | "" = "";
  return {
    add(i) {
      fixed.push(i);
      return () => {
        const at = fixed.indexOf(i);
        if (at >= 0) fixed.splice(at, 1);
      };
    },
    offer(label, onUse, priority = 0) {
      offers.push({ label, onUse, priority });
    },
    /** Runs at the end of each frame: the best offer gets the prompt and the key. */
    update() {
      const p = g.player.pos;
      const mode = g.player.mode;
      let best: { label: string; onUse: () => void } | null = null;
      let bestScore = -Infinity;
      for (const o of offers) {
        if (o.priority > bestScore) {
          bestScore = o.priority;
          best = o;
        }
      }
      for (const i of fixed) {
        if (i.mode && i.mode !== "any" && i.mode !== mode) continue;
        const d = Math.hypot(i.x - p.x, i.z - p.z);
        if (d > i.radius || (i.when && !i.when())) continue;
        // among equals the nearer one wins
        const score = (i.priority ?? 0) + 0.5 - (d / Math.max(0.01, i.radius)) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      offers = [];
      const label = best && !g.player.frozen ? best.label : "";
      const device = g.input.device;
      // the key on the plate follows the hand too: a player may pick up the gamepad while the prompt stands
      if (label !== shown || (label && device !== shownOn)) {
        shown = label;
        shownOn = device;
        g.ui.set({ prompt: label ? { key: device === "keyboard" ? "F" : device === "gamepad" ? "Y" : "", text: label } : null });
      }
      if (best && label && g.input.pressed("interact")) best.onUse();
    },
  };
}

export function createNav(g: Game): NavApi {
  let blip: Blip | null = null;
  let since = 9;
  const api: NavApi = {
    dest: null,
    path: [],
    set(dest: Vec2 | null, label?: string) {
      blip?.remove();
      blip = null;
      api.dest = dest ? { x: dest.x, z: dest.z } : null;
      api.path = [];
      since = 9;
      if (dest) blip = g.blips.add({ x: dest.x, z: dest.z, icon: "waypoint", label, pin: true });
    },
    update(dt) {
      if (!api.dest) return;
      since += dt;
      if (since < 1) return;
      since = 0;
      const p = g.player.pos;
      if (Math.hypot(api.dest.x - p.x, api.dest.z - p.z) < 14) {
        api.set(null);
        return;
      }
      api.path = g.world.roads.route(p.x, p.z, api.dest.x, api.dest.z);
    },
  };
  return api;
}

/** The kernel's own parts also run while the game is paused (a card is open), so they have a tick of their own. */
export type Ticking = { tick(): void };

export function createNotes(g: Game, content: GameContent): NotesApi & Ticking {
  const hints = new Map<string, string>();
  // cards are shown one after another, each holding the game until it is closed
  const waiting: { note: Omit<NoteState, "unlocked" | "hint">; done: () => void }[] = [];
  let open: { done: () => void } | null = null;
  let openedAt = 0;
  const states = (): NoteState[] =>
    content.notes.map((n) => ({ ...n, unlocked: g.save.data.notes.includes(n.id), hint: hints.get(n.id) ?? "Keep playing to unlock this." }));
  const refresh = () => g.ui.set({ notes: states() });
  queueMicrotask(refresh);
  const show = () => {
    const next = waiting.shift();
    if (!next) return;
    open = next;
    openedAt = performance.now();
    g.pause(true);
    g.ui.set({ card: { ...next.note, unlocked: true, hint: "" } });
  };
  const shut = () => {
    if (!open) return;
    const was = open;
    open = null;
    if (g.ui.get().card) g.ui.set({ card: null });
    g.pause(false);
    was.done();
    show();
  };
  return {
    has: (id) => g.save.data.notes.includes(id),
    hint(id, text) {
      hints.set(id, text);
      refresh();
    },
    unlock(id, hint) {
      if (hint) hints.set(id, hint);
      const note = content.notes.find((n) => n.id === id);
      if (!note) {
        g.warn("notes", new Error(`no note called ${id}`));
        return Promise.resolve();
      }
      if (g.save.data.notes.includes(id)) return Promise.resolve();
      g.save.data.notes.push(id);
      g.save.commit();
      g.events.emit("note:unlock", { id });
      refresh();
      return new Promise<void>((done) => {
        waiting.push({ note, done });
        if (!open) show();
      });
    },
    show(card) {
      return new Promise<void>((done) => {
        waiting.push({ note: { id: `card-${waiting.length}-${card.title}`, group: "extra", ...card }, done });
        if (!open) show();
      });
    },
    tick() {
      if (!open) return;
      // the card's own button clears ui.card; these keys do the same, but not the very press that brought the card up
      const key = performance.now() - openedAt > 500 && (g.input.pressed("confirm") || g.input.pressed("interact") || g.input.pressed("skip"));
      if (!g.ui.get().card || key) shut();
    },
  };
}

export function createWallet(g: Game): WalletApi {
  queueMicrotask(() => g.ui.set({ cash: g.save.data.cash }));
  const change = (amount: number, reason: string) => {
    g.save.data.cash = Math.max(0, Math.round(g.save.data.cash + amount));
    g.save.commit();
    g.ui.set({ cash: g.save.data.cash });
    g.events.emit("cash", { amount, total: g.save.data.cash, reason });
  };
  return {
    get cash() {
      return g.save.data.cash;
    },
    add: change,
    spend(amount, reason) {
      if (g.save.data.cash < amount) return false;
      change(-amount, reason);
      return true;
    },
  };
}
