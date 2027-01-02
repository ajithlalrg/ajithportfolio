/**
 * Every one-shot sound of the game, each built from a few tones and bursts of noise.
 *
 * The sounds that carry a tune (pickups, chimes, fanfares, stings) take their notes from the key of the music that is
 * playing, so nothing ever lands sour on the radio.
 */
import type { Sfx } from "../types";
import { bell, hiss, tone, type Sink } from "./kit";

/** Sounds the audio part plays for itself, on top of the names the rest of the game may ask for. */
export type Extra = "tune" | "static" | "whoop" | "start" | "unlock" | "allclear" | "caught" | "enemy" | "reboot" | "bonk" | "spend" | "bossdown" | "bird" | "cricket";
export type SoundName = Sfx | Extra;

/** The notes that fit the music right now, in Hz. */
export interface Key {
  /** The bright five-note scale of the key: 0 is its home note near the fifth octave, 5 the same an octave up. */
  note(i: number): number;
  /** The notes of the chord that is sounding: 0 its root, then up through it. */
  chord(i: number): number;
}

type Design = (s: Sink, t: number, k: Key) => void;

const SOUNDS: Record<SoundName, Design> = {
  /* ---------------------------------------------------------------- menus */
  click(s, t) {
    tone(s, t, { wave: "triangle", f: 1500, to: 980, d: 0.045, v: 0.28 });
    hiss(s, t, { type: "bandpass", f: 3200, q: 1.5, d: 0.014, v: 0.1 });
  },
  talk(s, t) {
    // a robot's word: two square chirps. Whoever asks for it sets the rate, which is that robot's voice
    tone(s, t, { wave: "pulse25", f: 520, to: 610, d: 0.06, v: 0.12, lp: 3000 });
    tone(s, t + 0.075, { wave: "pulse25", f: 700, to: 640, d: 0.085, v: 0.11, lp: 3000 });
  },
  back(s, t) {
    tone(s, t, { wave: "triangle", f: 620, to: 560, d: 0.06, v: 0.18 });
    tone(s, t + 0.06, { wave: "triangle", f: 415, to: 370, d: 0.1, v: 0.18 });
  },
  phone(s, t, k) {
    bell(s, t, { f: k.note(0), ratio: 2, index: 1.2, d: 0.14, v: 0.18, wet: 0.2 });
    bell(s, t + 0.07, { f: k.note(2), ratio: 2, index: 1.2, d: 0.22, v: 0.18, wet: 0.25 });
    hiss(s, t, { type: "highpass", f: 5000, a: 0.03, d: 0.08, v: 0.025 });
  },
  message(s, t, k) {
    bell(s, t, { f: k.note(3), ratio: 3, index: 1.5, d: 0.16, v: 0.2, wet: 0.25 });
    bell(s, t + 0.11, { f: k.note(5), ratio: 3, index: 1.5, d: 0.34, v: 0.2, wet: 0.3 });
  },

  /* -------------------------------------------------------------- rewards */
  pickup(s, t, k) {
    for (let i = 0; i < 3; i++) tone(s, t + i * 0.055, { wave: "triangle", f: k.chord(i), d: 0.12, v: 0.2, wet: 0.2 });
    bell(s, t + 0.165, { f: k.chord(3), ratio: 3.5, index: 1.8, d: 0.36, v: 0.18, wet: 0.35 });
  },
  chip(s, t, k) {
    // a skill chip reads itself in: four quick square steps up the scale, then a glassy ring
    for (let i = 0; i < 4; i++) tone(s, t + i * 0.042, { wave: "pulse25", f: k.note(i + 1), d: 0.05, v: 0.09, lp: 4200 });
    bell(s, t + 0.17, { f: k.note(5), ratio: 2, index: 2.4, d: 0.5, v: 0.17, wet: 0.4 });
    bell(s, t + 0.23, { f: k.note(7), ratio: 2, index: 1.5, d: 0.4, v: 0.09, wet: 0.4 });
  },
  cash(s, t, k) {
    bell(s, t, { f: k.note(2) * 2, ratio: 2.76, index: 1.3, d: 0.09, v: 0.14 });
    bell(s, t + 0.07, { f: k.note(4) * 2, ratio: 2.76, index: 1.3, d: 0.42, v: 0.16, wet: 0.25 });
  },
  spend(s, t, k) {
    tone(s, t, { wave: "triangle", f: k.note(2) / 2, d: 0.07, v: 0.16 });
    tone(s, t + 0.075, { wave: "triangle", f: k.note(0) / 2, d: 0.12, v: 0.16 });
  },
  shipped(s, t, k) {
    // three steps up and a held chord: do, mi, sol, then the whole chord with the octave on top
    const steps = [0, 2, 3];
    for (let i = 0; i < 3; i++) {
      tone(s, t + i * 0.1, { wave: "brass", f: k.note(steps[i]), a: 0.008, h: 0.04, d: 0.1, v: 0.13, lp: 3200, wet: 0.3 });
    }
    const at = t + 0.32;
    for (const n of [0, 2, 3, 5]) {
      tone(s, at, { wave: "brass", f: k.note(n), a: 0.012, h: 0.5, d: 0.75, v: 0.1, lp: 3400, lpTo: 1100, wet: 0.4, detune: n * 3 - 6 });
    }
    tone(s, at, { wave: "sawtooth", f: k.note(0) / 2, a: 0.012, h: 0.5, d: 0.7, v: 0.09, lp: 900 });
    tone(s, t, { f: 140, to: 46, d: 0.16, v: 0.36 });
    tone(s, at, { f: 150, to: 44, d: 0.24, v: 0.45 });
    hiss(s, at, { type: "highpass", f: 6000, d: 1.1, v: 0.07, wet: 0.3 });
    bell(s, at, { f: k.note(5) * 2, ratio: 2, index: 1.6, d: 0.9, v: 0.08, wet: 0.5 });
    bell(s, at + 0.16, { f: k.note(7) * 2, ratio: 2, index: 1.2, d: 0.8, v: 0.06, wet: 0.5 });
  },
  failed(s, t, k) {
    // the chord sags: two notes that each slide flat, like a tape slowing down
    const f = k.chord(0) / 2;
    tone(s, t, { wave: "sawtooth", f, to: f * 0.94, a: 0.01, h: 0.2, d: 0.3, v: 0.13, lp: 1300, lpTo: 400 });
    tone(s, t + 0.3, { wave: "sawtooth", f: f * 0.75, to: f * 0.66, a: 0.01, h: 0.25, d: 0.55, v: 0.13, lp: 1100, lpTo: 260 });
    tone(s, t + 0.3, { wave: "triangle", f: f * 0.375, to: f * 0.33, a: 0.01, h: 0.25, d: 0.55, v: 0.14 });
    tone(s, t, { f: 92, to: 40, d: 0.3, v: 0.32 });
    hiss(s, t, { f: 1800, to: 200, a: 0.02, d: 0.55, v: 0.05 });
  },
  unlock(s, t, k) {
    // a fact card opens: a run of bells up the scale under a soft shimmer
    for (let i = 0; i < 5; i++) bell(s, t + i * 0.06, { f: k.note(i + 1), ratio: 2, index: 1.5, d: 0.3, v: 0.12, wet: 0.4 });
    bell(s, t + 0.32, { f: k.note(8), ratio: 2, index: 1.1, d: 1.0, v: 0.12, wet: 0.5 });
    hiss(s, t, { type: "highpass", f: 6500, a: 0.2, d: 0.7, v: 0.025, wet: 0.4 });
  },
  start(s, t, k) {
    const steps = [0, 2, 3];
    for (let i = 0; i < 3; i++) tone(s, t + i * 0.09, { wave: "brass", f: k.note(steps[i]), a: 0.006, h: 0.03, d: i === 2 ? 0.32 : 0.1, v: 0.12, lp: 2600, wet: 0.3 });
    tone(s, t, { f: 120, to: 50, d: 0.18, v: 0.3 });
  },
  checkpoint(s, t, k) {
    bell(s, t, { f: k.note(3), ratio: 2, index: 1.4, d: 0.1, v: 0.18 });
    bell(s, t + 0.08, { f: k.note(5), ratio: 2, index: 1.4, d: 0.36, v: 0.2, wet: 0.3 });
    hiss(s, t, { type: "highpass", f: 5000, a: 0.02, d: 0.12, v: 0.025 });
  },
  countdown(s, t, k) {
    tone(s, t, { wave: "pulse25", f: k.note(0), a: 0.004, h: 0.07, d: 0.06, v: 0.13, lp: 2600 });
    tone(s, t, { f: k.note(0) / 2, a: 0.004, h: 0.07, d: 0.06, v: 0.12 });
  },
  go(s, t, k) {
    tone(s, t, { wave: "pulse25", f: k.note(5), a: 0.004, h: 0.26, d: 0.2, v: 0.105, lp: 3200, wet: 0.3 });
    tone(s, t, { wave: "triangle", f: k.note(3), a: 0.004, h: 0.26, d: 0.2, v: 0.085, wet: 0.3 });
    tone(s, t, { f: k.note(0), a: 0.004, h: 0.26, d: 0.2, v: 0.1 });
    hiss(s, t, { type: "bandpass", f: 800, to: 4000, a: 0.05, d: 0.3, v: 0.06 });
  },
  whoop(s, t, k) {
    // a stunt: one quick slide up to the home note and a spark on top
    tone(s, t, { wave: "triangle", f: k.note(0) * 0.75, to: k.note(0) * 2, bend: 0.2, a: 0.01, h: 0.12, d: 0.14, v: 0.15, wet: 0.25 });
    hiss(s, t, { type: "bandpass", f: 1500, to: 5000, a: 0.1, d: 0.15, v: 0.035 });
    bell(s, t + 0.2, { f: k.note(5) * 2, ratio: 2, index: 1.2, d: 0.28, v: 0.08, wet: 0.4 });
  },
  allclear(s, t, k) {
    // sol, mi, do: the tension lets go
    bell(s, t, { f: k.note(3), ratio: 2, index: 1, d: 0.22, v: 0.15, wet: 0.4 });
    bell(s, t + 0.14, { f: k.note(2), ratio: 2, index: 1, d: 0.22, v: 0.15, wet: 0.4 });
    bell(s, t + 0.28, { f: k.note(0), ratio: 2, index: 1, d: 0.7, v: 0.17, wet: 0.5 });
    tone(s, t + 0.28, { f: k.note(0) / 4, a: 0.08, h: 0.25, d: 0.5, v: 0.12 });
  },
  caught(s, t, k) {
    // a trill like a whistle, then three notes walking down
    tone(s, t, { f: 2250, a: 0.01, h: 0.2, d: 0.05, v: 0.045, vib: 130, vibHz: 34 });
    const f = k.chord(0) / 2;
    const fall = [1.5, 1.19, 1];
    for (let i = 0; i < 3; i++) tone(s, t + 0.28 + i * 0.13, { wave: "pulse25", f: f * fall[i], a: 0.005, h: 0.07, d: i === 2 ? 0.3 : 0.05, v: 0.11, lp: 1900 });
    tone(s, t + 0.54, { wave: "sawtooth", f: f / 2, a: 0.01, h: 0.1, d: 0.3, v: 0.12, lp: 500 });
  },

  /* ------------------------------------------------------------- vehicles */
  crash(s, t) {
    // the weight of it, the panel that folds, the ring of bent metal, and bits that land a moment later
    tone(s, t, { f: 110, to: 40, d: 0.22, v: 0.5 });
    hiss(s, t, { f: 3200, to: 400, d: 0.3, v: 0.75, wet: 0.2 });
    hiss(s, t, { type: "bandpass", f: 1100, q: 1.5, d: 0.24, v: 0.45 });
    tone(s, t, { wave: "square", f: 211, to: 190, d: 0.12, v: 0.16, lp: 2200 });
    tone(s, t + 0.01, { wave: "square", f: 347, to: 318, d: 0.1, v: 0.12, lp: 2600 });
    hiss(s, t + 0.09 + s.kit.rnd() * 0.03, { type: "highpass", f: 2800, d: 0.03, v: 0.1 });
    hiss(s, t + 0.17 + s.kit.rnd() * 0.05, { type: "highpass", f: 3400, d: 0.025, v: 0.07 });
  },
  scrape(s, t) {
    hiss(s, t, { type: "bandpass", f: 1500, to: 950, q: 1.2, a: 0.02, h: 0.1, d: 0.18, v: 0.16 });
    tone(s, t, { wave: "sawtooth", f: 58, to: 50, a: 0.02, h: 0.1, d: 0.16, v: 0.1, lp: 700 });
  },
  glass(s, t) {
    hiss(s, t, { type: "highpass", f: 4200, d: 0.22, v: 0.18 });
    for (let i = 0; i < 5; i++) {
      const f = 2200 + s.kit.rnd() * 4000;
      tone(s, t + 0.01 + s.kit.rnd() * 0.09, { f, d: 0.05 + s.kit.rnd() * 0.16, v: 0.05 });
    }
  },
  prop(s, t) {
    tone(s, t, { wave: "triangle", f: 300, to: 150, d: 0.07, v: 0.3 });
    hiss(s, t, { type: "bandpass", f: 1300, q: 1, d: 0.06, v: 0.26 });
    tone(s, t, { f: 520, to: 480, d: 0.1, v: 0.1 });
  },
  splash(s, t) {
    tone(s, t, { f: 92, to: 50, d: 0.15, v: 0.25 });
    hiss(s, t, { f: 3200, to: 420, a: 0.015, d: 0.7, v: 0.3, wet: 0.15 });
    hiss(s, t, { type: "highpass", f: 3500, a: 0.04, d: 0.35, v: 0.07 });
    for (let i = 0; i < 3; i++) {
      const f = 300 + s.kit.rnd() * 160;
      tone(s, t + 0.12 + i * 0.1 + s.kit.rnd() * 0.05, { f, to: f * 2.1, d: 0.07, v: 0.07 });
    }
  },
  horn(s, t) {
    // a major third: a horn that asks, never one that shouts
    tone(s, t, { wave: "brass", f: 392, a: 0.015, h: 0.2, d: 0.12, v: 0.13, lp: 2300 });
    tone(s, t, { wave: "brass", f: 494, a: 0.015, h: 0.2, d: 0.12, v: 0.11, lp: 2300 });
  },
  door(s, t) {
    // the thump of the panel, the latch, and a small chirp from the car: it knows its driver
    tone(s, t, { f: 150, to: 70, d: 0.09, v: 0.38 });
    hiss(s, t, { f: 900, d: 0.07, v: 0.34 });
    hiss(s, t + 0.015, { type: "bandpass", f: 2400, q: 2, d: 0.03, v: 0.2 });
    tone(s, t + 0.06, { wave: "triangle", f: 700, to: 1100, d: 0.06, v: 0.06 });
  },
  boost(s, t) {
    hiss(s, t, { type: "bandpass", f: 380, to: 3400, q: 1.4, a: 0.06, h: 0.05, d: 0.5, v: 0.28 });
    tone(s, t, { wave: "sawtooth", f: 90, to: 420, bend: 0.35, a: 0.04, d: 0.5, v: 0.12, lp: 600, lpTo: 3000, q: 4 });
    tone(s, t, { f: 220, to: 880, bend: 0.3, a: 0.02, d: 0.4, v: 0.05 });
  },
  siren(s, t) {
    tone(s, t, { wave: "triangle", f: 640, to: 1080, bend: 0.34, a: 0.03, h: 0.28, d: 0.06, v: 0.085 });
    tone(s, t + 0.36, { wave: "triangle", f: 1080, to: 640, bend: 0.34, a: 0.03, h: 0.28, d: 0.08, v: 0.085 });
  },

  /* -------------------------------------------------------------- on foot */
  step(s, t) {
    // a metal foot on the street: the weight, the tap of the sole, and a tick from the ankle
    tone(s, t, { f: 190, to: 100, d: 0.055, v: 0.3 });
    hiss(s, t, { type: "bandpass", f: 1700, q: 1.2, d: 0.03, v: 0.28 });
    tone(s, t + 0.012, { wave: "triangle", f: 2300, to: 1500, d: 0.018, v: 0.07 });
  },
  jump(s, t) {
    tone(s, t, { f: 280, to: 640, a: 0.008, d: 0.15, v: 0.2 });
    hiss(s, t, { type: "bandpass", f: 900, to: 2400, q: 0.8, a: 0.01, d: 0.1, v: 0.05 });
  },
  land(s, t) {
    tone(s, t, { f: 130, to: 46, d: 0.2, v: 0.48 });
    hiss(s, t, { f: 1400, to: 250, d: 0.14, v: 0.4 });
    hiss(s, t, { type: "bandpass", f: 1200, q: 1, d: 0.05, v: 0.12 });
    tone(s, t + 0.03, { wave: "triangle", f: 240, to: 180, d: 0.06, v: 0.06 });
  },
  punch(s, t) {
    hiss(s, t, { type: "bandpass", f: 600, to: 2000, q: 0.9, a: 0.03, d: 0.04, v: 0.1 });
    tone(s, t + 0.05, { f: 190, to: 62, d: 0.11, v: 0.46 });
    hiss(s, t + 0.05, { f: 2200, to: 500, d: 0.06, v: 0.26 });
    tone(s, t + 0.05, { wave: "triangle", f: 980, to: 900, d: 0.05, v: 0.045 });
  },
  bonk(s, t) {
    // a hollow tin body: a low knock with two thin partials that do not line up
    tone(s, t, { f: 420, to: 330, d: 0.12, v: 0.26 });
    tone(s, t, { f: 1070, d: 0.06, v: 0.07 });
    tone(s, t, { f: 1790, d: 0.04, v: 0.04 });
    hiss(s, t, { f: 1500, d: 0.03, v: 0.13 });
  },
  hurt(s, t) {
    tone(s, t, { wave: "pulse25", f: 540, to: 250, d: 0.2, v: 0.18, lp: 2200, vib: 18, vibHz: 28 });
    tone(s, t, { f: 120, to: 60, d: 0.08, v: 0.24 });
    hiss(s, t, { type: "highpass", f: 3000, d: 0.03, v: 0.1 });
  },
  down(s, t) {
    // the power runs out: one long slide to nothing, with three last blips
    tone(s, t, { wave: "sawtooth", f: 420, to: 38, a: 0.01, d: 1.0, v: 0.17, lp: 1600, lpTo: 120 });
    tone(s, t, { wave: "square", f: 210, to: 19, a: 0.01, d: 1.0, v: 0.06, lp: 800, lpTo: 80 });
    const blips = [300, 240, 180];
    for (let i = 0; i < 3; i++) tone(s, t + 0.15 + i * 0.26, { wave: "triangle", f: blips[i], d: 0.06, v: 0.07 });
  },
  reboot(s, t, k) {
    tone(s, t, { wave: "sawtooth", f: 55, to: 440, bend: 0.55, a: 0.05, h: 0.45, d: 0.2, v: 0.09, lp: 300, lpTo: 3200, q: 3 });
    tone(s, t + 0.55, { wave: "triangle", f: k.note(0), d: 0.1, v: 0.13 });
    tone(s, t + 0.68, { wave: "triangle", f: k.note(3), d: 0.2, v: 0.13, wet: 0.3 });
  },
  robot(s, t) {
    // a robot says something short: a handful of blips, each bending its own way
    const n = 3 + Math.floor(s.kit.rnd() * 3);
    for (let i = 0; i < n; i++) {
      const f = 500 + s.kit.rnd() * 1400;
      const pick = s.kit.rnd();
      tone(s, t + i * 0.07, { wave: pick < 0.4 ? "pulse25" : pick < 0.75 ? "triangle" : "sine", f, to: f * (0.6 + s.kit.rnd()), d: 0.05 + s.kit.rnd() * 0.04, v: 0.09, lp: 3200 });
    }
  },

  /* --------------------------------------------------------------- combat */
  blaster(s, t) {
    tone(s, t, { wave: "sawtooth", f: 1500, to: 240, bend: 0.13, d: 0.17, v: 0.17, lp: 5200, lpTo: 700, q: 3 });
    tone(s, t, { wave: "square", f: 2400, to: 600, d: 0.06, v: 0.04, lp: 6000 });
    tone(s, t, { f: 150, to: 70, d: 0.06, v: 0.2 });
    hiss(s, t, { type: "highpass", f: 4000, d: 0.04, v: 0.06 });
  },
  zap(s, t) {
    hiss(s, t, { type: "bandpass", f: 2600, to: 900, q: 2.5, d: 0.2, v: 0.18 });
    tone(s, t, { wave: "sawtooth", f: 95, d: 0.2, v: 0.11, lp: 1400 });
    tone(s, t, { wave: "square", f: 1900, to: 320, d: 0.18, v: 0.05, lp: 4000, vib: 300, vibHz: 55 });
  },
  /* Kit's other tools: a whoomp of air, a crackle that is played over and over while it holds, a rubbery boing, a ping */
  shove(s, t) {
    tone(s, t, { f: 210, to: 46, d: 0.3, v: 0.34 });
    hiss(s, t, { type: "bandpass", f: 500, to: 2600, q: 0.9, a: 0.02, d: 0.26, v: 0.24 });
    tone(s, t + 0.02, { wave: "triangle", f: 420, to: 980, d: 0.16, v: 0.08 });
  },
  chain(s, t) {
    hiss(s, t, { type: "bandpass", f: 3400, to: 1700, q: 3, d: 0.1, v: 0.13 });
    tone(s, t, { wave: "square", f: 2300, to: 700, d: 0.09, v: 0.045, lp: 5200, vib: 500, vibHz: 70 });
    tone(s, t, { wave: "sawtooth", f: 120, d: 0.1, v: 0.07, lp: 900 });
  },
  lob(s, t) {
    tone(s, t, { wave: "triangle", f: 300, to: 760, bend: 0.1, d: 0.16, v: 0.24 });
    tone(s, t, { f: 150, to: 90, d: 0.07, v: 0.18 });
    hiss(s, t, { type: "highpass", f: 2600, d: 0.03, v: 0.05 });
  },
  target(s, t) {
    bell(s, t, { f: 1320, ratio: 2, index: 1.1, d: 0.14, v: 0.2, wet: 0.15 });
    tone(s, t, { wave: "triangle", f: 2640, to: 2100, d: 0.05, v: 0.07 });
  },
  enemy(s, t, k) {
    tone(s, t, { f: 520, to: 90, d: 0.12, v: 0.28 });
    hiss(s, t, { type: "highpass", f: 2500, d: 0.08, v: 0.12 });
    for (let i = 0; i < 3; i++) {
      const f = 300 + s.kit.rnd() * 1200;
      tone(s, t + 0.03 + i * 0.035, { wave: "square", f, to: f * 0.7, d: 0.03, v: 0.05, lp: 3000 });
    }
    bell(s, t + 0.1, { f: k.note(4), ratio: 2, index: 1.4, d: 0.22, v: 0.07, wet: 0.3 });
  },
  explosion(s, t) {
    // a long low roll, the bang on top of it, a hollow middle that hangs in the street, and the first crack
    hiss(s, t, { buf: "brown", f: 2200, to: 70, a: 0.005, d: 1.5, v: 0.8, wet: 0.3 });
    hiss(s, t, { f: 3800, to: 300, d: 0.55, v: 0.7, wet: 0.2 });
    hiss(s, t, { type: "bandpass", f: 700, to: 260, q: 0.7, d: 0.8, v: 0.45, wet: 0.3 });
    tone(s, t, { f: 75, to: 26, d: 0.8, v: 0.55 });
    hiss(s, t, { type: "highpass", f: 2500, d: 0.03, v: 0.22 });
    for (let i = 0; i < 5; i++) {
      hiss(s, t + 0.15 + s.kit.rnd() * 0.75, { type: "bandpass", f: 1800 + s.kit.rnd() * 2700, q: 2, d: 0.03, v: 0.06 });
    }
  },
  bossdown(s, t) {
    SOUNDS.explosion(s, t, FLAT);
    tone(s, t + 0.1, { wave: "sawtooth", f: 220, to: 30, a: 0.05, d: 1.7, v: 0.13, lp: 1400, lpTo: 150, vib: 12, vibHz: 7, wet: 0.4 });
    hiss(s, t + 0.45, { buf: "brown", f: 1600, to: 60, a: 0.005, d: 1.3, v: 0.6, wet: 0.3 });
    tone(s, t + 0.45, { f: 62, to: 24, d: 0.9, v: 0.45 });
  },
  boss(s, t) {
    // a wall of low saws a step apart, opening and closing, over one great thump
    for (const f of [55, 58.3, 82.4]) tone(s, t, { wave: "sawtooth", f, a: 0.03, h: 0.5, d: 1.1, v: 0.13, lp: 1500, lpTo: 180, wet: 0.4 });
    tone(s, t, { f: 80, to: 30, d: 0.7, v: 0.55 });
    hiss(s, t, { buf: "brown", f: 1500, to: 100, d: 0.6, v: 0.5, wet: 0.3 });
    tone(s, t + 0.05, { wave: "sawtooth", f: 1400, to: 350, bend: 0.8, a: 0.1, d: 0.7, v: 0.03, lp: 3000, vib: 40, vibHz: 9, wet: 0.5 });
  },
  alarm(s, t) {
    for (let i = 0; i < 4; i++) tone(s, t + i * 0.13, { wave: "pulse25", f: i % 2 ? 660 : 880, a: 0.005, h: 0.07, d: 0.04, v: 0.1, lp: 2400 });
  },
  heat(s, t, k) {
    // two saws a half step apart: the sound of being noticed
    const f = k.chord(0) / 2;
    tone(s, t, { wave: "sawtooth", f, a: 0.005, h: 0.12, d: 0.4, v: 0.11, lp: 2600, lpTo: 500, wet: 0.3 });
    tone(s, t, { wave: "sawtooth", f: f * 1.0595, a: 0.005, h: 0.12, d: 0.4, v: 0.1, lp: 2600, lpTo: 500, wet: 0.3 });
    tone(s, t, { f: 110, to: 55, d: 0.25, v: 0.36 });
    tone(s, t + 0.02, { wave: "square", f: 700, to: 1400, d: 0.12, v: 0.04, lp: 3000 });
    hiss(s, t, { type: "bandpass", f: 2000, d: 0.1, v: 0.05 });
  },

  /* ------------------------------------------------------------ the world */
  thunder(s, t) {
    hiss(s, t, { type: "bandpass", f: 1400, to: 300, q: 0.6, a: 0.004, d: 0.35, v: 0.42, wet: 0.4 });
    hiss(s, t, { buf: "brown", f: 260, to: 70, a: 0.05, h: 0.4, d: 2.6, v: 0.9, wet: 0.3 });
    for (let i = 0; i < 3; i++) {
      hiss(s, t + 0.45 + i * 0.6 + s.kit.rnd() * 0.25, { buf: "brown", f: 190, a: 0.15, d: 0.7, v: 0.4 });
    }
  },
  firework(s, t) {
    tone(s, t, { f: 950, to: 2300, bend: 0.32, a: 0.02, h: 0.25, d: 0.06, v: 0.06, vib: 30, vibHz: 14 });
    const at = t + 0.34;
    hiss(s, at, { f: 3000, to: 300, d: 0.3, v: 0.36, wet: 0.35 });
    tone(s, at, { f: 140, to: 50, d: 0.2, v: 0.32 });
    for (let i = 0; i < 7; i++) {
      hiss(s, at + 0.08 + s.kit.rnd() * 0.6, { type: "highpass", f: 3500, d: 0.015 + s.kit.rnd() * 0.02, v: 0.08, wet: 0.2 });
    }
  },
  tune(s, t) {
    // the dial moves: a breath of static and a blip
    hiss(s, t, { type: "bandpass", f: 1800, to: 3600, q: 3, a: 0.01, d: 0.16, v: 0.09 });
    tone(s, t + 0.03, { f: 1200, to: 2400, d: 0.07, v: 0.035 });
    hiss(s, t, { type: "highpass", f: 6000, d: 0.02, v: 0.05 });
  },
  static(s, t) {
    // between stations: the hiss of an empty band, and a carrier whistling as the dial closes in on it
    hiss(s, t, { type: "bandpass", f: 2400, to: 1500 + s.kit.rnd() * 2200, q: 0.8, a: 0.05, h: 0.25, d: 0.2, v: 0.05 });
    hiss(s, t + 0.05, { type: "highpass", f: 5200, a: 0.04, h: 0.2, d: 0.18, v: 0.022 });
    tone(s, t + 0.08 + s.kit.rnd() * 0.15, { f: 700 + s.kit.rnd() * 1500, to: 500 + s.kit.rnd() * 2200, a: 0.03, d: 0.22, v: 0.014 });
  },
  bird(s, t) {
    // two or three quick chirps, each a short slide
    const n = 2 + Math.floor(s.kit.rnd() * 3);
    const base = 2600 + s.kit.rnd() * 1800;
    for (let i = 0; i < n; i++) {
      const up = s.kit.rnd() > 0.4;
      tone(s, t + i * (0.09 + s.kit.rnd() * 0.05), { f: base * (up ? 0.86 : 1.16), to: base * (up ? 1.16 : 0.86), a: 0.008, d: 0.05 + s.kit.rnd() * 0.03, v: 0.05, wet: 0.3 });
    }
  },
  cricket(s, t) {
    // a cricket's phrase: the same thin note a few times, quickly
    const f = 4100 + s.kit.rnd() * 700;
    const n = 3 + Math.floor(s.kit.rnd() * 3);
    for (let i = 0; i < n; i++) tone(s, t + i * 0.055, { f, a: 0.006, h: 0.012, d: 0.02, v: 0.03 });
  },
};

