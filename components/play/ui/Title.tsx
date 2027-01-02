"use client";

/** The first screen: the logo, the loading bar while the city is built, then Start. The city turns behind it. */
import { useRef, useState } from "react";
import { WORDS } from "../game/config";
import type { GameContent, SaveData } from "../game/types";
import { QUICK, type Device } from "./controls";
import { Icon, Key, Plate, useMenuNav } from "./kit";
import { useGame, useUi } from "./store";
import "./title.css";

/** Someone has played before: there is something to carry on with. (The parts put their empty lists into a new save, so a list counts only with something in it.) */
const played = (d: SaveData) => d.missionsDone.length > 0 || d.notes.length > 0 || d.cash > 0 || d.at !== null || Object.values(d.collected).some((found) => found.length > 0);

export default function Title({ content, touch }: { content: GameContent; touch: boolean }) {
  const game = useGame();
  const screen = useUi((s) => s.screen);
  const loading = useUi((s) => s.loading);
  const device = useUi((s) => s.device);
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ready = game !== null && screen === "title";
  useMenuNav(box, game, { active: ready, onBack: () => setAsking(false) });

  const shown: Device = touch ? "touch" : device;
  const saved = game ? played(game.save.data) : false;
  const start = () => {
    if (!game) return;
    try {
      // sound may only begin from a tap or a key press, and this is the first one
      game.audio.unlock();
    } catch (err) {
      game.warn("audio.unlock", err);
    }
    game.show("play");
  };
  const restart = () => {
    if (!game) return;
    game.save.reset();
    location.reload();
  };
  const percent = Math.round(Math.min(1, Math.max(0, loading.progress)) * 100);

  return (
    <div className="dl-title" data-ready={ready ? "" : undefined} ref={box}>
      <div className="dl-title__shade" aria-hidden="true" />
      <div className="dl-title__main">
        <h1 className="dl-logo">
          <span className="dl-logo__word">{WORDS.title}</span>
          <span className="dl-logo__line" aria-hidden="true" />
        </h1>
        <p className="dl-title__pitch">
          An open-world courier game. Every delivery unlocks one true thing about <b>{content.owner.name}</b>.
        </p>

        {!ready ? (
          <div className="dl-loader" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Loading the city">
            <div className="dl-loader__bar">
              <span style={{ transform: `scaleX(${percent / 100})` }} />
            </div>
            <p className="dl-loader__text">
              <span>{loading.label ? `${loading.label}…` : "Unfolding the map…"}</span>
              <b>{percent}%</b>
            </p>
          </div>
        ) : asking ? (
          <div className="dl-title__ask">
            <p>Start over? Your tickets, facts and {WORDS.cash} are cleared. Settings stay.</p>
            <div className="dl-title__actions">
              <Plate kind="danger" onClick={restart}>
                Yes, start over
              </Plate>
              <Plate onClick={() => setAsking(false)} auto>
                Keep my game
              </Plate>
            </div>
          </div>
        ) : (
          <div className="dl-title__actions">
            {saved ? (
              <>
                <Plate kind="go" onClick={start} auto icon="arrow">
                  Continue
                </Plate>
                <Plate onClick={() => setAsking(true)}>New game</Plate>
              </>
            ) : (
              <Plate kind="go" onClick={start} auto icon="arrow">
                Start
              </Plate>
            )}
          </div>
        )}

        <ul className="dl-quick" aria-label="Controls">
          {QUICK[shown].map((q) => (
            <li key={q.text}>
              {q.keys.length > 0 && (
                <span className="dl-quick__keys">
                  {q.keys.map((k) => (
                    <Key key={k} k={k} device={shown} />
                  ))}
                </span>
              )}
              <span>{q.text}</span>
            </li>
          ))}
        </ul>
        <a className="dl-link dl-title__out" href={content.links.home}>
          Read the profile instead
        </a>
      </div>
      <p className="dl-title__sound">
        <Icon name="sound" />
        <span>Best with the sound on</span>
      </p>
    </div>
  );
}
