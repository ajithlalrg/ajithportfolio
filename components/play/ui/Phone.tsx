"use client";

/**
 * Kit's phone: the hub of the game. A home screen of apps, and behind each one a part of the game that can be read or
 * used while the city waits: the tickets, what was said, the facts, the garage, the radio, the ledger, the settings.
 * It reads ui.phone.app, so that a place in the city can open the phone on one app (the garage door does).
 */
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { money, WORDS } from "../game/config";
import type { GameContent, PhoneApp } from "../game/types";
import { FOCUSABLE, Icon, Key, useMenuNav, type IconName } from "./kit";
import { SettingsPane } from "./Pause";
import Facts, { ProfileLink } from "./phone/Facts";
import Garage from "./phone/Garage";
import Messages from "./phone/Messages";
import { lastRead } from "./phone/parts";
import Progress from "./phone/Progress";
import Radio from "./phone/Radio";
import Tickets from "./phone/Tickets";
import { useGame, useUi, useUiStore } from "./store";
import "./phone/phone.css";

/** The messages are an app of this phone alone: the game's own list of apps has no name for them. */
type View = PhoneApp | "messages";
interface App {
  id: Exclude<View, "home">;
  label: string;
  icon: IconName;
  tint: string;
}
const APPS: readonly App[] = [
  { id: "missions", label: "Tickets", icon: "ticket", tint: "sun" },
  { id: "messages", label: "Messages", icon: "chat", tint: "cyan" },
  { id: "profile", label: "Facts", icon: "note", tint: "green" },
  { id: "map", label: "Map", icon: "map", tint: "cobalt" },
  { id: "garage", label: "Garage", icon: "car", tint: "tomato" },
  { id: "radio", label: "Radio", icon: "music", tint: "pink" },
  { id: "stats", label: "Progress", icon: "chart", tint: "violet" },
  { id: "contacts", label: "Contacts", icon: "person", tint: "paper" },
  { id: "settings", label: "Settings", icon: "sliders", tint: "steel" },
];

/** What a tile says under its name, and the number on its corner when something waits there. */
function useTiles(content: GameContent): Record<App["id"], { sub: string; badge?: number }> {
  const game = useGame();
  const ui = useUiStore();
  const missions = useUi((s) => s.missions);
  const messages = useUi((s) => s.messages);
  const notes = useUi((s) => s.notes);
  const garage = useUi((s) => s.garage);
  const cash = useUi((s) => s.cash);
  const completion = useUi((s) => s.completion);
  const district = useUi((s) => s.district);

  const ready = missions.filter((m) => m.state === "available").length;
  const running = missions.some((m) => m.state === "active");
  const shipped = missions.filter((m) => m.state === "done").length;
  const read = lastRead(ui);
  const unread = messages.filter((m) => m.id > read).length;
  const owned = garage.filter((i) => i.owned).length;
  const buyable = garage.filter((i) => !i.owned && i.price <= cash).length;
  let station = "Off";
  try {
    if (game && game.audio.station >= 0) station = game.audio.stations[game.audio.station] ?? station;
  } catch {
    // no sound: the tile says "Off"
  }
  return {
    missions: { sub: running ? "In progress" : ready ? `${ready} ready` : missions.length && shipped === missions.length ? `All ${WORDS.passed.toLowerCase()}` : `${shipped} ${WORDS.passed.toLowerCase()}`, badge: running ? 0 : ready },
    messages: { sub: unread ? `${unread} new` : messages.length ? `From ${WORDS.giver}` : "Nothing yet", badge: unread },
    profile: { sub: `${notes.filter((n) => n.unlocked).length} of ${notes.length}` },
    map: { sub: district || WORDS.city },
    garage: { sub: garage.length ? `${owned} owned` : "Closed", badge: buyable },
    radio: { sub: station },
    stats: { sub: `${completion >= 100 ? 100 : Math.floor(completion)}% done` },
    contacts: { sub: content.owner.name.split(" ")[0] ?? "" },
    settings: { sub: "Sound, picture" },
  };
}

