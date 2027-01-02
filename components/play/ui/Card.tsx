"use client";

/** The reward of the whole game: one true fact, handed over like a parcel that has just been signed for. */
import { useRef, type CSSProperties } from "react";
import type { Note } from "../game/types";
import { Icon, Plate, useMenuNav } from "./kit";
import { useGame, useUi, useUiStore } from "./store";
import "./card.css";

const KIND: Record<Note["group"], string> = { career: "Career", project: "Project", skills: "Skills", extra: "Good to know" };
const CONFETTI = Array.from({ length: 28 }, (_, i) => i);

export default function Card() {
  const game = useGame();
  const ui = useUiStore();
  const card = useUi((s) => s.card);
  const notes = useUi((s) => s.notes);
  const box = useRef<HTMLDivElement>(null);
  // the game itself closes the card on its confirm key; this moves between the link and the button
  useMenuNav(box, game, { active: card !== null, poll: true });
  if (!card) return null;
  const found = notes.filter((n) => n.unlocked).length;
  // answers and skill groups come as cards too, without being one of the facts that are counted
  const counted = notes.some((n) => n.id === card.id);
  return (
    <div className="dl-reveal" ref={box} role="dialog" aria-modal="true" aria-labelledby="dl-card-title">
      <span className="dl-reveal__rays" aria-hidden="true" />
      <span className="dl-reveal__burst" aria-hidden="true" key={`burst-${card.id}`}>
        {CONFETTI.map((i) => (
          <i key={i} style={{ "--i": i } as CSSProperties} />
        ))}
      </span>
      <article className={`dl-card dl-card--${card.group}`} key={card.id}>
        <span className="dl-card__stamp" aria-hidden="true">
          Delivered
        </span>
        <div className="dl-card__sheet">
          <header className="dl-card__head">
            <span className="dl-card__kind">{KIND[card.group]}</span>
            {counted && (
              <span className="dl-card__count">
                Fact <b>{found}</b> of {notes.length}
              </span>
            )}
          </header>
          <div className="dl-card__body">
            <h2 className="dl-card__title" id="dl-card-title">
              {card.title}
            </h2>
            <p className="dl-card__text">{card.text}</p>
          </div>
          {counted && (
            <div className="dl-card__pips" aria-hidden="true">
              {notes.map((n) => (
                <i key={n.id} data-on={n.unlocked ? "" : undefined} data-new={n.id === card.id ? "" : undefined} />
              ))}
            </div>
          )}
          <footer className="dl-card__actions">
            {card.link && (
              <a className="dl-plate dl-plate--ink" href={card.link.href} target="_blank" rel="noopener noreferrer">
                <span>{card.link.label}</span>
                <Icon name="arrow" />
              </a>
            )}
            <Plate kind="go" auto onClick={() => ui.set({ card: null })}>
              Carry on
            </Plate>
          </footer>
        </div>
      </article>
    </div>
  );
}
