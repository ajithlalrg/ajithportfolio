"use client";

/**
 * What lies over the picture while playing. Everything that changes every frame (speed, bars, the timer) is written
 * straight to the page from one animation frame loop: React draws only when something slow changes.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { WORDS } from "../game/config";
import type { BannerKind, UiState, Weather } from "../game/types";
import { keyFor } from "./controls";
import { hasIcon, Icon, Key, MapCanvas, useLinger, type IconName } from "./kit";
import SocialHud from "./hud/Social";
import { useGame, useUi, useUiStore } from "./store";
import ToolPlate from "./hud/Arsenal";
import "./hud.css";
import "./hud/radio-live.css";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const timerText = (seconds: number) => {
  const s = Math.max(0, seconds);
  if (s < 60) return s.toFixed(1);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r < 10 ? "0" : ""}${r}`;
};
const BEACONS = [0, 1, 2, 3, 4];
/** The style chain's own name: the game's word list has none for it yet. */
const FLOW_WORD = "Flow";
/** The player's own station, as the audio part names it. */
const MY_MUSIC = "My Music";

/* ------------------------------------------------------------------ pieces */

function Objective() {
  const objective = useUi((s) => s.objective);
  const progress = useUi((s) => s.progress);
  const { item, leaving } = useLinger(objective, 260);
  return (
    <div className="dl-job" aria-live="polite" aria-atomic="true">
      {item && (
        <div className="dl-ticket" data-leaving={leaving || undefined} key={item.text}>
          <span className="dl-ticket__stub" aria-hidden="true">
            <Icon name="ticket" />
          </span>
          <div className="dl-ticket__body">
            <p className="dl-ticket__text">{item.text}</p>
            {item.sub && <p className="dl-ticket__sub">{item.sub}</p>}
          </div>
        </div>
      )}
      {progress && (
        <div className="dl-progress" style={{ "--v": clamp01(progress.value / Math.max(1, progress.max)) } as CSSProperties}>
          <span className="dl-progress__label">{progress.label}</span>
          <span className="dl-progress__bar" aria-hidden="true" />
          <span className="dl-progress__count">
            {Math.round(progress.value)}
            <small>/{Math.round(progress.max)}</small>
          </span>
        </div>
      )}
    </div>
  );
}

function TimerPlate() {
  const timer = useUi((s) => s.timer);
  return (
    <div className="dl-timer" data-on={timer ? "" : undefined} data-danger={timer?.danger ? "" : undefined} role="timer" aria-label={timer?.label ?? "Time"}>
      <span className="dl-timer__label">{timer?.label ?? (timer?.countUp ? "Time" : "Time left")}</span>
      <span className="dl-timer__digits" data-f="timer" />
    </div>
  );
}

function BossBar() {
  const boss = useUi((s) => s.boss);
  if (!boss) return null;
  // a share of 1, or of 100 when whoever wrote it counts in points
  const share = clamp01(boss.health > 1.001 ? boss.health / 100 : boss.health);
  return (
    <div className="dl-boss" style={{ "--v": share } as CSSProperties}>
      <span className="dl-boss__name">{boss.name}</span>
      <span className="dl-boss__bar" aria-hidden="true">
        <span />
      </span>
    </div>
  );
}

/**
 * Five beacons that fill one after the other. From the first full one they flash in turn, like a light bar.
 * Out of sight they only blink, all together, and the line under them runs down with the time the search has left.
 */
function HeatMeter() {
  const level = useUi((s) => s.heat);
  return (
    <div className="dl-heat" data-f="heat" role="img" aria-label={`${WORDS.heat} ${level} of 5`}>
      <span className="dl-heat__word">{WORDS.heat}</span>
      <span className="dl-heat__lights">
        <span className="dl-heat__row">
          {BEACONS.map((i) => (
            <span key={i} className="dl-beacon" style={{ "--i": i } as CSSProperties}>
              <span />
            </span>
          ))}
        </span>
        <span className="dl-heat__search" aria-hidden="true">
          <span />
        </span>
      </span>
    </div>
  );
}

/**
 * The style chain while it is alive: the multiplier, the points not yet banked, what fed it last, and a line that runs
 * down to the moment it banks. The box is always on the page (the frame loop writes the line); it is empty without a chain.
 */
