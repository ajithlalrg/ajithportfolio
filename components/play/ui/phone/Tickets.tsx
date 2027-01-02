"use client";

/** The story, Sprint by Sprint: what each ticket is, where it starts, and shipping one again. */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { money, WORDS } from "../../game/config";
import type { MissionSummary } from "../../game/types";
import { Icon, type IconName } from "../kit";
import { useGame, useUi } from "../store";
import { Act, Meter } from "./parts";
import { sprints, type Ticket } from "./story";

const MARK: Record<MissionSummary["state"], IconName> = { done: "check", available: "ticket", active: "bolt", locked: "lock" };
const WORD: Record<MissionSummary["state"], string> = { done: WORDS.passed, available: "Ready", active: "In progress", locked: "Locked" };
/** What the story pays for shipping a ticket again: a fifth. */
const replayPay = (reward: number) => Math.round(reward * 0.2);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function Tickets({ close }: { close: () => void }) {
  const game = useGame();
  const missions = useUi((s) => s.missions);
  const groups = useMemo(() => sprints(missions, game?.missions.defs ?? []), [missions, game]);
  const running = missions.find((m) => m.state === "active") ?? null;
  // the one that matters now is open to begin with: what runs, else what comes next
  const [open, setOpen] = useState<string | null>(() => (running ?? missions.find((m) => m.state === "available"))?.id ?? null);
  const [first] = useState(open);
  const box = useRef<HTMLDivElement>(null);
  // a ticket that opens is shown whole: its brief and its buttons may lie below the edge of the page
  useLayoutEffect(() => {
    if (open) box.current?.querySelector("[data-open]")?.scrollIntoView({ block: "nearest" });
  }, [open]);

  if (!missions.length) {
    return (
      <p className="dl-phone__empty">
        No {WORDS.mission}s yet. Look for {WORDS.giver}&rsquo;s marker on the map: the first one starts there.
      </p>
    );
  }

  const gps = (t: Ticket) => {
    if (!game || !t.at) return;
    try {
      const at = game.world.poi(t.at);
      const here = game.player.pos;
      // the GPS lets go of a place once it is reached: standing at the door, the marker itself is the guide
      if (Math.hypot(at.x - here.x, at.z - here.z) < 16) game.ui.toast(`${t.title} starts right here: look for the amber marker`, "map");
      else {
        game.nav.set({ x: at.x, z: at.z }, t.title);
        game.ui.toast(`GPS set: ${t.title}, at ${at.label}`, "map");
      }
    } catch (err) {
      game.warn("nav.set", err);
    }
    close();
  };
  const begin = (t: Ticket) => {
    try {
      game?.missions.begin(t.id);
    } catch (err) {
      game?.warn("missions.begin", err);
    }
    close();
  };
  const drop = () => {
    try {
      game?.missions.abort();
    } catch (err) {
      game?.warn("missions.abort", err);
    }
  };
  const busy = (t: Ticket) => (running && running.id !== t.id ? `Finish \u201c${running.title}\u201d first, or drop it.` : null);

  return (
    <div className="dl-tickets" ref={box}>
      {groups.map((sprint) => (
        <section key={sprint.n} className="dl-sprint" aria-label={`${WORDS.act} ${sprint.n}`}>
          <header className="dl-sprint__head">
            <h3>
              {WORDS.act} {sprint.n}
            </h3>
            <Meter value={sprint.done / Math.max(1, sprint.tickets.length)} tone="green" />
            <span className="dl-sprint__count">
              <b>{sprint.done}</b> of {sprint.tickets.length} {WORDS.passed.toLowerCase()}
            </span>
          </header>
          <ul className="dl-tks">
            {sprint.tickets.map((t) => {
              const shown = open === t.id;
              const off = busy(t);
              return (
                <li key={t.id} className="dl-tk" data-state={t.state} data-open={shown ? "" : undefined}>
                  <button type="button" className="dl-tk__head" aria-expanded={shown} data-autofocus={first === t.id ? "" : undefined} onClick={() => setOpen(shown ? null : t.id)}>
                    <span className="dl-tk__mark" aria-hidden="true">
                      <Icon name={MARK[t.state]} />
                    </span>
                    <span className="dl-tk__name">
                      <b>{t.title}</b>
                      <small>
                        {capital(t.kind)} &middot; {money(t.reward)} &middot; <i>{WORD[t.state]}</i>
                      </small>
                    </span>
                    <Icon name="back" className="dl-tk__chev" />
                  </button>
                  {shown && (
                    <div className="dl-tk__body">
                      {t.state === "locked" ? (
                        <p className="dl-tk__needs">
                          <Icon name="lock" />
                          <span>{t.needs ?? `Ship the ${WORDS.mission}s before it first`}</span>
                        </p>
                      ) : (
                        <>
                          <p className="dl-tk__brief">{t.brief}</p>
                          <p className="dl-tk__from">
                            From {t.giver} &middot; {t.state === "done" ? `${WORDS.passed}, ${money(t.reward)} paid` : `pays ${money(t.reward)}`}
                          </p>
                          {t.state === "done" && (
                            <p className="dl-tk__again">
                              A replay pays {money(replayPay(t.reward))}. Its fact card is already yours.
                            </p>
                          )}
                        </>
                      )}
                      {t.state === "available" && (
                        <div className="dl-tk__acts">
                          {t.at && (
                            <Act icon="pin" onClick={() => gps(t)}>
                              Set GPS
                            </Act>
                          )}
                          <Act kind="go" icon="arrow" off={off} onClick={() => begin(t)}>
                            Start
                          </Act>
                        </div>
                      )}
                      {t.state === "done" && (
                        <div className="dl-tk__acts">
                          <Act icon="replay" off={off} onClick={() => begin(t)}>
                            Replay
                          </Act>
                        </div>
                      )}
                      {t.state === "active" && (
                        <div className="dl-tk__acts">
                          <Act kind="go" icon="arrow" onClick={close}>
                            Back to it
                          </Act>
                          <Act kind="quiet" onClick={drop}>
                            Drop the {WORDS.mission}
                          </Act>
                        </div>
                      )}
                      {off && t.state !== "locked" && t.state !== "active" && <p className="dl-why">{off}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
