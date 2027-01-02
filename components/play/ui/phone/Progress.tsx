"use client";

/** How much of the city is done, and the ledger: everything that is counted. */
import type { CSSProperties } from "react";
import { WORDS } from "../../game/config";
import { useUi } from "../store";
import { Meter } from "./parts";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function Progress() {
  const completion = useUi((s) => s.completion);
  const collect = useUi((s) => s.collect);
  const stats = useUi((s) => s.stats);
  const missions = useUi((s) => s.missions);
  const notes = useUi((s) => s.notes);
  const rank = useUi((s) => s.rank);

  const share = Math.max(0, Math.min(100, completion));
  // never "100" before everything really is done
  const whole = share >= 100 ? 100 : Math.floor(share);
  const rows = [
    { kind: "story", label: `${capital(WORDS.mission)}s ${WORDS.passed.toLowerCase()}`, found: missions.filter((m) => m.state === "done").length, total: missions.length },
    { kind: "facts", label: "Fact cards", found: notes.filter((n) => n.unlocked).length, total: notes.length },
    ...collect,
  ].filter((r) => r.total > 0);

  return (
    <div className="dl-done">
      <div className="dl-done__top" tabIndex={0} data-autofocus="">
        <div className="dl-done__ring" style={{ "--v": share / 100 } as CSSProperties} role="img" aria-label={`${whole} percent done`}>
          <b>
            {whole}
            <small>%</small>
          </b>
        </div>
        <div className="dl-done__words">
          <p className="dl-done__title">of {WORDS.city} done</p>
          <p>
            {WORDS.hero}, {rank}. The story, the facts and everything there is to find all count.
          </p>
        </div>
      </div>

      <section className="dl-done__part" aria-label="Ledger">
        <h3>Ledger</h3>
        <ul className="dl-ledger">
          {rows.map((r) => {
            const full = r.found >= r.total;
            return (
              <li key={r.kind} tabIndex={0} data-full={full ? "" : undefined}>
                <span className="dl-ledger__label">{r.label}</span>
                <span className="dl-ledger__count">
                  <b>{r.found}</b>
                  <small>/{r.total}</small>
                </span>
                <Meter value={r.found / r.total} tone={full ? "green" : "sun"} />
              </li>
            );
          })}
        </ul>
      </section>

      {stats.length > 0 && (
        <section className="dl-done__part" aria-label="Numbers">
          <h3>Numbers</h3>
          <dl className="dl-stats">
            {stats.map((s) => (
              <div key={s.label} tabIndex={0}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
