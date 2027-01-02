"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { RadioStation, RadioStatus } from "@/lib/radio";
import { canSetVolume, type Dial, radio, shown } from "./store";
import "./radio.css";

/** The countries on offer: the ones with the most stations and listeners, by their two letters. */
const COUNTRIES =
  "AE AR AT AU BD BE BR CA CH CL CN CO DE DK EG ES FI FR GB GR ID IE IL IN IT JP KE KR LK MX MY NG NL NO NP NZ PH PK PL PT RO RU SA SE SG TH TR UA US VN ZA".split(
    " ",
  );
const STATE: Record<RadioStatus, string> = {
  idle: "Off",
  error: "Off",
  connecting: "Tuning in",
  playing: "On air",
  stalled: "Reconnecting",
};
/** The big level meter behind the station's name: how high each of its bars stands, of 1. */
const WAVE = [0.34, 0.62, 0.48, 0.8, 0.56, 0.92, 0.7, 0.44, 0.86, 0.6, 1, 0.74, 0.5, 0.82];
/** How many languages get a chip of their own. */
const MOST_TONGUES = 6;

const Meter = () => (
  <i className="rd-meter" aria-hidden="true">
    <b />
    <b />
    <b />
    <b />
  </i>
);
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
    <path d={d} fill="currentColor" />
  </svg>
);
const shape = {
  play: "M7 4.5v15a1 1 0 0 0 1.5.86l13-7.5a1 1 0 0 0 0-1.72l-13-7.5A1 1 0 0 0 7 4.5z",
  stop: "M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  next: "M5 5.6v12.8a.8.8 0 0 0 1.24.67L15 13.3V18a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v4.7L6.24 4.93A.8.8 0 0 0 5 5.6z",
  prev: "M19 5.6v12.8a.8.8 0 0 1-1.24.67L9 13.3V18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v4.7l8.76-5.77A.8.8 0 0 1 19 5.6z",
  star: "M12 2.6l2.83 6.02 6.57.82-4.84 4.5 1.27 6.5L12 17.2l-5.83 3.24 1.27-6.5-4.84-4.5 6.57-.82z",
  close: "M6.4 4.3 12 9.9l5.6-5.6 2.1 2.1-5.6 5.6 5.6 5.6-2.1 2.1-5.6-5.6-5.6 5.6-2.1-2.1 5.6-5.6-5.6-5.6z",
};

function Star({ station, starred }: { station: RadioStation | null; starred: boolean }) {
  return (
    <button
      type="button"
      className="rd-star"
      aria-pressed={starred}
      aria-label={station ? `Keep ${station.name} in Starred` : "Keep this station in Starred"}
      disabled={!station}
      onClick={() => station && radio.star(station)}
    >
      <Icon d={shape.star} />
    </button>
  );
}

