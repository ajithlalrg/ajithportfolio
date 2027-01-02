/**
 * The building blocks of every sound: oscillators, noise and envelopes, counted so the game never plays more than its
 * share of voices. Nothing here knows about the game, and it all works on any BaseAudioContext, so the very same voices
 * can be rendered offline and measured.
 */
import { seeded } from "../util";

export type Ctx = BaseAudioContext;
/** Timbres that one oscillator cannot make by itself: drawn once per context as periodic waves. */
export type WaveName = "pulse12" | "pulse25" | "epiano" | "brass" | "organ" | "glass";
export type Wave = OscillatorType | WaveName;
export type NoiseName = "white" | "brown" | "crush";

export interface Kit {
  readonly ctx: Ctx;
  /** random numbers for the sounds: where a noise burst starts, which way a chirp bends */
  readonly rnd: () => number;
  /** voices that are sounding or waiting to sound, the most there have ever been, and the ceiling */
  live: number;
  most: number;
  limit: number;
  /** offline only: the start and end of every voice, to prove how many sound at once */
  spans: number[] | null;
  /** voices that were asked for and not played because the ceiling was reached */
  missed: number;
  /** true while another voice may start */
  room(extra?: number): boolean;
  wave(name: WaveName): PeriodicWave;
  osc(wave: Wave, freq: number, t: number, end: number): OscillatorNode;
  noise(name: NoiseName, t: number, end: number, rate?: number): AudioBufferSourceNode;
  /** A source that never ends: the beds of engine, weather and air. */
  loop(name: NoiseName): AudioBufferSourceNode;
  drone(wave: Wave, freq: number): OscillatorNode;
}

/** Where one sound goes: its dry way out, an optional send to the room, and its own level and pitch. */
export interface Sink {
  kit: Kit;
  out: AudioNode;
  wet: AudioNode | null;
  vol: number;
  rate: number;
  /** a tempo echo to send to (music only) */
  echo?: AudioNode | null;
  /** the left and the right of the stage (music only): `out` is its middle */
  sides?: readonly [AudioNode, AudioNode];
  /** voices to leave free for others: music and background sounds give way to what the player does */
  spare?: number;
}

const FLOOR = 0.0001;
const WAVES: Record<WaveName, (n: number) => number> = {
  // pulse waves of an eighth and a quarter: the voices of old game consoles
  pulse12: (n) => (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.125),
  pulse25: (n) => (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25),
  // a soft electric piano: a strong fundamental and a bell-like upper partial
  epiano: (n) => [0, 1, 0.32, 0.1, 0.16, 0.03, 0.05, 0.01, 0.02][n] ?? 0,
  // brass: every harmonic, falling slowly, with the second and third pushed forward
  brass: (n) => (n <= 12 ? (n === 2 || n === 3 ? 0.75 : 1 / n) * (1 - n / 16) : 0),
  organ: (n) => [0, 1, 0.55, 0.3, 0.42, 0, 0.18, 0, 0.1][n] ?? 0,
  // a glassy pad: odd harmonics that die fast
  glass: (n) => (n % 2 === 1 && n < 12 ? 1 / (n * n * 0.6 + 0.4) : n === 2 ? 0.2 : 0),
};

