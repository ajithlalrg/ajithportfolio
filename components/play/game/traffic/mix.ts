/** Who drives what, where: the kinds of vehicle each district sees, and the paints they come in. */
import type { Rng, VehicleKind } from "../types";

type Share = [kind: VehicleKind, weight: number];

/** On the move. Taxis are everywhere; the rest follows what the district is for. */
const MOVING: Record<string, Share[]> = {
  downtown: [
    ["sedan", 4],
    ["sports", 2.6],
    ["taxi", 3],
    ["compact", 2],
    ["van", 1],
    ["muscle", 0.8],
    ["bike", 1],
  ],
  heights: [
    ["sedan", 4],
    ["sports", 2.6],
    ["compact", 2],
    ["muscle", 1.4],
    ["taxi", 1.6],
    ["bike", 0.8],
  ],
  techpark: [
    ["sedan", 3],
    ["compact", 3],
    ["taxi", 2],
    ["van", 1.5],
    ["sports", 1.4],
    ["bike", 1.5],
    ["truck", 0.5],
  ],
  docks: [
    ["van", 4],
    ["truck", 3.6],
    ["sedan", 1.4],
    ["compact", 1],
    ["taxi", 1.2],
  ],
  oldtown: [
    ["compact", 5],
    ["bike", 4],
    ["sedan", 1.8],
    ["taxi", 2],
    ["van", 1],
  ],
  boardwalk: [
    ["buggy", 4],
    ["compact", 2.5],
    ["bike", 2],
    ["taxi", 2],
    ["sedan", 1.4],
    ["sports", 1],
    ["muscle", 0.8],
  ],
  circuit: [
    ["sports", 3],
    ["muscle", 2],
    ["compact", 1],
  ],
};

/** Standing still. */
const PARKED: Record<string, Share[]> = {
  downtown: [
    ["sedan", 4],
    ["sports", 2],
    ["compact", 2],
    ["taxi", 1.5],
    ["bike", 1],
  ],
  heights: [
    ["sedan", 3],
    ["sports", 2.5],
    ["muscle", 2],
    ["compact", 1.5],
  ],
  techpark: [
    ["sedan", 3],
    ["compact", 3],
    ["van", 1.5],
    ["bike", 2],
  ],
  docks: [
    ["van", 4],
    ["truck", 3],
    ["compact", 1.5],
    ["sedan", 1],
  ],
  oldtown: [
    ["compact", 4],
    ["bike", 3],
    ["van", 2],
    ["sedan", 1],
  ],
  boardwalk: [
    ["buggy", 4],
    ["compact", 2],
    ["bike", 2],
    ["muscle", 1],
  ],
  circuit: [
    ["sports", 4],
    ["muscle", 3],
    ["buggy", 1.5],
    ["bike", 1],
  ],
};

/**
 * A few paints for each kind: bright ones that carry the city's colours, and some quiet ones so that the bright ones
 * stand out. Every one keeps a little of each channel, so that none goes black under the violet light of the night.
 * The list is short on purpose: the vehicles part keeps one body for each kind and paint.
 */
const PAINT: Record<VehicleKind, string[]> = {
  compact: ["#ff4a2e", "#20e3ff", "#ffb800", "#ff2d95", "#f7f5ff"],
  sedan: ["#c9ccd6", "#1b2138", "#2b3bff", "#8a5bff", "#b3122a"],
  sports: ["#ff4a2e", "#ffb800", "#20e3ff", "#ff2d95", "#f7f5ff"],
  muscle: ["#ff7a00", "#1b2138", "#b3122a", "#2b3bff"],
  super: ["#8a5bff", "#ff2d95", "#20e3ff"],
  van: ["#f7f5ff", "#20e3ff", "#ffb800", "#8a5bff"],
  truck: ["#ff4a2e", "#2b3bff", "#ffb800", "#8a5bff"],
  bike: ["#ff2d95", "#20e3ff", "#ff4a2e", "#f7f5ff"],
  taxi: ["#ffb800"],
  police: ["#f7f5ff"],
  interceptor: ["#16235e"],
  buggy: ["#ff4a2e", "#ffb800", "#20e3ff", "#ff2d95"],
};

function roll(list: Share[], rng: Rng): VehicleKind {
  let total = 0;
  for (const s of list) total += s[1];
  let r = rng() * total;
  for (const s of list) {
    r -= s[1];
    if (r <= 0) return s[0];
  }
  return list[0][0];
}

export const movingKind = (district: string, rng: Rng) => roll(MOVING[district] ?? MOVING.downtown, rng);
export const parkedKind = (district: string, rng: Rng) => roll(PARKED[district] ?? PARKED.downtown, rng);
export const paintFor = (kind: VehicleKind, rng: Rng) => {
  const list = PAINT[kind];
  return list[Math.floor(rng() * list.length)];
};
