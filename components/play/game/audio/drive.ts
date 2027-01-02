/**
 * What the player's own machine sounds like: an engine with a character for each kind of vehicle, tyres, the road,
 * the wind, and the rush of a boost. Everything here runs all the time and is only turned up and down, so a frame
 * costs a handful of numbers and no new nodes.
 */
import type { VehicleKind } from "../types";
import { Glide, setWave, type Kit, type Wave } from "./kit";

/** How an engine is put together: three oscillators tied to one pitch, a filter that opens with the throttle, and some grit. */
interface Engine {
  /** Hz of the first oscillator at idle and flat out */
  idle: number;
  top: number;
  a: Wave;
  /** the second and third: what wave, at what multiple of the pitch, how loud next to the first */
  b: Wave;
  bAt: number;
  bMix: number;
  c: Wave;
  cAt: number;
  cMix: number;
  /** where the filter sits shut and wide open, and how much it rings */
  shut: number;
  open: number;
  q: number;
  /** cuts the bottom off: small engines have none */
  thin: number;
  /** breath and clatter mixed in */
  grit: number;
  /** an uneven idle: the pitch wobbles by this share when the engine turns slowly */
  lump: number;
  level: number;
}

const base: Engine = { idle: 32, top: 140, a: "sawtooth", b: "square", bAt: 0.5, bMix: 0.5, c: "triangle", cAt: 2, cMix: 0.2, shut: 320, open: 1320, q: 1.2, thin: 30, grit: 0.05, lump: 0, level: 0.105 };
const ENGINES: Record<VehicleKind, Engine> = {
  compact: { ...base, idle: 34, top: 150, shut: 350, open: 1440 },
  sedan: { ...base, idle: 30, top: 130, b: "triangle", bMix: 0.6, c: "sine", cMix: 0.15, shut: 300, open: 1200, grit: 0.04, level: 0.099 },
  // a fifth above the note gives six cylinders their howl
  sports: { ...base, idle: 38, top: 190, b: "sawtooth", bAt: 1.5, bMix: 0.45, c: "square", cAt: 0.5, cMix: 0.4, shut: 400, open: 2040, q: 2, grit: 0.07 },
  // two saws a hair apart beat against each other: the lope of a big slow engine
  muscle: { ...base, idle: 24, top: 112, bMix: 0.8, c: "sawtooth", cAt: 1.012, cMix: 0.5, shut: 260, open: 1320, q: 1.5, grit: 0.1, lump: 0.06, level: 0.124 },
  // a thin pure note far above the engine: the whine of something spinning very fast
  super: { ...base, idle: 46, top: 250, b: "sawtooth", bAt: 2, bMix: 0.4, c: "sine", cAt: 6, cMix: 0.12, shut: 500, open: 2520, q: 2.5, level: 0.093 },
  van: { ...base, idle: 28, top: 105, b: "triangle", bMix: 0.7, c: "square", cAt: 1, cMix: 0.2, shut: 240, open: 900, grit: 0.08 },
  truck: { ...base, idle: 19, top: 78, a: "square", b: "sawtooth", bMix: 0.7, c: "sawtooth", cAt: 1.02, cMix: 0.5, shut: 200, open: 780, q: 1, grit: 0.16, lump: 0.09, level: 0.13 },
  // the scooter: square waves with the bottom cut off. All buzz, no body.
  bike: { ...base, idle: 62, top: 290, a: "square", b: "sawtooth", bAt: 1.006, c: "square", cAt: 2, cMix: 0.3, shut: 700, open: 2280, q: 3, thin: 180, grit: 0.06, level: 0.068 },
  taxi: { ...base, idle: 30, top: 125, bMix: 0.55, shut: 280, open: 1140, grit: 0.09, lump: 0.03, level: 0.099 },
  police: { ...base, idle: 30, top: 150, b: "sawtooth", bMix: 0.8, c: "square", cAt: 1.5, cMix: 0.3, shut: 320, open: 1560, q: 2, grit: 0.1, level: 0.118 },
  interceptor: { ...base, idle: 36, top: 185, b: "sawtooth", bMix: 0.8, c: "sawtooth", cAt: 1.5, cMix: 0.4, shut: 380, open: 1920, q: 2.2, grit: 0.1, level: 0.118 },
  buggy: { ...base, idle: 44, top: 200, a: "square", b: "sawtooth", bAt: 1.5, bMix: 0.4, c: "square", cAt: 0.5, cMix: 0.5, shut: 450, open: 1800, q: 2.5, grit: 0.14, lump: 0.05, level: 0.087 },
};

