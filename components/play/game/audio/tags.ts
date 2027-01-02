/**
 * Finds a song's title and artist: from the tags inside the file where there are any, otherwise from the file's name.
 *
 * Only the few bytes that matter are read. A picture of the cover can weigh megabytes and a film's index can sit at the
 * far end, so the reader steps from header to header and never takes the file into memory.
 */

export interface SongTags {
  title: string;
  artist: string;
}

/** Bytes fetched at a time: most tags lie whole within the first piece. */
const PIECE = 32 * 1024;
/** No title is longer than this: a size beyond it is a broken file. */
const TEXT_MOST = 4096;
/** Names and artists end up on a small screen. */
const SHOWN_MOST = 160;

/** Reads any part of a file, keeping the piece it fetched last. Returns fewer bytes than asked at the end of the file. */
function opener(file: Blob) {
  let from = 0;
  let held = new Uint8Array(0);
  return async (at: number, length: number): Promise<Uint8Array> => {
    if (at < from || at + length > from + held.length) {
      from = at;
      held = new Uint8Array(await file.slice(at, at + Math.max(length, PIECE)).arrayBuffer());
    }
    return held.subarray(at - from, at - from + length);
  };
}
type Read = ReturnType<typeof opener>;

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
/** A number in seven bits a byte, which is how this kind of tag writes sizes so that they never look like sound. */
const synchsafe = (b: Uint8Array, i: number) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
const name = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** Takes out the zeros that were put in after every 255 to keep a tag from looking like sound. */
function unstuff(b: Uint8Array) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 255 && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

/** The text of a frame: its first byte says how the letters are written. Several values are kept apart by a zero. */
function frameText(b: Uint8Array): string[] {
  if (b.length < 2) return [];
  let body = b.subarray(1);
  let how = ["windows-1252", "utf-16le", "utf-16be", "utf-8"][b[0]] ?? "windows-1252";
  if (b[0] === 1 && body[0] === 0xfe && body[1] === 0xff) how = "utf-16be";
  // half a letter at the end of a wide text would come out as a question mark
  if (how.startsWith("utf-16") && body.length % 2) body = body.subarray(0, body.length - 1);
  return new TextDecoder(how)
    .decode(body)
    .split("\0")
    .map((s) => tidy(s.replace(/\uFEFF/g, "")))
    .filter(Boolean);
}

async function readId3(read: Read): Promise<SongTags | null> {
  const head = await read(0, 10);
  if (head.length < 10 || name(head, 0, 3) !== "ID3") return null;
  const version = head[3];
  if (version < 2 || version > 4) return null;
  const flags = head[5];
  const end = 10 + synchsafe(head, 6);
  let get = read;
  let at = 10;
  let stop = end;
  if (flags & 0x80 && version < 4) {
    // here the whole tag was padded, and its sizes count the bytes from before: undo that first
    const whole = unstuff((await read(10, Math.min(end - 10, 1 << 20))).slice());
    get = async (from, length) => whole.subarray(from, from + length);
    at = 0;
    stop = whole.length;
  }
  if (flags & 0x40 && version > 2) {
    const b = await get(at, 4);
    if (b.length < 4) return null;
    at += version === 4 ? synchsafe(b, 0) : u32(b, 0) + 4;
  }

  const found: SongTags = { title: "", artist: "" };
  const short = version === 2;
  const headSize = short ? 6 : 10;
  while (at + headSize < stop && !(found.title && found.artist)) {
    const h = await get(at, headSize);
    // zeros are the padding that ends a tag
    if (h.length < headSize || h[0] === 0) break;
    const id = name(h, 0, short ? 3 : 4);
    let size = short ? (h[3] << 16) | (h[4] << 8) | h[5] : u32(h, 4);
    // the newest version writes seven bits a byte; some programs forgot, and then a high bit gives them away
    if (version === 4 && !((h[4] | h[5] | h[6] | h[7]) & 128)) size = synchsafe(h, 4);
    const body = at + headSize;
    at = body + size;
    if (size <= 0 || at > stop) break;
    const title = id === "TIT2" || id === "TT2";
    if (!title && id !== "TPE1" && id !== "TP1") continue;
    const how = short ? 0 : h[9];
    // squeezed or locked text is not worth the code: the file's name will do
    if (version === 3 && how & 0xc0) continue;
    if (version === 4 && how & 0x0c) continue;
    let text = await get(body, Math.min(size, TEXT_MOST));
    if (version === 3 && how & 0x20) text = text.subarray(1);
    if (version === 4) {
      if (how & 0x40) text = text.subarray(1);
      if (how & 0x01) text = text.subarray(4);
      if (how & 0x02) text = unstuff(text);
    }
    const values = frameText(text);
    if (title) found.title ||= values[0] ?? "";
    else found.artist ||= values.join(", ");
  }
  return found.title || found.artist ? found : null;
}

