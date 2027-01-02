"use client";

/** The fleet: what Kit owns and can have brought round, and what is for sale. */
import { useState } from "react";
import { money, WORDS } from "../../game/config";
import type { GarageItem, VehicleKind } from "../../game/types";
import { Icon } from "../kit";
import { useGame, useUi } from "../store";
import { Act, Meter, useNote } from "./parts";

const CLASS: Partial<Record<VehicleKind, string>> = {
  bike: "Scooter",
  compact: "Compact",
  sedan: "Sedan",
  taxi: "Taxi",
  van: "Van",
  buggy: "Buggy",
  truck: "Truck",
  muscle: "Muscle",
  sports: "Sports",
  super: "Super",
};
const BARS: { key: "speed" | "grip" | "strength"; label: string }[] = [
  { key: "speed", label: "Speed" },
  { key: "grip", label: "Grip" },
  { key: "strength", label: "Strength" },
];

export default function Garage({ close }: { close: () => void }) {
  const game = useGame();
  const items = useUi((s) => s.garage);
  const cash = useUi((s) => s.cash);
  const note = useNote("car");
  const [bought, setBought] = useState<VehicleKind | null>(null);
  // what is owned comes first, then the rest by price; the order is kept while the app is open, so that a card
  // that has just been bought stays under the thumb
  const [order] = useState(() => [...items].sort((a, b) => Number(b.owned) - Number(a.owned) || a.price - b.price).map((i) => i.kind));
  const list = order.map((kind) => items.find((i) => i.kind === kind)).filter((i): i is GarageItem => Boolean(i));
  for (const i of items) if (!order.includes(i.kind)) list.push(i);

  let driving: VehicleKind | null = null;
  try {
    const v = game?.player.vehicle;
    if (v && v.tags.has("owned")) driving = v.kind;
  } catch {
    // no player yet
  }

  if (!list.length) return <p className="dl-phone__empty">The garage is not open yet.</p>;

  const buy = (item: GarageItem) => {
    try {
      if (game?.garage.buy(item.kind)) setBought(item.kind);
    } catch (err) {
      game?.warn("garage.buy", err);
    }
  };
  const bring = (item: GarageItem) => {
    try {
      // it says where it stands itself; when there is no room near here, the phone stays open and says so
      if (game?.garage.call(item.kind)) close();
    } catch (err) {
      game?.warn("garage.call", err);
    }
  };
  const owned = list.filter((i) => i.owned).length;

  return (
    <div className="dl-garage">
      <div className="dl-garage__lead">
        <p>
          <b>{money(cash)}</b> to spend &middot; {owned} of {list.length} owned
        </p>
        <p className="dl-garage__note" aria-live="polite">
          {note}
        </p>
      </div>
      <ul className="dl-cars">
        {list.map((item, i) => {
          const short = item.price - cash;
          const why = item.owned ? (driving === item.kind ? "You are driving it." : null) : short > 0 ? `${money(short)} to go` : null;
          return (
            <li key={item.kind} className="dl-car" data-owned={item.owned ? "" : undefined} data-new={bought === item.kind ? "" : undefined}>
              <header className="dl-car__head">
                <span className="dl-car__badge" aria-hidden="true">
                  <Icon name="car" />
                </span>
                <span className="dl-car__name">
                  <b>{item.name}</b>
                  <small>{CLASS[item.kind] ?? item.kind}</small>
                </span>
                {item.owned ? (
                  <span className="dl-car__tag">
                    <Icon name="check" />
                    {bought === item.kind ? "Yours now" : "Owned"}
                  </span>
                ) : (
                  <span className="dl-car__price">{money(item.price)}</span>
                )}
              </header>
              <dl className="dl-car__bars">
                {BARS.map((b) => (
                  <div key={b.key}>
                    <dt>{b.label}</dt>
                    <dd>
                      <Meter value={item[b.key]} tone={item.owned ? "green" : "sun"} />
                      <span className="dl-sr">{Math.round(item[b.key] * 100)} of 100</span>
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="dl-car__acts">
                {item.owned ? (
                  <Act icon="pin" off={why} auto={i === 0} onClick={() => bring(item)}>
                    Bring it here
                  </Act>
                ) : (
                  <Act kind="go" icon="coin" off={why} auto={i === 0} onClick={() => buy(item)}>
                    Buy
                  </Act>
                )}
                {why && <p className="dl-why">{item.owned ? why : `Not enough ${WORDS.cash}: ${why}`}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