/** What the machine is doing this frame. */
export interface DriveState {
  /** null on foot */
  kind: VehicleKind | null;
  /** 0..1 */
  rpm: number;
  throttle: number;
  /** m/s along the heading and across it */
  speed: number;
  slip: number;
  air: boolean;
  boost: boolean;
  /** on sand or grass: tyres crunch, they do not sing */
  soft: boolean;
  /** 0 dry .. 1 soaked */
  wet: number;
  /** on foot: the boots are burning fuel */
  thrust: boolean;
}

export interface Drive {
  frame(now: number, dt: number, s: DriveState): void;
  dispose(): void;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createDrive(kit: Kit, out: AudioNode, white: AudioNode, brown: AudioNode): Drive {
  const ctx = kit.ctx;
  const gain = (v = 0) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };

  /* the engine */
  const oscA = kit.drone("sawtooth", 30);
  const oscB = kit.drone("square", 15);
  const oscC = kit.drone("triangle", 60);
  const mixB = gain(0.5);
  const mixC = gain(0.2);
  // a little overdrive glues the three into one voice and adds the rasp of an exhaust
  const rasp = ctx.createWaveShaper();
  const curve = new Float32Array(513);
  for (let i = 0; i < 513; i++) curve[i] = Math.tanh((i / 256 - 1) * 1.8) / Math.tanh(1.8);
  rasp.curve = curve;
  const pre = gain(0.5);
  const tone = filter("lowpass", 400, 1.2);
  const thin = filter("highpass", 30, 0.5);
  const breath = filter("bandpass", 300, 0.8);
  const grit = gain(0);
  const engine = gain(0);
  oscA.connect(pre);
  oscB.connect(mixB).connect(pre);
  oscC.connect(mixC).connect(pre);
  pre.connect(rasp).connect(tone);
  white.connect(breath).connect(grit).connect(tone);
  tone.connect(thin).connect(engine).connect(out);

  /* tyres: two narrow bands close together make a squeal; one wide low band makes gravel */
  const sqA = filter("bandpass", 1250, 7);
  const sqB = filter("bandpass", 1820, 9);
  const squeal = gain(0);
  white.connect(sqA).connect(squeal);
  white.connect(sqB).connect(squeal);
  squeal.connect(out);
  const crunchF = filter("bandpass", 520, 0.6);
  const crunch = gain(0);
  white.connect(crunchF).connect(crunch).connect(out);

  /* the road under the wheels and the air over the roof */
  const rollF = filter("lowpass", 260, 0.5);
  const roll = gain(0);
  brown.connect(rollF).connect(roll).connect(out);
  const windF = filter("bandpass", 500, 0.5);
  const wind = gain(0);
  white.connect(windF).connect(wind).connect(out);

  /* boost and boots: a roar of air that rises while it burns */
  const rushF = filter("bandpass", 1200, 1.1);
  const rush = gain(0);
  white.connect(rushF).connect(rush).connect(out);

  const fA = new Glide(oscA.frequency, 0.03);
  const fB = new Glide(oscB.frequency, 0.03);
  const fC = new Glide(oscC.frequency, 0.03);
  const gB = new Glide(mixB.gain, 0.1);
  const gC = new Glide(mixC.gain, 0.1);
  const gTone = new Glide(tone.frequency, 0.06);
  const gQ = new Glide(tone.Q, 0.2);
  const gThin = new Glide(thin.frequency, 0.2);
  const gBreath = new Glide(breath.frequency, 0.06);
  const gGrit = new Glide(grit.gain, 0.08);
  const gEngine = new Glide(engine.gain, 0.07);
  const gSqueal = new Glide(squeal.gain, 0.06);
  const gSqA = new Glide(sqA.frequency, 0.1);
  const gSqB = new Glide(sqB.frequency, 0.1);
  const gCrunch = new Glide(crunch.gain, 0.08);
  const gRoll = new Glide(roll.gain, 0.15);
  const gRollF = new Glide(rollF.frequency, 0.15);
  const gWind = new Glide(wind.gain, 0.2);
  const gWindF = new Glide(windF.frequency, 0.2);
  const gRush = new Glide(rush.gain, 0.09);
  const gRushF = new Glide(rushF.frequency, 0.25);

