/**
 * GET /api/radio: the guide of live radio stations for the radio on the home page and in the game.
 *
 * Answers { country, english, local }: English pop and hits stations from anywhere, and music stations of the visitor's
 * country. The country is read from the header the host adds from the visitor's address; the address itself is never
 * seen here, and neither it nor the country is stored, logged or passed to anyone. ?country=XX asks for a country by
 * name instead (the player's own picker, and a computer at home, where the host's header is missing).
 *
 * When the directory cannot be reached the answer is still a guide, empty and marked `down`, so that a player falls
 * back on what it has.
 */
import type { NextRequest } from "next/server";
import type { RadioGuide } from "@/lib/radio";
import { countryName, englishHits, LOCAL_COUNT, localMusic } from "./directory";

/** The whole answer must be out within this, whatever the directory does. */
const BUDGET = 7500;

/** Two letters that name a real country, in capitals: anything else is null. */
function country(value: string | null): { code: string; name: string } | null {
  if (!value || !/^[A-Za-z]{2}$/.test(value)) return null;
  const code = value.toUpperCase();
  const name = countryName(code);
  return name ? { code, name } : null;
}

export async function GET(request: NextRequest) {
  const asked = country(request.nextUrl.searchParams.get("country"));
  // hosts write "XX" or "T1" when they do not know: those name no country and fall out in the check
  const where = asked ?? country(request.headers.get("x-vercel-ip-country")) ?? country(request.headers.get("cf-ipcountry"));
  const deadline = Date.now() + BUDGET;

  const [english, local] = await Promise.allSettled([englishHits(deadline), where ? localMusic(where.code, deadline) : Promise.resolve([])]);
  const hits = english.status === "fulfilled" ? english.value : [];
  // a station that is in both lists is shown once, among the hits; the local list is fetched longer than it is shown
  const ids = new Set(hits.map((s) => s.id));
  const guide: RadioGuide = {
    country: where,
    english: hits,
    local: local.status === "fulfilled" ? local.value.filter((s) => !ids.has(s.id)).slice(0, LOCAL_COUNT) : [],
  };
  const whole = english.status === "fulfilled" && local.status === "fulfilled" && guide.english.length > 0;
  if (!guide.english.length && !guide.local.length) guide.down = true;

  return Response.json(guide, {
    headers: {
      // a whole guide may be kept for an hour: by anyone when the country was in the address, by the visitor alone
      // when it came from theirs. A guide with holes is asked for again.
      "Cache-Control": !whole ? "no-store" : asked ? "public, max-age=3600, s-maxage=3600, stale-while-revalidate=21600" : "private, max-age=3600",
      "X-Robots-Tag": "noindex",
    },
  });
}
