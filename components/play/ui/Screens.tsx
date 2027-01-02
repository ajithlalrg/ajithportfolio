"use client";

/** Everything drawn over the 3D picture: which screens are up is decided here, and each lives in its own file. */
import { useEffect, type MouseEvent } from "react";
import type { GameContent } from "../game/types";
import Card from "./Card";
import Ending from "./Ending";
import Fail from "./Fail";
import Hud from "./Hud";
import { MapContext, useCoarse, useMapAttach } from "./kit";
import MapScreen from "./MapScreen";
import Pause from "./Pause";
import Phone from "./Phone";
import { keepUnread } from "./phone/parts";
import { useGame, useUi } from "./store";
import Title from "./Title";
import Touch, { TurnHint } from "./Touch";
import Unsupported from "./Unsupported";
import "./base.css";
import "./menus.css";

export default function Screens({ content }: { content: GameContent }) {
  const game = useGame();
  const screen = useUi((s) => s.screen);
  const device = useUi((s) => s.device);
  const card = useUi((s) => s.card !== null);
  const fail = useUi((s) => s.fail !== null);
  const cinematic = useUi((s) => s.cinematic);
  const error = useUi((s) => s.error);
  const coarse = useCoarse();
  const attach = useMapAttach(game);
  useEffect(() => (game ? keepUnread(game) : undefined), [game]);

  if (screen === "unsupported") return <Unsupported content={content} error={error} />;

  // a phone shows its controls before the first touch; a gamepad plugged into one takes them away again
  const touch = device === "touch" || (coarse && device !== "gamepad");
  const front = game === null || screen === "title" || screen === "loading";
  const playing = screen === "play";
  const free = playing && !card && !fail;

  /** Keys and gamepads get their click from the game; a mouse or a finger gets it here. */
  const click = (e: MouseEvent) => {
    if (e.detail < 1 || !(e.target instanceof Element) || !e.target.closest("button, a")) return;
    try {
      game?.audio.sfx("click");
    } catch {
      // sound is never worth a broken button
    }
  };

  return (
    <MapContext.Provider value={attach}>
      <div className="dl-ui" data-device={touch ? "touch" : device} onClickCapture={click} onContextMenu={(e) => e.preventDefault()}>
        {!front && <Hud hidden={!playing} touch={touch} />}
        {!front && touch && free && !cinematic && <Touch />}
        {front && <Title content={content} touch={touch} />}
        {screen === "pause" && <Pause content={content} touch={touch} />}
        {screen === "phone" && <Phone content={content} touch={touch} />}
        {screen === "map" && <MapScreen touch={touch} />}
        {screen === "ending" && <Ending content={content} />}
        {playing && fail && !card && <Fail />}
        {card && <Card />}
        {touch && <TurnHint off={!front && (!free || cinematic)} />}
        {error && (
          <p className="dl-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </MapContext.Provider>
  );
}
