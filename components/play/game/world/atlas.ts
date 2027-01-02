/**
 * One big picture that holds every kind of ground: each cell is a 16 m tile seen from above, north up.
 * A cell is drawn a little past its own edge, so that the smaller copies the graphics card makes for far-away
 * ground do not pick up the neighbouring cell.
 */
import * as THREE from "three";
import { canvas2d } from "../draw";
import type { Rng } from "../types";
import { seeded } from "../util";

/** Where a cell sits in the picture: (u0, v0) is its north-west corner, and it runs du east and dv south. */
export interface Cell {
  u0: number;
  v0: number;
  du: number;
  dv: number;
}
export type Ctx = CanvasRenderingContext2D;
/** What a painter gets: a canvas in metres (0..16 each way, to be filled from -EDGE to 16 + EDGE), and stock textures. */
export interface Pen {
  c: Ctx;
  rng: Rng;
  tiles: { grain: HTMLCanvasElement; clouds: HTMLCanvasElement; wear: HTMLCanvasElement };
  /** Draws on a clear sheet, rubs some of it away (wear 0..1), then lays the sheet on the cell: for road paint. */
  layer(draw: (c: Ctx) => void, wear?: number): void;
}
export type Painter = (p: Pen) => void;

const GRID = 8;
/** How far past the cell a painter fills, in metres. */
export const EDGE = 1.3;

/** Noise that repeats at its edges, 0..1: `cells` lumps across at the coarsest, and finer ones added on top. */
export function tileNoise(size: number, cells: number, octaves: number, rng: Rng): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const lattice = new Float32Array(n * n);
    for (let k = 0; k < lattice.length; k++) lattice[k] = rng();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * n;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % n) * n;
      const yb = ((y0 + 1) % n) * n;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * n;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % n;
        const xb = (x0 + 1) % n;
        const top = lattice[ya + xa] + (lattice[ya + xb] - lattice[ya + xa]) * sx;
        const bottom = lattice[yb + xa] + (lattice[yb + xb] - lattice[yb + xa]) * sx;
        out[y * size + x] += (top + (bottom - top) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let k = 0; k < out.length; k++) out[k] /= total;
  return out;
}

function grey(size: number, value: (k: number) => number, alpha?: (k: number) => number) {
  const [canvas, c] = canvas2d(size, size);
  const image = c.createImageData(size, size);
  for (let k = 0; k < size * size; k++) {
    const v = Math.max(0, Math.min(255, Math.round(value(k) * 255)));
    image.data[k * 4] = image.data[k * 4 + 1] = image.data[k * 4 + 2] = v;
    image.data[k * 4 + 3] = alpha ? Math.round(alpha(k) * 255) : 255;
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

export interface Atlas {
  readonly canvas: HTMLCanvasElement;
  /** Paints a cell (once: the same name gives the same cell again) and says where it is. */
  add(name: string, paint: Painter): Cell;
  get(name: string): Cell;
  /** The texture, made when every cell has been painted. */
  finish(anisotropy: number): THREE.CanvasTexture;
  readonly used: number;
}

export function createAtlas(size: number): Atlas {
  const [canvas, c] = canvas2d(size, size);
  const pitch = size / GRID;
  const margin = pitch / 16;
  const inner = pitch - margin * 2;
  const scale = inner / 16;
  const [sheet, sc] = canvas2d(pitch, pitch);
  const rng = seeded(90210);
  const clouds = tileNoise(256, 4, 5, rng);
  const blobs = tileNoise(256, 8, 4, rng);
  const tiles = {
    grain: grey(128, () => 0.5 + (rng() - 0.5) * 0.5),
    clouds: grey(256, (k) => 0.5 + (clouds[k] - 0.5) * 1.5),
    // where paint has worn away: patches, and pin holes everywhere
    wear: grey(
      256,
      () => 0,
      (k) => Math.min(1, Math.max(0, (blobs[k] - 0.52) * 5) + (rng() < 0.1 ? 0.7 : 0)),
    ),
  };
  const cells = new Map<string, Cell>();
  c.fillStyle = "#3a3d46";
  c.fillRect(0, 0, size, size);

  const add = (name: string, paint: Painter): Cell => {
    const have = cells.get(name);
    if (have) return have;
    // when the picture is full the first cell stands in: wrong, but it never breaks
    const slot = Math.min(cells.size, GRID * GRID - 1);
    const ox = (slot % GRID) * pitch;
    const oy = Math.floor(slot / GRID) * pitch;
    const cell: Cell = { u0: (ox + margin) / size, v0: 1 - (oy + margin) / size, du: inner / size, dv: inner / size };
    cells.set(name, cell);
    let seed = 7;
    for (let k = 0; k < name.length; k++) seed = (seed * 31 + name.charCodeAt(k)) | 0;
    const pen: Pen = {
      c,
      rng: seeded(seed),
      tiles,
      layer(draw, wear = 0) {
        sc.setTransform(1, 0, 0, 1, 0, 0);
        sc.globalCompositeOperation = "source-over";
        sc.globalAlpha = 1;
        sc.clearRect(0, 0, pitch, pitch);
        sc.setTransform(scale, 0, 0, scale, margin, margin);
        sc.save();
        draw(sc);
        sc.restore();
        if (wear > 0) {
          const pattern = sc.createPattern(tiles.wear, "repeat");
          if (pattern) {
            pattern.setTransform(new DOMMatrix().scaleSelf(4 / tiles.wear.width));
            sc.globalCompositeOperation = "destination-out";
            sc.globalAlpha = wear;
            sc.fillStyle = pattern;
            sc.fillRect(-EDGE, -EDGE, 16 + EDGE * 2, 16 + EDGE * 2);
          }
        }
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(sheet, ox, oy);
        c.restore();
      },
    };
    c.save();
    c.beginPath();
    c.rect(ox, oy, pitch, pitch);
    c.clip();
    c.clearRect(ox, oy, pitch, pitch);
    c.translate(ox + margin, oy + margin);
    c.scale(scale, scale);
    try {
      paint(pen);
    } catch {
      // a cell that failed to paint stays empty: the ground is still there
    }
    c.restore();
    return cell;
  };

  return {
    canvas,
    add,
    get(name) {
      const cell = cells.get(name);
      if (cell) return cell;
      return cells.values().next().value ?? { u0: 0, v0: 1, du: 1 / GRID, dv: 1 / GRID };
    },
    finish(anisotropy) {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = anisotropy;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      // cut-outs keep clean edges only when the colour is stored already multiplied by its alpha
      texture.premultiplyAlpha = true;
      texture.needsUpdate = true;
      return texture;
    },
    get used() {
      return cells.size;
    },
  };
}

/** A texture of plain noise that repeats: fine grain in red, lumps in green, wide patches in blue. Laid over the ground in world space. */
export function detailTexture(): THREE.DataTexture {
  const size = 256;
  const rng = seeded(4711);
  const fine = tileNoise(size, 64, 2, rng);
  const lumps = tileNoise(size, 8, 4, rng);
  const wide = tileNoise(size, 3, 4, rng);
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    data[k * 4] = Math.round(Math.min(1, Math.max(0, 0.5 + (fine[k] - 0.5) * 1.6 + (rng() - 0.5) * 0.35)) * 255);
    data[k * 4 + 1] = Math.round(Math.min(1, Math.max(0, 0.5 + (lumps[k] - 0.5) * 1.8)) * 255);
    data[k * 4 + 2] = Math.round(Math.min(1, Math.max(0, 0.5 + (wide[k] - 0.5) * 2.2)) * 255);
    data[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
