/**
 * Measures the sound without ears: renders the same voices the game plays into an offline context, through the same
 * mixing desk, and reports what came out. Only loaded by tests (window.__game.audio.probe.offline()).
 */
import type { VehicleKind } from "../types";
import { createAir, type AirState, type Passer } from "./air";
import { createDrive, type DriveState } from "./drive";
import { buildGraph } from "./graph";
import { createMusic, SONGS, type SongId } from "./music";
import { FLAT, playSound, soundNames, type SoundName } from "./sfx";

export interface Stats {
  /** the largest sample, the average level, and the average sample (which should be nothing) */
  peak: number;
  rms: number;
  dc: number;
  /** where the weight of the spectrum sits, in Hz */
  centroid: number;
  /** how loud it is to an ear, in dB below full scale: the level with the deep and the very high weighed down as hearing does */
  loud: number;
  /** seconds from the first to the last sample that can be heard */
  sounding: number;
  /** the most voices that sound at the same time */
  voices: number;
  /** how different the two ears are: 0 when both hear the same, 1 when they share nothing */
  width: number;
}
export interface SongStats extends Stats {
  bpm: number;
  /** the tempo found in the rendered sound itself, from the rhythm of its attacks, with nothing known about the song */
  heardBpm: number;
  /** the share of all attack that falls within 12 ms of a sixteenth of the song, and what chance alone would give */
  onGrid: number;
  chance: number;
  steps: number;
}

const RATE = 44100;

/** In-place FFT of a power-of-two block. */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** How much an ear makes of a frequency, next to 1 kHz (the A curve). */
function weight(f: number) {
  const f2 = f * f;
  const ra = (148693636 * f2 * f2) / ((f2 + 424.36) * Math.sqrt((f2 + 11599.29) * (f2 + 544496.41)) * (f2 + 148693636));
  return ra / 0.7943;
}

/** The numbers for a stretch of a rendered buffer. */
export function analyse(buf: AudioBuffer, from = 0, to = buf.duration, spans: number[] | null = null): Stats {
  const a = Math.floor(from * buf.sampleRate);
  const b = Math.min(buf.length, Math.floor(to * buf.sampleRate));
  const left = buf.getChannelData(0);
  const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;
  let peak = 0;
  let sum = 0;
  let mean = 0;
  let first = -1;
  let last = -1;
  let apart = 0;
  for (let i = a; i < b; i++) {
    const l = left[i];
    const r = right[i];
    const m = Math.max(Math.abs(l), Math.abs(r));
    if (m > peak) peak = m;
    sum += (l * l + r * r) / 2;
    mean += (l + r) / 2;
    apart += (l - r) * (l - r);
    if (m > 0.001) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const n = Math.max(1, b - a);
  // the spectrum of the part that sounds: overlapping windows, their magnitudes added up
  const size = 2048;
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const mag = new Float64Array(size / 2);
  const pow = new Float64Array(size / 2);
  const start = first < 0 ? a : Math.max(a, Math.min(first, b - size));
  const stop = first < 0 ? b : Math.min(b, Math.max(last, start + size));
  let windows = 0;
  for (let at = start; at + size <= stop; at += size / 2) {
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      re[i] = ((left[at + i] + right[at + i]) / 2) * w;
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 1; i < size / 2; i++) {
      const p = re[i] * re[i] + im[i] * im[i];
      mag[i] += Math.sqrt(p);
      pow[i] += p;
    }
    windows++;
  }
  let top = 0;
  let all = 0;
  let heard = 0;
  for (let i = 1; i < size / 2; i++) {
    const f = (i * buf.sampleRate) / size;
    top += mag[i] * f;
    all += mag[i];
    const w = weight(f);
    heard += pow[i] * w * w;
  }
  // a Hann window lets three eighths of the power through: put it back, and count both halves of the spectrum
  const power = windows > 0 ? (2 * heard) / (windows * size * size * 0.375) : 0;
  let voices = 0;
  if (spans) {
    const marks: [number, number][] = [];
    for (let i = 0; i < spans.length; i += 2) marks.push([spans[i], 1], [spans[i + 1], -1]);
    marks.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    let now = 0;
    for (const [, step] of marks) {
      now += step;
      if (now > voices) voices = now;
    }
  }
  return {
    peak: +peak.toFixed(4),
    rms: +Math.sqrt(sum / n).toFixed(4),
    dc: +(mean / n).toFixed(5),
    centroid: Math.round(all > 0 ? top / all : 0),
    loud: power > 0 ? +(10 * Math.log10(power)).toFixed(1) : -120,
    sounding: first < 0 ? 0 : +((last - first) / buf.sampleRate).toFixed(3),
    voices,
    width: sum > 0 ? +Math.sqrt(apart / (4 * sum)).toFixed(3) : 0,
  };
}

