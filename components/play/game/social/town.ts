/** What the pieces of the social part share: who is who, how a robot speaks, how a friend is made. */
import type { Game, Ped, Rig, Rng } from "../types";
import type { Person } from "./people";

/** Anything a bubble can hang over: a robot, or the small bot that tags along. */
export interface Speaker {
  x: number;
  z: number;
  y?: number;
  rig?: Rig;
}
export interface Town {
  readonly g: Game;
  /** may differ from visit to visit: which line, which favour */
  readonly rng: Rng;
  /** Who this robot is. The first call decides, and the robot keeps it. */
  who(ped: Ped): Person;
  /** A robot of the crowd with nothing on: it may be asked to wave, to come over, to dance. */
  idle(ped: Ped): boolean;
  /** A line with its words put in: {kit}, {name}, {where}... */
  line(text: string, extra?: Record<string, string>): string;
  /** A speech bubble over a robot's head for some seconds, with its voice. small: a call in passing. */
  say(ped: Speaker, who: Person | null, text: string, seconds: number, small?: boolean): void;
  /** One of a list of short calls, as a small bubble. Not more than one every few seconds in the whole street: false when it was kept back. */
  call(ped: Ped, list: readonly string[]): boolean;
  /** Takes the robot's bubble away. */
  hush(ped: Speaker): void;
  /** 0 a stranger, 1 met before, 2 a friend */
  known(who: Person): 0 | 1 | 2;
  /** Makes a friend of somebody (once), with the ceremony and the rewards that come with the count. */
  befriend(who: Person, ped?: Ped | null): void;
  /** Adds to the style chain on foot; it pays out when left alone for a few seconds. mult is only for show. */
  flow(points: number, label: string, mult?: number): void;
  /** A ticket, a side job or a cutscene has the stage, or a menu is open. */
  busy(): boolean;
  /** "about 120 metres north-east of here" */
  where(x: number, z: number): string;
  /** Runs something a moment later (game seconds). */
  soon(seconds: number, run: () => void): void;
}

/** A robot that has left the city must not be asked anything more. The crowd marks its own; a stand-in has no such mark. */
export const gone = (ped: Speaker) => (ped as Speaker & { gone?: boolean }).gone === true;
/** What the social part is doing with a robot, so that two of its pieces never take the same one. */
export const taken = (ped: Ped) => ped.data.social !== undefined;
export const take = (ped: Ped, what: "chat" | "mob" | "favour" | "sit", g: Game, seconds = 60) => {
  ped.data.social = what;
  ped.held = g.time + seconds;
};
export const letGo = (ped: Ped) => {
  delete ped.data.social;
  ped.held = 0;
  ped.attend?.(null);
};
