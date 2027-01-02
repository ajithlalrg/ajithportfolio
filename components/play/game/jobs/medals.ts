/** What a Dash earns: the medal, the pay, the best result in the save, and the small celebration at the line. */
import { COLLECT, money } from "../config";
import type { Game } from "../types";
import { AMBER } from "./kit";

export const MEDAL = ["No medal", "Bronze", "Silver", "Gold"] as const;
const PAY = [0, 60, 120, 250];
const KIND = "dashes";

export const bestOf = (g: Game, id: string) => g.save.data.stats[`dash:${id}`] ?? 0;
export const medalOf = (g: Game, id: string) => g.save.data.stats[`medal:${id}`] ?? 0;

/**
 * result: seconds, or a finishing place: less is better either way. Each medal pays in full the first time it is
 * earned and a tenth of that afterwards.
 */
export function award(g: Game, id: string, title: string, medal: number, result: number, text: string) {
  const s = g.save.data;
  const before = bestOf(g, id);
  const record = before === 0 || result < before;
  if (record) s.stats[`dash:${id}`] = Math.round(result * 100) / 100;
  // one list of earned medals for each Dash, kept as the bits of a number
  const earned = s.stats[`earned:${id}`] ?? 0;
  const first = medal > 0 && (earned & (1 << medal)) === 0;
  const pay = medal > 0 ? Math.round(PAY[medal] * (first ? 1 : 0.1)) : 0;
  if (first) s.stats[`earned:${id}`] = earned | (1 << medal);
  if (medal > medalOf(g, id)) s.stats[`medal:${id}`] = medal;
  g.save.commit();
  const p = g.player.pos;
  const tail = [text, record && before > 0 ? "New best" : "", pay ? `+${money(pay)}` : ""].filter(Boolean).join(" · ");
  g.ui.banner(medal ? "unlock" : "info", medal ? `${MEDAL[medal]}: ${title}` : title, tail, 4);
  if (pay) g.wallet.add(pay, "dash");
  if (medal) {
    const found = (s.collected[KIND] ??= []);
    if (!found.includes(id)) {
      found.push(id);
      g.save.commit();
      g.events.emit("collect", { kind: KIND, id, found: found.length, total: COLLECT[KIND].total });
    } else g.audio.sfx("chip");
    g.fx.burst(p.x, p.y + 1.4, p.z, AMBER, 26);
    if (medal === 3) {
      g.fx.fireworks(p.x + Math.sin(g.player.heading) * 26, p.z + Math.cos(g.player.heading) * 26, 2);
      g.fx.slowmo(0.45, 0.7);
    }
  } else g.audio.sfx("checkpoint");
}
