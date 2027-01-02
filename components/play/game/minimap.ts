/** The two maps. The page hands over their canvases, and this draws the small one each frame and the big one while it is open. */
import { typefaces } from "./draw";
import { createBig, type Big } from "./minimap/big";
import { createPicture } from "./minimap/shared";
import { createSmall, type Small } from "./minimap/small";
import type { ModuleFactory } from "./types";

const factory: ModuleFactory = (g) => {
  const picture = createPicture(g);
  let smallOn: HTMLCanvasElement | null = null;
  let bigOn: HTMLCanvasElement | null = null;
  let small: Small | null = null;
  let big: Big | null = null;
  /** the last size the small map was drawn at: setting a canvas's size wipes it */
  let drawnW = 0;
  let drawnH = 0;
  let time = 0;
  let faces = { display: "system-ui", text: "system-ui" };
  let gone = false;

  return {
    minimap: {
      start() {
        // the maps can be drawn before the typefaces are there, so nobody waits for them
        void typefaces(g.canvas).then((f) => {
          if (gone) return;
          faces = f;
          small?.face(f.display);
          big?.faces(f.display, f.text);
        });
      },
      attach(nextSmall, nextBig) {
        if (nextSmall !== smallOn) {
          small?.forget();
          smallOn = nextSmall;
          small = nextSmall ? createSmall(g, nextSmall, picture) : null;
          small?.face(faces.display);
          drawnW = 0;
        }
        if (nextBig !== bigOn) {
          big?.release();
          bigOn = nextBig;
          big = nextBig ? createBig(g, nextBig, picture) : null;
          big?.faces(faces.display, faces.text);
        }
      },
      pick: (x, y) => big?.pick(x, y) ?? null,
      update(dt) {
        time += Math.min(0.1, g.realDt);
        const ui = g.ui.get();
        if (small && smallOn) {
          // behind a menu or a cutscene the HUD is hidden or still: its last picture will do
          const live = ui.screen === "play" && !ui.cinematic;
          if (live || smallOn.width !== drawnW || smallOn.height !== drawnH) {
            small.draw(dt, time);
            drawnW = smallOn.width;
            drawnH = smallOn.height;
          }
        }
        big?.draw(Math.min(0.1, g.realDt), time);
      },
      dispose() {
        gone = true;
        small?.forget();
        big?.release();
        picture.free();
        small = big = null;
        smallOn = bigOn = null;
      },
    },
  };
};

export default factory;
