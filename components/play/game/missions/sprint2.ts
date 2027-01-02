/**
 * Sprint 2: the tickets of the second act, in story order. The entry file registers whatever is listed here.
 * To add one: write its script in a file of its own in this folder (see boot.ts for the shape, lib.ts for helpers),
 * import it here and put it in the list.
 */
import type { MissionDef } from "../types";
import anyScreen from "./any-screen";
import fullCircle from "./full-circle";
import glassCargo from "./glass-cargo";
import hotBasket from "./hot-basket";
import twoShores from "./two-shores";
import vaultRun from "./vault-run";

const sprint2: MissionDef[] = [hotBasket, glassCargo, twoShores, fullCircle, vaultRun, anyScreen];
export default sprint2;
