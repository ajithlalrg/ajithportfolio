/**
 * The station guide behind /api/radio: asks the open directory Radio Browser (radio-browser.info) for stations and keeps
 * only what every browser can play from an https page.
 *
 * The directory is a community's free service, so this is a careful guest: its answers are cached for hours, every call
 * has a short patience and a second and third server to fall back on, and nothing about the site or its visitors is sent
 * along. A visitor's browser never talks to the directory at all.
 */
import type { RadioStation } from "@/lib/radio";

/** The name the directory asks every client to give. It says what this is, and nothing about who runs it. */
const CLIENT = "portfolio-radio/1.0";
/** The directory's servers when its own list of them cannot be read. */
const KNOWN = ["de1.api.radio-browser.info", "fi1.api.radio-browser.info", "at1.api.radio-browser.info"];
const HOURS = 3600;
/** How long one server may take, and how many are tried. */
const PATIENCE = 3500;
const TRIES = 3;
/** How long a broadcaster may take to show that its stream is there. */
const PROBE = 2000;
/** A probe's answer is good for this long, in milliseconds. */
const PROBE_LIFE = 3 * HOURS * 1000;

const ENGLISH_COUNT = 12;
export const LOCAL_COUNT = 20;

/** What the directory says about a station: only the fields read here. */
interface Raw {
  stationuuid?: unknown;
  name?: unknown;
  url_resolved?: unknown;
  homepage?: unknown;
  favicon?: unknown;
  tags?: unknown;
  countrycode?: unknown;
  language?: unknown;
  codec?: unknown;
  bitrate?: unknown;
  hls?: unknown;
  lastcheckok?: unknown;
  ssl_error?: unknown;
}

/* -------------------------------------------------------------- the rules */

/** Tags that make a station pop and hits radio. The first list is enough by itself; "pop" alone needs nothing against it. */
const HITS = new Set(["hits", "top 40", "top40", "charts", "top hits", "top charts", "pop hits", "hit music", "adult contemporary", "hot adult contemporary", "hot ac", "contemporary hits radio", "chr"]);
const POP = new Set(["pop", "pop music", "pop rock"]);
/** Not music, or not for everybody, or only for a season: out of every list. */
const NOT_MUSIC =
  /\b(talk|news|sports?|religio\w*|christian|gospel|catholic|islam\w*|quran|bible|worship|church|kids|children\w*|christmas|xmas|weihnacht\w*|comedy|podcast\w*|politic\w*|speech|information|sleep|meditation|nature|white noise|audiobooks?|spoken|erotic\w*|adult|cnn|npr|msnbc|c-span)\b/i;
/** Music, but not what "pop and hits" means. */
const NOT_POP =
  /\b(metal|classical|jazz|country|ambient|dj|remix\w*|lounge|chillout|oldies|folk|blues|punk|opera|lofi|lo-fi|anime|k-?pop|j-?pop|city pop|schlager|bollywood|big band|easy listening|instrumental|soundtracks?|video games?|exclusively)\b/i;
/** Fine beside a hits tag (a top 40 station plays these too), but telling when "pop" is all there is. */
const LEANS_AWAY = /\b(techno|trance|house|rap|hip hop|reggae\w*|latin\w*|rock|electronic|disco)\b/i;
const ENGLISH = /^(english|american english|british english|australian english|canadian english)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Plain text of a sane length: no control characters, no runs of spaces. */
const clean = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\ufeff]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
        .trim()
    : "";
const list = (v: unknown) =>
  clean(v, 600)
    .toLowerCase()
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
const capital = (s: string) => s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

/** An https address of a sane length, or nothing. */
function secure(v: unknown, max: number): string | undefined {
  if (typeof v !== "string" || v.length > max) return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}
/** The part of an address that names who runs it: "stream.example.co.uk" is "example.co.uk". */
function owner(url: string | undefined): string {
  if (!url) return "";
  try {
    const parts = new URL(url).hostname.toLowerCase().split(".");
    const twoPart = parts.length > 2 && parts[parts.length - 1].length === 2 && parts[parts.length - 2].length <= 3;
    return parts.slice(twoPart ? -3 : -2).join(".");
  } catch {
    return "";
  }
}

const regions = new Intl.DisplayNames(["en"], { type: "region" });
/** A country's English name from its two letters, or null when there is no such country. */
export function countryName(code: string): string | null {
  try {
    const name = regions.of(code);
    return name && name !== code && name !== "Unknown Region" ? name : null;
  } catch {
    return null;
  }
}

interface Candidate {
  station: RadioStation;
  tags: string[];
  languages: string[];
  /** who broadcasts it, as far as addresses tell: its own site, and where its stream comes from */
  site: string;
  host: string;
}

