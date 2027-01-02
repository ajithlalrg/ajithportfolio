"use client";

/** The small parts every screen shares: icons, key caps, the settings controls, and moving through a menu without a mouse. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type { Action, Game } from "../game/types";

/* ------------------------------------------------------------------- icons */

const PATHS = {
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm-1-6h2v4h-2V1Zm0 18h2v4h-2v-4ZM1 11h4v2H1v-2Zm18 0h4v2h-4v-2ZM4.2 5.6l1.4-1.4 2.8 2.8L7 8.4 4.2 5.6Zm11.4 11.4 1.4-1.4 2.8 2.8-1.4 1.4-2.8-2.8ZM18.4 4.2l1.4 1.4L17 8.4 15.6 7l2.8-2.8ZM7 15.6 8.4 17l-2.8 2.8-1.4-1.4L7 15.6Z",
  moon: "M14 2a10 10 0 1 0 8 14A8.5 8.5 0 0 1 14 2Z",
  rain: "M6 13a5 5 0 0 1 .9-9.9A6 6 0 0 1 18.5 5 4 4 0 0 1 18 13H6Zm1 3h2l-2 5H5l2-5Zm5 0h2l-2 5h-2l2-5Zm5 0h2l-2 5h-2l2-5Z",
  fog: "M6 11a5 5 0 0 1 .9-9.9A6 6 0 0 1 18.5 3 4 4 0 0 1 18 11H6Zm-3 3h18v2H3v-2Zm3 4h15v2H6v-2Z",
  storm: "M6 12a5 5 0 0 1 .9-9.9A6 6 0 0 1 18.5 4 4 4 0 0 1 18 12H6Zm6 1h5l-3 4h3l-7 6 2-6H9l3-4Z",
  coin: "M12 2 21 7v10l-9 5-9-5V7l9-5Zm0 4.6L7 9.4v5.2l5 2.8 5-2.8V9.4l-5-2.8Z",
  power: "M13 1 4 13h6l-1 10 10-13h-6l1-9Z",
  shield: "M12 1 21 4v8c0 5-3.6 9-9 11-5.4-2-9-6-9-11V4l9-3Zm0 4L7 6.6V12c0 3 2 5.6 5 7V5Z",
  flame: "M12 1c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-4 1-7 2-10Z",
  blaster: "M2 6h15l5 3v3h-8l-2 3h-2l-2 6H4l2-6H2V6Zm12 2v2h5.5L17 8h-3Z",
  phone: "M7 1h10a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm0 3v13h10V4H7Zm3.5 15v2h3v-2h-3Z",
  pause: "M5 3h5v18H5V3Zm9 0h5v18h-5V3Z",
  map: "m2 5 6-3 8 3 6-3v17l-6 3-8-3-6 3V5Zm6 0v14l8 3V8L8 5Z",
  jump: "m12 2 8 8h-5v4H9v-4H4l8-8Zm-3 15h6v2H9v-2Zm0 3h6v2H9v-2Z",
  run: "M14 1a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM8 7l6 0 3 4 4 1-.5 2.2L15.6 13 14 11l-1.6 4 3.6 3v5h-2.4v-3.8L9.6 16l-2 5-5.4-1.4.6-2.2 3.4.8L9 10 6.6 11v3H4.2V9.4L8 7Z",
  fist: "M5 9h3V6h3v3h1V5h3v4h1V7h3v9l-3 6H8l-3-5V9Zm3 3v2h8v-2H8Z",
  horn: "M3 9h4l8-6v18l-8-6H3V9Zm15-1 3-2 1 1.7-3 2L18 8Zm0 8 1-1.7 3 2L21 19l-3-3Zm.5-5H23v2h-4.5v-2Z",
  boost: "m3 4 8 8-8 8H8l8-8-8-8H3Zm8 0 8 8-8 8h5l8-8-8-8h-5Z",
  brake: "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm-1 2.5h2v6h-2v-6Zm0 7.5h2v2h-2v-2Z",
  hand: "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM9 7.5h4a3 3 0 0 1 0 6h-2v3H9v-9Zm2 2v2h2a1 1 0 0 0 0-2h-2Z",
  gas: "m12 2 9 10h-6v10H9V12H3l9-10Z",
  use: "M8 2h8l1 6-3 2v3h3l2 2-2 7H7l-2-7 2-2h3v-3L7 8l1-6Z",
  note: "M5 2h10l4 4v16H5V2Zm9 2v3h3l-3-3ZM8 10v2h8v-2H8Zm0 4v2h8v-2H8Zm0 4v2h5v-2H8Z",
  music: "M9 3h11v13.5a3.5 3.5 0 1 1-2-3.2V8h-7v10.5a3.5 3.5 0 1 1-2-3.2V3Z",
  wrench: "M21 6.5A5.5 5.5 0 0 1 13.6 12L6 19.6a2 2 0 0 1-3-3L10.6 9A5.5 5.5 0 0 1 17.5 2L14 5.5l.8 2.6 2.7.9L21 6.5Z",
  ticket: "M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4V5Zm7 2v2h2V7H9Zm0 4v2h2v-2H9Zm0 4v2h2v-2H9Z",
  check: "m4 12 2.5-2.5L10 13l7.5-8L20 7.5 10 18 4 12Z",
  lock: "M7 10V7a5 5 0 0 1 10 0v3h2v12H5V10h2Zm2 0h6V7a3 3 0 0 0-6 0v3Z",
  trophy: "M6 2h12v3h4v3a5 5 0 0 1-4.4 5A6.5 6.5 0 0 1 13.5 15.8V19H17v3H7v-3h3.5v-3.2A6.5 6.5 0 0 1 6.4 13 5 5 0 0 1 2 8V5h4V2Zm0 5H4v1a3 3 0 0 0 2 2.8V7Zm12 0v3.8A3 3 0 0 0 20 8V7h-2Z",
  sound: "M3 9h4l6-5v16l-6-5H3V9Zm12.5-1.5a6 6 0 0 1 0 9L14 15a4 4 0 0 0 0-6l1.5-1.5Zm3-3a10 10 0 0 1 0 15L17 18a8 8 0 0 0 0-12l1.5-1.5Z",
  turn: "M7 1h7a2 2 0 0 1 2 2v7h-2V4H7v14h3v2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm5 11h9a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-9v-11Zm2 2v7h7v-7h-7Z",
  pin: "M12 1a8 8 0 0 1 8 8c0 6-8 14-8 14S4 15 4 9a8 8 0 0 1 8-8Zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  close: "m5 3 7 7 7-7 2 2-7 7 7 7-2 2-7-7-7 7-2-2 7-7-7-7 2-2Z",
  star: "M12 2 9 9H2l6 4.5L5.5 21 12 16.5 18.5 21 16 13.5 22 9h-7l-3-7Z",
  bolt: "M11 1h6l-3 7h5L8 23l2-10H5l6-12Z",
  arrow: "M13 4l8 8-8 8-2-2 4.5-4.5H3v-3h12.500L11 6l2-2Z",
  back: "M15 3l2.5 2.5L11 12l6.5 6.5L15 21l-9-9 9-9Z",
  chat: "M3 4h18v12H10l-5 5v-5H3V4Zm4 4v2h10V8H7Zm0 3.5v2h7v-2H7Z",
  chart: "M3 21V3h2.5v15.5H21V21H3Zm4.5-4.5v-6h3v6h-3Zm4.5 0V6h3v10.5h-3Zm4.5 0V9h3v7.5h-3Z",
  sliders: "M3 5h11V3h3v2h4v2h-4v2h-3V7H3V5Zm0 6h4V9h3v2h11v2H10v2H7v-2H3v-2Zm0 6h10v-2h3v2h5v2h-5v2h-3v-2H3v-2Z",
  car: "M6 5h12l3 6v8h-3v-2H6v2H3v-8l3-6Zm1.3 2-2 4h13.400l-2-4H7.300ZM6 13v2h3v-2H6Zm9 0v2h3v-2h-3Z",
  person: "M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10ZM3 22c0-5 4-8 9-8s9 3 9 8H3Z",
  robot: "M11 1h2v3h5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5V1ZM8 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM8 13v2h8v-2H8ZM1 8h2v5H1V8Zm20 0h2v5h-2V8ZM7 19h10v3H7v-3Z",
  replay: "M12 4V1l5 4-5 4V6a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8Z",
} as const;
export type IconName = keyof typeof PATHS;
export const hasIcon = (name: string): name is IconName => name in PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className ? `dl-icon ${className}` : "dl-icon"} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** The key or button to press, drawn for the device in use. On touch there is nothing to draw: the button itself is on screen. */
export function Key({ k, device }: { k: string; device: "keyboard" | "gamepad" | "touch" }) {
  if (!k || device === "touch") return null;
  return <kbd className={device === "gamepad" ? "dl-key dl-key--pad" : k.length > 1 ? "dl-key dl-key--wide" : "dl-key"}>{k}</kbd>;
}