export function createKit(ctx: Ctx, seed = 90210, limit = 40): Kit {
  const rnd = seeded(seed);
  const sr = ctx.sampleRate;
  const make = (seconds: number, fill: (d: Float32Array) => void) => {
    const buf = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
    fill(buf.getChannelData(0));
    return buf;
  };
  const buffers: Record<NoiseName, AudioBuffer> = {
    white: make(2.3, (d) => {
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    }),
    // brown noise leans on its last value: all rumble, no hiss. The slow leak keeps it from wandering off centre.
    brown: make(3.1, (d) => {
      let last = 0;
      let mean = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.02 * (rnd() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
        mean += d[i];
      }
      mean /= d.length;
      // the loop must close without a step: take out the drift between its two ends
      const drift = d[d.length - 1] - d[0];
      for (let i = 0; i < d.length; i++) d[i] -= mean + drift * (i / d.length - 0.5);
    }),
    // held samples: the gritty noise of an old sound chip
    crush: make(1.1, (d) => {
      let v = 0;
      for (let i = 0; i < d.length; i++) {
        if (i % 7 === 0) v = rnd() > 0.5 ? 0.8 : -0.8;
        d[i] = v;
      }
    }),
  };
  const waves = new Map<WaveName, PeriodicWave>();

  const kit: Kit = {
    ctx,
    rnd,
    live: 0,
    most: 0,
    limit,
    spans: null,
    missed: 0,
    room(extra = 1) {
      if (kit.live + extra <= kit.limit) return true;
      kit.missed++;
      return false;
    },
    wave(name) {
      let w = waves.get(name);
      if (!w) {
        const n = 33;
        const real = new Float32Array(n);
        const imag = new Float32Array(n);
        for (let i = 1; i < n; i++) real[i] = WAVES[name](i);
        w = ctx.createPeriodicWave(real, imag);
        waves.set(name, w);
      }
      return w;
    },
    osc(wave, freq, t, end) {
      const o = ctx.createOscillator();
      if (wave in WAVES) o.setPeriodicWave(kit.wave(wave as WaveName));
      else o.type = wave as OscillatorType;
      o.frequency.value = freq;
      count(o, t, end);
      o.start(t);
      o.stop(end);
      return o;
    },
    noise(name, t, end, rate = 1) {
      const src = ctx.createBufferSource();
      const buf = buffers[name];
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      count(src, t, end);
      src.start(t, rnd() * (buf.duration - 0.1));
      src.stop(end);
      return src;
    },
    loop(name) {
      const src = ctx.createBufferSource();
      src.buffer = buffers[name];
      src.loop = true;
      kit.live++;
      kit.most = Math.max(kit.most, kit.live);
      src.onended = () => void kit.live--;
      src.start();
      return src;
    },
    drone(wave, freq) {
      const o = ctx.createOscillator();
      if (wave in WAVES) o.setPeriodicWave(kit.wave(wave as WaveName));
      else o.type = wave as OscillatorType;
      o.frequency.value = freq;
      kit.live++;
      kit.most = Math.max(kit.most, kit.live);
      o.onended = () => void kit.live--;
      o.start();
      return o;
    },
  };
  function count(node: AudioScheduledSourceNode, t: number, end: number) {
    kit.live++;
    if (kit.live > kit.most) kit.most = kit.live;
    node.onended = () => void kit.live--;
    if (kit.spans) kit.spans.push(t, end);
  }
  return kit;
}

/** Sets a wave on an oscillator that is already running (the engine changes character with the car). */
export function setWave(kit: Kit, o: OscillatorNode, wave: Wave) {
  if (wave in WAVES) o.setPeriodicWave(kit.wave(wave as WaveName));
  else o.type = wave as OscillatorType;
}

/**
 * The shape every one-shot has: up from silence, held, and down to silence again. It never starts or stops on a step,
 * which is what a click is.
 */
export function shape(p: AudioParam, t: number, peak: number, attack: number, hold: number, decay: number) {
  p.setValueAtTime(FLOOR, t);
  p.exponentialRampToValueAtTime(Math.max(FLOOR, peak), t + attack);
  if (hold > 0) p.setValueAtTime(Math.max(FLOOR, peak), t + attack + hold);
  p.exponentialRampToValueAtTime(FLOOR, t + attack + hold + decay);
}

export interface ToneOpts {
  wave?: Wave;
  /** Hz at the start, and where it bends to (over the whole sound unless bend says how long) */
  f: number;
  to?: number;
  bend?: number;
  /** attack, hold and decay in seconds; v is the peak level */
  a?: number;
  h?: number;
  d: number;
  v: number;
  /** a low-pass over the voice, and where it closes to */
  lp?: number;
  lpTo?: number;
  q?: number;
  /** share sent to the room */
  wet?: number;
  /** vibrato in Hz of depth, and its speed */
  vib?: number;
  vibHz?: number;
  detune?: number;
  /** share sent to the echo */
  echo?: number;
}

/** One oscillator with a bend and an envelope: the blip, the thump, the whistle. */
export function tone(s: Sink, t: number, o: ToneOpts): number {
  const level = o.v * s.vol;
  const a = o.a ?? 0.004;
  const h = o.h ?? 0;
  const end = t + a + h + o.d;
  if (level < 0.0006 || !s.kit.room(1 + (s.spare ?? 0))) return end;
  const ctx = s.kit.ctx;
  const f0 = Math.max(12, o.f * s.rate);
  const osc = s.kit.osc(o.wave ?? "sine", f0, t, end + 0.03);
  if (o.detune) osc.detune.value = o.detune;
  if (o.to !== undefined) {
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(12, o.to * s.rate), t + (o.bend ?? a + h + o.d));
  }
  if (o.vib && s.kit.room(1 + (s.spare ?? 0))) {
    const lfo = s.kit.osc("sine", o.vibHz ?? 6, t, end + 0.03);
    const depth = ctx.createGain();
    depth.gain.value = o.vib * s.rate;
    lfo.connect(depth).connect(osc.frequency);
  }
  const g = ctx.createGain();
  shape(g.gain, t, level, a, h, o.d);
  let last: AudioNode = osc;
  if (o.lp) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = o.q ?? 0.7;
    lp.frequency.setValueAtTime(o.lp, t);
    if (o.lpTo) lp.frequency.exponentialRampToValueAtTime(o.lpTo, end);
    osc.connect(lp);
    last = lp;
  }
  last.connect(g);
  g.connect(s.out);
  if (o.wet && s.wet) send(ctx, g, s.wet, o.wet);
  if (o.echo && s.echo) send(ctx, g, s.echo, o.echo);
  return end;
}