/**
 * One of the directory's stations as this site serves it, or null when a browser could not play it from an https page:
 * only https streams (plain http is blocked there), no HLS playlists (most browsers need a library for those), MP3 or
 * AAC, a bitrate that is known and worth hearing, and a last check by the directory that went well.
 */
function candidate(raw: Raw): Candidate | null {
  const id = typeof raw.stationuuid === "string" && UUID.test(raw.stationuuid) ? raw.stationuuid.toLowerCase() : "";
  // a very long address carries a visitor's token, which will have run out
  const url = secure(raw.url_resolved, 160);
  const written = clean(raw.name, 120);
  // some stations decorate their names to sort first in lists
  const name = written.replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const codecName = clean(raw.codec, 12).toUpperCase();
  const codec = codecName === "MP3" ? "MP3" : codecName === "AAC" || codecName === "AAC+" ? "AAC" : null;
  const bitrate = typeof raw.bitrate === "number" ? Math.round(raw.bitrate) : 0;
  const code = clean(raw.countrycode, 2).toUpperCase();
  // a name as long as a sentence is a list of search words, and so is a long list of tags
  if (!id || !url || name.length < 2 || written.length > 48 || !codec) return null;
  if (raw.hls !== 0 || raw.lastcheckok !== 1 || raw.ssl_error !== 0) return null;
  if (bitrate < 64 || bitrate > 512) return null;
  if (/\.(m3u8?|pls|asx|xspf)(\?|$)/i.test(url)) return null;

  const tags = list(raw.tags).filter((t) => t.length <= 24);
  if (tags.length > 12) return null;
  const languages = list(raw.language).filter((l) => l.length <= 24);
  const homepage = secure(raw.homepage, 200);
  const favicon = secure(raw.favicon, 200);
  const station: RadioStation = {
    id,
    name,
    url,
    country: (/^[A-Z]{2}$/.test(code) && countryName(code)) || "",
    countryCode: /^[A-Z]{2}$/.test(code) ? code : "",
    language: languages.slice(0, 3).map(capital),
    tags: tags.slice(0, 4),
    codec,
    bitrate,
  };
  if (favicon) station.favicon = favicon;
  if (homepage) station.homepage = homepage;
  return { station, tags, languages, site: owner(homepage), host: owner(url) };
}

/** English pop and hits radio: the rule was found by reading the directory's real lists, and is told in the constants above. */
function isEnglishHits(c: Candidate): boolean {
  if (!c.languages.length || !c.languages.every((l) => ENGLISH.test(l))) return false;
  const hits = c.tags.some((t) => HITS.has(t));
  if (!hits && !c.tags.some((t) => POP.has(t))) return false;
  const all = `${c.tags.join(",")},${c.station.name}`;
  if (NOT_MUSIC.test(all) || NOT_POP.test(all)) return false;
  return hits || !LEANS_AWAY.test(all);
}
const isMusic = (c: Candidate) => !NOT_MUSIC.test(`${c.tags.join(",")},${c.station.name}`);

/* --------------------------------------------------------- the directory */

/** The directory's servers, in an order that stays the same so that the cache of one server's answers is used again. */
async function servers(): Promise<string[]> {
  try {
    const res = await fetch("https://all.api.radio-browser.info/json/servers", {
      headers: { "User-Agent": CLIENT },
      signal: AbortSignal.timeout(2000),
      next: { revalidate: 24 * HOURS },
    });
    if (!res.ok) return KNOWN;
    const rows = (await res.json()) as { name?: unknown }[];
    const names = [...new Set(rows.map((r) => (typeof r.name === "string" ? r.name.toLowerCase() : "")).filter((n) => /^[a-z0-9-]+\.api\.radio-browser\.info$/.test(n)))].sort();
    return names.length ? names : KNOWN;
  } catch {
    return KNOWN;
  }
}

