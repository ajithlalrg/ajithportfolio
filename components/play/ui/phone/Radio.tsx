"use client";

/**
 * The phone's Radio app: live stations from the internet (English hits, and those of the listener's country), the
 * city's own four stations, and My Music, where players put their own songs.
 * The audio part owns the lists and the playing; this only shows them and passes the presses on.
 */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { regionOfBrowser, type RadioStation } from "@/lib/radio";
import type { AudioApi, Game, RadioLive, RadioTrack } from "../../game/types";
import { WORDS } from "../../game/config";
import { Icon, Plate } from "../kit";
import { useGame, useUi } from "../store";
import "./radio.css";

/** What the built-in stations play, in the order of the dial. */
const SOUND = ["Bright night-drive synths", "Slow beats, low lights", "Fast, loud and urgent", "Chips and bleeps"];
const MY_MUSIC = "My Music";
/** Some systems grey out files whose kind they do not know: naming the endings helps them. */
const ACCEPT = "audio/*,.mp3,.m4a,.aac,.ogg,.opus,.flac,.wav";
/** How long "Remove all" stays ready for its second press, in milliseconds. */
const ARMED = 4000;

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const weight = (bytes: number) => {
  const mb = bytes / 1e6;
  if (mb >= 1000) return `${(mb / 1000).toFixed(1)} GB`;
  return mb >= 10 ? `${Math.round(mb)} MB` : mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
};
const songs = (n: number) => (n === 1 ? "1 song" : `${n} songs`);

/** The countries on offer in the picker: the ones with the most stations and listeners, by their two letters. */
const COUNTRIES = "AE AR AT AU BD BE BR CA CH CL CN CO DE DK EG ES FI FR GB GR ID IE IL IN IT JP KE KR LK MX MY NG NL NO NP NZ PH PK PL PT RO RU SA SE SG TH TR UA US VN ZA".split(" ");
/** Where the open directory lives: its name in the small print leads there. */
const DIRECTORY = "https://www.radio-browser.info/";

const GLYPH = {
  star: "M12 2.500l2.900 6.300 6.900.800-5.100 4.700 1.400 6.800L12 17.700l-6.100 3.400 1.400-6.800L2.200 9.600l6.900-.800L12 2.500Z",
  play: "M6 3l15 9-15 9V3Z",
  next: "M4 4l11 8-11 8V4Zm12 0h4v16h-4V4Z",
  prev: "M20 4v16L9 12l11-8ZM4 4h4v16H4V4Z",
  shuffle: "M16 3l6 4.500-6 4.500V9h-2.200l-2.700 3 2.700 3H16v-3l6 4.500-6 4.500v-3h-3.500l-3.400-3.900L5.700 18H2v-3h2.400L7.100 12 4.400 9H2V6h3.700l3.400 3.900L12.500 6H16V3Z",
} as const;
const Glyph = ({ name }: { name: keyof typeof GLYPH }) => (
  <svg className="dl-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={GLYPH[name]} fill="currentColor" />
  </svg>
);
const Bars = ({ still }: { still?: boolean }) => (
  <span className="dl-bars" data-still={still ? "" : undefined} aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
);

/* the audio part is changed here, outside the components, which only ever read it */
const tuneTo = (game: Game, station: number) => {
  game.audio.station = station;
};
const setPlaying = (audio: AudioApi, on: boolean) => {
  audio.playing = on;
};
const setShuffle = (audio: AudioApi, on: boolean) => {
  audio.shuffle = on;
};

/** Draws again whenever the dial or the list of songs changes. */
function useRadio(game: Game | null) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!game) return;
    const offs = [game.events.on("radio:change", again), game.events.on("radio:tracks", again), game.events.on("radio:live", again)];
    return () => offs.forEach((off) => off());
  }, [game]);
  return game?.audio ?? null;
}

