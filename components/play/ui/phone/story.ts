/** The story as the phone shows it: the tickets Sprint by Sprint, with where each starts and what a locked one waits for. */
import { WORDS } from "../../game/config";
import type { MissionDef, MissionSummary } from "../../game/types";

export interface Ticket extends MissionSummary {
  /** the place it starts at (a poi id), when the game knows the ticket */
  at: string | null;
  /** what must ship first, while it is locked */
  needs: string | null;
}
export interface Sprint {
  n: number;
  tickets: Ticket[];
  done: number;
}

const plural = (n: number) => `${WORDS.mission}${n === 1 ? "" : "s"}`;

/**
 * Sorts the tickets into their Sprints. The story says which one each belongs to; where it does not, it is read from
 * what each ticket needs: the last Sprint is whatever waits for a number of other tickets (and all that
 * follows from it), the middle one is those other tickets, and the first is what comes before.
 */
export function sprints(missions: readonly MissionSummary[], defs: readonly MissionDef[]): Sprint[] {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const state = new Map(missions.map((m) => [m.id, m.state]));
  const shipped = (id: string) => state.get(id) === "done";
  const middle = new Set<string>();
  for (const d of defs) for (const id of d.needsCount?.of ?? []) middle.add(id);
  const late = new Map<string, boolean>();
  const isLate = (id: string, depth = 0): boolean => {
    const known = late.get(id);
    if (known !== undefined) return known;
    const d = byId.get(id);
    const yes = Boolean(d && (d.needsCount || (depth < 40 && d.needs.some((n) => isLate(n, depth + 1)))));
    late.set(id, yes);
    return yes;
  };
  const told = new Map(missions.map((m) => [m.id, m.sprint]));
  const own = (id: string) => told.get(id) ?? (isLate(id) ? 3 : middle.has(id) ? 2 : 1);

  const waits = (d: MissionDef | undefined): string | null => {
    if (!d) return null;
    const first = d.needs.map((id) => byId.get(id)).find((n) => n && !shipped(n.id));
    if (first) return `Ship \u201c${first.title}\u201d first`;
    if (d.needsCount) {
      const short = d.needsCount.count - d.needsCount.of.filter(shipped).length;
      if (short > 0) return `Ship ${short} more ${plural(short)} from ${WORDS.act} ${own(d.needsCount.of[0] ?? "")} first`;
    }
    return null;
  };

  const out: Sprint[] = [];
  // the list is in story order: a ticket that names no needs of its own stays in the Sprint of the one before it
  let at = 1;
  for (const m of missions) {
    at = Math.max(at, own(m.id));
    const d = byId.get(m.id);
    let sprint = out[out.length - 1];
    if (!sprint || sprint.n !== at) {
      sprint = { n: at, tickets: [], done: 0 };
      out.push(sprint);
    }
    sprint.tickets.push({ ...m, at: d?.at ?? null, needs: m.state === "locked" ? waits(d) : null });
    if (m.state === "done") sprint.done++;
  }
  return out;
}
