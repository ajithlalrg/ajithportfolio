"use client";

/** After the last ticket: what was done in the night, what Kit is now, and three ways on from here. */
import { useRef } from "react";
import { WORDS } from "../game/config";
import type { Game, GameContent } from "../game/types";
import { Icon, Plate, useMenuNav } from "./kit";
import { useGame, useUi } from "./store";
import "./ending.css";

/** Seconds as "1 h 07 min" or "23 min". */
function span(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

/** How long the night took: what the save has counted when some part counts it, and this visit's clock otherwise. */
function played(game: Game | null) {
  if (!game) return "";
  const kept = game.save.data.stats;
  const counted = kept.playSeconds ?? kept.secondsPlayed ?? kept.timePlayed ?? 0;
  return span(counted > 0 ? counted : game.time);
}

export default function Ending({ content }: { content: GameContent }) {
  const game = useGame();
  const notes = useUi((s) => s.notes);
  const missions = useUi((s) => s.missions);
  const completion = useUi((s) => s.completion);
  const rank = useUi((s) => s.rank);
  const stats = useUi((s) => s.stats);
  const box = useRef<HTMLDivElement>(null);
  const close = () => {
    if (game) {
      // the night is over for good: the city is handed back by day
      const h = game.env.hour;
      if (h < 7 || h > 17.5) game.env.setHour(8);
      if (game.env.weather !== "clear") game.env.setWeather("clear", 2);
    }
    game?.show("play");
  };
  useMenuNav(box, game, { active: true, onBack: close });
  const found = notes.filter((n) => n.unlocked).length;
  const shipped = missions.filter((m) => m.state === "done").length;
  // a part that keeps its own count of the time says it in its own words
  const clock = stats.find((s) => /time|played/i.test(s.label));
  const more = stats.filter((s) => s !== clock).slice(0, 4);
  const sums: { label: string; value: string; of?: string }[] = [
    { label: `${WORDS.mission.charAt(0).toUpperCase()}${WORDS.mission.slice(1)}s shipped`, value: String(shipped), of: `/${missions.length}` },
    { label: "Facts unlocked", value: String(found), of: `/${notes.length}` },
    { label: "Time played", value: clock ? clock.value : played(game) },
    { label: "Of everything done", value: String(Math.round(completion)), of: "%" },
  ];
  return (
    <div className="dl-veil dl-veil--ending" ref={box} role="dialog" aria-modal="true" aria-labelledby="dl-ending-title">
      <div className="dl-ending">
        <p className="dl-ending__stamp" aria-hidden="true">
          {WORDS.passed}
        </p>
        <h2 className="dl-ending__title" id="dl-ending-title">
          Release Night is out
        </h2>
        {rank && (
          <p className="dl-ending__rank">
            <Icon name="star" />
            <span>
              {WORDS.hero} is now <b>{rank}</b>
            </span>
          </p>
        )}
        <p className="dl-ending__text">
          Every {WORDS.mission} delivered before sunrise. The cards you unlocked are the real story of {content.owner.name}; {WORDS.city} stays open by day, and there is plenty left to find.
        </p>
        <dl className="dl-ending__sums">
          {sums.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>
                {s.value}
                {s.of && <small>{s.of}</small>}
              </dd>
            </div>
          ))}
        </dl>
        {more.length > 0 && (
          <dl className="dl-ending__more">
            {more.map((s) => (
              <div key={s.label}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="dl-ending__actions">
          <Plate kind="go" auto onClick={close} icon="arrow">
            Keep playing
          </Plate>
          <a className="dl-plate dl-plate--plain" href={content.links.home}>
            <span>Read the profile</span>
          </a>
          <a className="dl-plate dl-plate--plain" href={content.links.contact}>
            <span>Get in touch</span>
            <Icon name="arrow" />
          </a>
        </div>
        <p className="dl-ending__day">Day Shift: every {WORDS.mission} can be played again from the phone.</p>
      </div>
    </div>
  );
}