/** The line that fills as the song plays. It has a clock of its own, so that the list is not drawn again for it. */
function Progress({ game, track }: { game: Game; track: RadioTrack }) {
  const [at, setAt] = useState(() => game.audio.trackTime ?? 0);
  useEffect(() => {
    const t = setInterval(() => setAt(game.audio.trackTime ?? 0), 250);
    return () => clearInterval(t);
  }, [game]);
  const share = track.seconds > 0 ? Math.min(1, at / track.seconds) : 0;
  return (
    <div className="dl-deck__time">
      <span>{time(at)}</span>
      <span className="dl-deck__line" aria-hidden="true">
        <i style={{ transform: `scaleX(${share})` }} />
      </span>
      <span>{track.seconds > 0 ? time(track.seconds) : "\u2013:\u2013\u2013"}</span>
    </div>
  );
}

function DeckKey({ label, onClick, on, big, children }: { label: string; onClick: () => void; on?: boolean; big?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={big ? "dl-deck__key dl-deck__key--big" : "dl-deck__key"} aria-label={label} title={label} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function MyMusic({ game, audio, choose }: { game: Game; audio: AudioApi; choose: () => void }) {
  const box = useRef<HTMLElement>(null);
  /** the place in the list whose song has just been removed: the next one there takes the focus */
  const refocus = useRef(-1);
  const [armed, setArmed] = useState(false);
  const tracks = audio.tracks ?? [];
  const track = audio.track ?? null;
  const playing = Boolean(audio.playing);
  const adding = audio.adding ?? null;
  const loose = audio.tracksLoose ?? 0;

  useLayoutEffect(() => {
    if (refocus.current < 0) return;
    const keys = box.current?.querySelectorAll<HTMLElement>(".dl-song__x");
    const next = keys?.[Math.min(refocus.current, keys.length - 1)] ?? box.current?.querySelector<HTMLElement>(".dl-mine__head button");
    refocus.current = -1;
    next?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), ARMED);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <section className="dl-mine" ref={box} aria-label={MY_MUSIC}>
      <header className="dl-mine__head">
        <div>
          <h3>{MY_MUSIC}</h3>
          <p>{tracks.length > 0 ? `${songs(tracks.length)}, ${weight(audio.trackBytes ?? 0)}` : "Your own station"}</p>
        </div>
        <Plate kind={tracks.length ? "plain" : "go"} icon="music" onClick={choose}>
          {adding ? `Adding ${Math.min(adding.done + 1, adding.total)} of ${adding.total}` : "Add songs"}
        </Plate>
      </header>

      {track || tracks.length > 0 ? (
        <div className="dl-deck" data-on={playing ? "" : undefined}>
          <div className="dl-deck__keys">
            <DeckKey label="Previous song" onClick={() => audio.prevTrack?.()}>
              <Glyph name="prev" />
            </DeckKey>
            <DeckKey label={playing ? "Pause" : "Play"} big onClick={() => setPlaying(audio, !playing)}>
              {playing ? <Icon name="pause" /> : <Glyph name="play" />}
            </DeckKey>
            <DeckKey label="Next song" onClick={() => audio.nextTrack?.()}>
              <Glyph name="next" />
            </DeckKey>
            <DeckKey label="Shuffle" on={Boolean(audio.shuffle)} onClick={() => setShuffle(audio, !audio.shuffle)}>
              <Glyph name="shuffle" />
            </DeckKey>
          </div>
          {track && <Progress key={track.id} game={game} track={track} />}
        </div>
      ) : (
        <p className="dl-mine__empty">Any song, any artist: pick files from this device, or drop them anywhere on the game, and drive to them.</p>
      )}

      {tracks.length > 0 && (
        <ol className="dl-songs">
          {tracks.map((t, i) => {
            const on = track?.id === t.id;
            return (
              <li key={t.id} className="dl-song" data-on={on ? "" : undefined}>
                <button
                  type="button"
                  className="dl-song__play"
                  aria-label={`${on && playing ? "Pause" : "Play"} ${t.title}${t.artist ? `, ${t.artist}` : ""}`}
                  onClick={() => (on ? setPlaying(audio, !playing) : audio.playTrack?.(t.id))}
                >
                  <span className="dl-song__n">{on ? <Bars still={!playing} /> : i + 1}</span>
                  <span className="dl-song__name">
                    <b dir="auto">{t.title}</b>
                    {t.artist && <small>{t.artist}</small>}
                  </span>
                  {t.seconds > 0 && <span className="dl-song__time">{time(t.seconds)}</span>}
                </button>
                <button
                  type="button"
                  className="dl-song__x"
                  aria-label={`Remove ${t.title}`}
                  title="Remove"
                  onClick={() => {
                    refocus.current = i;
                    audio.removeTrack?.(t.id);
                  }}
                >
                  <Icon name="close" />
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <p className="dl-mine__safe">
        <Icon name="lock" />
        <span>
          Your songs stay on this device. They are never uploaded.
          {loose > 0 && ` ${loose === tracks.length ? "They are" : `${songs(loose)} of these`} here for this visit only.`}
        </span>
      </p>
      {tracks.length > 0 && (
        <button
          type="button"
          className="dl-mine__clear"
          data-armed={armed ? "" : undefined}
          onClick={() => {
            if (!armed) return setArmed(true);
            setArmed(false);
            refocus.current = 0;
            audio.clearTracks?.();
          }}
        >
          {armed ? `Press again to remove ${songs(tracks.length)}` : "Remove all"}
        </button>
      )}
    </section>
  );
}

/** One live station: the key that tunes it in, and the star that keeps it on the dial. */
function Row({ s, live, first, local }: { s: RadioStation; live: RadioLive; first?: boolean; local?: boolean }) {
  const on = live.current?.id === s.id;
  const tuning = on && live.status !== "playing";
  const starred = live.starred.some((x) => x.id === s.id);
  // a station of the listener's own country need not say which country it is from
  const facts = [local ? "" : s.country || s.countryCode, s.language.join(", "), s.tags.slice(0, 3).join(", ")].filter(Boolean).join(" \u00b7 ");
  return (
    <li className="dl-live" data-on={on ? "" : undefined}>
      <button type="button" role="radio" aria-checked={on} data-autofocus={on || first ? "" : undefined} className="dl-live__play" aria-label={`${s.name}. ${facts}. ${s.bitrate} kilobits`} onClick={() => live.tune(s)}>
        <span className="dl-live__n">{on ? <Bars still={tuning} /> : <Glyph name="play" />}</span>
        <span className="dl-live__name">
          <b dir="auto">{s.name}</b>
          <small>{tuning ? "Tuning in\u2026" : facts || "Live"}</small>
        </span>
        <span className="dl-live__rate">
          {s.bitrate}
          <i>k</i>
        </span>
      </button>
      <button type="button" className="dl-live__star" aria-pressed={starred} aria-label={starred ? `Take ${s.name} off the dial` : `Keep ${s.name} on the dial`} title={starred ? "Starred: on the dial" : "Star: keep it on the dial"} onClick={() => live.star(s)}>
        <Glyph name="star" />
      </button>
    </li>
  );
}

/** The live half of the app: starred stations, English hits, and the stations of a country. */
function LiveRadio({ live, focusFirst }: { live: RadioLive; focusFirst: boolean }) {
  const [tongue, setTongue] = useState("");
  const [picking, setPicking] = useState(false);
  const pick = useRef<HTMLButtonElement>(null);
  const guide = live.guide;
  const local = guide?.local;
  const where = guide?.country ?? null;

  // the languages heard in this country, the most stations first
  const tongues = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of local ?? []) for (const l of s.language) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  }, [local]);
  const spoken = tongues.includes(tongue) ? tongue : "";
  const shown = (spoken ? local?.filter((s) => s.language.includes(spoken)) : local) ?? [];
  const countries = useMemo(() => {
    let name = (code: string) => code;
    try {
      const names = new Intl.DisplayNames(["en"], { type: "region" });
      name = (code) => names.of(code) ?? code;
    } catch {
      // an old browser: the two letters will do
    }
    return COUNTRIES.map((code) => ({ code, name: name(code) })).sort((a, b) => a.name.localeCompare(b.name));
  }, []);
  // the picker closes on the key that opened it, which is gone by then: the selection goes back to where it was
  useLayoutEffect(() => {
    if (!picking && document.activeElement === document.body) pick.current?.focus({ preventScroll: true });
  }, [picking]);

  const again = () => live.region(where?.code ?? regionOfBrowser() ?? "US");

  return (
    <div className="dl-bands">
      {live.starred.length > 0 && (
        <section className="dl-band" aria-label="Starred stations">
          <header className="dl-band__head">
            <h3>Starred</h3>
            <p>On the dial</p>
          </header>
          <ol className="dl-lives" role="radiogroup">
            {live.starred.map((s) => (
              <Row key={s.id} s={s} live={live} />
            ))}
          </ol>
        </section>
      )}

      <section className="dl-band" aria-label="English hits">
        <header className="dl-band__head">
          <h3>English hits</h3>
          <p>{guide ? "Live, from around the world" : live.guideState === "down" ? "Out of reach" : "Looking\u2026"}</p>
        </header>
        {guide && guide.english.length > 0 ? (
          <ol className="dl-lives" role="radiogroup">
            {guide.english.map((s, i) => (
              <Row key={s.id} s={s} live={live} first={focusFirst && i === 0} />
            ))}
          </ol>
        ) : live.guideState === "down" ? (
          <div className="dl-band__empty">
            <p>Live radio cannot be reached right now. The city&rsquo;s own stations play on.</p>
            <Plate kind="plain" onClick={again}>
              Try again
            </Plate>
          </div>
        ) : (
          <p className="dl-band__empty">Looking for live stations&hellip;</p>
        )}
      </section>

      {guide && (
        <section className="dl-band" aria-label={where ? `Stations of ${where.name}` : "Stations near you"}>
          <header className="dl-band__head">
            <h3>{where ? `Near you: ${where.name}` : "Near you"}</h3>
            <button type="button" ref={pick} className="dl-band__pick" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
              {picking ? "Close" : where ? "Change country" : "Choose a country"}
            </button>
          </header>
          {picking && (
            <div className="dl-pills dl-pills--pick" role="group" aria-label="Countries">
              <button
                type="button"
                className="dl-pill"
                onClick={() => {
                  setPicking(false);
                  setTongue("");
                  live.region("");
                }}
              >
                Where I am
              </button>
              {countries.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className="dl-pill"
                  aria-pressed={c.code === where?.code}
                  onClick={() => {
                    setPicking(false);
                    setTongue("");
                    live.region(c.code);
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
          {!picking && tongues.length > 1 && (
            <div className="dl-pills" role="group" aria-label="Languages">
              <button type="button" className="dl-pill" aria-pressed={!spoken} onClick={() => setTongue("")}>
                All
              </button>
              {tongues.slice(0, 7).map((l) => (
                <button key={l} type="button" className="dl-pill" aria-pressed={spoken === l} onClick={() => setTongue(l)}>
                  {l}
                </button>
              ))}
            </div>
          )}
          {!picking &&
            (live.guideState === "loading" ? (
              <p className="dl-band__empty">Looking for stations&hellip;</p>
            ) : shown.length > 0 ? (
              <ol className="dl-lives" role="radiogroup">
                {shown.map((s) => (
                  <Row key={s.id} s={s} live={live} local />
                ))}
              </ol>
            ) : (
              <p className="dl-band__empty">{where ? `No stations of ${where.name} that a browser can play were found.` : "Choose a country to hear its stations."}</p>
            ))}
        </section>
      )}
    </div>
  );
}

export default function Radio() {
  const game = useGame();
  const audio = useRadio(game);
  const onFoot = useUi((s) => s.mode === "foot");
  // the notes of the game are hidden behind the phone: the ones about the radio are shown here as well
  const told = useUi((s) =>
    s.toasts
      .filter((t) => t.icon === "music")
      .slice(-2)
      .map((t) => t.text)
      .join(" "),
  );
  const picker = useRef<HTMLInputElement>(null);
  if (!game || !audio) return null;

  const choose = () => {
    // browsers open their file window only for a real key, click or tap, and a gamepad is none of these
    if (navigator.userActivation && !navigator.userActivation.isActive) {
      game.ui.toast("To choose files, use a key, a click or a tap. You can also drop songs on the game.", "music", 6);
      return;
    }
    picker.current?.click();
  };
  const add = async (files: File[]) => {
    const first = !audio.tracks?.length;
    const added = (await audio.addFiles?.(files)) ?? 0;
    // whoever adds their first songs wants to hear them
    const song = audio.tracks?.[0];
    if (first && added > 0 && song) audio.playTrack?.(song.id);
  };

  const live = audio.live ?? null;
  const onLive = live?.current ?? null;
  // without the live half (a stand-in, an older part) the dial is the city's stations alone
  const city = live ? live.city : audio.stations.filter((s) => s !== MY_MUSIC);
  const cityAt = live ? live.cityAt : audio.station < city.length ? audio.station : -1;
  const at = audio.station;
  const mine = !onLive && at >= 0 && cityAt < 0;
  const track = mine ? (audio.track ?? null) : null;
  const paused = mine && !audio.playing;
  const tuning = onLive !== null && live?.status !== "playing";
  const tuneCity = (i: number) => (live ? live.tuneCity(i) : tuneTo(game, i));
  const tuneMine = () => (audio.tracks?.length ? setPlaying(audio, true) : choose());

  const title = onLive ? onLive.name : at < 0 ? "Radio off" : (track?.title ?? (mine ? MY_MUSIC : city[cityAt]));
  const line = onLive
    ? tuning
      ? "Tuning in\u2026"
      : [onLive.country || onLive.countryCode, onLive.tags.slice(0, 2).join(", ")].filter(Boolean).join(" \u00b7 ")
    : at < 0
      ? "Pick a station"
      : mine
        ? paused
          ? "Paused"
          : track?.artist || MY_MUSIC
        : (SOUND[cityAt] ?? "On air");
  const note = [live?.note, told].filter(Boolean).join(" ");

  return (
    <div className="dl-tuner" data-station={onLive ? "live" : at < 0 ? "off" : mine ? "mine" : cityAt}>
      <div className="dl-tuner__face">
        <div className="dl-tuner__now" aria-live="polite">
          <p className="dl-tuner__name" dir="auto">
            {title}
          </p>
          <p className="dl-tuner__line">
            {onLive && !tuning && <em className="dl-tuner__live">Live</em>}
            {line}
          </p>
        </div>
        {at >= 0 && <Bars still={paused || tuning} />}
        {/* a dial with its needle: where the station sits among the others */}
        <div className="dl-tuner__dial" aria-hidden="true" style={{ "--at": at < 0 ? 0 : (at + 1) / (audio.stations.length + 0.5) } as CSSProperties}>
          <i />
        </div>
      </div>
      <p className="dl-tuner__note" aria-live="polite">
        {note}
      </p>
      {onFoot && <p className="dl-tuner__hint">On foot, the radio plays only while this is open.</p>}

      {live && <LiveRadio live={live} focusFirst={at < 0} />}

      <section className="dl-band" aria-label={`The stations of ${WORDS.city}`}>
        <header className="dl-band__head">
          <h3>{WORDS.city}</h3>
          <p>The city&rsquo;s own stations</p>
        </header>
        <div className="dl-stations" role="radiogroup" aria-label="Stations">
          {city.map((name, i) => (
            <button key={name} type="button" role="radio" aria-checked={i === cityAt} data-autofocus={i === cityAt ? "" : undefined} className="dl-station" data-station={i} onClick={() => tuneCity(i)}>
              <span>{name}</span>
              <small>{SOUND[i]}</small>
            </button>
          ))}
          <button type="button" role="radio" aria-checked={mine} data-autofocus={mine ? "" : undefined} className="dl-station" data-station="mine" onClick={tuneMine}>
            <span>{MY_MUSIC}</span>
            {!audio.tracks?.length && <small>Add your songs</small>}
          </button>
          <button type="button" role="radio" aria-checked={at < 0} className="dl-station" data-station="off" onClick={() => tuneTo(game, -1)}>
            <span>Off</span>
          </button>
        </div>
      </section>

      {audio.addFiles && <MyMusic game={game} audio={audio} choose={choose} />}
      <input
        ref={picker}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        aria-label="Add songs"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          // emptied, so that the same file can be chosen again after it was removed
          e.currentTarget.value = "";
          if (files.length) void add(files);
        }}
      />
      {live && (
        <p className="dl-tuner__print">
          Live stations are streamed straight from the broadcasters and found through the open directory{" "}
          <a href={DIRECTORY} target="_blank" rel="noopener noreferrer">
            Radio Browser
          </a>
          . Nothing about the listener is stored or sent by this site.
        </p>
      )}
    </div>
  );
}
