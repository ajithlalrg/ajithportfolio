/**
 * Backlog runs: eight parcels for eight doors over two districts, in any order, against a clock that six are easy
 * to beat and eight are not. Kit never leaves the van: stopping in a door's ring sends the parcel to the step.
 */
import { LANE, money } from "../config";
import type { Game, Rng, Vec2, Vehicle } from "../types";
import { pick } from "../util";
import { AMBER, TEAL } from "./kit";
import { roadLength, type Run } from "./run";

const DOORS = 8;
const PAY = 22;
const ALL = 120;
const NEAR = 5.5;
const SLOW = 2.5;
/** the districts a van can reach from the Depot without a long way over the water */
const OTHERS = ["boardwalk", "downtown", "heights"];

interface Door {
  at: Vec2;
  step: Vec2;
}
/** Doors by the road: the ring in the lane, the step at the edge of the pavement in front of a building. */
function doors(g: Game, rng: Rng, district: string, count: number, taken: Door[]): Door[] {
  const out: Door[] = [];
  const lanes = g.world.roads.lanes.filter((l) => l.length > 34 && g.world.districtAt((l.ax + l.bx) / 2, (l.az + l.bz) / 2).id === district);
  for (let k = 0; k < 500 && out.length < count && lanes.length; k++) {
    const lane = pick(rng, lanes);
    const s = 9 + rng() * (lane.length - 18);
    const t = s / lane.length;
    const at = { x: lane.ax + (lane.bx - lane.ax) * t, z: lane.az + (lane.bz - lane.az) * t };
    const lx = Math.cos(lane.heading);
    const lz = -Math.sin(lane.heading);
    if (g.world.districtAt(at.x, at.z).id !== district || g.world.tile(at.x, at.z) !== "road" || g.world.ground(at.x, at.z) > 0.05) continue;
    // a house beside it, not a park or the water
    const house = { x: at.x + lx * (8 - LANE + 4), z: at.z + lz * (8 - LANE + 4) };
    if (g.world.tile(house.x, house.z) !== "lot") continue;
    if (g.world.pois.some((p) => Math.hypot(p.x - at.x, p.z - at.z) < 12)) continue;
    if (g.world.ramps.some((r) => Math.hypot(r.x - at.x, r.z - at.z) < 30)) continue;
    const apart = k < 300 ? 70 : 40;
    if ([...taken, ...out].some((d) => Math.hypot(d.at.x - at.x, d.at.z - at.z) < apart)) continue;
    // the parcel lands clear of whatever stands on the pavement
    let step: Vec2 | null = null;
    for (const side of [7.2, 6.6, 7.7, 6]) {
      const q = { x: at.x + lx * (side - LANE), z: at.z + lz * (side - LANE) };
      const probe = { ...q };
      if (!g.physics.resolve(probe, 0.45, 0, 0.3)) {
        step = q;
        break;
      }
    }
    if (step) out.push({ at, step });
  }
  return out;
}

/** The way a sensible driver would take: always on to the nearest door. */
function tour(g: Game, from: Vec2, list: Door[]) {
  const left = [...list];
  let here = from;
  let sum = 0;
  while (left.length) {
    let best = 0;
    let least = Infinity;
    left.forEach((d, i) => {
      const far = Math.hypot(d.at.x - here.x, d.at.z - here.z);
      if (far < least) {
        least = far;
        best = i;
      }
    });
    const next = left.splice(best, 1)[0].at;
    sum += roadLength(g, here.x, here.z, next.x, next.z);
    here = next;
  }
  return sum;
}