function Home({ content, open, last }: { content: GameContent; open: (id: App["id"]) => void; last: App["id"] }) {
  const tiles = useTiles(content);
  const rank = useUi((s) => s.rank);
  const cash = useUi((s) => s.cash);
  const completion = useUi((s) => s.completion);
  const messages = useUi((s) => s.messages);
  const latest = messages[messages.length - 1];
  const share = Math.max(0, Math.min(100, completion));

  return (
    <div className="dl-home">
      <div className="dl-home__side">
        <section className="dl-id" aria-label={`${WORDS.hero}, ${rank}`}>
          <span className="dl-id__face" aria-hidden="true">
            <Icon name="robot" />
          </span>
          <div className="dl-id__who">
            <span className="dl-id__label">
              {WORDS.hero} &middot; {WORDS.city}
            </span>
            <b className="dl-id__rank">{rank}</b>
          </div>
          <dl className="dl-id__sums">
            <div>
              <dt>{WORDS.cash}</dt>
              <dd>
                {Math.round(cash).toLocaleString("en-US")}
                <small>{WORDS.cashShort}</small>
              </dd>
            </div>
            <div>
              <dt>Done</dt>
              <dd>
                {share >= 100 ? 100 : Math.floor(share)}
                <small>%</small>
              </dd>
            </div>
          </dl>
          <span className="dl-id__bar" aria-hidden="true" style={{ "--v": share / 100 } as CSSProperties} />
        </section>
        {latest && (
          <button type="button" className="dl-peek" onClick={() => open("messages")}>
            <Icon name="chat" />
            <span>
              <b>{latest.from || "Message"}</b>
              <small>{latest.text}</small>
            </span>
          </button>
        )}
        <ProfileLink content={content} />
      </div>
      <ul className="dl-apps">
        {APPS.map((app) => {
          const { sub, badge } = tiles[app.id];
          return (
            <li key={app.id}>
              <button type="button" className="dl-app" data-tint={app.tint} data-autofocus={app.id === last ? "" : undefined} onClick={() => open(app.id)}>
                <Icon name={app.icon} />
                <b>{app.label}</b>
                <small>{sub}</small>
                {badge ? (
                  <span className="dl-app__badge" aria-label={`${badge} waiting`}>
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Contacts({ content }: { content: GameContent }) {
  return (
    <div className="dl-contacts">
      <p className="dl-phone__lead">
        <b>{content.owner.name}</b>, {content.owner.role.toLowerCase()}, {content.owner.place}.
      </p>
      <ul className="dl-rows">
        {content.contact.map((c, i) => (
          <li key={c.label} className="dl-row">
            <a className="dl-row__link" href={c.href} target="_blank" rel="noopener noreferrer" data-autofocus={i === 0 ? "" : undefined}>
              <span className="dl-row__title">{c.label}</span>
              <span className="dl-row__text">{c.text}</span>
            </a>
          </li>
        ))}
      </ul>
      <ProfileLink content={content} />
    </div>
  );
}

/** Which keys do what, for those who have keys. */
function Hints({ device, home }: { device: "keyboard" | "gamepad" | "touch"; home: boolean }) {
  if (device === "touch") return null;
  const pad = device === "gamepad";
  return (
    <footer className="dl-phone__hints" aria-hidden="true">
      <span>
        <Key k={pad ? "A" : "Enter"} device={device} />
        {home ? "Open" : "Choose"}
      </span>
      {!home && (
        <span>
          <Key k={pad ? "B" : "Bksp"} device={device} />
          Home
        </span>
      )}
      <span>
        <Key k={pad ? "Sel" : "Tab"} device={pad ? "keyboard" : device} />
        Put away
      </span>
    </footer>
  );
}

export default function Phone({ content, touch }: { content: GameContent; touch: boolean }) {
  const game = useGame();
  const ui = useUiStore();
  const app = useUi((s) => s.phone.app);
  const clock = useUi((s) => s.clock);
  const cash = useUi((s) => s.cash);
  const device = useUi((s) => s.device);
  // a fact card opened from here lies over the phone and has the keys to itself
  const card = useUi((s) => s.card !== null);
  const [chat, setChat] = useState(false);
  /** the app that was open last: its tile is the selected one on the way back */
  const [last, setLast] = useState<App["id"]>(() => APPS.find((a) => a.id === app)?.id ?? "missions");
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);

  // the map is a screen of its own, not a page of the phone
  const view: View = chat ? "messages" : app === "map" ? "home" : app;
  const close = () => game?.show("play");
  const home = () => {
    setChat(false);
    ui.set({ phone: { app: "home" } });
  };
  const open = (id: App["id"]) => {
    setLast(id);
    if (id === "map") {
      game?.show("map");
      return;
    }
    setChat(id === "messages");
    ui.set({ phone: { app: id === "messages" ? "home" : id } });
  };
  useMenuNav(box, game, { active: !card, tabs: false, onBack: view === "home" ? close : home });

  // a new page: what matters on it is selected and brought into view
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const want =
      el.querySelector<HTMLElement>("[data-autofocus]") ??
      (view === "radio" || view === "settings" ? el.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') : null) ??
      el.querySelector<HTMLElement>(FOCUSABLE) ??
      box.current?.querySelector<HTMLElement>(".dl-phone__back");
    if (!want) return;
    want.focus({ preventScroll: true });
    el.scrollTop = 0;
    // an open row is shown whole, with what it offers
    const r = (want.closest<HTMLElement>("[data-open]") ?? want).getBoundingClientRect();
    const p = el.getBoundingClientRect();
    // what is selected sits in the middle of the page when it is not near the top anyway
    if (r.bottom > p.bottom - 8) el.scrollTop = Math.max(0, r.top - p.top - Math.max(8, (p.height - r.height) / 2));
  }, [view]);

  const current = APPS.find((a) => a.id === view);
  return (
    <div className="dl-veil dl-veil--phone" ref={box} role="dialog" aria-modal="true" aria-label={current ? `Phone: ${current.label}` : "Phone"}>
      <div className="dl-phone" data-view={view} data-tint={current?.tint}>
        <header className="dl-phone__bar">
          {current ? (
            <button type="button" className="dl-phone__back" onClick={home} aria-label={`${current.label}. Back to the home screen`}>
              <Icon name="back" />
              <span>{current.label}</span>
            </button>
          ) : (
            <span className="dl-phone__name">
              {WORDS.hero}&rsquo;s phone
            </span>
          )}
          <span className="dl-phone__status">
            <span className="dl-phone__cash">{money(cash)}</span>
            <span className="dl-phone__clock">{clock}</span>
          </span>
          <button type="button" className="dl-phone__close" onClick={close} aria-label="Put the phone away">
            <Icon name="close" />
          </button>
        </header>
        <div className="dl-phone__page" ref={page} key={view}>
          {view === "home" && <Home content={content} open={open} last={last} />}
          {view === "missions" && <Tickets close={close} />}
          {view === "messages" && <Messages />}
          {view === "profile" && <Facts content={content} />}
          {view === "garage" && <Garage close={close} />}
          {view === "radio" && <Radio />}
          {view === "stats" && <Progress />}
          {view === "contacts" && <Contacts content={content} />}
          {view === "settings" && <SettingsPane />}
        </div>
        <Hints device={touch ? "touch" : device} home={view === "home"} />
      </div>
    </div>
  );
}
