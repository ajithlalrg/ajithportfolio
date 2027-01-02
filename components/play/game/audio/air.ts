/**
 * The sound of the place: the hum of the city by day and its far traffic by night, birds and crickets, the sea at the
 * shore, rain, cars going by, and sirens. The beds run all the time and are only turned up and down; the birds and
 * crickets are small one-shots thrown in at random moments.
 */
import { Glide, type Kit, type Sink } from "./kit";
import { FLAT, playSound } from "./sfx";

export interface AirState {
  /** 0 day .. 1 night */
  night: number;
  /** 0 dry .. 1 storm */
  rain: number;
  /** 0 inland .. 1 on the shore, and where the water is: -1 left .. 1 right */
  sea: number;
  seaPan: number;
  /** under a roof: rain drums instead of hissing, the world is a little further away */
  inside: boolean;
  /** among trees: more birds, more crickets */
  green: boolean;
  /** m/s: at speed the small sounds of the street are left behind */
  speed: number;
}
/** Something that moves past: a car, or a unit with its siren on. */
export interface Passer {
  on: boolean;
  /** -1 left .. 1 right, metres away, m/s, and how fast it closes (positive) or leaves */
  pan: number;
  dist: number;
  speed: number;
  closing: number;
}

export interface Air {
  frame(now: number, dt: number, s: AirState): void;
  /** Two slots for the nearest moving vehicles. */
  passer(i: number, now: number, p: Passer): void;
  /** Two slots for the nearest sirens. They are only built the first time one is needed. */
  siren(i: number, now: number, p: Passer): void;
  dispose(): void;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** How much of a sound is left at a distance: full up close, half at `half` metres. */
const near = (d: number, half: number) => 1 / (1 + (d / half) * (d / half));

export function createAir(kit: Kit, out: AudioNode, room: AudioNode | null, white: AudioNode, brown: AudioNode): Air {
  const ctx = kit.ctx;
  const nodes: AudioNode[] = [];
  const gain = (v = 0) => {
    const g = ctx.createGain();
    g.gain.value = v;
    nodes.push(g);
    return g;
  };
  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    nodes.push(b);
    return b;
  };
  const pan = () => {
    const p = ctx.createStereoPanner();
    nodes.push(p);
    return p;
  };
  // the same noise a third of a second late is as good as new noise: it gives the right ear its own rain and sea
  const late = ctx.createDelay(0.5);
  late.delayTime.value = 0.31;
  nodes.push(late);
  white.connect(late);
  const lateBrown = ctx.createDelay(0.5);
  lateBrown.delayTime.value = 0.37;
  nodes.push(lateBrown);
  brown.connect(lateBrown);
  const wide = ctx.createChannelMerger(2);
  nodes.push(wide);
  wide.connect(out);

  /* the city: a low hum, and traffic far off that swells and sinks */
  const humF = filter("bandpass", 150, 0.6);
  const hum = gain();
  brown.connect(humF).connect(hum).connect(out);
  const farL = gain();
  const farR = gain();
  brown.connect(filter("lowpass", 620, 0.5)).connect(farL).connect(wide, 0, 0);
  lateBrown.connect(filter("lowpass", 560, 0.5)).connect(farR).connect(wide, 0, 1);

  /* rain: a bright hiss in the open, a drumming on the roof inside */
  const rainL = gain();
  const rainR = gain();
  // a wide band, not everything above a line: rain has no more top than the street it falls on
  white.connect(filter("bandpass", 4600, 0.45)).connect(rainL).connect(wide, 0, 0);
  late.connect(filter("bandpass", 4000, 0.45)).connect(rainR).connect(wide, 0, 1);
  const patter = gain();
  white.connect(filter("bandpass", 950, 0.5)).connect(patter).connect(out);
  const roof = gain();
  late.connect(filter("bandpass", 430, 0.9)).connect(roof).connect(out);

