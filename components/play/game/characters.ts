/** The robot bodies (rigs) and the robot the player is (player). */
import { createPlayer } from "./characters/player";
import { createRigs } from "./characters/rigs";
import type { ModuleFactory } from "./types";

const factory: ModuleFactory = async (g) => {
  const rigs = createRigs(g);
  // nearly always the robot is in before the first frame; on a slow line the game starts with capsules and swaps them
  await Promise.race([rigs.ready, new Promise((done) => setTimeout(done, 6000))]);
  const player = createPlayer(g, rigs);
  return { rigs, player };
};
export default factory;