/* ------------------------------------------------------------------- hooks */

const noop = () => () => {};
/** True on phones and tablets: the page then shows the touch controls even before the first touch. */
export function useCoarse(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const q = matchMedia("(pointer: coarse)");
      q.addEventListener("change", fn);
      return () => q.removeEventListener("change", fn);
    },
    () => matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}
export function usePortrait(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const q = matchMedia("(orientation: portrait)");
      q.addEventListener("change", fn);
      return () => q.removeEventListener("change", fn);
    },
    () => matchMedia("(orientation: portrait)").matches,
    () => false,
  );
}
/** False on the server and for the first paint, so what depends on the browser is drawn only there. */
export const useMounted = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

/**
 * Keeps showing a value for a moment after it has gone, so that it can leave with an animation.
 * leaving is true during that moment.
 */
export function useLinger<T>(value: T | null, ms: number): { item: T | null; leaving: boolean } {
  const [held, setHeld] = useState<T | null>(value);
  if (value !== null && value !== held) setHeld(value);
  useEffect(() => {
    if (value !== null) return;
    const t = setTimeout(() => setHeld(null), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return { item: value ?? held, leaving: value === null && held !== null };
}

/* -------------------------------------------------------------- menu moves */

type MenuAction = "up" | "down" | "left" | "right" | "confirm" | "back";
const MENU: readonly MenuAction[] = ["up", "down", "left", "right", "confirm", "back"];
const NATIVE: Record<string, MenuAction> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "confirm" };
/** What the arrow keys and a gamepad can land on. */
export const FOCUSABLE = 'button:not(:disabled), a[href], [role="slider"], [tabindex="0"]';
const isMenu = (a: Action): a is MenuAction => (MENU as readonly string[]).includes(a);

/**
 * Lets the arrow keys, Enter and a gamepad move through the buttons inside root. The selected button is simply the focused one.
 *
 * Keys are handled here directly, and the gamepad arrives through the game (the event "ui:action"). The game also
 * reports the keyboard, so an action that was just handled from a key is not done a second time.
 * poll: the screen is open over the game itself (a card, the failed panel), where the game sends no "ui:action":
 * the input is then asked each frame.
 * tabs: false where the Tab key has a meaning of its own (it puts the phone away).
 */
export function useMenuNav(root: RefObject<HTMLElement | null>, game: Game | null, opts: { active: boolean; onBack?: () => void; poll?: boolean; tabs?: boolean }) {
  const back = useRef(opts.onBack);
  useEffect(() => {
    back.current = opts.onBack;
  });
  const { active, poll, tabs = true } = opts;
  useEffect(() => {
    const el = root.current;
    if (!active || !el) return;
    const handled: Partial<Record<MenuAction, number>> = {};
    const items = () => Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((i) => i.offsetParent !== null || i.getClientRects().length > 0);
    // reveal: bring it into view when it sits in a list that scrolls (never on opening, while things still fly in)
    const focus = (item: HTMLElement | undefined, reveal = false) => {
      if (!item) return;
      item.focus({ preventScroll: true });
      if (reveal) item.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const current = () => (document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null);
    const first = () => focus(el.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0]);

    const move = (dir: "up" | "down" | "left" | "right") => {
      const cur = current();
      if (!cur) return first();
      if ((dir === "left" || dir === "right") && cur.hasAttribute("data-dl-adjust")) {
        cur.dispatchEvent(new CustomEvent<number>("dl-adjust", { detail: dir === "left" ? -1 : 1 }));
        return;
      }
      // a page of text that has been landed on scrolls until its end, and only then lets go
      if ((dir === "up" || dir === "down") && cur.hasAttribute("data-dl-scroll")) {
        const before = cur.scrollTop;
        cur.scrollTop += dir === "down" ? 90 : -90;
        if (Math.abs(cur.scrollTop - before) > 1) return;
      }
      const list = items();
      const c = cur.getBoundingClientRect();
      const vertical = dir === "up" || dir === "down";
      let best: HTMLElement | undefined;
      let least = Infinity;
      for (const item of list) {
        if (item === cur) continue;
        const r = item.getBoundingClientRect();
        // it must lie that way: its middle past this one's middle, and the two not mostly side by side (slanted
        // buttons overlap their neighbours a little, which is fine)
        const ahead = vertical ? (r.top + r.bottom - c.top - c.bottom) / 2 : (r.left + r.right - c.left - c.right) / 2;
        if ((dir === "up" || dir === "left" ? -ahead : ahead) < 4) continue;
        const gap = dir === "up" ? c.top - r.bottom : dir === "down" ? r.top - c.bottom : dir === "left" ? c.left - r.right : r.left - c.right;
        const size = vertical ? Math.min(r.height, c.height) : Math.min(r.width, c.width);
        if (gap < -0.4 * size) continue;
        // how far apart the two are sideways: nothing when they overlap
        const across = vertical ? Math.max(0, r.left - c.right, c.left - r.right) : Math.max(0, r.top - c.bottom, c.top - r.bottom);
        const score = Math.max(0, gap) + across * 3 + Math.abs(ahead) * 0.01;
        if (score < least) {
          least = score;
          best = item;
        }
      }
      if (!best && vertical && list.length > 1) {
        // past the last one: go round
        const i = list.indexOf(cur);
        best = list[(i + (dir === "down" ? 1 : list.length - 1)) % list.length];
      }
      focus(best, true);
    };
    const act = (a: MenuAction) => {
      if (a === "confirm") {
        const cur = current();
        if (cur) cur.click();
        else first();
      } else if (a === "back") back.current?.();
      else move(a);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" && tabs && !e.altKey && !e.ctrlKey && !e.metaKey) {
        // the game keeps this key from the browser, so the next button is found here
        e.preventDefault();
        const list = items();
        const cur = current();
        const i = cur ? list.indexOf(cur) : -1;
        focus(list[i < 0 ? 0 : (i + (e.shiftKey ? list.length - 1 : 1)) % list.length], true);
        return;
      }
      // over the running game the space bar is still the jump key: a card that pops up must not be dismissed by a jump
      const a = e.key === " " && !poll ? "confirm" : NATIVE[e.key];
      if (!a || e.altKey || e.ctrlKey || e.metaKey) return;
      if (a === "confirm" && e.repeat) return;
      e.preventDefault();
      handled[a] = performance.now();
      act(a);
    };
    const fromGame = (a: Action) => {
      if (!isMenu(a)) return;
      const t = handled[a];
      if (t !== undefined && performance.now() - t < 250) return;
      act(a);
    };
    window.addEventListener("keydown", onKey);
    const off = game && !poll ? game.events.on("ui:action", (e) => fromGame(e.action)) : null;
    let raf = 0;
    if (game && poll) {
      const ask = () => {
        raf = requestAnimationFrame(ask);
        try {
          for (const a of MENU) if (game.input.pressed(a)) fromGame(a);
        } catch {
          // an input module that is not ready yet: the keys above still work
        }
      };
      raf = requestAnimationFrame(ask);
    }
    const start = requestAnimationFrame(() => {
      if (!current()) first();
    });
    // when the focused button goes away (a confirm step replaced it), the new main button takes over
    const watch = new MutationObserver(() => {
      if (!current()) first();
    });
    watch.observe(el, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      window.removeEventListener("keydown", onKey);
      off?.();
      cancelAnimationFrame(raf);
      cancelAnimationFrame(start);
      // a button left focused would be pressed by the space bar, which is the jump key
      current()?.blur();
    };
  }, [active, poll, tabs, game, root]);
}

/* ---------------------------------------------------------------- controls */

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A 0..1 slider that works with a drag, the arrow keys and a gamepad. */
export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const step = (e: Event) => {
      const by = (e as CustomEvent<number>).detail;
      latest.current.onChange(clamp01(Math.round((latest.current.value + by * 0.1) * 10) / 10));
    };
    el.addEventListener("dl-adjust", step);
    return () => el.removeEventListener("dl-adjust", step);
  }, []);
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(clamp01(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * 20) / 20));
  };
  return (
    <div className="dl-field">
      <span className="dl-field__label">{label}</span>
      <div
        ref={ref}
        className="dl-slider"
        role="slider"
        tabIndex={0}
        data-dl-adjust=""
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        style={{ "--v": value } as CSSProperties}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
        }}
      >
        <span className="dl-slider__fill" />
        <span className="dl-slider__knob" />
      </div>
      <span className="dl-field__value">{Math.round(value * 100)}</span>
    </div>
  );
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="dl-toggle" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="dl-field__label">{label}</span>
      <span className="dl-toggle__track" aria-hidden="true">
        <span className="dl-toggle__knob" />
      </span>
      <span className="dl-toggle__state">{on ? "On" : "Off"}</span>
    </button>
  );
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="dl-field dl-field--segments" role="radiogroup" aria-label={label}>
      <span className="dl-field__label">{label}</span>
      <div className="dl-segments">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="dl-segment" onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The main kind of button on every menu: a slanted plate. */
