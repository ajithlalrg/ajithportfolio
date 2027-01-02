/**
 * Traffic: the cars that fill the streets, the ones that stand parked, and the AI driver that anyone can put in a
 * vehicle. See traffic/ambient.ts, traffic/parked.ts and traffic/driver.ts.
 *
 * Every vehicle in the city is shared fleet: the moment the player takes one, whoever of ours was driving it lets go
 * for good (the player part puts the driver out beside the car).
 */
import type { Driver, ModuleFactory, TrafficApi, Vehicle } from "./types";
import { clamp, clamp01, seeded } from "./util";
import { Ambient, type Zone } from "./traffic/ambient";
import { Pilot } from "./traffic/driver";
import { makeNet } from "./traffic/net";
import { Parked } from "./traffic/parked";
import { View } from "./traffic/view";

/** A vehicle of ours that nobody drives any more: left by the player, or by a driver that gave up. */
interface Loose {
  v: Vehicle;
  /** the player has sat in it: it is left where it stands */
  used: boolean;
  at: number;
}

/** How many vehicles the player has used are kept before the oldest far ones are tidied away. */
const KEEP_USED = 6;
const ZONE_SECONDS = 30;

const factory: ModuleFactory = (g) => {
  const net = makeNet(g);
  const view = new View(g);
  const rng = seeded(27182);
  const zones: Zone[] = [];
  const pilots: Pilot[] = [];
  const loose: Loose[] = [];
  const offs: (() => void)[] = [];
  let looseT = 0;

  const forget = () => {
    // the list is swept in update: nothing to do at the moment a driver goes
  };
  const seat = (v: Vehicle, plan: Driver["plan"], aggression: number) => {
    // one driver to a vehicle
    for (const p of pilots) if (p.vehicle === v && !p.gone) p.drop();
    const pilot = new Pilot(g, net, rng, v, plan, clamp01(aggression), forget);
    pilots.push(pilot);
    return pilot;
  };
  const addLoose = (v: Vehicle, used: boolean) => {
    for (const l of loose) {
      if (l.v !== v) continue;
      l.used ||= used;
      l.at = g.time;
      return;
    }
    loose.push({ v, used, at: g.time });
  };
  const dropLoose = (v: Vehicle) => {
    const i = loose.findIndex((l) => l.v === v);
    if (i >= 0) loose.splice(i, 1);
  };

  const ambient = new Ambient({
    g,
    net,
    view,
    zones,
    pilot: (v) => seat(v, { mode: "wander" }, 0.12),
    loose: (v) => addLoose(v, false),
  });
  const parked = new Parked(g, view);

  /** Vehicles of ours that were left: the ones the player never used go when far away, the used ones stay (up to a few). */
  const tidy = () => {
    const mine = g.player.vehicle;
    let used = 0;
    for (const l of loose) if (l.used) used++;
    for (let i = loose.length - 1; i >= 0; i--) {
      const l = loose[i];
      const v = l.v;
      // someone has it again, or a ticket or the garage has made it theirs: no longer ours to tidy
      if (v.driver !== "none" || v.tags.has("mission") || v.tags.has("owned")) {
        if (v.driver === "player") l.used = true;
        if (v.driver !== "player") loose.splice(i, 1);
        continue;
      }
      if (v === mine) continue;
      const d = Math.min(Math.hypot(v.x - g.player.pos.x, v.z - g.player.pos.z), view.far(v.x, v.z));
      let go = false;
      if (!l.used) go = d > 245;
      else if (used > KEEP_USED && d > 200) {
        // the oldest first: is any other used one older than this?
        let oldest = true;
        for (const o of loose) if (o.used && o.at < l.at) oldest = false;
        go = oldest;
      }
      if (!go) continue;
      if (l.used) used--;
      loose.splice(i, 1);
      v.remove();
    }
  };

  const closeLanes = (zone: Zone, by: number) => {
    for (const id of zone.lanes) net.closed[id] = clamp(net.closed[id] + by, 0, 255);
  };

  offs.push(
    g.events.on("vehicle:removed", ({ vehicle }) => {
      ambient.forget(vehicle);
      parked.forget(vehicle);
      dropLoose(vehicle);
      for (const p of pilots) if (p.vehicle === vehicle) p.drop();
    }),
    g.events.on("vehicle:enter", ({ vehicle }) => {
      // the fleet rule: whoever of ours had it lets go at once and for good
      for (const p of pilots) if (p.vehicle === vehicle) p.drop();
      if (ambient.letGo(vehicle) || parked.letGo(vehicle)) addLoose(vehicle, true);
      else for (const l of loose) if (l.v === vehicle) l.used = true;
    }),
    g.events.on("vehicle:horn", ({ vehicle }) => {
      if (vehicle.driver === "player") ambient.horn(vehicle);
    }),
  );

  /* ---- for the tests: what the traffic is doing, and what it costs */
  const cost = { ms: 0, worst: 0, frames: 0, sum: 0 };
  const debugApi = {
    cars: () => ambient.snapshot(),
    notes: ambient.notes,
    stats: () => ({
      cars: ambient.count,
      budget: budget(),
      parked: parked.alive,
      bays: parked.bays.length,
      pilots: pilots.length,
      loose: loose.length,
      zones: zones.length,
      removedInSight: ambient.removedInSight,
      forced: ambient.forced,
      ms: +cost.ms.toFixed(3),
      worstMs: +cost.worst.toFixed(3),
    }),
    bays: () => parked.bays.map((b) => ({ id: b.id, x: +b.x.toFixed(1), z: +b.z.toFixed(1), heading: +b.heading.toFixed(2), kind: b.kind, where: b.where, live: Boolean(b.v) })),
    pilots,
    net,
    ambient,
    resetCost() {
      cost.ms = cost.worst = cost.frames = cost.sum = 0;
    },
  };
  type Hook = { __traffic?: typeof debugApi };
  if (g.debug) (window as unknown as Hook).__traffic = debugApi;

  const budget = () => Math.min(36, Math.round(g.quality.traffic * clamp01(api.density)));

  const api: TrafficApi = {
    density: 1,

    drive(v, plan, aggression = 0.5) {
      // a ticket may put its driver in a car of the traffic or in a parked one: it is the ticket's from then on
      ambient.letGo(v);
      parked.letGo(v);
      dropLoose(v);
      v.kinematic = false;
      v.driver = "ai";
      return seat(v, plan, aggression);
    },

    reserve: (x, z, r) => parked.reserve(x, z, r),

    clear(x, z, r) {
      ambient.clear(x, z, r);
      parked.clear(x, z, r);
      for (let i = loose.length - 1; i >= 0; i--) {
        const l = loose[i];
        if (l.used || l.v === g.player.vehicle || l.v.driver !== "none") continue;
        if ((l.v.x - x) * (l.v.x - x) + (l.v.z - z) * (l.v.z - z) > r * r) continue;
        loose.splice(i, 1);
        l.v.remove();
      }
      // and it stays empty for a while: nothing appears in it, the lanes through it are not chosen, and cars wait at its edge
      const until = g.time + ZONE_SECONDS;
      for (const zone of zones) {
        if (Math.hypot(zone.x - x, zone.z - z) < 6 && Math.abs(zone.r - r) < 6) {
          zone.until = until;
          return;
        }
      }
      const zone: Zone = { x, z, r, until, lanes: [] };
      for (const lane of net.roads.lanes) {
        const dx = lane.bx - lane.ax;
        const dz = lane.bz - lane.az;
        const l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - lane.ax) * dx + (z - lane.az) * dz) / l2, 0, 1);
        if (Math.hypot(lane.ax + dx * t - x, lane.az + dz * t - z) < r) zone.lanes.push(lane.id);
      }
      closeLanes(zone, 1);
      zones.push(zone);
    },

    start() {
      // the bays are worked out once everything solid stands
      parked.build();
    },

    update(dt) {
      if (dt <= 0) return;
      const began = g.debug ? performance.now() : 0;
      view.update(dt);
      for (let i = zones.length - 1; i >= 0; i--) {
        if (g.time < zones[i].until) continue;
        closeLanes(zones[i], -1);
        zones.splice(i, 1);
      }
      for (let i = pilots.length - 1; i >= 0; i--) {
        const p = pilots[i];
        if (!p.gone) p.update(dt);
        if (p.gone) {
          pilots[i] = pilots[pilots.length - 1];
          pilots.pop();
        }
      }
      ambient.update(dt, budget());
      parked.update(dt, clamp(Math.round(g.quality.traffic * 0.55), 4, 14));
      looseT -= dt;
      if (looseT <= 0) {
        looseT = 1;
        tidy();
      }
      if (g.debug) {
        const ms = performance.now() - began;
        cost.sum += ms;
        cost.frames++;
        cost.ms = cost.sum / cost.frames;
        if (ms > cost.worst) cost.worst = ms;
      }
    },

    dispose() {
      for (const off of offs) off();
      for (const p of pilots) p.release();
      pilots.length = 0;
      ambient.dispose();
      parked.dispose();
      for (const l of loose) if (!l.used && l.v !== g.player?.vehicle) l.v.remove();
      loose.length = 0;
      for (const zone of zones) closeLanes(zone, -1);
      zones.length = 0;
      if (g.debug && (window as unknown as Hook).__traffic === debugApi) delete (window as unknown as Hook).__traffic;
    },
  };

  return { traffic: api };
};

export default factory;