/** The player: what is on, the keys, and the lists of stations. Drawn under the bar, or as a sheet on a phone. */
export default function RadioPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const v = useSyncExternalStore(radio.subscribe, radio.get, radio.get);
  const play = useRef<HTMLButtonElement>(null);
  const dialed = useRef<HTMLButtonElement>(null);
  /** what has the focus in here */
  const held = useRef<Element | null>(null);

  useEffect(() => {
    radio.open();
    play.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  // a button that goes away when it is pressed (the star of a starred station, "Try again") would leave the focus nowhere
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) dialed.current?.focus({ preventScroll: true });
  });

  const { guide, station } = v;
  const where = guide?.country ?? null;
  const on = v.status === "connecting" || v.status === "playing" || v.status === "stalled";
  const list = shown(v);
  const kept = (s: RadioStation) => v.starred.some((x) => x.id === s.id);

  // the languages heard in this country, the most stations first
  const tongues = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of guide?.local ?? []) for (const l of s.language) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MOST_TONGUES)
      .map(([l]) => l);
  }, [guide]);
  const countries = useMemo(() => {
    let name = (code: string) => code;
    try {
      const names = new Intl.DisplayNames(["en"], { type: "region" });
      name = (code) => names.of(code) ?? code;
    } catch {
      // an old browser: the two letters will do
    }
    const codes = v.region && !COUNTRIES.includes(v.region) ? [...COUNTRIES, v.region] : COUNTRIES;
    return codes.map((code) => ({ code, name: name(code) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [v.region]);

  const dials: [Dial, string, number][] = [
    ["english", "English hits", guide?.english.length ?? 0],
    ["local", where ? `Near you: ${where.name}` : "Near you", guide?.local.length ?? 0],
    ["starred", "Starred", v.starred.length],
  ];
  const lost = !!guide?.down && v.dial !== "starred";
  const empty = lost
    ? "The station directory cannot be reached right now, so there is no list to show."
    : !guide && v.dial !== "starred"
      ? "Finding stations…"
      : v.dial === "starred"
        ? "No station is starred yet. Press the star beside a station to keep it here."
        : v.dial === "local"
          ? where
            ? `No music station of ${where.name} is on the air right now. Try another country.`
            : "Choose a country to hear its stations."
          : "No station is on the air right now.";

  return (
    <section
      id={id}
      className="rd"
      aria-label="Radio"
      data-status={v.status}
      onFocus={(e) => {
        held.current = e.target;
      }}
      onBlur={() => {
        held.current = null;
      }}
    >
      <div className="rd-deck">
        <i className="rd-wave" aria-hidden="true">
          {WAVE.map((h, i) => (
            <b key={i} style={{ "--h": h } as React.CSSProperties} />
          ))}
        </i>
        <p className="rd-state" role="status">
          <Meter />
          {STATE[v.status]}
        </p>
        <button type="button" className="rd-close" aria-label="Close the radio" onClick={onClose}>
          <Icon d={shape.close} />
        </button>
        <h2 className="rd-name">
          <span dir="auto">{station ? station.name : guide ? "No station" : "Finding stations"}</span>
        </h2>
        {/* Two lines, always: the station's particulars, or what the listener should know in their place. */}
        <div className="rd-about">
          {!v.note && (
            <p className="rd-where">
              <span>{(station && [station.country, station.language.join(", ")].filter(Boolean).join(" · ")) || "Live radio"}</span>
              {station && (
                <span>
                  <span className="mk-hide">. </span>
                  {[station.tags.slice(0, 3).join(", "), station.bitrate ? `${station.bitrate} kbit/s ${station.codec}` : station.codec]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </p>
          )}
          <p className="rd-note" role="status">
            {v.note}
          </p>
        </div>
        <div className="rd-keys">
          <button type="button" className="rd-key" aria-label="Previous station" disabled={!list.length} onClick={() => radio.step(-1)}>
            <Icon d={shape.prev} />
          </button>
          <button
            ref={play}
            type="button"
            className="rd-play"
            aria-label={on ? "Stop" : station ? `Play ${station.name}` : "Play"}
            aria-disabled={!station}
            onClick={() => radio.toggle()}
          >
            <Icon d={on ? shape.stop : shape.play} />
          </button>
          <button type="button" className="rd-key" aria-label="Next station" disabled={!list.length} onClick={() => radio.step(1)}>
            <Icon d={shape.next} />
          </button>
          <Star station={station} starred={!!station && kept(station)} />
          {canSetVolume() && (
            <label className="rd-vol">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(v.volume * 100)}
                style={{ "--at": `${Math.round(v.volume * 100)}%` } as React.CSSProperties}
                onChange={(e) => radio.setVolume(Number(e.target.value) / 100)}
              />
            </label>
          )}
        </div>
      </div>

      <div className="rd-guide">
        <div className="rd-dials" role="group" aria-label="Lists of stations">
          {dials.map(([dial, label, count]) => (
            <button key={dial} ref={v.dial === dial ? dialed : undefined} type="button" aria-pressed={v.dial === dial} onClick={() => radio.setDial(dial)}>
              {label}
              {count > 0 && (
                <small>
                  <span className="mk-hide">, </span>
                  {count}
                  <span className="mk-hide"> stations</span>
                </small>
              )}
            </button>
          ))}
        </div>

        {v.dial === "local" && (
          <div className="rd-sift">
            <label className="rd-land">
              <span>Country</span>
              <select value={v.region ?? ""} onChange={(e) => radio.setCountry(e.target.value || null)}>
                <option value="">Where I am</option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {tongues.length > 1 && (
              <div className="rd-tongues" role="group" aria-label="Filter by language">
                {["", ...tongues].map((t) => (
                  <button key={t} type="button" aria-pressed={v.tongue === t} onClick={() => radio.setTongue(t)}>
                    {t || "All"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="rd-list" aria-busy={v.loading}>
          {list.length > 0 && !lost ? (
            <ol role="list">
              {list.map((s, i) => {
                const now = s.id === station?.id;
                const about = v.dial === "local" ? s.language.join(", ") || s.tags.slice(0, 2).join(", ") : s.country;
                return (
                  <li key={s.id} data-now={now || undefined} data-on={(now && on) || undefined}>
                    <button type="button" className="rd-st" aria-current={now || undefined} onClick={() => radio.choose(s)}>
                      <span className="rd-no" aria-hidden="true">
                        {now && on ? <Meter /> : i + 1}
                      </span>
                      <span className="rd-st-name" dir="auto">
                        {s.name}
                      </span>
                      {about && (
                        <span className="rd-st-about">
                          <span className="mk-hide">, </span>
                          {about}
                        </span>
                      )}
                    </button>
                    <Star station={s} starred={kept(s)} />
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="rd-empty">
              {empty}{" "}
              {lost && !v.loading && (
                <button type="button" className="rd-again" onClick={() => radio.retry()}>
                  Try again
                </button>
              )}
            </p>
          )}
        </div>

        <p className="rd-small">
          Stations are streamed straight from the broadcasters and found through the open directory{" "}
          <a href="https://www.radio-browser.info/" target="_blank" rel="noopener noreferrer">
            Radio Browser
          </a>
          . This site stores and sends nothing about you.
        </p>
      </div>
    </section>
  );
}
