"use client";

/**
 * The tool plate: the gadget Kit holds, one pip for each of the four (lit when owned, filled when in hand), and along
 * its foot the heat or the charge of the one in hand, which the HUD's own frame loop writes. A tap goes to the next tool.
 */
import type { CSSProperties } from "react";
import { Icon } from "../kit";
import { useGame, useUi } from "../store";
import "./arsenal.css";

const SLOTS = [1, 2, 3, 4];

export default function ToolPlate() {
  const game = useGame();
  const weapon = useUi((s) => s.weapon);
  const slot = weapon?.slot ?? 1;
  const owned = weapon?.owned ?? SLOTS.slice(0, 1);
  const next = () => {
    game?.input.touch.button("weapon", true);
    game?.input.touch.button("weapon", false);
  };
  return (
    <button
      type="button"
      tabIndex={-1}
      className="dl-weapon dl-tool"
      aria-label={weapon ? `${weapon.name}. Next tool` : "Tools"}
      data-on={weapon ? "" : undefined}
      data-ready={weapon?.ready ? "" : undefined}
      data-away={weapon && slot === 0 ? "" : undefined}
      data-f="weapon"
      style={weapon?.color ? ({ "--tool": weapon.color } as CSSProperties) : undefined}
      // (a button that took the focus would be pressed again by the Enter key)
      onMouseDown={(e) => e.preventDefault()}
      onClick={next}
    >
      <Icon name="blaster" />
      <span className="dl-tool__text">
        <span className="dl-weapon__name">{weapon?.name ?? ""}</span>
        <span className="dl-tool__pips" aria-hidden="true">
          {SLOTS.map((n) => (
            <i key={n} data-owned={owned.includes(n) ? "" : undefined} data-hand={n === slot ? "" : undefined} />
          ))}
        </span>
      </span>
      <span className="dl-weapon__heat" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}