const offline = (seconds: number, levels?: { master: number; music: number; sfx: number }) => {
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * seconds), RATE);
  const graph = buildGraph(ctx, { limit: Infinity });
  graph.kit.spans = [];
  if (levels) {
    graph.master.gain.value = levels.master;
    graph.music.gain.value = levels.music;
    graph.sfx.gain.value = levels.sfx;
  }
  return { ctx, graph };
};

/** One sound effect, alone, as loud as the game plays it. */
export async function renderSound(name: SoundName, volume = 1, rate = 1): Promise<Stats> {
  const { ctx, graph } = offline(4);
  playSound(name, { kit: graph.kit, out: graph.flat, wet: graph.room, vol: volume, rate }, 0.02, FLAT);
  const buf = await ctx.startRendering();
  return analyse(buf, 0, buf.duration, graph.kit.spans);
}

/**
 * The attacks of a buffer: how much each band of the spectrum has grown since 5.8 ms before, added up. A note that
 * starts shows as a spike here whatever else is sounding, which the plain level does not do under a bass line.
 */
function attacks(buf: AudioBuffer) {
  const size = 1024;
  const hop = 256;
  const left = buf.getChannelData(0);
  const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;
  const n = Math.max(0, Math.floor((buf.length - size) / hop));
  const out = new Float32Array(n);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const before = new Float32Array(size / 2);
  for (let i = 0; i < n; i++) {
    const at = i * hop;
    for (let k = 0; k < size; k++) {
      re[k] = (left[at + k] + right[at + k]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (size - 1)));
      im[k] = 0;
    }
    fft(re, im);
    let grown = 0;
    for (let k = 2; k < size / 2; k++) {
      // the root keeps one loud band from drowning all the others
      const m = Math.sqrt(Math.hypot(re[k], im[k]));
      if (m > before[k]) grown += m - before[k];
      before[k] = m;
    }
    out[i] = i === 0 ? 0 : grown;
  }
  return { out, hop: hop / buf.sampleRate };
}

/** The largest share of all attack that lies within win of a grid of the given spacing, whatever the grid's start. */
function onGrid(out: Float32Array, hop: number, spacing: number, win: number) {
  const fine = 0.002;
  const bins = Math.max(1, Math.round(spacing / fine));
  const fold = new Float64Array(bins);
  let all = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i * hop;
    fold[Math.floor(((t % spacing) / spacing) * bins) % bins] += out[i];
    all += out[i];
  }
  const half = Math.max(1, Math.round((win / spacing) * bins));
  let best = 0;
  for (let c = 0; c < bins; c++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += fold[(c + k + bins) % bins];
    if (sum > best) best = sum;
  }
  return { share: all > 0 ? best / all : 0, chance: Math.min(1, (2 * half + 1) / bins) };
}

/** A song, alone, for some seconds. */
export async function renderSong(id: SongId, seconds = 10, drive = 0, fromBar = 0): Promise<SongStats> {
  const { ctx, graph } = offline(seconds);
  const music = createMusic(graph.kit, graph.music);
  music.play(id, 0, fromBar);
  music.schedule(0, seconds, drive);
  const buf = await ctx.startRendering();
  const song = SONGS[id];
  const s16 = 60 / song.bpm / 4;
  const { out, hop } = attacks(buf);
  const win = 0.012;
  // a swung song is folded on the eighth, where its grid repeats; a straight one on the sixteenth
  const known = song.swing > 0 ? onGrid(out, hop, s16 * 2, win) : onGrid(out, hop, s16, win);

  // the tempo by ear: the grid of sixteenths that catches the most attack for its width, tried for every whole tempo
  let best = -1;
  let heard = 0;
  for (let bpm = 60; bpm <= 200; bpm++) {
    const fit = onGrid(out, hop, 15 / bpm, win);
    const score = fit.share - fit.chance;
    if (score > best) {
      best = score;
      heard = bpm;
    }
  }
  return {
    ...analyse(buf, 0, buf.duration, graph.kit.spans),
    bpm: song.bpm,
    heardBpm: heard,
    onGrid: +known.share.toFixed(3),
    chance: +known.chance.toFixed(3),
    steps: music.steps,
  };
}

/** An engine at idle and then flat out: the second should sit higher and louder than the first. */
export async function renderEngine(kind: VehicleKind): Promise<{ idle: Stats; revs: Stats; slide: Stats }> {
  const { ctx, graph } = offline(4.6);
  const kit = graph.kit;
  const drive = createDrive(kit, graph.world, kit.loop("white"), kit.loop("brown"));
  const s: DriveState = { kind, rpm: 0.14, throttle: 0, speed: 0, slip: 0, air: false, boost: false, soft: false, wet: 0, thrust: false };
  const dt = 1 / 60;
  for (let t = 0; t < 4.6; t += dt) {
    const revving = t >= 1.5 && t < 3;
    const sliding = t >= 3;
    s.rpm = revving ? Math.min(0.95, 0.14 + (t - 1.5) * 2) : sliding ? 0.5 : 0.14;
    s.throttle = revving ? 1 : sliding ? 0.3 : 0;
    s.speed = revving ? 30 : sliding ? 18 : 0;
    s.slip = sliding ? 8 : 0;
    drive.frame(t, dt, s);
  }
  const buf = await ctx.startRendering();
  return { idle: analyse(buf, 0.5, 1.5), revs: analyse(buf, 2.1, 3), slide: analyse(buf, 3.5, 4.6) };
}

