/**
 * The mixing desk: where every sound ends up and how loud it may get.
 *
 *   music ─────────────────────────┐
 *   world (engines, weather, hits) ┼─ sfx ─┬─ master ─ rumble cut ─ compressor ─ soft ceiling ─ out
 *   flat  (menus, chimes, stings) ─┘       │
 *   room  (a short echo of the street) ────┘
 *
 * It is built the same way on a live context and on an offline one, so what is measured is what is heard.
 */
import { createKit, impulse, type Ctx, type Kit } from "./kit";

export interface Graph {
  kit: Kit;
  /** the player's volume settings */
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  /** sounds that belong to the world: silent while the game is paused, lowered under menus */
  world: GainNode;
  /** sounds that belong to the screen: always heard */
  flat: GainNode;
  /** a send into the street's echo, or null where the device is too weak to afford it */
  room: AudioNode | null;
  /** the last node before the speakers: taps go here */
  out: AudioNode;
  dispose(): void;
}

/** Straight up to half scale, then bending over so that nothing can ever reach full scale. */
function ceiling() {
  const n = 4097;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // the shaper sees the signal at half size, so the curve covers twice full scale
    const y = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(y);
    curve[i] = Math.sign(y) * (a <= 0.5 ? a : 0.5 + 0.45 * Math.tanh((a - 0.5) / 0.45));
  }
  return curve;
}

export function buildGraph(ctx: Ctx, opts: { seed?: number; room?: boolean; limit?: number } = {}): Graph {
  const kit = createKit(ctx, opts.seed ?? 90210, opts.limit ?? 40);
  const gain = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const master = gain(0.8);
  const music = gain(0.6);
  const sfx = gain(0.9);
  const world = gain(1);
  const flat = gain(1);
  world.connect(sfx);
  flat.connect(sfx);
  sfx.connect(master);
  music.connect(master);

  // a gentle squeeze: loud moments are pulled in rather than cut off, and quiet ones stay as they are
  const squeeze = ctx.createDynamicsCompressor();
  squeeze.threshold.value = -15;
  squeeze.knee.value = 12;
  squeeze.ratio.value = 3.5;
  squeeze.attack.value = 0.005;
  squeeze.release.value = 0.2;
  const half = gain(0.5);
  const soft = ctx.createWaveShaper();
  soft.curve = ceiling();
  soft.oversample = "2x";
  // a burst of rumble never sits quite on the centre line: what is below hearing is taken out, so that it cannot
  // push the speaker cone to one side or eat the room the squeeze has to work with
  const level = ctx.createBiquadFilter();
  level.type = "highpass";
  level.frequency.value = 24;
  level.Q.value = 0.7;
  master.connect(level).connect(squeeze).connect(half).connect(soft);
  soft.connect(ctx.destination);

  let room: ConvolverNode | null = null;
  let roomOut: GainNode | null = null;
  if (opts.room !== false) {
    room = ctx.createConvolver();
    room.buffer = impulse(ctx, 0.9, kit.rnd, 0.7);
    roomOut = gain(0.5);
    room.connect(roomOut).connect(sfx);
  }

  return {
    kit,
    master,
    music,
    sfx,
    world,
    flat,
    room,
    out: soft,
    dispose() {
      for (const n of [master, music, sfx, world, flat, level, squeeze, half, soft, room, roomOut]) n?.disconnect();
    },
  };
}