export interface HissOpts {
  buf?: NoiseName;
  type?: BiquadFilterType;
  f: number;
  to?: number;
  q?: number;
  a?: number;
  h?: number;
  d: number;
  v: number;
  wet?: number;
  /** playback speed of the noise: below 1 it is darker and grainier */
  speed?: number;
}

/** A burst of filtered noise: the hit, the hiss, the splash. */
export function hiss(s: Sink, t: number, o: HissOpts): number {
  const level = o.v * s.vol;
  const a = o.a ?? 0.003;
  const h = o.h ?? 0;
  const end = t + a + h + o.d;
  if (level < 0.0006 || !s.kit.room(1 + (s.spare ?? 0))) return end;
  const ctx = s.kit.ctx;
  const src = s.kit.noise(o.buf ?? "white", t, end + 0.03, o.speed ?? 1);
  const f = ctx.createBiquadFilter();
  f.type = o.type ?? "lowpass";
  f.Q.value = o.q ?? 0.7;
  // the pitch of a sound moves the colour of its noise too, but less
  const k = Math.sqrt(s.rate);
  f.frequency.setValueAtTime(Math.min(18000, o.f * k), t);
  if (o.to !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, Math.min(18000, o.to * k)), end);
  const g = ctx.createGain();
  shape(g.gain, t, level, a, h, o.d);
  src.connect(f).connect(g);
  g.connect(s.out);
  if (o.wet && s.wet) send(ctx, g, s.wet, o.wet);
  return end;
}

export interface BellOpts {
  f: number;
  /** the modulator's pitch as a multiple of the note, and how hard it bends the note at the start */
  ratio?: number;
  index?: number;
  a?: number;
  d: number;
  v: number;
  wet?: number;
  echo?: number;
}

/** Two oscillators, one bending the other: bells, chimes, coins. The brightness dies faster than the note. */
export function bell(s: Sink, t: number, o: BellOpts): number {
  const level = o.v * s.vol;
  const a = o.a ?? 0.003;
  const end = t + a + o.d;
  if (level < 0.0006 || !s.kit.room(2 + (s.spare ?? 0))) return end;
  const ctx = s.kit.ctx;
  const f = o.f * s.rate;
  const car = s.kit.osc("sine", f, t, end + 0.03);
  const mod = s.kit.osc("sine", f * (o.ratio ?? 3.5), t, end + 0.03);
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(f * (o.index ?? 2), t);
  depth.gain.exponentialRampToValueAtTime(Math.max(1, f * 0.02), t + a + o.d * 0.5);
  mod.connect(depth).connect(car.frequency);
  const g = ctx.createGain();
  shape(g.gain, t, level, a, 0, o.d);
  car.connect(g);
  g.connect(s.out);
  if (o.wet && s.wet) send(ctx, g, s.wet, o.wet);
  if (o.echo && s.echo) send(ctx, g, s.echo, o.echo);
  return end;
}

export function send(ctx: Ctx, from: AudioNode, to: AudioNode, amount: number) {
  const g = ctx.createGain();
  g.gain.value = amount;
  from.connect(g).connect(to);
}

/** A parameter that follows a value set every frame, without writing to the timeline when nothing has changed. */
export class Glide {
  private last = NaN;
  constructor(
    private readonly p: AudioParam,
    private readonly tc = 0.05,
  ) {}
  to(v: number, now: number, tc = this.tc) {
    const gap = Math.abs(v - this.last);
    if (gap < 0.002 * Math.max(0.05, Math.abs(v))) return;
    this.last = v;
    this.p.setTargetAtTime(v, now, tc);
  }
  /** Forgets what was last asked for, after someone else has scheduled the parameter. */
  reset() {
    this.last = NaN;
  }
}

/** The sound of a room: noise that dies away, darker as it goes. Made here so no file has to be loaded. */
export function impulse(ctx: Ctx, seconds: number, rnd: () => number, dark = 0.55): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const k = i / n;
      // a short build (no click at the front), then the tail
      const env = Math.min(1, i / (ctx.sampleRate * 0.004)) * Math.pow(1 - k, 2.6);
      // the one-pole filter closes as the tail goes on: high sounds die first, as they do in air
      const c = 1 - dark * (0.35 + 0.65 * k);
      low += c * (rnd() * 2 - 1 - low);
      d[i] = low * env;
    }
  }
  return buf;
}

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
