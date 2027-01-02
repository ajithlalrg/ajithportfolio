/**
 * Things to find and robots to meet: the skill chips, the Help Desk, the Team, the viewpoints and the dance floors,
 * and the ledger that adds up everything done. Each has a file of its own in activities/; what marks them in the
 * world (light and signs) and on the maps is shared.
 */
import { createChips, type Chips } from "./activities/chips";
import { createDance, type Dance } from "./activities/dance";
import { createFinder, type Finder } from "./activities/finder";
import { createGlow, type Glow } from "./activities/glow";
import { createLedger, type Ledger } from "./activities/ledger";
import { createPeople, type People } from "./activities/people";
import { layOut, type Layout } from "./activities/spots";
import { createViews, type Views } from "./activities/views";
import { COLLECT } from "./config";
import { typefaces } from "./draw";
import type { ActivitiesApi, ModuleFactory } from "./types";

interface Parts {
  layout: Layout;
  finder: Finder;
  glow: Glow;
  chips: Chips;
  people: People;
  views: Views;
  dance: Dance;
  ledger: Ledger;
}

const factory: ModuleFactory = async (g) => {
  const fonts = await typefaces(g.canvas);
  // the chips and the questions are as many as the owner's page has: the rest is as the city was planned
  const chipCount = g.content.skills.reduce((n, s) => n + s.items.length, 0);
  const totals: Record<string, number> = { chips: chipCount, helpdesk: g.content.faq.length };
  const total = (kind: string) => totals[kind] ?? COLLECT[kind]?.total ?? 0;
  let parts: Parts | null = null;

  const api: ActivitiesApi & { debug?: () => { layout: Layout; dance: Dance } } = {
    get completion() {
      return parts?.ledger.completion ?? 0;
    },
    get team() {
      return parts?.people.team ?? g.save.data.collected.team?.length ?? 0;
    },
    async start() {
      await g.rigs.ready;
      const began = performance.now();
      const layout = layOut(g, g.content);
      const took = performance.now() - began;
      const finder = createFinder(g, total);
      const glow = createGlow(g, fonts.display);
      parts = {
        layout,
        finder,
        glow,
        chips: createChips(g, layout.chips, finder, glow),
        people: createPeople(g, layout, finder, glow),
        views: createViews(g, layout.views, finder, glow),
        dance: createDance(g, layout.floors, finder, glow, fonts),
        ledger: createLedger(g, total),
      };
      // nobody parks on top of whoever stands here
      const { reserve } = g.traffic;
      for (const s of [...layout.team, ...layout.crew, ...layout.bots, ...layout.views]) reserve?.(s.x, s.z, 1.1);
      for (const s of layout.floors) reserve?.(s.x, s.z, 4.4);
      if (g.debug) console.info(`[activities] ${layout.chips.length} chips, ${layout.bots.length} bots, ${layout.team.length} teammates, ${layout.views.length} viewpoints, ${layout.floors.length} floors, placed in ${Math.round(took)} ms`);
    },
    update(dt) {
      if (!parts) return;
      const { finder, glow, chips, people, views, dance, ledger } = parts;
      glow.begin();
      chips.update(dt);
      people.update(dt);
      views.update();
      dance.update(dt);
      glow.end();
      finder.update(dt);
      ledger.update(dt);
    },
    dispose() {
      if (!parts) return;
      const { finder, glow, chips, people, views, dance, ledger } = parts;
      parts = null;
      for (const p of [dance, people, views, chips, finder, ledger, glow]) p.dispose();
    },
  };
  // the tests read where everything lies, and dance by the same chart as the player
  if (g.debug) api.debug = () => ({ layout: (parts as Parts).layout, dance: (parts as Parts).dance });
  return { activities: api };
};

export default factory;
