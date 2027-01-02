"use client";

/** The fact cards found so far, group by group; the ones still to find say how. Opening one shows its card again. */
import { useEffect, useRef, useState } from "react";
import type { GameContent, Note } from "../../game/types";
import { Icon } from "../kit";
import { useUi, useUiStore } from "../store";

const GROUPS: { id: Note["group"]; label: string }[] = [
  { id: "career", label: "Career" },
  { id: "project", label: "Projects" },
  { id: "skills", label: "Skills" },
  { id: "extra", label: "Good to know" },
];

/** The way out to the real thing: the owner's own page. */
export function ProfileLink({ content }: { content: GameContent }) {
  return (
    <a className="dl-out" href={content.links.home} target="_blank" rel="noopener noreferrer">
      <span>
        <b>Read the full profile</b>
        <small>
          {content.owner.name}, {content.owner.role.toLowerCase()}
        </small>
      </span>
      <Icon name="arrow" />
    </a>
  );
}

export default function Facts({ content }: { content: GameContent }) {
  const ui = useUiStore();
  const notes = useUi((s) => s.notes);
  const [last, setLast] = useState<string | null>(null);
  const shown = useRef<string | null>(null);
  // a card opened from here goes away with the phone
  useEffect(
    () => () => {
      const card = ui.get().card;
      if (card && card.id === shown.current) ui.set({ card: null });
    },
    [ui],
  );
  const found = notes.filter((n) => n.unlocked).length;
  const show = (n: (typeof notes)[number]) => {
    shown.current = n.id;
    setLast(n.id);
    ui.set({ card: n });
  };
  const firstFound = notes.find((n) => n.unlocked)?.id ?? null;

  return (
    <div className="dl-facts">
      <div className="dl-facts__lead">
        <p>
          <b>
            {found} of {notes.length}
          </b>{" "}
          facts about {content.owner.name} found.
        </p>
        <div className="dl-pips" aria-hidden="true">
          {notes.map((n) => (
            <i key={n.id} data-on={n.unlocked ? "" : undefined} />
          ))}
        </div>
      </div>
      <ProfileLink content={content} />
      {GROUPS.map((group) => {
        const list = notes.filter((n) => n.group === group.id);
        if (!list.length) return null;
        return (
          <section key={group.id} className="dl-facts__group" aria-label={group.label}>
            <h3>
              <span>{group.label}</span>
              <small>
                {list.filter((n) => n.unlocked).length} of {list.length}
              </small>
            </h3>
            <ul className="dl-facts__list">
              {list.map((n) =>
                n.unlocked ? (
                  <li key={n.id}>
                    <button type="button" className={`dl-fact dl-fact--${n.group}`} data-autofocus={(last ?? firstFound) === n.id ? "" : undefined} onClick={() => show(n)}>
                      <span className="dl-fact__main">
                        <b>{n.title}</b>
                        <small>{n.text}</small>
                      </span>
                      <Icon name="note" />
                    </button>
                  </li>
                ) : (
                  <li key={n.id}>
                    <div className="dl-fact" data-locked="" tabIndex={0}>
                      <span className="dl-fact__main">
                        <b>Not found yet</b>
                        <small>{n.hint}</small>
                      </span>
                      <Icon name="lock" />
                    </div>
                  </li>
                ),
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
