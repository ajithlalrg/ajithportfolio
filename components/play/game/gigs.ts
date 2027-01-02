/**
 * The garage and everything that rewards driving with style: the player's own fleet, the Patch Bays and Hotfix Booths,
 * the Leaps, the Velocity checks, the hidden vehicles and Flow. Each has a file of its own in gigs/; the light and the
 * signs that mark them are one batch.
 */
import { typefaces } from "./draw";
import { createDesk } from "./gigs/desk";
import { createFleet, type Fleet } from "./gigs/fleet";
import { createFlow, type Flow } from "./gigs/flow";
import { createHidden, type Hidden } from "./gigs/hidden";
import { createLeaps, type Leaps } from "./gigs/leaps";
import { createMarks, type Marks } from "./gigs/marks";
import { forecourt, inYard, placeCameras, placeHidden, yardOf } from "./gigs/places";
import { createServices, type Services } from "./gigs/services";
import { createVelocity, type Velocity } from "./gigs/velocity";
import type { Blip, GarageApi, ModuleFactory } from "./types";

interface Parts {
  marks: Marks;
  services: Services;
  leaps: Leaps;
  velocity: Velocity;
  hidden: Hidden;
  flow: Flow;
}

const factory: ModuleFactory = async (g) => {
  const fonts = await typefaces(g.canvas);
  const desk = createDesk(g);
  const yard = yardOf(g, "garage");
  const fleet: Fleet = createFleet(g, yard);
  const spots = placeHidden(g);
  const cameras = placeCameras(g);
  let parts: Parts | null = null;
  let blip: Blip | null = null;
  let offDoor: (() => void) | null = null;

  // whoever puts things down when the modules start (parked cars, chips, robots) finds these places taken
  const held = [...spots.map((s) => ({ ...s, r: g.vehicles.specs[s.kind].length / 2 + 0.6 })), ...forecourt(yard).map((s) => ({ ...s, r: 2.2 })), { ...inYard(yard, 0, 9), r: 2.6 }, ...cameras.map((c) => ({ ...c, r: 0.6 }))].map((s) =>
    g.physics.addCircle(s.x, s.z, s.r, 3, "wall"),
  );
  const release = () => {
    for (const id of held) g.physics.remove(id);
    held.length = 0;
  };

  const api: GarageApi & { debug?: unknown } = {
    get items() {
      return fleet.items;
    },
    buy: (kind) => fleet.buy(kind),
    call: (kind) => fleet.call(kind),
    respray: () => parts?.services.respray() ?? false,
    start() {
      release();
      const flow = createFlow(g, desk);
      parts = {
        marks: createMarks(g, fonts.display, cameras, spots.length),
        flow,
        services: createServices(g, fleet),
        leaps: createLeaps(g, desk),
        velocity: createVelocity(g, desk, cameras, (beaten) => flow.feed("velocity", "Velocity check", beaten ? 120 : 40)),
        hidden: createHidden(g, desk, fleet, spots),
      };
      const door = g.world.poi("garage");
      const pad = inYard(yard, 0, 9);
      blip = g.blips.add({ x: pad.x, z: pad.z, icon: "garage", label: door.label });
      offDoor = g.interact.add({
        x: pad.x,
        z: pad.z,
        radius: 2.8,
        label: door.label,
        mode: "foot",
        priority: 2,
        onUse() {
          g.show("phone");
          g.ui.set({ phone: { app: "garage" } });
        },
      });
    },
    update(dt) {
      if (!parts || dt <= 0) return;
      const { marks, services, leaps, velocity, hidden, flow } = parts;
      fleet.update(dt);
      services.update(dt);
      leaps.update(dt);
      velocity.update(dt);
      hidden.update(dt);
      flow.update(dt);
      desk.update();
      marks.begin();
      fleet.draw(marks);
      services.draw(marks);
      leaps.draw(marks);
      velocity.draw(marks);
      hidden.draw(marks);
      marks.end();
    },
    dispose() {
      release();
      blip?.remove();
      offDoor?.();
      fleet.dispose();
      if (!parts) return;
      const { marks, services, leaps, velocity, hidden, flow } = parts;
      parts = null;
      for (const p of [hidden, velocity, leaps, services, flow, marks]) p.dispose();
    },
  };
  // the tests read where everything stands
  if (g.debug) api.debug = { cameras, spots };
  return { garage: api };
};

export default factory;