export function startBacklog(run: Run, van: Vehicle) {
  const { g, kit } = run;
  run.vehicle = van;
  run.patience = 10;
  const from = { x: van.x, z: van.z };
  const mine = doors(g, g.rng, "oldtown", DOORS / 2, []);
  const other = pick(g.rng, OTHERS);
  const list = [...mine, ...doors(g, g.rng, other, DOORS - mine.length, mine)];
  if (list.length < 3) return run.quit("No parcels tonight");
  const way = tour(g, from, list);
  let left = Math.round(way / 12.5 + list.length * 3.2 + 6);
  let done = 0;
  let danger = false;
  const open = list.map((d, i) => ({
    ...d,
    ring: run.ring(d.at.x, d.at.z, { radius: 4.4, color: AMBER, height: 46 }),
    blip: run.blip(d.at.x, d.at.z, "drop", `Parcel ${i + 1}`),
  }));
  let next: (typeof open)[number] | null = null;
  let lookT = 0;
  const names = `${g.world.districts.find((d) => d.id === "oldtown")?.name ?? ""} and ${g.world.districts.find((d) => d.id === other)?.name ?? ""}`;
  const tell = () => run.objective(open.length === 1 ? "The last parcel" : "Deliver the parcels in any order", done ? "Stop in a ring: the parcel does the rest" : names);
  const settle = (full: boolean) => {
    const secs = Math.ceil(left);
    const pay = done * PAY + (full ? ALL + Math.max(0, secs) : 0);
    const s = g.save.data.stats;
    s.parcels = (s.parcels ?? 0) + done;
    s.backlogBest = Math.max(s.backlogBest ?? 0, done);
    if (full) s.backlogFull = (s.backlogFull ?? 0) + 1;
    g.save.commit();
    run.end();
    g.ui.banner(full ? "unlock" : "info", full ? "Backlog cleared" : "Backlog run over", `${done} of ${list.length} delivered${pay ? ` · +${money(pay)}` : ""}`, 4);
    if (pay) g.wallet.add(pay, "backlog");
    if (full) {
      g.fx.burst(g.player.pos.x, g.player.pos.y + 2, g.player.pos.z, AMBER, 26);
      g.fx.fireworks(van.x + Math.sin(van.heading) * 24, van.z + Math.cos(van.heading) * 24, 1);
    }
  };
  run.progress("Parcels", 0, list.length);
  run.clock("Time left");
  run.time(left);
  tell();
  g.audio.sfx("go");
  g.ui.banner("info", run.title, `${list.length} doors, ${names}`, 2);

  run.each((dt) => {
    left -= dt;
    run.time(left);
    if (left < 15 !== danger) {
      danger = left < 15;
      run.clock("Time left", { danger });
    }
    if (left <= 0) return settle(false);
    lookT -= dt;
    if (lookT <= 0 || !next) {
      lookT = 0.5;
      let best = next;
      let least = next ? Math.hypot(next.at.x - van.x, next.at.z - van.z) - 25 : Infinity;
      for (const d of open) {
        const far = Math.hypot(d.at.x - van.x, d.at.z - van.z);
        if (far < least) {
          least = far;
          best = d;
        }
      }
      if (best && best !== next) {
        if (next) next.blip.pin = false;
        next = best;
        next.blip.pin = true;
        run.guide(next.at, "Parcel");
      }
    }
    if (g.player.vehicle !== van || Math.hypot(van.vx, van.vz) > SLOW) return;
    const i = open.findIndex((d) => Math.hypot(d.at.x - van.x, d.at.z - van.z) < NEAR);
    if (i < 0) return;
    const d = open.splice(i, 1)[0];
    done++;
    if (next === d) next = null;
    d.ring.remove(TEAL);
    d.blip.remove();
    // out of the back door, over the kerb, onto the step
    kit.parcel(van.x - Math.sin(van.heading) * 1.6, van.y + 1.4, van.z - Math.cos(van.heading) * 1.6, d.step.x, d.step.z, () => {});
    g.audio.sfx("pickup", { rate: 1 + done * 0.04 });
    run.progress("Parcels", done, list.length);
    tell();
    if (open.length) return;
    run.guide(null);
    // the last one is seen to land before the curtain falls
    let wait = 0.75;
    run.each((step) => {
      left += step;
      wait -= step;
      if (wait <= 0) settle(true);
    });
  });
}