/** A key for when no music is playing: C, plain. */
const PENTA = [0, 2, 4, 7, 9];
export const FLAT: Key = {
  note: (i) => 523.25 * Math.pow(2, (PENTA[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)) / 12),
  chord: (i) => 523.25 * Math.pow(2, ([0, 4, 7][((i % 3) + 3) % 3] + 12 * Math.floor(i / 3)) / 12),
};

/** How many voices a sound needs at most: it is not started when that many are not free. */
const COST: Partial<Record<SoundName, number>> = {
  shipped: 15,
  explosion: 10,
  bossdown: 14,
  firework: 11,
  glass: 6,
  unlock: 13,
  boss: 7,
  caught: 6,
  allclear: 7,
  thunder: 5,
  splash: 6,
  chip: 8,
  robot: 5,
  crash: 7,
  enemy: 7,
};
/** The least time between two of the same sound, in seconds: two in one moment are only louder, never better. */
const GAP: Partial<Record<SoundName, number>> = {
  crash: 0.09,
  prop: 0.06,
  scrape: 0.2,
  step: 0.09,
  pickup: 0.1,
  chip: 0.1,
  cash: 0.12,
  spend: 0.12,
  hurt: 0.18,
  explosion: 0.12,
  whoop: 0.3,
  horn: 0.18,
  heat: 0.4,
  glass: 0.15,
  splash: 0.25,
  shipped: 1,
  failed: 1,
  thunder: 0.5,
  robot: 0.12,
  bonk: 0.08,
  zap: 0.05,
  blaster: 0.04,
  chain: 0.08,
  target: 0.04,
  door: 0.1,
  bird: 0.05,
  cricket: 0.05,
  static: 0.42,
};

export const soundNames = Object.keys(SOUNDS) as SoundName[];
export const costOf = (name: SoundName) => COST[name] ?? 5;
export const gapOf = (name: SoundName) => GAP[name] ?? 0.05;
export const isSound = (name: string): name is SoundName => name in SOUNDS;

export function playSound(name: SoundName, s: Sink, t: number, key: Key) {
  SOUNDS[name](s, t, key);
}
