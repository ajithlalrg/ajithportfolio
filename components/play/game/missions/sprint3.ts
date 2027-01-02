/**
 * Sprint 3: the tickets of the third act, in story order. The entry file registers whatever is listed here.
 * To add one: write its script in a file of its own in this folder (see boot.ts for the shape, lib.ts for helpers),
 * import it here and put it in the list.
 */
import type { MissionDef } from "../types";
import homeToCheckout from "./home-to-checkout";
import releaseNight from "./release-night";

const sprint3: MissionDef[] = [homeToCheckout, releaseNight];
export default sprint3;