/** The boxes of an MP4 or M4A file between two places: where each one's content starts and ends. */
async function findBox(read: Read, want: string, from: number, to: number): Promise<[number, number] | null> {
  let at = from;
  // a file has a handful of boxes at each level: many more means it is broken
  for (let i = 0; i < 512 && at + 8 <= to; i++) {
    const h = await read(at, 16);
    if (h.length < 8) return null;
    let size = u32(h, 0);
    let head = 8;
    if (size === 1 && h.length >= 16) {
      size = u32(h, 8) * 2 ** 32 + u32(h, 12);
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head) return null;
    if (name(h, 4, 4) === want) return [at + head, Math.min(to, at + size)];
    at += size;
  }
  return null;
}

async function readMp4(read: Read, length: number): Promise<SongTags | null> {
  const head = await read(0, 8);
  if (head.length < 8 || name(head, 4, 4) !== "ftyp") return null;
  const moov = await findBox(read, "moov", 0, length);
  const udta = moov && (await findBox(read, "udta", ...moov));
  const meta = udta && (await findBox(read, "meta", ...udta));
  // this box alone starts with four bytes of its own
  const list = meta && (await findBox(read, "ilst", meta[0] + 4, meta[1]));
  if (!list) return null;
  const text = async (key: string) => {
    const item = await findBox(read, key, ...list);
    const data = item && (await findBox(read, "data", ...item));
    if (!data || data[1] - data[0] <= 8) return "";
    return tidy(new TextDecoder().decode(await read(data[0] + 8, Math.min(TEXT_MOST, data[1] - data[0] - 8))));
  };
  const title = await text("\u00a9nam");
  const artist = await text("\u00a9ART");
  return title || artist ? { title, artist } : null;
}

/** One line, without the odd characters that find their way into names. */
function tidy(s: string) {
  const line = s
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > SHOWN_MOST ? `${line.slice(0, SHOWN_MOST - 1)}\u2026` : line;
}

/** "Artist - Title.mp3", "03 - Title.mp3", "03. Title.mp3" or just "Title.mp3". */
export function fromName(file: string): SongTags {
  const bare = tidy(file.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/_/g, " "));
  // the number of the track, when it clearly is one
  const line = bare.replace(/^\d{1,3}(\s*[-.)]\s+)/, "") || bare;
  const cut = line.indexOf(" - ");
  if (cut > 0) {
    const artist = line.slice(0, cut).trim();
    const title = line.slice(cut + 3).trim();
    if (artist && title) return { title, artist };
  }
  return { title: line || "Untitled", artist: "" };
}

/** The best that can be found. Never fails: a file with broken tags simply goes by its name. */
export async function readTags(file: Blob, fileName: string): Promise<SongTags> {
  const guess = fromName(fileName);
  try {
    const read = opener(file);
    const tags = (await readId3(read)) ?? (await readMp4(read, file.size));
    if (!tags) return guess;
    // a title alone still gains the artist from the name; a name's title never stands in for a tag's
    return { title: tags.title || guess.title, artist: tags.artist || guess.artist };
  } catch {
    return guess;
  }
}