function FlowMeter() {
  const flow = useUi((s) => s.flow ?? null);
  const { item, leaving } = useLinger(flow, 320);
  return (
    <div className="dl-flow" data-f="flow" data-on={item ? "" : undefined} data-leaving={leaving || undefined} role="status" aria-label={item ? `${FLOW_WORD} ${item.points}, times ${item.mult}` : undefined}>
      {item && (
        <>
          <span className="dl-flow__mult" key={`x${item.mult}`} aria-hidden="true">
            <small>x</small>
            {item.mult}
          </span>
          <span className="dl-flow__body" aria-hidden="true">
            <span className="dl-flow__word">{FLOW_WORD}</span>
            <b className="dl-flow__points" key={item.points}>
              {Math.round(item.points).toLocaleString("en-US")}
            </b>
            <span className="dl-flow__last" key={`${item.label}:${item.points}`}>
              {item.label}
            </span>
          </span>
          <span className="dl-flow__bar" aria-hidden="true">
            <span />
          </span>
        </>
      )}
    </div>
  );
}

const WEATHER: Record<Weather, IconName> = { clear: "sun", rain: "rain", fog: "fog", storm: "storm" };
const WEATHER_WORD: Record<Weather, string> = { clear: "Clear", rain: "Rain", fog: "Fog", storm: "Storm" };

function Status() {
  const clock = useUi((s) => s.clock);
  const weather = useUi((s) => s.weather);
  const district = useUi((s) => s.district);
  const hour = Number.parseInt(clock, 10);
  const dark = hour < 6 || hour >= 19;
  return (
    <div className="dl-status">
      <div className="dl-wallet" data-f="wallet">
        <Icon name="coin" />
        <span className="dl-wallet__sum" data-f="cash" />
        <small>{WORDS.cashShort}</small>
      </div>
      <div className="dl-where">
        <span className="dl-where__clock">{clock}</span>
        <Icon name={weather === "clear" && dark ? "moon" : WEATHER[weather]} />
        <span className="dl-sr">{WEATHER_WORD[weather]}</span>
        {district && <span className="dl-where__district">{district}</span>}
      </div>
    </div>
  );
}

const TOAST_ICON: Record<string, IconName> = {
  cash: "coin",
  credits: "coin",
  money: "coin",
  chip: "bolt",
  skill: "bolt",
  info: "note",
  tip: "note",
  fact: "note",
  heat: "bolt",
  police: "bolt",
  radio: "music",
  car: "gas",
  vehicle: "gas",
  repair: "wrench",
  health: "power",
  armor: "shield",
  armour: "shield",
  map: "pin",
  jump: "jump",
  stunt: "star",
  unlock: "trophy",
  done: "check",
};

type Toast = UiState["toasts"][number];
/** More notes than this cover the picture: the next ones wait until one has gone. */
const TOASTS_UP = 3;
/** So many may wait; of a longer row the oldest are old news and are left out. */
const TOASTS_WAITING = 4;
/** How long a note that had to wait is up at the least, in milliseconds: the game's own time for it may have run out by then. */
const reading = (t: Toast) => 1300 + t.text.length * 30;

/** The notes that are up now. The game takes each away by its own time; those that find no room are shown in turn. */
function useToasts(): readonly Toast[] {
  const ui = useUiStore();
  const [up, setUp] = useState<readonly Toast[]>([]);
  useEffect(() => {
    let shown: { note: Toast; till: number }[] = [];
    let waiting: Toast[] = [];
    let last: readonly Toast[] = [];
    let seen = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      clearTimeout(timer);
      const now = performance.now();
      const before = shown;
      shown = shown.filter((s) => last.includes(s.note) || now < s.till);
      while (shown.length < TOASTS_UP && waiting.length) {
        const note = waiting[0];
        waiting = waiting.slice(1);
        shown = [...shown, { note, till: now + reading(note) }];
      }
      if (shown.length !== before.length || shown.some((s, i) => s !== before[i])) setUp(shown.map((s) => s.note));
      // whatever the game has let go of leaves by its own time; the rest leaves when the game says so
      const due = shown.filter((s) => !last.includes(s.note)).map((s) => s.till);
      if (due.length) timer = setTimeout(step, Math.max(0, Math.min(...due) - now) + 10);
    };
    const look = () => {
      const { toasts } = ui.get();
      if (toasts === last) return;
      last = toasts;
      for (const t of toasts) {
        if (t.id <= seen) continue;
        seen = t.id;
        // the same words twice in the row say nothing new
        if (!waiting.some((w) => w.text === t.text)) waiting = [...waiting, t].slice(-TOASTS_WAITING);
      }
      step();
    };
    const off = ui.subscribe(look);
    look();
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [ui]);
  return up;
}

