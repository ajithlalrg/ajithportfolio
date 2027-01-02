/**
 * POST /api/radio/click?id=<station id>: passes on to the directory that a station was tuned in.
 *
 * The directory asks every player for this, and ranks its stations by it. The call is made from here so that a
 * visitor's browser never meets the directory: only the station's id travels, and nothing about who listened.
 */
import type { NextRequest } from "next/server";
import { click, isStationId } from "../directory";

export async function POST(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!isStationId(id)) return new Response(null, { status: 400 });
  await click(id);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
