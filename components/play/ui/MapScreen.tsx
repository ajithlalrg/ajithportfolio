"use client";

/** The big map, in a plain but working form: the minimap module draws it; a click sets a waypoint. */
import { useRef } from "react";
import { MapCanvas, Plate, useMenuNav } from "./kit";
import { useGame, useUi } from "./store";

export default function MapScreen({ touch }: { touch: boolean }) {
  const game = useGame();
  const district = useUi((s) => s.district);
  const box = useRef<HTMLDivElement>(null);
  const close = () => game?.show("play");
  useMenuNav(box, game, { active: true, onBack: close });
  const pick = (x: number, y: number) => {
    if (!game) return;
    try {
      const at = game.minimap.pick(x, y);
      if (at) game.nav.set(at, "Waypoint");
    } catch (err) {
      game.warn("minimap.pick", err);
    }
  };
  const clear = () => {
    try {
      game?.nav.set(null);
    } catch (err) {
      game?.warn("nav.set", err);
    }
  };
  return (
    <div className="dl-veil dl-veil--map" ref={box} role="dialog" aria-modal="true" aria-label="City map">
      <div className="dl-bigmap">
        <header className="dl-bigmap__head">
          <h2>City map</h2>
          {district && <p>You are in {district}</p>}
        </header>
        <div className="dl-bigmap__frame">
          <MapCanvas slot="big" className="dl-bigmap__canvas" onPick={pick} />
        </div>
        <footer className="dl-bigmap__foot">
          <p>{touch ? "Tap" : "Click"} the map to set a waypoint.</p>
          <Plate kind="quiet" onClick={clear}>
            Clear the waypoint
          </Plate>
          <Plate kind="go" auto onClick={close}>
            Back to the street
          </Plate>
        </footer>
      </div>
    </div>
  );
}