  /* the sea: a slow wash, with foam on the top of each wave, from the side the water is on */
  const seaPan = pan();
  const wash = gain();
  const foam = gain();
  lateBrown.connect(filter("lowpass", 520, 0.5)).connect(wash).connect(seaPan);
  late.connect(filter("bandpass", 1700, 0.4)).connect(foam).connect(seaPan);
  seaPan.connect(out);

  const gHum = new Glide(hum.gain, 0.6);
  const gFarL = new Glide(farL.gain, 0.5);
  const gFarR = new Glide(farR.gain, 0.5);
  const gRainL = new Glide(rainL.gain, 0.5);
  const gRainR = new Glide(rainR.gain, 0.5);
  const gPatter = new Glide(patter.gain, 0.5);
  const gRoof = new Glide(roof.gain, 0.5);
  const gWash = new Glide(wash.gain, 0.3);
  const gFoam = new Glide(foam.gain, 0.3);
  const gSeaPan = new Glide(seaPan.pan, 0.4);

  /* cars going by: a drone and a rush of air each, from where the car is */
  const makePasser = () => {
    const osc = kit.drone("sawtooth", 60);
    const tone = filter("lowpass", 420, 1);
    const level = gain();
    const air = gain(0.5);
    const where = pan();
    osc.connect(tone).connect(level);
    white.connect(filter("bandpass", 700, 0.5)).connect(air).connect(level);
    level.connect(where).connect(out);
    return { osc, f: new Glide(osc.frequency, 0.08), tone: new Glide(tone.frequency, 0.1), level: new Glide(level.gain, 0.12), pan: new Glide(where.pan, 0.1) };
  };
  const passers = [makePasser(), makePasser()];

  /* sirens: one wails, the other yelps, so two together do not blur into one */
  const makeSiren = (rate: number, depth: number) => {
    const osc = kit.drone("triangle", 900);
    const lfo = kit.drone(rate > 2 ? "sawtooth" : "sine", rate);
    const sweep = ctx.createGain();
    sweep.gain.value = depth;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 2600;
    const level = ctx.createGain();
    level.gain.value = 0;
    const where = ctx.createStereoPanner();
    lfo.connect(sweep).connect(osc.frequency);
    osc.connect(tone).connect(level).connect(where).connect(out);
    const end = () => {
      osc.stop();
      lfo.stop();
      for (const n of [osc, lfo, sweep, tone, level, where]) n.disconnect();
    };
    return { end, f: new Glide(osc.frequency, 0.1), level: new Glide(level.gain, 0.15), pan: new Glide(where.pan, 0.12) };
  };
  // built when the first unit turns up, and taken down again once the chase is well over: four voices that are
  // worth keeping free for the music the rest of the time
  let sirens: ReturnType<typeof makeSiren>[] | null = null;
  let sirenAt = 0;

  /* birds and crickets */
  const wild = gain(1);
  wild.connect(out);
  const sink: Sink = { kit, out: wild, wet: room, vol: 1, rate: 1, spare: 12 };
  let birdIn = 2;
  let cricketIn = 1;
  // three crickets, each in its own place with its own voice
  const crickets = [
    { spot: 0, rate: 0.94, vol: 0.8 },
    { spot: 3, rate: 1.05, vol: 1 },
    { spot: 2, rate: 1.13, vol: 0.6 },
  ];
  // four fixed places across the view for them to call from: nothing is built when one sings
  const spots = [-0.8, -0.3, 0.3, 0.8].map((where) => {
    const p = pan();
    p.pan.value = where;
    p.connect(wild);
    return p;
  });
  const chirp = (name: "bird" | "cricket", now: number, spot: number, vol: number, rate: number) => {
    if (!kit.room(16)) return;
    sink.out = spots[spot];
    sink.vol = vol;
    sink.rate = rate;
    playSound(name, sink, now + 0.02, FLAT);
  };