/**
 * The world around, four seconds of each: a dry day, a dry night, a storm, the shore, then a car going by and a
 * siren coming closer. Each should be heard, and each should differ from the one before.
 */
export async function renderAir(): Promise<Record<"day" | "night" | "storm" | "shore" | "passing" | "passed" | "siren", Stats>> {
  const part = 4;
  const { ctx, graph } = offline(part * 6);
  const kit = graph.kit;
  const air = createAir(kit, graph.world, graph.room, kit.loop("white"), kit.loop("brown"));
  const s: AirState = { night: 0, rain: 0, sea: 0, seaPan: 0, inside: false, green: true, speed: 0 };
  const p: Passer = { on: false, pan: 0, dist: 0, speed: 0, closing: 0 };
  const dt = 1 / 60;
  for (let t = 0; t < part * 6; t += dt) {
    const at = Math.floor(t / part);
    const k = (t % part) / part;
    s.night = at === 1 ? 1 : 0;
    s.rain = at === 2 ? 1 : 0;
    s.sea = at === 3 ? 1 : 0;
    s.seaPan = at === 3 ? 0.6 : 0;
    air.frame(t, dt, s);
    // a car at 20 m/s that comes from 40 m on the left, passes at 3 m, and leaves to the right
    p.on = at === 4;
    const along = (k - 0.5) * 80;
    p.dist = Math.hypot(along, 3);
    p.pan = Math.max(-1, Math.min(1, along / 12));
    p.speed = 20;
    p.closing = (-along / Math.max(1, p.dist)) * 20;
    air.passer(0, t, p);
    p.on = at === 5;
    p.dist = 120 - 110 * k;
    p.pan = -0.4;
    p.closing = 27;
    air.siren(0, t, p);
  }
  const buf = await ctx.startRendering();
  const cut = (i: number, a = 0.8, b = part) => analyse(buf, i * part + a, i * part + b);
  // the car is nearest in the middle of its four seconds
  return { day: cut(0), night: cut(1), storm: cut(2), shore: cut(3), passing: cut(4, 1.7, 2.3), passed: cut(4, 3.4, 4), siren: cut(5, 2.5, 4) };
}

/**
 * The loudest moment the game can make, with every volume setting at the top: the busiest station under pressure,
 * an engine flat out and sliding, and a fanfare, a crash, thunder and an explosion all at once. It must not clip.
 */
export async function renderWorst(): Promise<Stats> {
  const seconds = 6;
  const { ctx, graph } = offline(seconds, { master: 1, music: 1, sfx: 1 });
  const kit = graph.kit;
  const music = createMusic(kit, graph.music);
  music.play("hotfix", 0);
  music.schedule(0, seconds, 1);
  const drive = createDrive(kit, graph.world, kit.loop("white"), kit.loop("brown"));
  const s: DriveState = { kind: "truck", rpm: 0.95, throttle: 1, speed: 40, slip: 9, air: false, boost: true, soft: false, wet: 0, thrust: false };
  for (let t = 0; t < seconds; t += 1 / 60) drive.frame(t, 1 / 60, s);
  for (const at of [2, 4]) {
    for (const name of ["shipped", "crash", "thunder", "explosion", "glass", "heat"] as SoundName[]) {
      playSound(name, { kit, out: name === "shipped" || name === "heat" ? graph.flat : graph.world, wet: graph.room, vol: 1.4, rate: 1 }, at, FLAT);
    }
  }
  const buf = await ctx.startRendering();
  return analyse(buf, 0, buf.duration, kit.spans);
}

/** What there is to render, for a test that wants to take it a piece at a time. */
export const kinds: VehicleKind[] = ["compact", "sedan", "sports", "muscle", "super", "van", "truck", "bike", "taxi", "police", "interceptor", "buggy"];
export const songIds = Object.keys(SONGS) as SongId[];
/** How many bars a song's loop has: starting a render there shows its second time round. */
export const loopBars = (id: SongId) => SONGS[id].chords.length;
export { soundNames };

/** Everything at once, for a test to print. */
export async function renderAll(seconds = 10) {
  const sounds: Record<string, Stats> = {};
  for (const name of soundNames) sounds[name] = await renderSound(name);
  const songs: Record<string, SongStats> = {};
  for (const id of songIds) songs[id] = await renderSong(id, seconds, 0);
  const driven: Record<string, SongStats> = {};
  for (const id of songIds) driven[id] = await renderSong(id, seconds, 1);
  const engines: Record<string, { idle: Stats; revs: Stats; slide: Stats }> = {};
  for (const kind of kinds) engines[kind] = await renderEngine(kind);
  return { sounds, songs, driven, engines, air: await renderAir(), worst: await renderWorst() };
}
