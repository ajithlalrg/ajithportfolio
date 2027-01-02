/**
 * Flow, the style chain: whatever the player does with a vehicle that is worth a look adds points, each different
 * kind of trick raises the multiplier, and the chain pays out when it is left alone for four seconds. A hard crash
 * loses it.
 */
import { money } from "../config";
import type { Game } from "../types";
import { clamp } from "../util";
import type { Desk } from "./desk";

/** How long a chain lives after the last thing added. */
const LIFE = 4;
const MOST = 5;
/** A crash that loses more speed than this breaks it, in m/s. */
const BREAK = 6;
/** What a chain pays: near one point in ten, and ever less for the giants. */
const pay = (total: number) => Math.round(300 * (1 - Math.exp(-total / 3000)));
/** Chains that pay less than this are not worth a word, and those below the second number not a banner. */
const LEAST = 4;
const LOUD = 15;

export interface Flow {
  feed(kind: string, label: string, points: number): void;
  update(dt: number): void;
  dispose(): void;
}

export function createFlow(g: Game, desk: Desk): Flow {
  const kinds = new Set<string>();
  let points = 0;
  let left = 0;
  let props = 0;

  const mult = () => clamp(kinds.size, 1, MOST);
  const end = () => {
    points = left = props = 0;
    kinds.clear();
    g.ui.fast.flow = 0;
    g.ui.set({ flow: null });
  };
  const bank = () => {
    const total = points * mult();
    const sp = pay(total);
    const label = `x${mult()}`;
    end();
    if (sp < LEAST) return;
    g.wallet.add(sp, "flow");
    const record = desk.best("flow.best", total);
    if (sp >= LOUD) desk.say("stunt", `Flow ${Math.round(total).toLocaleString("en-US")}`, `${label}. +${money(sp)}${record ? ". Your best yet" : ""}`, "star");
  };
  const lose = () => {
    if (!left) return;
    const total = Math.round(points * mult());
    end();
    if (pay(total) >= LOUD) g.ui.toast(`Flow broken: ${total.toLocaleString("en-US")} lost`, "bolt");
  };
  const feed = (kind: string, label: string, add: number) => {
    if (!g.player.vehicle || g.ui.get().screen !== "play") return;
    kinds.add(kind);
    points += Math.round(add);
    left = LIFE;
    g.ui.fast.flow = 1;
    g.ui.set({ flow: { points, mult: mult(), label } });
  };

  const offs = [
    g.events.on("stunt", ({ kind, value }) => {
      if (kind === "drift") feed("drift", value > 3 ? "Long drift" : "Drift", 45 * value);
      // the two halves of one flight: together they are one trick
      else if (kind === "air") feed("air", "Air", 50 * value);
      else if (kind === "jump") feed("air", value > 30 ? "Big air" : "Air", 2.5 * value);
      else if (kind === "nearmiss") feed("nearmiss", "Near miss", 30 + 2 * Math.max(0, value - 15));
      else if (kind === "flip") feed("flip", "Flip", 150 * Math.max(1, value));
      else feed("wheelie", "Wheelie", 40 * value);
    }),
    g.events.on("prop:hit", ({ by }) => {
      if (!by || by !== g.player.vehicle) return;
      // a street of bins is fun once: each one after the sixth adds next to nothing
      props++;
      feed("smash", "Smash", props > 6 ? 1 : 8);
    }),
    g.events.on("vehicle:crash", (e) => {
      if (e.vehicle === g.player.vehicle && e.force > BREAK) lose();
    }),
    g.events.on("vehicle:destroyed", (e) => {
      if (e.vehicle === g.player.vehicle) lose();
    }),
    g.events.on("vehicle:water", (e) => {
      if (e.vehicle === g.player.vehicle) lose();
    }),
    g.events.on("player:down", lose),
    g.events.on("heat:caught", lose),
  ];

  return {
    feed,
    update(dt) {
      if (!left) return;
      const v = g.player.vehicle;
      // a trick that is still going on holds the clock: a drift or a flight is only reported when it ends
      if (v && !v.dead && (v.airborne || (Math.abs(v.slip) > 3 && Math.hypot(v.vx, v.vz) > 9))) return;
      left = Math.max(0, left - dt);
      g.ui.fast.flow = left / LIFE;
      if (!left) bank();
    },
    dispose() {
      for (const off of offs) off();
      end();
    },
  };
}
