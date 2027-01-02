/**
 * The store behind every particle system. A particle is written once, when it is born: its start, its speed and its
 * look. The graphics chip works out where it is at any moment from its age, so a living particle costs the processor
 * nothing, and only the newly written ones are sent over each frame.
 */
import * as THREE from "three";

export class Pool {
  readonly data: Float32Array;
  readonly buffer: THREE.InstancedInterleavedBuffer;
  readonly geometry: THREE.InstancedBufferGeometry;
  /** game time at which each slot is free again */
  private readonly dies: Float32Array;
  private cursor = 0;
  private high = 0;
  private limit: number;
  private from = 0;
  private steps = 0;
  private until = -1;
  // kept, so that sending a frame's news allocates nothing
  private readonly rangeA = { start: 0, count: 0 };
  private readonly rangeB = { start: 0, count: 0 };

  constructor(
    readonly max: number,
    readonly stride: number,
    shape: THREE.BufferGeometry,
    names: string[],
  ) {
    this.limit = max;
    this.data = new Float32Array(max * stride);
    this.dies = new Float32Array(max).fill(-1);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, stride, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = shape.index;
    for (const key of Object.keys(shape.attributes)) geo.setAttribute(key, shape.attributes[key]);
    names.forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geo.instanceCount = 0;
    this.geometry = geo;
  }

  /**
   * A slot for a new particle, as the index of its first number. A free one nearby is used first. When there is none a
   * small thing (must false) gives up and gets -1, and an important one takes the oldest slot.
   */
  take(now: number, life: number, must: boolean): number {
    if (this.cursor >= this.limit) this.cursor = 0;
    let slot = this.cursor;
    if (this.dies[slot] > now) {
      let found = -1;
      for (let k = 1; k <= 6; k++) {
        const s = (slot + k) % this.limit;
        if (this.dies[s] <= now) {
          found = s;
          break;
        }
      }
      if (found >= 0) slot = found;
      else if (!must) return -1;
    }
    if (this.steps === 0) this.from = this.cursor;
    this.steps += ((slot - this.cursor + this.limit) % this.limit) + 1;
    this.cursor = slot + 1;
    this.dies[slot] = now + life;
    if (now + life > this.until) this.until = now + life;
    if (slot >= this.high) this.high = slot + 1;
    return slot * this.stride;
  }

  /** Sends what was written and says whether there is anything to draw. */
  flush(now: number): boolean {
    if (this.steps > 0) {
      const b = this.buffer;
      const s = this.stride;
      const end = this.from + this.steps;
      if (this.steps >= this.limit || b.updateRanges.length > 0) {
        // the last news was never drawn: send the lot
        b.updateRanges.length = 0;
        this.rangeA.start = 0;
        this.rangeA.count = this.high * s;
        b.updateRanges.push(this.rangeA);
      } else if (end <= this.limit) {
        this.rangeA.start = this.from * s;
        this.rangeA.count = this.steps * s;
        b.updateRanges.push(this.rangeA);
      } else {
        this.rangeA.start = this.from * s;
        this.rangeA.count = (this.limit - this.from) * s;
        this.rangeB.start = 0;
        this.rangeB.count = (end - this.limit) * s;
        b.updateRanges.push(this.rangeA, this.rangeB);
      }
      b.needsUpdate = true;
      this.steps = 0;
    }
    if (now > this.until) {
      // all gone: start again at the front, so that a quiet moment draws little
      this.cursor = 0;
      this.high = 0;
      this.geometry.instanceCount = 0;
      return false;
    }
    this.geometry.instanceCount = this.high;
    return this.high > 0;
  }

  setLimit(n: number) {
    this.limit = Math.max(8, Math.min(this.max, Math.round(n)));
    // whatever sits above the new limit is let go
    if (this.high > this.limit) this.high = this.limit;
    this.cursor = 0;
    this.from = 0;
    this.steps = 0;
    this.until = -1;
    this.dies.fill(-1);
  }

  live(now: number): number {
    let n = 0;
    for (let i = 0; i < this.high; i++) if (this.dies[i] > now) n++;
    return n;
  }

  dispose() {
    this.geometry.dispose();
  }
}
