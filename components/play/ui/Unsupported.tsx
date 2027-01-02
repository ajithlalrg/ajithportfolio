"use client";

/** Where 3D does not work, nothing is lost: every fact the game would have handed over, as a page to read. */
import { WORDS } from "../game/config";
import type { GameContent } from "../game/types";

export default function Unsupported({ content, error }: { content: GameContent; error: string | null }) {
  const groups: { title: string; ids: GameContent["notes"][number]["group"][] }[] = [
    { title: "Career", ids: ["career"] },
    { title: "Projects", ids: ["project"] },
    { title: "Skills and more", ids: ["skills", "extra"] },
  ];
  return (
    <div className="dl-plain">
      <div className="dl-plain__sheet">
        <p className="dl-plain__logo">{WORDS.title}</p>
        <h1>{content.owner.name}</h1>
        <p className="dl-plain__lead">
          {content.owner.role}, {content.owner.place}. {content.owner.years} years of building for the web.
        </p>
        <p className="dl-plain__why">
          {WORDS.title} is a 3D game, and this browser could not start 3D graphics. Nothing is lost: here is every fact the game would have handed you, one delivery at a time.
        </p>
        {error && <p className="dl-plain__error">What the browser said: {error}</p>}
        <p className="dl-plain__links">
          <a href={content.links.home}>Open the profile</a>
          <a href={content.links.projects}>Projects</a>
          <a href={content.links.career}>Career</a>
          <a href={content.links.contact}>Contact</a>
        </p>
        {groups.map((g) => (
          <section key={g.title}>
            <h2>{g.title}</h2>
            <ul className="dl-plain__notes">
              {content.notes
                .filter((n) => g.ids.includes(n.group))
                .map((n) => (
                  <li key={n.id}>
                    <h3>{n.title}</h3>
                    <p>{n.text}</p>
                    {n.link && <a href={n.link.href}>{n.link.label}</a>}
                  </li>
                ))}
            </ul>
          </section>
        ))}
        {content.skills.length > 0 && (
          <section>
            <h2>The toolbox, in full</h2>
            <dl className="dl-plain__skills">
              {content.skills.map((s) => (
                <div key={s.group}>
                  <dt>{s.group}</dt>
                  <dd>{s.items.join(", ")}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section>
          <h2>Get in touch</h2>
          <ul className="dl-plain__contact">
            {content.contact.map((c) => (
              <li key={c.label}>
                <span>{c.label}</span>
                <a href={c.href}>{c.text}</a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
