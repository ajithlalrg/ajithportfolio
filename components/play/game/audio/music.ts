/**
 * The music: a step sequencer that writes sixteenth notes a little ahead of the clock, and the songs it plays.
 *
 * Four radio stations, a quiet score for walking and a chase. Each song is a key, a round of chords and a function
 * that is asked sixteen times a bar what should sound. "drive" (0..1) thickens whatever plays: more drums, more bass.
 */
import { bell, hiss, impulse, midiHz, tone, type BellOpts, type Kit, type Sink, type Wave } from "./kit";
import type { Key } from "./sfx";

export type SongId = "uptime" | "lowlat" | "hotfix" | "eightbit" | "score" | "chase";

interface StepInfo {
  /** where in the song: how many times the loop has gone round, bar of the loop, sixteenth of the bar */
  round: number;
  bar: number;
  step: number;
  /** the root of the bar's chord, as a degree of the scale */
  chord: number;
  /** seconds in a sixteenth */
  s16: number;
  drive: number;
  song: Song;
}
interface Song {
  id: SongId;
  name: string;
  bpm: number;
  /** how late the off sixteenths fall, as a share of a sixteenth */
  swing: number;
  /** the home note as a MIDI number, low: basses play it as it is, everything else some octaves up */
  root: number;
  scale: readonly number[];
  /** semitones from the home note up to the home of the bright scale with the same notes (for chimes and fanfares) */
  bright: number;
  /** the chord of each bar of the loop */
  chords: readonly number[];
  /** a low-pass over the whole song: the lo-fi station is played through a blanket */
  lid: number;
  level: number;
  /** the echo's time in sixteenths */
  echo: number;
  play(s: Sink, t: number, x: StepInfo): void;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const PENTA = [0, 2, 4, 7, 9];

/** A degree of the song's scale as a MIDI note: degrees run on past the octave in both directions. */
const deg = (song: Song, d: number, oct: number) => {
  const n = song.scale.length;
  const i = ((d % n) + n) % n;
  return song.root + 12 * oct + song.scale[i] + 12 * Math.floor(d / n);
};
/** Brings a note down by octaves until it is under a ceiling: keeps chords in one hand's reach. */
const under = (m: number, top: number) => {
  while (m > top) m -= 12;
  return m;
};

/* -------------------------------------------------------------- instruments */

const kick = (s: Sink, t: number, v: number, f0 = 150, f1 = 46, d = 0.24) => {
  tone(s, t, { f: f0, to: f1, bend: 0.1, a: 0.002, d, v });
  hiss(s, t, { f: 2500, d: 0.01, v: v * 0.16 });
};
const snare = (s: Sink, t: number, v: number, colour = 2200, wet = 0.3, d = 0.15) => {
  tone(s, t, { wave: "triangle", f: 215, to: 165, d: 0.09, v: v * 0.7 });
  hiss(s, t, { type: "bandpass", f: colour, q: 0.6, d, v, wet });
};
/**
 * The stage is three places wide: left, middle, right. Drums, bass and the tune stand in the middle; what fills the
 * picture out (hats, chords, answering figures) stands to one side. These two move the sink's way out and put it back.
 */
const toSide = (s: Sink, side: number): AudioNode => {
  const mid = s.out;
  if (side !== 0 && s.sides) s.out = s.sides[side < 0 ? 0 : 1];
  return mid;
};
const hat = (s: Sink, t: number, v: number, d = 0.03, side = 1) => {
  const mid = toSide(s, side);
  hiss(s, t, { type: "highpass", f: 7500, a: 0.002, d, v });
  s.out = mid;
};
const tom = (s: Sink, t: number, v: number, f: number, side = 0) => {
  const mid = toSide(s, side);
  tone(s, t, { f: f * 1.4, to: f, bend: 0.06, d: 0.18, v, wet: 0.2 });
  s.out = mid;
};
const chime = (s: Sink, t: number, o: BellOpts, side = 0) => {
  const mid = toSide(s, side);
  bell(s, t, o);
  s.out = mid;
};
const note = (s: Sink, t: number, midi: number, len: number, v: number, wave: Wave, o: { lp?: number; lpTo?: number; q?: number; a?: number; r?: number; wet?: number; echo?: number; vib?: number; detune?: number; side?: number } = {}) => {
  const a = o.a ?? 0.006;
  const r = o.r ?? 0.08;
  // when voices run short the long soft notes go first: a missing pad is not noticed, a missing kick or bass note is
  const spare = s.spare;
  if (a >= 0.25) s.spare = (spare ?? 0) + 6;
  const mid = toSide(s, o.side ?? 0);
  tone(s, t, { wave, f: midiHz(midi), a, h: Math.max(0, len - a), d: r, v, lp: o.lp, lpTo: o.lpTo, q: o.q, wet: o.wet, echo: o.echo, vib: o.vib, vibHz: 5.5, detune: o.detune });
  s.out = mid;
  s.spare = spare;
};

/** A tune as a list of [sixteenth, degree, length in sixteenths] for each bar. */
type Line = readonly (readonly [number, number, number])[][];
const each = (line: Line, bar: number, step: number, fn: (degree: number, len: number) => void) => {
  const notes = line[bar % line.length];
  for (let i = 0; i < notes.length; i++) if (notes[i][0] === step) fn(notes[i][1], notes[i][2]);
};

/* -------------------------------------------------------------------- songs */

const UPTIME_LEAD: Line = [
  [[0, 4, 6], [6, 3, 2], [8, 2, 4], [12, 1, 2], [14, 2, 2]],
  [[0, 0, 10], [12, 2, 2], [14, 4, 2]],
  [[0, 5, 6], [6, 4, 2], [8, 2, 4], [12, 0, 4]],
  [[0, 2, 8], [8, 3, 4], [12, 4, 4]],
  [[0, 6, 6], [6, 4, 2], [8, 2, 4], [12, 4, 2], [14, 6, 2]],
  [[0, 7, 6], [6, 6, 2], [8, 4, 8]],
  [[0, 3, 6], [6, 4, 2], [8, 6, 4], [12, 8, 4]],
  [[0, 8, 8], [8, 6, 4], [12, 4, 4]],
];
const UPTIME_ARP = [0, 4, 7, 9, 7, 4, 2, 4];

/** Synthwave: a straight kick, a big snare, a pulsing bass, wide pads, and a tune that comes in on the second round. */
const uptime: Song = {
  id: "uptime",
  name: "Uptime FM",
  bpm: 108,
  swing: 0,
  root: 33,
  scale: MINOR,
  bright: 3,
  chords: [0, 0, 5, 5, 2, 2, 6, 6, 0, 0, 5, 5, 2, 2, 6, 6],
  lid: 15000,
  level: 0.9,
  echo: 3,
  play(s, t, { round, bar, step, chord: c, s16, drive, song }) {
    // every second time round the drums sit out the first four bars and come back in on a run of toms
    const rest = round % 2 === 1 && bar < 4 && drive < 0.5;
    if (!rest) {
      if (step % 4 === 0) kick(s, t, 0.5);
      if (step === 4 || step === 12) snare(s, t, 0.26, 2000, 0.45, 0.2);
    }
    if (step % 4 === 2) hat(s, t, 0.08, 0.05);
    if (drive > 0.35 && step % 2 === 1) hat(s, t, 0.05 * drive, 0.03, -1);
    if ((drive > 0.6 ? bar % 2 === 1 : rest && bar === 3) && step >= 12) tom(s, t, 0.26, [190, 160, 125, 98][step - 12], step < 14 ? -1 : 1);
    if (drive > 0.8 && step === 14) kick(s, t, 0.36);

    // the bass ticks every sixteenth on the root and jumps the octave on the off beat
    const up = step % 4 === 2;
    const open = 420 + 700 * drive;
    note(s, t, deg(song, c, 0) + (up ? 12 : 0), s16 * 0.7, step % 4 === 0 ? 0.2 : 0.15, "sawtooth", { lp: open * 2, lpTo: open * 0.6, q: 2.5, r: 0.05 });

    if (step === 0 && bar % 2 === 0) {
      for (const d of [0, 2, 4]) note(s, t, deg(song, c + d, 2), s16 * 30, 0.055, "sawtooth", { a: 0.3, r: 0.6, lp: 1500, q: 0.5, wet: 0.5, detune: d * 4 - 6, side: d - 2 });
    }
    if (step % 2 === 0) {
      // the arpeggio bounces from one side to the other
      const d = UPTIME_ARP[(step / 2) % 8];
      note(s, t, deg(song, c + d, 3), s16 * 0.8, bar >= 8 ? 0.04 : 0.06, "pulse25", { lp: 3000, r: 0.16, echo: 0.4, wet: 0.2, side: step % 4 === 0 ? -1 : 1 });
    }
    if (bar >= 8) {
      each(UPTIME_LEAD, bar - 8, step, (d, len) => note(s, t, deg(song, d, 3), s16 * len * 0.9, 0.085, "sawtooth", { lp: 2600, lpTo: 1700, q: 1.5, r: 0.14, echo: 0.3, wet: 0.3, vib: len >= 6 ? 4 : 0 }));
    }
  },
};

const LOWLAT_LEAD: Line = [
  [[2, 2, 3], [6, 1, 2], [8, -2, 6]],
  [[4, -1, 2], [6, 1, 3], [10, 2, 6]],
  [[0, 4, 4], [6, 2, 2], [8, 1, 4], [12, -1, 4]],
  [[2, 0, 3], [6, 2, 2], [8, 4, 8]],
  [[0, 5, 4], [4, 3, 2], [6, 2, 6]],
  [[2, 1, 2], [4, 3, 2], [6, 5, 2], [8, 6, 6]],
  [[0, 4, 6], [8, 2, 2], [10, 1, 2], [12, 2, 4]],
  [[0, 0, 6], [8, -2, 8]],
];

/** Lo-fi: slow, swung, soft. Electric piano ninths, a lazy kick, a tune on a music box, the crackle of an old record. */
const lowlat: Song = {
  id: "lowlat",
  name: "Low Latency",
  bpm: 76,
  swing: 0.2,
  root: 36,
  scale: MAJOR,
  bright: 0,
  chords: [1, 4, 0, 5, 1, 4, 0, 5],
  lid: 4200,
  level: 1,
  echo: 3,
  play(s, t, { round, bar, step, chord: c, s16, drive, song }) {
    const rnd = s.kit.rnd;
    if (step === 0 || step === 10 || (step === 7 && bar % 2 === 1) || (drive > 0.5 && step === 6)) kick(s, t, step === 0 ? 0.44 : 0.34, 120, 42, 0.3);
    if (step === 4 || step === 12) snare(s, t, 0.17, 1700, 0.35, 0.13);
    if (drive > 0.6 && step === 15) snare(s, t, 0.07, 1700, 0.2, 0.08);
    if (step % 2 === 0 ? rnd() > 0.12 : drive > 0.4) hat(s, t, step % 4 === 2 ? 0.07 : 0.045, step === 14 && bar % 4 === 3 ? 0.18 : 0.03);
    // the record: a few ticks a bar, never on a grid you could count
    if (rnd() < 0.3) {
      const mid = toSide(s, rnd() < 0.5 ? -1 : 1);
      hiss(s, t + rnd() * s16, { type: "bandpass", f: 3200, q: 1, a: 0.001, d: 0.004, v: 0.02 + rnd() * 0.03 });
      s.out = mid;
    }

    // the chord without its root (third, fifth, seventh, ninth), rolled like a hand going down on the keys
    if (step === 0 || step === 10) {
      const soft = step === 10;
      for (let i = soft ? 2 : 0; i < 4; i++) {
        const m = under(deg(song, c + 2 + i * 2, 2), 76);
        note(s, t + i * 0.016, m, s16 * (soft ? 4 : 8), soft ? 0.055 : 0.075, "epiano", { a: 0.008, r: 0.5, wet: 0.35, detune: (rnd() - 0.5) * 14, side: i % 2 === 0 ? -1 : 1 });
      }
    }
    const low = under(deg(song, c, 1), 47);
    if (step === 0) note(s, t, low, s16 * 5, 0.26, "sine", { a: 0.012, r: 0.12 });
    if (step === 10) note(s, t, low, s16 * 3, 0.22, "sine", { a: 0.012, r: 0.1 });
    if (step === 14) note(s, t, under(deg(song, c + 4, 1), 47), s16 * 1.6, 0.18, "sine", { a: 0.012, r: 0.08 });
    if (drive > 0.6 && step % 4 === 2) note(s, t, low + 12, s16, 0.08, "triangle", { r: 0.06 });

    // the music box plays the whole tune one time round and only its second half the next: the chords get room to breathe
    if (round % 2 === 0 || bar >= 4) each(LOWLAT_LEAD, bar, step, (d, len) => bell(s, t, { f: midiHz(deg(song, d, 3)), ratio: 2, index: 0.7, d: 0.25 + len * s16 * 0.8, v: 0.09, wet: 0.45, echo: 0.25 }));
  },
};

/** Drum and bass: a fast broken beat, a growling bass that moves under it, airy pads, a stab that answers itself. */
const hotfix: Song = {
  id: "hotfix",
  name: "Hotfix Radio",
  bpm: 172,
  swing: 0,
  root: 28,
  scale: MINOR,
  bright: 3,
  chords: [0, 0, 5, 5, 3, 3, 6, 6],
  lid: 16000,
  level: 1.15,
  echo: 3,
  play(s, t, { round, bar, step, chord: c, s16, drive, song }) {
    const rnd = s.kit.rnd;
    const turn = bar % 4 === 3;
    // every second time round the beat drops out for two bars and the snare rolls it back in
    const rest = round % 2 === 1 && bar < 2 && drive < 0.5;
    if (!rest) {
      if (step === 0 || step === 10 || (turn && step === 6)) kick(s, t, 0.5, 170, 50, 0.16);
      if (step === 4 || step === 12) {
        tone(s, t, { wave: "triangle", f: 230, to: 170, d: 0.08, v: 0.22 });
        hiss(s, t, { type: "highpass", f: 1500, d: 0.13, v: 0.2, wet: 0.2 });
      }
      // the quiet snare hits between the loud ones are what makes the beat roll
      if ((step === 7 || step === 15 || (drive > 0.5 && step === 9)) && rnd() < 0.8) snare(s, t, 0.06, 2600, 0.1, 0.06);
    } else if (bar === 1 && step >= 8) snare(s, t, 0.04 + (step - 8) * 0.018, 2400, 0.15, 0.07);
    if (turn && drive > 0.5 && step >= 12) snare(s, t, 0.06 + (step - 12) * 0.03, 2400, 0.15, 0.07);
    hat(s, t, step % 2 === 0 ? (step % 8 === 6 ? 0.1 : 0.075) : 0.035, step % 8 === 6 ? 0.07 : 0.025, step % 2 === 0 ? 1 : -1);
    if (drive > 0.45 && step % 4 === 0) hiss(s, t, { type: "highpass", f: 6500, a: 0.002, d: 0.22, v: 0.045 * drive });

    // the bass: two saws a little apart under a filter that closes on every note, and a clean sub below
    const bass = (d: number, len: number) => {
      const m = deg(song, c + d, 1);
      const open = 650 + 1100 * drive;
      for (const cents of [-9, 9]) note(s, t, m, s16 * len, 0.085, "sawtooth", { lp: open, lpTo: 220, q: 4, r: 0.05, detune: cents, side: cents });
      note(s, t, m - 12, s16 * len, 0.2, "sine", { a: 0.01, r: 0.05 });
    };
    if (step === 0) bass(0, 5);
    if (step === 6) bass(0, 3);
    if (step === 10) bass(0, 3.4);
    if (step === 14) bass(turn ? 4 : -1, 1.7);

    if (step === 0 && bar % 2 === 0) {
      for (const d of [0, 2, 4, 8]) note(s, t, under(deg(song, c + d, 3), 79), s16 * 30, 0.03, "glass", { a: 0.5, r: 0.8, lp: 2400, wet: 0.6, side: d === 2 || d === 8 ? 1 : -1 });
    }
    // the stab asks from one side and is answered from the other
    const stabs = bar % 2 === 0 ? STAB_A : STAB_B;
    for (let i = 0; i < stabs.length; i++) {
      if (stabs[i][0] === step) note(s, t, under(deg(song, c + stabs[i][1], 3), 84), s16 * 0.9, 0.055, "organ", { lp: 3200, r: 0.12, echo: 0.45, wet: 0.3, side: bar % 2 === 0 ? 1 : -1 });
    }
    // every eight bars under pressure: a note that climbs into the next round
    if (drive > 0.7 && bar === 7 && step === 0) tone(s, t, { wave: "sawtooth", f: 220, to: 880, a: 0.4, h: s16 * 10, d: 0.3, v: 0.03, lp: 2400, wet: 0.5 });
  },
};
const STAB_A = [[3, 4], [6, 7], [11, 4]] as const;
const STAB_B = [[2, 7], [5, 6], [8, 4], [14, 2]] as const;

const BIT_LEAD: Line = [
  [[0, 2, 2], [2, 4, 2], [4, 7, 4], [8, 4, 2], [10, 2, 2], [12, 4, 4]],
  [[0, 1, 2], [2, 4, 2], [4, 6, 4], [8, 4, 2], [10, 1, 2], [12, 4, 2], [14, 6, 2]],
  [[0, 7, 4], [4, 5, 2], [6, 7, 2], [8, 9, 4], [12, 7, 2], [14, 5, 2]],
  [[0, 5, 2], [2, 7, 2], [4, 10, 4], [8, 9, 2], [10, 7, 2], [12, 8, 2], [14, 6, 2]],
  [[0, 7, 6], [6, 9, 2], [8, 11, 4], [12, 9, 2], [14, 7, 2]],
  [[0, 8, 6], [6, 6, 2], [8, 4, 4], [12, 6, 2], [14, 8, 2]],
  [[0, 9, 4], [4, 7, 4], [8, 5, 4], [12, 7, 2], [14, 9, 2]],
  [[0, 10, 4], [4, 9, 4], [8, 8, 2], [10, 7, 2], [12, 6, 2], [14, 8, 2]],
];
const BIT_ARP = [0, 2, 4, 7];
const BIT_BASS = [0, 7, 0, 4];

/** Chiptune: three voices and a noise channel, as on an old console. A tune you can whistle over bouncing bass. */
const eightbit: Song = {
  id: "eightbit",
  name: "8-Bit Build",
  bpm: 150,
  swing: 0,
  root: 36,
  scale: MAJOR,
  bright: 0,
  chords: [0, 4, 5, 3, 0, 4, 5, 3],
  lid: 9000,
  level: 0.76,
  echo: 2,
  play(s, t, { round, bar, step, chord: c, s16, drive, song }) {
    // the second time round is the same tune an octave up, with the first two bars left to the bass and the arpeggio
    const high = round % 2 === 1;
    const rest = high && bar < 2 && drive < 0.5;
    const fill = (drive > 0.5 && bar % 4 === 3 && step >= 12) || (rest && bar === 1 && step >= 12);
    if (!rest && (step % 8 === 0 || (step === 10 && bar % 2 === 1) || (drive > 0.7 && step % 4 === 0))) tone(s, t, { wave: "triangle", f: 190, to: 50, bend: 0.07, d: 0.1, v: 0.34 });
    if ((!rest && (step === 4 || step === 12)) || fill) hiss(s, t, { buf: "crush", type: "highpass", f: 900, d: 0.085, v: fill ? 0.07 : 0.1 });
    if (step % 4 === 2 || (drive > 0.35 && step % 2 === 1)) hiss(s, t, { buf: "crush", type: "highpass", f: 6000, d: 0.02, v: 0.04 });

    if (step % 2 === 0) note(s, t, deg(song, c + BIT_BASS[(step / 2) % 4], 1), s16 * 1.5, 0.2, "triangle", { r: 0.04 });
    note(s, t, deg(song, c + BIT_ARP[step % 4], 3), s16 * 0.55, 0.03, "pulse12", { r: 0.03, side: -1 });
    if (drive > 0.6) note(s, t + s16 / 2, deg(song, c + BIT_ARP[(step + 2) % 4], 3), s16 * 0.3, 0.022, "pulse12", { r: 0.03, side: 1 });
    if (!rest) {
      each(BIT_LEAD, bar, step, (d, len) => {
        note(s, t, deg(song, d, high ? 3 : 2), s16 * len * 0.82, high ? 0.065 : 0.085, "pulse25", { r: 0.05, vib: len >= 4 ? 5 : 0, echo: 0.22 });
        if (drive > 0.8 && !high) note(s, t, deg(song, d, 3), s16 * len * 0.5, 0.025, "pulse12", { r: 0.04, side: 1 });
      });
    }
  },
};

// above the chord: its root, ninth, third, fifth, seventh, octave and tenth. Never its fourth, which rubs against the third of a major chord.
const SCORE_BELLS = [0, 1, 2, 4, 6, 7, 9];

/** The walking score: long chords, a low hum, and bells that fall where they like. Pressure brings a pulse under it. */
const score: Song = {
  id: "score",
  name: "",
  bpm: 84,
  swing: 0,
  root: 38,
  scale: DORIAN,
  bright: 10,
  chords: [0, 0, 3, 3, 6, 6, 4, 4],
  lid: 9000,
  level: 0.95,
  echo: 3,
  play(s, t, { bar, step, chord: c, s16, drive, song }) {
    const rnd = s.kit.rnd;
    if (step === 0 && bar % 2 === 0) {
      const chord = [deg(song, c, 1), deg(song, c + 4, 1), deg(song, c + 2, 2), deg(song, c + 6, 2)];
      for (let i = 0; i < 4; i++) note(s, t, under(chord[i], 72), s16 * 29, 0.05, "glass", { a: 1.1, r: 1.4, lp: 1800, wet: 0.55, detune: i * 5 - 8, side: i === 0 ? 0 : i % 2 === 0 ? 1 : -1 });
      note(s, t, under(deg(song, c, 0), 45), s16 * 28, 0.13, "sine", { a: 0.4, r: 1 });
    }
    // bells: most steps stay empty, and the ones that sound pick from the notes that sit well above the chord
    const spot = step === 0 || step === 3 || step === 6 || step === 8 || step === 11 || step === 14;
    if (spot && rnd() < 0.3) {
      const d = SCORE_BELLS[Math.floor(rnd() * SCORE_BELLS.length)];
      chime(s, t, { f: midiHz(under(deg(song, c + d, 3), 86)), ratio: 2, index: 0.9, d: 1.1, v: 0.055 + rnd() * 0.03, wet: 0.55, echo: 0.4 }, rnd() < 0.5 ? -1 : 1);
    }
    if (drive > 0.15 && (step === 0 || step === 10)) kick(s, t, 0.16 + 0.3 * drive, 110, 42, 0.3);
    if (drive > 0.4 && step % 2 === 0) hat(s, t, 0.04 + 0.03 * drive);
    if (drive > 0.5 && step % 2 === 0) note(s, t, deg(song, c, 1), s16 * 1.2, 0.11 * drive, "sawtooth", { lp: 520 + 500 * drive, lpTo: 300, q: 2, r: 0.06 });
    if (drive > 0.7 && (step === 4 || step === 12)) snare(s, t, 0.16, 1900, 0.4, 0.16);
    if (drive > 0.7 && step % 2 === 1) hat(s, t, 0.035);
  },
};

const CHASE_BASS = [0, 0, 7, 0, 0, 7, 0, 0, 0, 0, 7, 0, 0, 7, 0, 7];
const CHASE_STABS = [0, 3, 6, 10, 12];

/** The chase: everything on the front foot. A hammering bass, brass stabs off the beat, toms into every fourth bar. */
const chase: Song = {
  id: "chase",
  name: "",
  bpm: 162,
  swing: 0,
  root: 28,
  scale: PHRYGIAN,
  bright: 8,
  chords: [0, 0, 1, 1, 0, 0, 6, 6],
  lid: 14000,
  level: 1.05,
  echo: 3,
  play(s, t, { bar, step, chord: c, s16, drive, song }) {
    const roll = bar % 4 === 3 && step >= 8;
    if (step % 4 === 0) kick(s, t, 0.5, 160, 48, 0.18);
    if (step === 4 || step === 12) snare(s, t, 0.22, 2300, 0.3, 0.13);
    if (step % 4 === 2) hat(s, t, 0.08, 0.09);
    else if (drive > 0.55) hat(s, t, 0.035, 0.03, -1);
    if (roll && step % 2 === 0) tom(s, t, 0.24, 210 - (step - 8) * 14, step < 12 ? -1 : 1);
    else if (roll && drive > 0.75) tom(s, t, 0.14, 200 - (step - 8) * 14, step < 12 ? -1 : 1);

    const open = 600 + 900 * drive;
    note(s, t, deg(song, c + CHASE_BASS[step], 1), s16 * 0.65, step % 4 === 0 ? 0.19 : 0.15, "sawtooth", { lp: open * 1.8, lpTo: open * 0.5, q: 3, r: 0.04 });

    if (CHASE_STABS.includes(step)) {
      for (const d of [0, 2, 4]) note(s, t, under(deg(song, c + d, 3), 76), s16 * 0.8, 0.05, "brass", { lp: 2800, r: 0.1, wet: 0.3, side: d - 2 });
    }
    // the alarm: a climbing figure in the second half of each four bars, louder the hotter it gets
    if (bar % 4 >= 2) note(s, t, deg(song, c + BIT_ARP[step % 4] + (step >= 8 ? 2 : 0), 3), s16 * 0.6, 0.02 + 0.03 * drive, "pulse25", { lp: 3600, r: 0.05, echo: 0.35, side: step % 2 === 0 ? -1 : 1 });
    if (drive > 0.7 && step === 0) note(s, t, deg(song, c + 4 + (bar % 4), 3), s16 * 14, 0.04, "sawtooth", { a: 0.1, r: 0.3, lp: 2200, wet: 0.4, vib: 5 });
  },
};

export const SONGS: Record<SongId, Song> = { uptime, lowlat, hotfix, eightbit, score, chase };
export const STATIONS: readonly SongId[] = ["uptime", "lowlat", "hotfix", "eightbit"];
export const stationName = (i: number) => SONGS[STATIONS[i]].name;

/* ---------------------------------------------------------------- sequencer */

/** One of two players: songs cross from one to the other so a change never cuts a note short. */
interface Deck {
  sink: Sink;
  /** the nodes that place a voice on the left or the right of the stage before it joins the rest */
  sides: AudioNode[];
  dry: GainNode;
  wet: GainNode;
  echo: GainNode;
  lid: BiquadFilterNode;
}

export interface Music {
  /**
   * The song that is playing, or null for silence. Changing it fades the old one under the new. A song is joined at
   * the bar it would have reached had it played since the clock began; tests may name the bar instead.
   */
  play(id: SongId | null, now: number, fromBar?: number): void;
  readonly id: SongId | null;
  /** Writes every step that starts before `until`, and catches up if the clock ran on without it. */
  schedule(now: number, until: number, drive: number): void;
  /** the notes that fit what is sounding, for tuned sound effects */
  readonly key: Key;
  readonly bpm: number;
  /** steps written since the song began */
  readonly steps: number;
  dispose(): void;
}

export function createMusic(kit: Kit, out: AudioNode): Music {
  const ctx = kit.ctx;
  // the room the music plays in, and an echo in time with it
  const room = ctx.createConvolver();
  room.buffer = impulse(ctx, 2.2, kit.rnd, 0.6);
  const roomOut = ctx.createGain();
  roomOut.gain.value = 0.55;
  room.connect(roomOut).connect(out);
  const delay = ctx.createDelay(1.5);
  const feedback = ctx.createGain();
  feedback.gain.value = 0.36;
  const delayTone = ctx.createBiquadFilter();
  delayTone.type = "lowpass";
  delayTone.frequency.value = 2600;
  const delayOut = ctx.createGain();
  delayOut.gain.value = 0.5;
  delay.connect(delayTone).connect(feedback).connect(delay);
  delayTone.connect(delayOut).connect(out);
  delayOut.connect(room);

  const makeDeck = (): Deck => {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const echo = ctx.createGain();
    const lid = ctx.createBiquadFilter();
    lid.type = "lowpass";
    lid.Q.value = 0.5;
    dry.gain.value = wet.gain.value = echo.gain.value = 0;
    dry.connect(lid).connect(out);
    wet.connect(room);
    echo.connect(delay);
    // not hard over: a voice on one side is still heard a little in the other ear, as it would be in a room. A voice
    // that is moved to a side loses the ear it leaves, so it is turned up by about as much as it lost.
    const sides = [-0.75, 0.75].map((where) => {
      const level = ctx.createGain();
      level.gain.value = 1.3;
      const pan = ctx.createStereoPanner();
      pan.pan.value = where;
      level.connect(pan).connect(dry);
      return { level, pan };
    });
    const ways = [sides[0].level, sides[1].level] as const;
    return { dry, wet, echo, lid, sides: [sides[0].level, sides[0].pan, sides[1].level, sides[1].pan], sink: { kit, out: dry, wet, echo, sides: ways, vol: 1, rate: 1, spare: 4 } };
  };
  const decks = [makeDeck(), makeDeck()];
  let on = 0;
  let song: Song | null = null;
  let step = 0;
  let nextT = 0;
  let written = 0;
  const info: StepInfo = { round: 0, bar: 0, step: 0, chord: 0, s16: 0.1, drive: 0, song: uptime };

  const fade = (d: Deck, to: number, level: number, now: number, seconds: number) => {
    for (const [g, v] of [[d.dry, to * level], [d.wet, to], [d.echo, to]] as const) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(v, now + seconds);
    }
  };

