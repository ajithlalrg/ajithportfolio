/** What every kind of vehicle can do, and the numbers the driving is tuned with. */
import type { VehicleKind, VehicleSpec } from "../types";

/** How the pull of the engine falls away towards the top speed: pull = accel x (1 - (v / top)^CURVE). */
export const CURVE = 2.2;
/** Boost: this much more pull, and this much more top speed. */
export const BOOST_PULL = 2.1;
export const BOOST_TOP = 1.235;
/** Seconds for an empty tank to fill, and how long it waits after the last use before it starts. */
export const BOOST_REFILL = 18;
export const BOOST_WAIT = 1.2;
/** Sideways pull the tyres can give, in m/s² for each point of spec.grip. */
export const GRIP_PULL = 2;
/** A gear change cuts the drive for this long: the nose nods. */
export const SHIFT_CUT = 0.13;
/** Leaving a ramp throws the vehicle a little higher than the slope alone would: jumps are meant to be made. */
export const JUMP_KICK = 1.25;

const KMH = 1 / 3.6;

/** The pull from rest that reaches 100 km/h in the given time, allowing for the gear changes on the way. */
function pullFor(seconds: number, top: number, shifts: number) {
  const to = 100 * KMH;
  let sum = 0;
  const n = 400;
  for (let i = 0; i < n; i++) {
    const v = ((i + 0.5) / n) * to;
    sum += to / n / (1 - (v / top) ** CURVE);
  }
  return sum / Math.max(0.5, seconds - shifts * SHIFT_CUT * 0.8);
}

interface Row {
  name: string;
  length: number;
  width: number;
  mass: number;
  /** km/h */
  top: number;
  /** seconds from rest to 100 km/h (or the pull itself, for those that barely get there) */
  to100?: number;
  pull?: number;
  shifts?: number;
  brake: number;
  grip: number;
  steer: number;
  boost: number;
  health: number;
  seats: number;
  price: number;
  open?: boolean;
  seat?: [number, number, number];
}

const ROWS: Record<VehicleKind, Row> = {
  compact: { name: "Hotfix", length: 3.7, width: 1.68, mass: 1, top: 130, to100: 8.6, shifts: 3, brake: 17, grip: 8.6, steer: 2.7, boost: 2.5, health: 90, seats: 4, price: 900 },
  sedan: { name: "Baseline", length: 4.5, width: 1.82, mass: 1.25, top: 162, to100: 7, shifts: 2, brake: 18, grip: 8.4, steer: 2.4, boost: 3, health: 110, seats: 4, price: 1800 },
  sports: { name: "Release", length: 4.35, width: 1.9, mass: 1.15, top: 190, to100: 3.5, shifts: 2, brake: 23, grip: 9.6, steer: 2.6, boost: 3.5, health: 100, seats: 2, price: 6500 },
  muscle: { name: "Legacy V8", length: 4.8, width: 1.94, mass: 1.45, top: 200, to100: 4.2, shifts: 1, brake: 18, grip: 7, steer: 2.3, boost: 3.2, health: 130, seats: 2, price: 5200 },
  super: { name: "Mainline GT", length: 4.5, width: 2, mass: 1.2, top: 240, to100: 2.7, shifts: 2, brake: 27, grip: 10.6, steer: 2.6, boost: 4, health: 95, seats: 2, price: 16000 },
  van: { name: "Payload", length: 5, width: 2, mass: 2, top: 128, to100: 11, shifts: 3, brake: 14, grip: 7, steer: 2.1, boost: 2.5, health: 170, seats: 6, price: 2400 },
  truck: { name: "Bulk Import", length: 7.2, width: 2.4, mass: 5, top: 102, pull: 3.4, brake: 11, grip: 6.2, steer: 1.6, boost: 2.5, health: 320, seats: 2, price: 4000 },
  bike: { name: "Patch", length: 1.95, width: 0.72, mass: 0.3, top: 112, pull: 7.2, brake: 15, grip: 9, steer: 3.1, boost: 2.5, health: 60, seats: 1, price: 500, open: true, seat: [0, 0.76, -0.3] },
  taxi: { name: "Fetch Cab", length: 4.55, width: 1.84, mass: 1.3, top: 156, to100: 7.6, shifts: 2, brake: 17, grip: 8.2, steer: 2.5, boost: 3, health: 120, seats: 4, price: 2000 },
  police: { name: "Audit", length: 4.7, width: 1.9, mass: 1.45, top: 188, to100: 5, shifts: 2, brake: 21, grip: 9, steer: 2.5, boost: 3, health: 170, seats: 4, price: 9000 },
  interceptor: { name: "Audit Interceptor", length: 4.5, width: 1.92, mass: 1.3, top: 226, to100: 3.3, shifts: 2, brake: 25, grip: 10, steer: 2.6, boost: 3.5, health: 150, seats: 2, price: 13000 },
  buggy: { name: "Sandbox", length: 3.4, width: 1.98, mass: 0.75, top: 132, to100: 6, shifts: 3, brake: 16, grip: 8, steer: 2.9, boost: 3, health: 110, seats: 2, price: 2800, open: true, seat: [0.26, 0.62, -0.42] },
};

export const SPECS = Object.fromEntries(
  (Object.keys(ROWS) as VehicleKind[]).map((kind) => {
    const r = ROWS[kind];
    const topSpeed = r.top * KMH;
    const spec: VehicleSpec = {
      kind,
      name: r.name,
      length: r.length,
      width: r.width,
      mass: r.mass,
      topSpeed,
      accel: r.pull ?? pullFor(r.to100 ?? 8, topSpeed, r.shifts ?? 2),
      brake: r.brake,
      grip: r.grip,
      steer: r.steer,
      boost: r.boost,
      health: r.health,
      seats: r.seats,
      price: r.price,
      open: r.open,
      seat: r.seat,
    };
    return [kind, spec];
  }),
) as Record<VehicleKind, VehicleSpec>;
