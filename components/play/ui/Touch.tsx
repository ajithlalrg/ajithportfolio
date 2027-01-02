"use client";

/** The controls for thumbs: a stick that appears where the left thumb lands, a drag area for the camera, and buttons that follow what the player is doing. */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { Game, InputApi } from "../game/types";
import { Icon, usePortrait, type IconName } from "./kit";
import { useGame, useUi } from "./store";
import "./touch.css";

type ButtonName = Parameters<InputApi["touch"]["button"]>[0];
/** How far the thumb travels for a full push, in CSS pixels. */
const REACH = 56;

const send = (game: Game | null, what: (touch: InputApi["touch"]) => void) => {
  try {
    if (game) what(game.input.touch);
  } catch (err) {
    game?.warn("touch", err);
  }
};

function Pad({ name, icon, label, slot, big }: { name: ButtonName; icon: IconName; label: string; slot: string; big?: boolean }) {
  const game = useGame();
  const down = useRef(false);
  const set = (el: HTMLElement, on: boolean) => {
    if (down.current === on) return;
    down.current = on;
    el.toggleAttribute("data-down", on);
    send(game, (t) => t.button(name, on));
  };
  // a button that goes away while held (the player got into a car) must not stay pressed
  useEffect(
    () => () => {
      if (down.current) send(game, (t) => t.button(name, false));
      down.current = false;
    },
    [game, name],
  );
  return (
    <button
      type="button"
      className="dl-pad"
      data-slot={slot}
      data-big={big ? "" : undefined}
      aria-label={label}
      tabIndex={-1}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e.currentTarget, true);
      }}
      onPointerUp={(e) => set(e.currentTarget, false)}
      onPointerCancel={(e) => set(e.currentTarget, false)}
      onLostPointerCapture={(e) => set(e.currentTarget, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

function Stick() {
  const game = useGame();
  const base = useRef<HTMLSpanElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const held = useRef<{ id: number; x: number; y: number } | null>(null);
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const h = held.current;
    if (!h || h.id !== e.pointerId) return;
    let dx = e.clientX - h.x;
    let dy = e.clientY - h.y;
    const far = Math.hypot(dx, dy);
    if (far > REACH) {
      dx *= REACH / far;
      dy *= REACH / far;
    }
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    // up on the screen is forward
    send(game, (t) => t.stick(dx / REACH, -dy / REACH));
  };
  const end = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    base.current?.removeAttribute("data-on");
    send(game, (t) => t.stick(0, 0));
  };
  useEffect(
    () => () => {
      if (held.current) send(game, (t) => t.stick(0, 0));
      held.current = null;
    },
    [game],
  );
  return (
    <div
      className="dl-stickzone"
      onPointerDown={(e) => {
        if (held.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        const box = e.currentTarget.getBoundingClientRect();
        if (base.current) {
          base.current.style.left = `${e.clientX - box.left}px`;
          base.current.style.top = `${e.clientY - box.top}px`;
          base.current.setAttribute("data-on", "");
        }
        if (knob.current) knob.current.style.transform = "";
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span className="dl-stick" ref={base} aria-hidden="true">
        <span className="dl-stick__knob" ref={knob} />
      </span>
    </div>
  );
}

function Look() {
  const game = useGame();
  const held = useRef<{ id: number; x: number; y: number } | null>(null);
  const end = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (held.current?.id === e.pointerId) held.current = null;
  };
  return (
    <div
      className="dl-lookzone"
      onPointerDown={(e) => {
        if (held.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (!h || h.id !== e.pointerId) return;
        const dx = e.clientX - h.x;
        const dy = e.clientY - h.y;
        h.x = e.clientX;
        h.y = e.clientY;
        if (dx || dy) send(game, (t) => t.look(dx, dy));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    />
  );
}

/** Shown over the game while it is being played by touch. */
export default function Touch() {
  const game = useGame();
  const mode = useUi((s) => s.mode);
  const armed = useUi((s) => s.weapon !== null);
  return (
    <div className="dl-touch" data-mode={mode}>
      <Look />
      <Stick />
      <div className="dl-touch__menu">
        <button type="button" className="dl-chip" aria-label="Phone" tabIndex={-1} onClick={() => game?.show("phone")}>
          <Icon name="phone" />
        </button>
        <button type="button" className="dl-chip" aria-label="Pause" tabIndex={-1} onClick={() => game?.show("pause")}>
          <Icon name="pause" />
        </button>
      </div>
      {mode === "vehicle" ? (
        <div className="dl-pads" key="vehicle">
          <Pad name="gas" icon="gas" label="Gas" slot="a" big />
          <Pad name="brake" icon="brake" label="Brake" slot="b" />
          <Pad name="handbrake" icon="hand" label="Drift" slot="c" />
          <Pad name="boost" icon="boost" label="Boost" slot="d" />
          <Pad name="horn" icon="horn" label="Horn" slot="e" />
        </div>
      ) : (
        <div className="dl-pads" key="foot">
          <Pad name="jump" icon="jump" label="Jump" slot="a" big />
          <Pad name="melee" icon="fist" label="Punch" slot="b" />
          <Pad name="sprint" icon="run" label="Run" slot="c" />
          {armed && <Pad name="fire" icon="blaster" label="Fire" slot="d" />}
        </div>
      )}
    </div>
  );
}

/** A phone held upright has little room: a small label suggests turning it, then goes away. */
export function TurnHint({ off }: { off: boolean }) {
  const portrait = usePortrait();
  if (!portrait) return null;
  return (
    <p className="dl-turn" data-off={off ? "" : undefined}>
      <Icon name="turn" />
      <span>Turn your phone sideways for a wider view</span>
    </p>
  );
}