  const key: Key = {
    note(i) {
      const home = song ? song.root + song.bright : 72;
      const m = 67 + ((((home - 67) % 12) + 12) % 12) + PENTA[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5);
      return midiHz(m);
    },
    chord(i) {
      if (!song) return midiHz(72 + [0, 4, 7][((i % 3) + 3) % 3] + 12 * Math.floor(i / 3));
      const c = info.chord;
      const base = deg(song, c, 0);
      const lift = 67 + ((((base - 67) % 12) + 12) % 12) - base;
      return midiHz(deg(song, c + 2 * (((i % 3) + 3) % 3), 0) + lift + 12 * Math.floor(i / 3));
    },
  };

  return {
    key,
    get id() {
      return song ? song.id : null;
    },
    get bpm() {
      return song ? song.bpm : 0;
    },
    get steps() {
      return written;
    },
    play(id, now, fromBar) {
      const next = id ? SONGS[id] : null;
      if (next === song) return;
      if (song) fade(decks[on], 0, song.level, now, 0.18);
      song = next;
      if (!next) return;
      on = 1 - on;
      const d = decks[on];
      d.lid.frequency.setValueAtTime(next.lid, now);
      fade(d, 1, next.level, now, 0.08);
      const s16 = 60 / next.bpm / 4;
      delay.delayTime.setTargetAtTime(Math.min(1.4, s16 * next.echo), now, 0.02);
      // a station has been playing all along: join it at the top of the bar it has reached
      step = (fromBar ?? Math.floor(now / (s16 * 16))) * 16;
      nextT = now + 0.07;
      written = 0;
    },
    schedule(now, until, drive) {
      if (!song) return;
      const s16 = 60 / song.bpm / 4;
      // the clock ran on without us (a hidden tab, a long frame): skip what is past, do not play it late in a heap
      if (nextT < now + 0.01) {
        const miss = Math.ceil((now + 0.03 - nextT) / s16);
        step += miss;
        nextT += miss * s16;
      }
      const sink = decks[on].sink;
      const loop = song.chords.length * 16;
      while (nextT < until) {
        const at = ((step % loop) + loop) % loop;
        info.round = Math.floor(step / loop);
        info.bar = Math.floor(at / 16);
        info.step = at % 16;
        info.chord = song.chords[info.bar];
        info.s16 = s16;
        info.drive = drive;
        info.song = song;
        song.play(sink, nextT + (info.step % 2 === 1 ? song.swing * s16 : 0), info);
        step++;
        written++;
        nextT += s16;
      }
    },
    dispose() {
      for (const d of decks) {
        d.dry.disconnect();
        d.wet.disconnect();
        d.echo.disconnect();
        d.lid.disconnect();
        for (const side of d.sides) side.disconnect();
      }
      room.disconnect();
      roomOut.disconnect();
      delay.disconnect();
      feedback.disconnect();
      delayTone.disconnect();
      delayOut.disconnect();
    },
  };
}
