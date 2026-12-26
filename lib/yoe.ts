export const CAREER_START = new Date("2016-10-03");

/** Whole years completed, so the site never claims a year before it is over. */
export function yearsOfExperience(now: Date = new Date()): number {
  const ms = now.getTime() - CAREER_START.getTime();
  return Math.floor(ms / (1000 * 60 * 60 * 24 * 365.25));
}
