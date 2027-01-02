"use client";

/**
 * What the social part of the game shows on the HUD: the speech bubbles over the robots' heads, the strip of Kit's
 * gestures, and the frame that flashes when a photo is taken.
 *
 * The bubbles follow heads that move every frame, so nothing here goes through the store: the game keeps three
 * bubbles (game.social.bubbles) and this file reads them in its own animation frame and moves three elements.
 */
import { useEffect, useRef } from "react";
import { Vector3 } from "three";
import { Key } from "../kit";
import { useGame, useUi } from "../store";
import "./social.css";

/** One small sign for each gesture, in the order the game lists them. */
const SIGNS = [
  // a hand held up
  "M7 11V5a1.500 1.500 0 0 1 3 0v5h1V3.500a1.500 1.500 0 0 1 3 0V10h1V5a1.500 1.500 0 0 1 3 0v9c0 4-2.500 7-6.500 7-3 0-5-1.600-6.200-4.300L2.200 12c-.6-1.400 1.200-2.400 2.100-1.300L7 14v-3Z",
  // two notes
  "M9 3h11v13.500a3.500 3.500 0 1 1-2-3.160V7h-7v11.500a3.500 3.500 0 1 1-2-3.160V3Z",
  // a thumb up
  "M2 10h4v11H2V10Zm6 0 4-8c1.700 0 3 1.300 3 3v3h5a2 2 0 0 1 2 2.400l-1.500 8A2 2 0 0 1 18.500 21H8V10Z",
  // a tick
  "M9.500 17.600 4 12.100l2.100-2.100 3.400 3.400L17.900 5 20 7.100 9.500 17.600Z",
  // a cross
  "M6.300 4.200 12 9.900l5.700-5.700 2.100 2.100-5.700 5.700 5.700 5.700-2.100 2.100-5.700-5.700-5.700 5.700-2.100-2.100 5.700-5.700-5.700-5.700 2.100-2.100Z",
  // a chair
  "M4 3h3v9h10v3h-2v6h-3v-6H7v6H4V3Z",
];
const SLOTS = [0, 1, 2];
/** letters a second, as a bubble types itself out */
const TYPING = 80;