export function Plate({
  children,
  onClick,
  kind = "plain",
  auto,
  disabled,
  icon,
}: {
  children: ReactNode;
  onClick: () => void;
  kind?: "go" | "plain" | "danger" | "quiet";
  auto?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {
  return (
    <button type="button" className={`dl-plate dl-plate--${kind}`} onClick={onClick} disabled={disabled} data-autofocus={auto ? "" : undefined}>
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

/* ---------------------------------------------------------------- the maps */

type MapSlot = "small" | "big";
/** The HUD owns the small map's canvas and the map screen the big one; the minimap module wants to be told about both together. */
export const MapContext = createContext<(slot: MapSlot, canvas: HTMLCanvasElement | null) => void>(() => {});

/** Makes the function the two canvases report to. It tells the minimap again whenever one of them comes or goes, and when the game arrives. */
export function useMapAttach(game: Game | null) {
  const held = useRef<{ small: HTMLCanvasElement | null; big: HTMLCanvasElement | null }>({ small: null, big: null });
  const tell = useCallback((g: Game | null) => {
    try {
      g?.minimap.attach(held.current.small, held.current.big);
    } catch (err) {
      g?.warn("minimap.attach", err);
    }
  }, []);
  useEffect(() => {
    tell(game);
    return () => {
      try {
        game?.minimap.attach(null, null);
      } catch {
        // the game is going away anyway
      }
    };
  }, [game, tell]);
  return useCallback(
    (slot: MapSlot, canvas: HTMLCanvasElement | null) => {
      if (held.current[slot] === canvas) return;
      held.current[slot] = canvas;
      tell(game);
    },
    [game, tell],
  );
}

/** A canvas for one of the maps: its drawing size follows its size on the page, and the minimap is told about it. */
export function MapCanvas({ slot, className, onPick }: { slot: MapSlot; className?: string; onPick?: (x: number, y: number) => void }) {
  const attach = useContext(MapContext);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const fit = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(canvas);
    attach(slot, canvas);
    return () => {
      watch.disconnect();
      attach(slot, null);
    };
  }, [attach, slot]);
  return (
    <canvas
      ref={ref}
      className={className}
      aria-hidden="true"
      onClick={
        onPick
          ? (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              // in the canvas's own pixels, which is what the minimap draws in
              onPick(((e.clientX - r.left) / Math.max(1, r.width)) * e.currentTarget.width, ((e.clientY - r.top) / Math.max(1, r.height)) * e.currentTarget.height);
            }
          : undefined
      }
    />
  );
}
