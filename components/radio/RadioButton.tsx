"use client";

import { type ComponentType, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { radioGlance } from "./bridge";

const PANEL = "mk-radio-panel";

/** The player, once it has been fetched: kept for the other pages of this visit. */
let Panel: ComponentType<{ id: string; onClose: () => void }> | null = null;

/**
 * The radio's button in the bar. It is all of the radio that a page carries: the player is fetched the first time the
 * button is pressed, and hangs from the bar. In the document it follows its button, so that the Tab key goes from the
 * button into the player and on to the bar's links, and the same way back.
 */
export default function RadioButton() {
  const [open, setOpen] = useState(false);
  const [, arrived] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const radio = useSyncExternalStore(radioGlance.subscribe, radioGlance.get, radioGlance.server);
  useEffect(() => radioGlance.mount(), []);

  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);
  const press = () => {
    setOpen(!open);
    if (open || Panel) return;
    import("./RadioPanel").then(
      (m) => {
        Panel = m.default;
        arrived((n) => n + 1);
      },
      () => setOpen(false),
    );
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="mk-radio"
        aria-expanded={open}
        aria-controls={PANEL}
        data-on={radio.on || undefined}
        data-live={radio.live || undefined}
        onClick={press}
      >
        <span>
          <i aria-hidden="true">
            <b />
            <b />
            <b />
          </i>
          <span>Radio</span>
        </span>
        {radio.on && (
          <span className="mk-radio-name">
            <span className="mk-hide">{radio.live ? ", playing " : ", tuning in to "}</span>
            <bdi>{radio.name}</bdi>
          </span>
        )}
      </button>
      {open && Panel && <Panel id={PANEL} onClose={close} />}
    </>
  );
}