export default function SocialHud({ touch }: { touch: boolean }) {
  const game = useGame();
  const device = useUi((s) => s.device);
  const mode = useUi((s) => s.mode);
  const root = useRef<HTMLDivElement>(null);
  const items = game?.social?.wheel.items ?? [];

  useEffect(() => {
    const el = root.current;
    if (!game || !el) return;
    const parts = Array.from(el.querySelectorAll<HTMLElement>(".dl-talk")).map((box) => ({
      box,
      name: box.querySelector<HTMLElement>(".dl-talk__name"),
      job: box.querySelector<HTMLElement>(".dl-talk__job"),
      said: box.querySelector<HTMLElement>(".dl-talk__said"),
      rest: box.querySelector<HTMLElement>(".dl-talk__rest"),
      rev: -1,
      typed: -1,
      on: false,
      w: 0,
      h: 0,
    }));
    const strip = el.querySelector<HTMLElement>(".dl-gest");
    const tiles = strip ? Array.from(strip.querySelectorAll<HTMLElement>(".dl-gest__tile")) : [];
    const snap = el.querySelector<HTMLElement>(".dl-snap");
    const at = new Vector3();
    let raf = 0;
    let open = false;
    let lit = -1;
    let snapped = game.social?.snap ?? 0;
    let wide = 0;
    // whoever asks for less motion gets the whole line at once
    const calm = matchMedia("(prefers-reduced-motion: reduce)");

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const social = game.social;
      if (!social) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      // the phone was turned: the bubbles that are up have another size now
      const turned = w !== wide;
      wide = w;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const b = social.bubbles[i];
        if (!b || !b.on) {
          if (p.on) {
            p.on = false;
            p.box.removeAttribute("data-on");
          }
          continue;
        }
        if (b.rev !== p.rev || !p.on) {
          p.rev = b.rev;
          p.typed = -1;
          if (p.name) p.name.textContent = b.name;
          if (p.job) p.job.textContent = b.job;
          p.box.toggleAttribute("data-small", b.small);
          // taken off and put back, so that the pop plays again for every new line
          p.box.removeAttribute("data-on");
          if (p.said) p.said.textContent = "";
          if (p.rest) p.rest.textContent = b.text;
          void p.box.offsetWidth;
          p.box.setAttribute("data-on", "");
          p.on = true;
          p.w = p.box.offsetWidth;
          p.h = p.box.offsetHeight;
        }
        if (turned) {
          p.w = p.box.offsetWidth;
          p.h = p.box.offsetHeight;
        }
        p.box.toggleAttribute("data-more", b.more);
        const typed = calm.matches ? b.text.length : Math.min(b.text.length, Math.floor(b.age * TYPING) + 3);
        if (typed !== p.typed) {
          p.typed = typed;
          // the words not yet typed keep their room, so the bubble does not grow as it speaks
          if (p.said) p.said.textContent = b.text.slice(0, typed);
          if (p.rest) p.rest.textContent = b.text.slice(typed);
        }
        at.set(b.x, b.y, b.z).project(game.camera);
        const behind = at.z > 1 || at.z < -1;
        const x = (at.x * 0.5 + 0.5) * w;
        const y = (0.5 - at.y * 0.5) * h;
        if (behind || x < -120 || x > w + 120 || y < -80 || y > h + 160) {
          p.box.style.visibility = "hidden";
          continue;
        }
        const half = p.w / 2;
        const cx = Math.min(Math.max(x, half + 8), Math.max(half + 8, w - half - 8));
        const cy = Math.min(Math.max(y, p.h + 10), h - 8);
        p.box.style.visibility = "";
        p.box.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        p.box.style.setProperty("--tail", `${Math.min(Math.max(x - cx, 14 - half), half - 14).toFixed(1)}px`);
      }
      if (strip) {
        const wheel = social.wheel;
        if (wheel.open !== open) {
          open = wheel.open;
          strip.toggleAttribute("data-on", open);
          lit = -1;
        }
        if (open && wheel.at !== lit) {
          lit = wheel.at;
          tiles.forEach((tile, i) => tile.toggleAttribute("data-lit", i === lit));
        }
      }
      const shot = social.snap ?? 0;
      if (snap && shot !== snapped) {
        snapped = shot;
        snap.removeAttribute("data-on");
        void snap.offsetWidth;
        snap.setAttribute("data-on", "");
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [game, items.length]);

  return (
    <div className="dl-social" ref={root} data-touch={touch ? "" : undefined}>
      {SLOTS.map((i) => (
        <div className="dl-talk" key={i} aria-hidden="true">
          <div className="dl-talk__tab">
            <span className="dl-talk__name" />
            <span className="dl-talk__job" />
          </div>
          <p className="dl-talk__text">
            <span className="dl-talk__said" />
            <span className="dl-talk__rest" />
          </p>
          <span className="dl-talk__more" />
          <span className="dl-talk__tail" />
        </div>
      ))}
      <div className="dl-gest" role="group" aria-label="Gestures">
        <div className="dl-gest__row">
          {device === "keyboard" && <Key k="A" device="keyboard" />}
          {items.map((item, i) => (
            <button
              type="button"
              className="dl-gest__tile"
              key={item.clip}
              tabIndex={-1}
              // (a button that took the focus would be pressed again by the Enter key)
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.stopPropagation();
                game?.social.gesture(item.clip);
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={SIGNS[i] ?? SIGNS[0]} fill="currentColor" fillRule="evenodd" />
              </svg>
              <span>{item.label}</span>
            </button>
          ))}
          {device === "keyboard" && <Key k="D" device="keyboard" />}
        </div>
        <p className="dl-gest__hint">{device === "touch" ? "Tap one" : device === "gamepad" ? "Left stick to choose. Let go to play it" : "A and D to choose. Let go of G to play it"}</p>
      </div>
      {touch && mode === "foot" && (
        <button type="button" className="dl-gest__open" aria-label="Gestures" tabIndex={-1} onClick={() => game?.social.openWheel(!game.social.wheel.open)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d={SIGNS[0]} fill="currentColor" fillRule="evenodd" />
          </svg>
        </button>
      )}
      <div className="dl-snap" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
