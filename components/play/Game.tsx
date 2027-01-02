"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createUi } from "./game/core";
import type { Game as GameApi, GameContent } from "./game/types";
import Screens from "./ui/Screens";
import { GameContext } from "./ui/store";

/** The page: a canvas for the game and the screens drawn over it. The game itself loads after the first paint. */
export default function Game({ content }: { content: GameContent }) {
  const [ui] = useState(createUi);
  const [game, setGame] = useState<GameApi | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = stage.current;
    if (!host) return;
    let alive = true;
    let stop: (() => void) | null = null;
    // a canvas of its own for every start: a second start never inherits a used-up graphics context
    const canvas = document.createElement("canvas");
    host.appendChild(canvas);
    import("./game/engine")
      .then(({ startGame }) => startGame(canvas, content, ui, () => alive))
      .then((running) => {
        if (!alive) return running.dispose();
        stop = running.dispose;
        setGame(running.game);
      })
      .catch((err: unknown) => {
        console.error(err);
        if (alive) ui.set({ screen: "unsupported", error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      alive = false;
      stop?.();
      canvas.remove();
    };
  }, [content, ui]);

  const shared = useMemo(() => ({ ui, game }), [ui, game]);
  return (
    <GameContext.Provider value={shared}>
      <div className="dl-game">
        <div className="dl-stage" ref={stage} />
        <Screens content={content} />
      </div>
    </GameContext.Provider>
  );
}
