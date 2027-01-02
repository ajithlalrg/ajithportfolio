/**
 * Sprint 2, second half: the tickets of the second act that start in the east and the south of the city.
 * To add one: write its script in a file of its own in this folder (see boot.ts for the shape, lib.ts for helpers),
 * import it here and put it in the list.
 */
import type { MissionDef } from "../types";
import coldChain from "./cold-chain";
import fourBorders from "./four-borders";
import houseCall from "./house-call";
import siteClearance from "./site-clearance";
import snackParade from "./snack-parade";

const sprint2b: MissionDef[] = [fourBorders, siteClearance, houseCall, coldChain, snackParade];
export default sprint2b;