  return {
    frame(now, dt, s) {
      const day = 1 - s.night;
      const dry = 1 - clamp01(s.rain * 1.4);
      // a roof and speed both take the small sounds away
      const open = (s.inside ? 0.55 : 1) * (1 - 0.5 * clamp01(s.speed / 40));

      gHum.to((0.075 * day + 0.04 * s.night) * open, now);
      // two slow waves that never quite line up: traffic that comes and goes, a little different in each ear
      const swell = 0.6 + 0.25 * Math.sin(now * 0.23) + 0.15 * Math.sin(now * 0.61 + 1);
      const far = (0.05 * day + 0.1 * s.night) * open;
      gFarL.to(far * swell, now);
      gFarR.to(far * (1.2 - swell * 0.6), now);

      const r = clamp01(s.rain);
      gRainL.to(s.inside ? r * 0.012 : r * 0.04, now);
      gRainR.to(s.inside ? r * 0.012 : r * 0.04, now);
      gPatter.to(s.inside ? r * 0.02 : r * 0.06, now);
      gRoof.to(s.inside ? r * 0.16 : 0, now);

      // one wave every eight seconds or so, with a smaller one riding on it
      const wave = 0.5 + 0.35 * Math.sin(now * 0.78) + 0.15 * Math.sin(now * 1.9 + 2);
      const sea = clamp01(s.sea) * open;
      gWash.to(sea * (0.12 + 0.2 * wave), now);
      gFoam.to(sea * 0.1 * wave * wave, now);
      gSeaPan.to(s.seaPan * 0.7, now);

      birdIn -= dt;
      if (birdIn <= 0) {
        const share = day * dry * (s.green ? 1 : 0.45) * open;
        birdIn = (s.green ? 0.7 : 1.6) + kit.rnd() * (s.green ? 2.2 : 4.5);
        if (share > 0.08 && kit.rnd() < share + 0.3) chirp("bird", now, Math.floor(kit.rnd() * 4), (0.35 + kit.rnd() * 0.65) * share, 0.85 + kit.rnd() * 0.4);
      }
      cricketIn -= dt;
      if (cricketIn <= 0) {
        const share = s.night * dry * (s.green ? 1 : 0.6) * open;
        cricketIn = 0.28 + kit.rnd() * (s.green ? 0.5 : 0.9);
        if (share > 0.08) {
          const c = crickets[Math.floor(kit.rnd() * crickets.length)];
          chirp("cricket", now, c.spot, c.vol * share, c.rate);
        }
      }
    },
    passer(i, now, p) {
      const a = passers[i];
      if (!p.on) {
        a.level.to(0, now);
        return;
      }
      // the pitch leans up as it comes and down as it goes, more than in life: it reads as speed
      const lean = 1 + Math.max(-0.16, Math.min(0.16, p.closing / 120));
      a.f.to((48 + p.speed * 2.1) * lean, now);
      a.tone.to(300 + p.speed * 28, now);
      a.level.to(0.2 * near(p.dist, 11) * clamp01(p.speed / 16), now);
      a.pan.to(p.pan * 0.85, now);
    },
    siren(i, now, p) {
      if (!sirens) {
        if (!p.on) return;
        sirens = [makeSiren(0.62, 240), makeSiren(3.1, 190)];
      }
      const a = sirens[i];
      if (!p.on) {
        a.level.to(0, now);
        // both have been silent for a while: long enough for the last of the fade to be gone
        if (now - sirenAt > 6) {
          for (const one of sirens) one.end();
          sirens = null;
        }
        return;
      }
      sirenAt = now;
      a.f.to((i === 0 ? 900 : 980) * (1 + Math.max(-0.06, Math.min(0.06, p.closing / 340))), now);
      a.level.to(0.085 * (0.12 + 0.88 * near(p.dist, 45)), now);
      a.pan.to(p.pan * 0.8, now);
    },
    dispose() {
      for (const a of passers) {
        a.osc.stop();
        a.osc.disconnect();
      }
      if (sirens) for (const a of sirens) a.end();
      wild.disconnect();
      for (const n of nodes) n.disconnect();
    },
  };
}