function Toasts() {
  const toasts = useToasts();
  return (
    <ul className="dl-toasts" aria-live="polite">
      {toasts.map((t) => {
        const name = t.icon ? (hasIcon(t.icon) ? t.icon : TOAST_ICON[t.icon]) : undefined;
        return (
          <li key={t.id} className="dl-toast">
            <span className="dl-toast__icon" aria-hidden="true">
              {name ? <Icon name={name} /> : t.icon && [...t.icon].length <= 2 ? t.icon : <Icon name="arrow" />}
            </span>
            <span>{t.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

const BANNER_ICON: Partial<Record<BannerKind, IconName>> = { district: "pin", info: "note", heat: "bolt", unlock: "trophy", stunt: "star" };
const CONFETTI = Array.from({ length: 18 }, (_, i) => i);

function Banner() {
  const banner = useUi((s) => s.banner);
  const { item, leaving } = useLinger(banner, 320);
  if (!item) return null;
  const icon = BANNER_ICON[item.kind];
  return (
    <div className={`dl-banner dl-banner--${item.kind}`} data-leaving={leaving || undefined} key={item.id} role="status">
      {item.kind === "shipped" && (
        <span className="dl-banner__burst" aria-hidden="true">
          {CONFETTI.map((i) => (
            <i key={i} style={{ "--i": i } as CSSProperties} />
          ))}
        </span>
      )}
      <span className="dl-banner__band" aria-hidden="true" />
      <p className="dl-banner__title">
        {icon && <Icon name={icon} />}
        <span>{item.title}</span>
      </p>
      {item.sub && <p className="dl-banner__sub">{item.sub}</p>}
    </div>
  );
}

function Prompt({ touch }: { touch: boolean }) {
  const game = useGame();
  const prompt = useUi((s) => s.prompt);
  const device = useUi((s) => s.device);
  const { item, leaving } = useLinger(prompt, 160);
  if (!item) return null;
  if (touch) {
    const press = (down: boolean) => {
      try {
        game?.input.touch.button("interact", down);
      } catch (err) {
        game?.warn("touch", err);
      }
    };
    return (
      <button
        type="button"
        className="dl-prompt dl-prompt--touch"
        data-leaving={leaving || undefined}
        tabIndex={-1}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          press(true);
        }}
        onPointerUp={() => press(false)}
        onPointerCancel={() => press(false)}
      >
        <Icon name="use" />
        <span>{item.text}</span>
      </button>
    );
  }
  return (
    <p className="dl-prompt" data-leaving={leaving || undefined}>
      <Key k={item.key} device={device} />
      <span>{item.text}</span>
    </p>
  );
}

function Subtitle() {
  const subtitle = useUi((s) => s.subtitle);
  const { item, leaving } = useLinger(subtitle, 200);
  return (
    <div className="dl-says" aria-live="polite" aria-atomic="true">
      {item && (
        <p className="dl-subtitle" data-leaving={leaving || undefined} key={item.id}>
          {item.speaker && <b className="dl-subtitle__who">{item.speaker}</b>}
          <span>{item.text}</span>
        </p>
      )}
    </div>
  );
}

function Vitals() {
  return (
    <div className="dl-vitals">
      <div className="dl-bar dl-bar--armor" data-f="armor">
        <Icon name="shield" />
        <span className="dl-bar__track">
          <span />
        </span>
      </div>
      <div className="dl-bar dl-bar--health" data-f="health">
        <Icon name="power" />
        <span className="dl-bar__track">
          <span />
        </span>
        <span className="dl-bar__num" data-f="healthNum" />
      </div>
    </div>
  );
}

function FootKit() {
  return (
    <div className="dl-footkit">
      <div className="dl-bar dl-bar--fuel" data-f="fuel">
        <Icon name="flame" />
        <span className="dl-bar__track">
          <span />
        </span>
      </div>
      <ToolPlate />
    </div>
  );
}

function Dials() {
  const name = useUi((s) => s.vehicleName);
  return (
    <div className="dl-dials">
      <p className="dl-dials__name" key={name ?? ""}>
        {name}
      </p>
      <div className="dl-dials__main">
        <span className="dl-dials__gear">
          <small>Gear</small>
          <b data-f="gear" />
        </span>
        <span className="dl-dials__speed">
          <b data-f="speed" />
          <small>km/h</small>
        </span>
      </div>
      <div className="dl-rev" data-f="rpm" aria-hidden="true">
        <span />
      </div>
      <div className="dl-dials__tanks">
        <div className="dl-bar dl-bar--boost" data-f="boost">
          <Icon name="boost" />
          <span className="dl-bar__track">
            <span />
          </span>
        </div>
        <div className="dl-bar dl-bar--damage" data-f="damage">
          <Icon name="wrench" />
          <span className="dl-bar__track">
            <span />
          </span>
        </div>
      </div>
    </div>
  );
}

function Radio() {
  const radio = useUi((s) => s.radio);
  if (!radio) return null;
  // on the player's own station the plate names the song, and comes back with every new one
  const song = radio.on && radio.station === MY_MUSIC && radio.title ? radio.title : "";
  // a real station from the internet: its name, a LIVE mark and where it broadcasts from
  const live = radio.on && radio.live === true;
  return (
    <p className="dl-radio" key={`${radio.station}:${radio.on}:${song}`} data-off={radio.on ? undefined : ""} data-song={song || live ? "" : undefined} data-live={live ? "" : undefined}>
      <Icon name="music" />
      {live ? (
        <span className="dl-radio__song">
          <b dir="auto">{radio.station}</b>
          <small>
            <em className="dl-radio__live" data-tuning={radio.tuning ? "" : undefined}>
              {radio.tuning ? "Tuning in" : "Live"}
            </em>
            {radio.country}
          </small>
        </span>
      ) : song ? (
        <span className="dl-radio__song">
          <b dir="auto">{song}</b>
          <small>{radio.artist || radio.station}</small>
        </span>
      ) : (
        <span>{radio.on ? radio.station : "Radio off"}</span>
      )}
      <span className="dl-radio__bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    </p>
  );
}

function Cinema({ touch }: { touch: boolean }) {
  const game = useGame();
  const on = useUi((s) => s.cinematic);
  const device = useUi((s) => s.device);
  const press = (down: boolean) => {
    try {
      game?.input.touch.button("skip", down);
    } catch (err) {
      game?.warn("touch", err);
    }
  };
  return (
    <div className="dl-cine" data-on={on ? "" : undefined} aria-hidden={!on}>
      <span className="dl-cine__bar dl-cine__bar--top" />
      <span className="dl-cine__bar dl-cine__bar--bottom" />
      {on &&
        (touch ? (
          <button type="button" className="dl-cine__skip dl-cine__skip--touch" tabIndex={-1} onPointerDown={() => press(true)} onPointerUp={() => press(false)} onPointerCancel={() => press(false)}>
            Skip
          </button>
        ) : (
          <p className="dl-cine__skip">
            <Key k={keyFor(game, device, "skip", device === "gamepad" ? "A" : "Enter")} device={device} />
            <span>Skip</span>
          </p>
        ))}
    </div>
  );
}

function Fps() {
  const show = useUi((s) => s.settings.showFps);
  const fps = useUi((s) => s.fps);
  if (!show) return null;
  return <p className="dl-fps">{fps} fps</p>;
}

/* --------------------------------------------------------------------- hud */

export default function Hud({ hidden, touch }: { hidden: boolean; touch: boolean }) {
  const game = useGame();
  const ui = useUiStore();
  const mode = useUi((s) => s.mode);
  const cinematic = useUi((s) => s.cinematic);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = root.current;
    if (!box) return;
    // every element the loop writes to is always on the page, so finding them once is enough
    const el: Record<string, HTMLElement | undefined> = {};
    box.querySelectorAll<HTMLElement>("[data-f]").forEach((n) => {
      if (n.dataset.f) el[n.dataset.f] = n;
    });
    const seen: Record<string, string | number> = {};
    const text = (name: string, value: string) => {
      if (seen[name] === value) return;
      seen[name] = value;
      const n = el[name];
      if (n) n.textContent = value;
    };
    const level = (name: string, value: number, prop = "--v") => {
      const q = Math.round(value * 250) / 250;
      const key = name + prop;
      if (seen[key] === q) return;
      seen[key] = q;
      el[name]?.style.setProperty(prop, String(q));
    };
    const flag = (node: HTMLElement | undefined, attr: string, on: boolean) => {
      const key = `${node === box ? "root" : (node?.dataset.f ?? "")}@${attr}`;
      const v = on ? 1 : 0;
      if (seen[key] === v || !node) return;
      seen[key] = v;
      if (on) node.setAttribute(attr, "");
      else node.removeAttribute(attr);
    };

    const f = ui.fast;
    let cash = ui.get().cash;
    let cashShown = -1;
    let raf = 0;
    let last = performance.now();
    let slow = 1;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (box.hasAttribute("data-hidden")) return;
      const state = ui.get();

      // credits count up (or down) to the new sum instead of jumping
      const gap = state.cash - cash;
      if (gap !== 0) cash = Math.abs(gap) < 1 ? state.cash : cash + gap * Math.min(1, dt * 5);
      const whole = Math.round(cash);
      if (whole !== cashShown) {
        cashShown = whole;
        text("cash", whole.toLocaleString("en-US"));
      }
      flag(el.wallet, "data-up", gap > 0.5);

      if (state.timer) text("timer", timerText(f.timer));
      level("heat", clamp01(f.heat / 5) * 5, "--h");
      flag(el.heat, "data-on", f.heat > 0.02);
      flag(el.heat, "data-hot", f.heat >= 1);
      // out of sight they search, and the line shows how long for; in sight, the edges of the picture pulse
      let search = 0;
      let inSight = false;
      try {
        search = game?.heat.searching ?? 0;
        inSight = Boolean(game?.heat.seen);
      } catch {
        // no heat part yet
      }
      const hunted = search > 0.001 && f.heat > 0.02;
      level("heat", hunted ? clamp01(search) : 0, "--s");
      flag(el.heat, "data-search", hunted);
      flag(el.chase, "data-on", inSight && f.heat >= 1);

      const chain = state.flow ? clamp01(f.flow ?? 0) : 0;
      level("flow", chain);
      flag(el.flow, "data-low", chain < 0.3);

      const hurt = clamp01(f.hurt);
      const q = Math.round(hurt * 50) / 50;
      if (seen.hurt !== q) {
        seen.hurt = q;
        box.style.setProperty("--hurt", String(q));
      }
      flag(box, "data-low", f.health > 0 && f.health < 26);

      level("health", clamp01(f.health / 100));
      text("healthNum", String(Math.max(0, Math.round(f.health))));
      level("armor", clamp01(f.armor / 100));
      flag(el.armor, "data-on", f.armor > 0.5);

      if (state.mode === "vehicle") {
        text("speed", String(Math.round(Math.abs(f.speed))));
        text("gear", f.gear < 1 ? "R" : String(Math.round(f.gear)));
        level("rpm", clamp01(f.rpm));
        flag(el.rpm, "data-red", f.rpm > 0.86);
        level("boost", clamp01(f.boost));
        flag(el.boost, "data-empty", f.boost < 0.04);
        level("damage", clamp01(1 - f.damage));
        flag(el.damage, "data-on", f.damage > 0.02);
        flag(el.damage, "data-bad", f.damage > 0.66);
      } else {
        level("fuel", clamp01(f.fuel));
        level("weapon", clamp01(f.weaponHeat));
        flag(el.weapon, "data-hot", f.weaponHeat > 0.8);
        slow += dt;
        if (slow > 0.5) {
          slow = 0;
          // the fuel bar shows once the thrusters have been earned
          let thrusters = f.fuel < 0.999;
          try {
            thrusters = thrusters || Boolean(game?.player.can("thrusters"));
          } catch {
            // no player yet
          }
          flag(el.fuel, "data-on", thrusters);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ui, game]);

  return (
    <div className="dl-hud" ref={root} data-mode={mode} data-hidden={hidden ? "" : undefined} data-cine={cinematic ? "" : undefined} data-touch={touch ? "" : undefined} aria-hidden={hidden}>
      <div className="dl-chase" data-f="chase" aria-hidden="true" />
      <div className="dl-vignette" aria-hidden="true" />
      <Cinema touch={touch} />
      <div className="dl-mapframe">
        <MapCanvas slot="small" className="dl-mapframe__canvas" />
      </div>
      <div className="dl-corner dl-corner--tl">
        <Objective />
      </div>
      <div className="dl-corner dl-corner--tc">
        <TimerPlate />
        <BossBar />
      </div>
      <div className="dl-corner dl-corner--tr">
        <HeatMeter />
        <Status />
        <Toasts />
      </div>
      <Banner />
      <div className="dl-corner dl-corner--bc">
        <Prompt touch={touch} />
        <Subtitle />
      </div>
      <div className="dl-corner dl-corner--bl">
        <Vitals />
      </div>
      <FlowMeter />
      <SocialHud touch={touch} />
      <Radio />
      <div className="dl-corner dl-corner--br">
        <FootKit />
        <Dials />
      </div>
      <Fps />
    </div>
  );
}
