/** Sprint 1: the tickets of the first act, in story order. The entry file registers whatever is listed here. */
import type { MissionDef } from "../types";
import boot from "./boot";
import cleanTables from "./clean-tables";
import hotfix from "./hotfix";
import leap from "./leap";
import twoDoors from "./two-doors";

const sprint1: MissionDef[] = [boot, hotfix, cleanTables, twoDoors, leap];
export default sprint1;
