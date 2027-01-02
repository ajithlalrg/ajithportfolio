/**
 * Every particle and flash in the game. Smoke and water are soft puffs that take the light of the hour, fire and
 * sparks are brighter than white so that the picture glows, and marks lie flat on the road. Five draw calls in all.
 * Everything runs on game time: it stops with the pause and slows with slow motion.
 */
import { createEffects } from "./fx/effects";
import { createSystems } from "./fx/systems";
import type { ModuleFactory } from "./types";

const factory: ModuleFactory = (g) => {
  const systems = createSystems(g);
  const effects = createEffects(g, systems);
  const offQuality = g.events.on("quality:change", ({ quality }) => {
    systems.setQuality(quality);
    effects.setShare(quality.particles);
  });
  return {
    fx: {
      ...effects.api,
      live: systems.live,
      start: systems.findLights,
      update(dt) {
        effects.update();
        systems.update(dt);
      },
      dispose() {
        offQuality();
        effects.dispose();
        systems.dispose();
      },
    },
  };
};
export default factory;
