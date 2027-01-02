/**
 * The little that the bar's button knows of the radio. The button is on every page from the start; the radio itself
 * (its player, its guide of stations, its panel and stylesheet) arrives only when the button is first pressed. This
 * module sits between the two, and lives as long as the tab does, so the button of each page shows the same radio.
 */

export interface RadioGlance {
  /** a station is playing or being reached */
  on: boolean;
  /** sound is coming out */
  live: boolean;
  /** that station's name */
  name: string;
}

const off: RadioGlance = { on: false, live: false, name: "" };
let glance = off;
let halt: (() => void) | null = null;
let buttons = 0;
const ears = new Set<() => void>();

export const radioGlance = {
  get: () => glance,
  server: () => off,
  set(next: RadioGlance) {
    if (next.on === glance.on && next.live === glance.live && next.name === glance.name) return;
    glance = next;
    for (const hear of [...ears]) hear();
  },
  subscribe(hear: () => void) {
    ears.add(hear);
    return () => {
      ears.delete(hear);
    };
  },
  /** The radio says how to silence it. */
  onHalt(stop: () => void) {
    halt = stop;
  },
  /**
   * A button is on the page. When the last one leaves and no other takes its place (the visitor went to a page
   * without the bar, such as the game, which has a radio of its own), nothing there could stop the sound: it stops.
   */
  mount() {
    buttons++;
    return () => {
      buttons--;
      setTimeout(() => {
        if (!buttons) halt?.();
      }, 80);
    };
  },
};
