"use client";

/** A ticket has just failed: try it again from the last checkpoint, or drop it. */
import { useRef } from "react";
import { WORDS } from "../game/config";
import { Plate, useMenuNav } from "./kit";
import { useGame, useUi, useUiStore } from "./store";

export default function Fail() {
  const game = useGame();
  const ui = useUiStore();
  const fail = useUi((s) => s.fail);
  const box = useRef<HTMLDivElement>(null);
  useMenuNav(box, game, { active: fail !== null, poll: true });
  if (!fail) return null;
  // the game's own word for trying again, when it has one
  const retryWord = (WORDS as Record<string, string>).retry ?? "Try again";
  const done = (what: "retry" | "abort") => {
    try {
      if (what === "retry") game?.missions.retry();
      else game?.missions.abort();
    } catch (err) {
      game?.warn(`missions.${what}`, err);
    }
    // the missions normally take the panel away themselves
    if (ui.get().fail === fail) ui.set({ fail: null });
  };
  return (
    <div className="dl-veil dl-veil--fail" ref={box} role="alertdialog" aria-modal="true" aria-labelledby="dl-fail-title" aria-describedby="dl-fail-why">
      <div className="dl-fail">
        <span className="dl-fail__tape" aria-hidden="true" />
        <h2 className="dl-fail__title" id="dl-fail-title">
          {fail.title}
        </h2>
        <p className="dl-fail__why" id="dl-fail-why">
          {fail.reason}
        </p>
        <div className="dl-fail__actions">
          <Plate kind="go" auto onClick={() => done("retry")}>
            {retryWord}
          </Plate>
          <Plate onClick={() => done("abort")}>Give up</Plate>
        </div>
        <p className="dl-fail__note">{retryWord} starts again from the last checkpoint.</p>
      </div>
    </div>
  );
}
