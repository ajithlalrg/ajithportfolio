"use client";

/** Everything that has been said to Kit, as a chat: the newest line at the bottom. */
import { useEffect, useState } from "react";
import { WORDS } from "../../game/config";
import { useGame, useUi, useUiStore } from "../store";
import { lastRead, markRead } from "./parts";

export default function Messages() {
  const ui = useUiStore();
  const game = useGame();
  const messages = useUi((s) => s.messages);
  // where the new ones began when the app was opened: the line "New" stays there while it is read
  const [readTo] = useState(() => lastRead(ui));
  const last = messages[messages.length - 1];
  useEffect(() => {
    if (last && game) markRead(game, last.id);
  }, [game, last]);

  if (!messages.length) {
    return (
      <p className="dl-phone__empty">
        Nothing yet. {WORDS.giver} writes when there is work, and the last messages stay here.
      </p>
    );
  }
  return (
    <ol className="dl-chat" aria-label="Messages">
      {messages.map((m, i) => {
        const before = messages[i - 1];
        const fresh = m.id > readTo && (before ? before.id <= readTo : readTo !== 0);
        const mine = m.from === WORDS.hero;
        return (
          <li key={m.id} className="dl-msg" data-mine={mine ? "" : undefined} data-plain={m.from ? undefined : ""} data-new={fresh ? "" : undefined}>
            {fresh && (
              <span className="dl-msg__new" aria-hidden="true">
                New
              </span>
            )}
            {m.from && (!before || before.from !== m.from || fresh) && <span className="dl-msg__who">{m.from}</span>}
            {/* a line can be landed on, so that the keys and a gamepad can scroll the chat */}
            <p className="dl-msg__text" tabIndex={0} data-autofocus={m === last ? "" : undefined}>
              {m.text}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