/** One question to the directory, from the first of its servers that answers. Throws when none does. */
async function search(params: Record<string, string>, deadline: number): Promise<Raw[]> {
  const query = new URLSearchParams({ hidebroken: "true", is_https: "true", order: "clickcount", reverse: "true", ...params }).toString();
  const hosts = (await servers()).slice(0, TRIES);
  let last: unknown = new Error("radio directory: no server");
  for (const host of hosts) {
    const left = deadline - Date.now();
    if (left < 300) break;
    try {
      const res = await fetch(`https://${host}/json/stations/search?${query}`, {
        headers: { "User-Agent": CLIENT, accept: "application/json" },
        signal: AbortSignal.timeout(Math.min(PATIENCE, left)),
        next: { revalidate: 6 * HOURS },
      });
      if (!res.ok) throw new Error(`radio directory: ${res.status}`);
      const rows: unknown = await res.json();
      if (!Array.isArray(rows)) throw new Error("radio directory: not a list");
      return rows as Raw[];
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

/* -------------------------------------------------------------- listening */

const probed = new Map<string, { ok: boolean | null; at: number }>();

/**
 * Knocks on a stream: true when a broadcaster answers with sound, false when it refuses or sends something else, null
 * when it did not say in time. The directory's own check is hours old and made from elsewhere, and stations that it
 * calls fine do refuse (a sign-in wall, a stream that moved). Only the headers are read; the answers are remembered.
 */
async function listen(url: string): Promise<boolean | null> {
  const known = probed.get(url);
  if (known && Date.now() - known.at < PROBE_LIFE) return known.ok;
  let ok: boolean | null = null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PROBE);
  try {
    // asked as a browser would, because that is who will listen
    const res = await fetch(url, { headers: { "User-Agent": `Mozilla/5.0 (compatible; ${CLIENT})`, accept: "audio/*;q=0.9, */*;q=0.5" }, signal: stop.signal, cache: "no-store", redirect: "follow" });
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    ok = res.ok && res.url.startsWith("https://") && !/mpegurl|html|json|xml|text\//.test(type) && (type === "" || /^(audio\/|application\/octet-stream)/.test(type));
  } catch (err) {
    ok = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError") ? null : false;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
  if (probed.size > 600) probed.clear();
  probed.set(url, { ok, at: Date.now() });
  return ok;
}

/** The first `count` that play: those that answered, then, only when there are too few, those that did not say in time. */
async function playable(picked: Candidate[], count: number): Promise<RadioStation[]> {
  const heard = await Promise.all(picked.map((c) => listen(c.station.url)));
  const sure = picked.filter((_, i) => heard[i] === true);
  const maybe = picked.filter((_, i) => heard[i] === null);
  return [...sure, ...maybe].slice(0, count).map((c) => c.station);
}

/* --------------------------------------------------------------- the lists */

/** About twelve English pop and hits stations from anywhere, most listened first, one from each broadcaster. */
export async function englishHits(deadline: number): Promise<RadioStation[]> {
  // three narrow questions reach further down the pop field than one wide one of the same size
  const asked = await Promise.allSettled(["pop", "hits", "top 40"].map((tag) => search({ language: "english", tag, limit: "150" }, deadline)));
  const rows = asked.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
  if (!rows.length) throw new Error("radio directory: no answer");
  const found = new Map<string, { c: Candidate; clicks: number }>();
  for (const raw of rows) {
    const c = candidate(raw);
    if (!c || found.has(c.station.id) || !isEnglishHits(c)) continue;
    const clicks = (raw as { clickcount?: unknown }).clickcount;
    found.set(c.station.id, { c, clicks: typeof clicks === "number" ? clicks : 0 });
  }
  const seen = new Set<string>();
  const picked: Candidate[] = [];
  for (const { c } of [...found.values()].sort((a, b) => b.clicks - a.clicks)) {
    if ((c.site && seen.has(c.site)) || seen.has(c.host)) continue;
    if (c.site) seen.add(c.site);
    seen.add(c.host);
    picked.push(c);
    if (picked.length >= ENGLISH_COUNT + 8) break;
  }
  return playable(picked, ENGLISH_COUNT);
}

/**
 * Music stations of one country, most listened first, in whatever languages they broadcast: a few more than are shown,
 * because some of them may already be among the English hits.
 */
export async function localMusic(code: string, deadline: number): Promise<RadioStation[]> {
  const rows = await search({ countrycode: code, limit: "200" }, deadline);
  const seen = new Map<string, number>();
  const picked: Candidate[] = [];
  for (const raw of rows) {
    const c = candidate(raw);
    if (!c || !isMusic(c)) continue;
    // a big broadcaster may have two of its stations in the list, and no more
    const who = c.site || c.host;
    const n = seen.get(who) ?? 0;
    if (n >= 2) continue;
    seen.set(who, n + 1);
    picked.push(c);
    if (picked.length >= LOCAL_COUNT + 12) break;
  }
  return playable(picked, LOCAL_COUNT + 6);
}

/* ---------------------------------------------------------------- a click */

const clicked = new Map<string, number>();

/**
 * Tells the directory that a station was tuned in: it asks every player to, and ranks stations by it. The directory
 * counts one click per station, per day and per caller, and every call from here has the same caller, so one station
 * is passed on at most once in ten minutes.
 */
export async function click(id: string): Promise<void> {
  if (!UUID.test(id)) return;
  const key = id.toLowerCase();
  const now = Date.now();
  if (now - (clicked.get(key) ?? 0) < 10 * 60 * 1000) return;
  if (clicked.size > 2000) clicked.clear();
  clicked.set(key, now);
  const [host] = await servers();
  try {
    await fetch(`https://${host}/json/url/${key}`, { headers: { "User-Agent": CLIENT }, signal: AbortSignal.timeout(3000), cache: "no-store" });
  } catch {
    // the click is a courtesy: nothing depends on it
  }
}

export const isStationId = (v: string | null): v is string => v !== null && UUID.test(v);