  let kind: VehicleKind | null = null;
  let e = base;
  let load = 0;
  let burn = 0;

  return {
    frame(now, dt, s) {
      if (s.kind !== kind) {
        kind = s.kind;
        if (kind) {
          e = ENGINES[kind];
          setWave(kit, oscA, e.a);
          setWave(kit, oscB, e.b);
          setWave(kit, oscC, e.c);
          gB.to(e.bMix, now);
          gC.to(e.cMix, now);
          gQ.to(e.q, now);
          gThin.to(e.thin, now);
        }
      }
      const driving = kind !== null;
      const rpm = clamp01(s.rpm);
      // how hard the engine is working: it follows the pedal, but not at once
      const k = 1 - Math.exp(-dt * (s.throttle > load ? 9 : 5));
      load += (clamp01(s.boost ? 1 : s.throttle) - load) * k;
      burn += ((s.boost || s.thrust ? 1 : 0) - burn) * (1 - Math.exp(-dt * 6));

      if (driving) {
        // a big slow engine never idles evenly
        const wobble = 1 + e.lump * (1 - rpm) * Math.sin(now * 44) * (0.6 + 0.4 * Math.sin(now * 13.7));
        const f = (e.idle + (e.top - e.idle) * Math.pow(rpm, 1.15)) * wobble * (1 + 0.05 * burn);
        fA.to(f, now);
        fB.to(f * e.bAt, now);
        fC.to(f * e.cAt, now);
        gTone.to(e.shut + (e.open - e.shut) * clamp01(0.12 + 0.2 * rpm + 0.68 * load * (0.35 + 0.65 * rpm) + 0.2 * burn), now);
        gBreath.to(Math.min(5000, f * 5), now);
        gGrit.to(e.grit * (0.5 + 1.5 * load) * (0.5 + rpm), now);
        // an engine that ticks over is half as loud as one flat out: it must still be heard at the lights
        gEngine.to(e.level * (0.62 + 0.38 * load) * (0.8 + 0.2 * rpm), now);
      } else gEngine.to(0, now, 0.1);

      const fast = Math.abs(s.speed);
      const slide = driving && !s.air ? clamp01((Math.abs(s.slip) - 2.4) / 7) * clamp01(fast / 7 + Math.abs(s.slip) / 12) : 0;
      gSqueal.to(s.soft ? 0 : slide * 0.09 * (1 - 0.55 * s.wet), now);
      gSqA.to(1150 + 260 * slide, now);
      gSqB.to(1700 + 420 * slide, now);
      gCrunch.to(s.soft ? 0.05 * clamp01(fast / 14) + slide * 0.14 : slide * 0.1 * s.wet, now);

      const rolling = driving && !s.air ? clamp01(fast / 40) : 0;
      gRoll.to(rolling * 0.32, now);
      gRollF.to(180 + 420 * rolling, now);
      // the wind is there in the air too, and louder: nothing else is left to hear up there
      const blow = driving ? clamp01(fast / 52) : 0;
      gWind.to(blow * blow * (s.air ? 0.2 : 0.13), now);
      gWindF.to(380 + 1500 * blow, now);

      gRush.to(burn * (s.thrust ? 0.1 : 0.16), now);
      gRushF.to(s.thrust ? 900 + 500 * burn : 1100 + 1900 * burn, now);
    },
    dispose() {
      for (const o of [oscA, oscB, oscC]) {
        o.stop();
        o.disconnect();
      }
      for (const n of [mixB, mixC, rasp, pre, tone, thin, breath, grit, engine, sqA, sqB, squeal, crunchF, crunch, rollF, roll, windF, wind, rushF, rush]) n.disconnect();
    },
  };
}
