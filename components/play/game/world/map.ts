/** The map of the whole city from above, north up: the small map on the HUD and the big one both draw from this picture. */
import { HALF, N } from "../city";
import { TILE } from "../config";
import { canvas2d } from "../draw";
import { DIRS, hash, type Plan } from "./plan";

/** Pixels to the metre: the picture is 1920 across. */
export const MAP_SCALE = 1.5;

const mix = (a: string, b: string, t: number) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => Math.round(((pa >> shift) & 255) + (((pb >> shift) & 255) - ((pa >> shift) & 255)) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

export function drawCityMap(plan: Plan): HTMLCanvasElement {
  const size = Math.round(N * TILE * MAP_SCALE);
  const [canvas, c] = canvas2d(size, size);
  const T = TILE * MAP_SCALE;
  const px = (metres: number) => (metres + HALF) * MAP_SCALE;
  const city = plan.city;

  // the sea: deep, with a soft light band of shallows all round the land
  const sea = c.createLinearGradient(0, 0, size, size);
  sea.addColorStop(0, "#0b2b4d");
  sea.addColorStop(1, "#082038");
  c.fillStyle = sea;
  c.fillRect(0, 0, size, size);
  const eachLand = (draw: (i: number, j: number) => void) => {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (plan.kind(i, j) !== "water") draw(i, j);
  };
  c.save();
  c.shadowColor = "#1d6f9c";
  c.shadowBlur = 38;
  c.fillStyle = "#1d6f9c";
  eachLand((i, j) => c.fillRect(i * T, j * T, T, T));
  c.shadowColor = "#3fb6c9";
  c.shadowBlur = 12;
  eachLand((i, j) => c.fillRect(i * T, j * T, T, T));
  c.restore();
  // fine wave marks on the open water
  c.strokeStyle = "rgba(120,190,230,0.1)";
  c.lineWidth = 1.5;
  for (let k = 0; k < 520; k++) {
    const x = hash(k, 1, 40) * size;
    const y = hash(k, 2, 40) * size;
    if (plan.kind(Math.floor(x / T), Math.floor(y / T)) !== "water") continue;
    c.beginPath();
    c.moveTo(x - 7, y);
    c.quadraticCurveTo(x - 3.5, y - 3, x, y);
    c.quadraticCurveTo(x + 3.5, y + 3, x + 7, y);
    c.stroke();
  }

  const BASE = "#1a2036";
  const ground: Record<string, string> = {
    lot: BASE,
    road: "#2b3352",
    bridge: "#2b3352",
    park: "#1f7048",
    plaza: "#3f4666",
    sand: "#d3b878",
    dock: "#3a4152",
    rail: BASE,
  };
  eachLand((i, j) => {
    const kind = plan.kind(i, j);
    if (kind === "bridge") return;
    c.fillStyle = plan.pier(i, j) ? "#8a6a4a" : j <= 13 && kind === "plaza" ? "#343b58" : ground[kind];
    c.fillRect(i * T - 0.5, j * T - 0.5, T + 1, T + 1);
    if (kind === "park") {
      // a scatter of darker and lighter green
      for (let k = 0; k < 5; k++) {
        c.fillStyle = hash(i * 7 + k, j, 41) < 0.5 ? "rgba(10,60,36,0.45)" : "rgba(90,180,110,0.2)";
        c.beginPath();
        c.arc(i * T + hash(i, j, 42 + k) * T, j * T + hash(j, i, 52 + k) * T, 2 + hash(i, j, 62 + k) * 3.5, 0, Math.PI * 2);
        c.fill();
      }
    } else if (kind === "dock") {
      c.strokeStyle = "rgba(255,200,60,0.16)";
      c.lineWidth = 1;
      c.strokeRect(i * T + 3, j * T + 3, T - 6, T - 6);
    }
  });
  // a bright rim where land meets water, so the coast reads at any zoom
  c.strokeStyle = "rgba(210,235,255,0.55)";
  c.lineWidth = 1.5;
  c.beginPath();
  eachLand((i, j) => {
    if (plan.kind(i, j) === "bridge") return;
    DIRS.forEach(([di, dj], d) => {
      const other = plan.kind(i + di, j + dj);
      if (other !== "water") return;
      const x0 = i * T;
      const y0 = j * T;
      // the two ends of that side of the tile
      const [ax, ay, bx, by] = d === 0 ? [0, 0, T, 0] : d === 1 ? [T, 0, T, T] : d === 2 ? [0, T, T, T] : [0, 0, 0, T];
      c.moveTo(x0 + ax, y0 + ay);
      c.lineTo(x0 + bx, y0 + by);
    });
  });
  c.stroke();

  // blocks of building land, in the colour of their district; landmarks brighter, with a white edge
  const rounded = (x: number, y: number, w: number, h: number, r: number) => {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  };
  for (const lot of city.lots) {
    if (lot.kind !== "building" && lot.kind !== "special") continue;
    const tint = city.districts.find((d) => d.id === lot.district)?.color ?? "#8899aa";
    const inset = 2.5 * MAP_SCALE;
    const x = px(lot.x0) + inset;
    const y = px(lot.z0) + inset;
    const w = (lot.x1 - lot.x0) * MAP_SCALE - inset * 2;
    const h = (lot.z1 - lot.z0) * MAP_SCALE - inset * 2;
    rounded(x, y, w, h, 4);
    c.fillStyle = mix(BASE, tint, lot.kind === "special" ? 0.78 : 0.36);
    c.fill();
    c.lineWidth = lot.kind === "special" ? 2.5 : 1;
    c.strokeStyle = lot.kind === "special" ? "#ffffff" : mix(BASE, tint, 0.62);
    c.stroke();
    if (lot.kind === "special") {
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(x + w / 2, y + h / 2, 3.2, 0, Math.PI * 2);
      c.fill();
    }
  }

  // park paths and the mosaics, faintly
  c.strokeStyle = "rgba(230,215,170,0.55)";
  c.lineWidth = 3;
  const line = (ax: number, az: number, bx: number, bz: number) => {
    c.beginPath();
    c.moveTo(px(ax), px(az));
    c.lineTo(px(bx), px(bz));
    c.stroke();
  };
  const ring = (x: number, z: number, rx: number, rz: number) => {
    c.beginPath();
    c.ellipse(px(x), px(z), rx * MAP_SCALE, rz * MAP_SCALE, 0, 0, Math.PI * 2);
    c.stroke();
  };
  line(-127, -64, 31, -64);
  line(-48, -95, -48, -33);
  ring(-48, -64, 62, 23);
  ring(-368, -184, 50, 40);
  line(-447, -184, -418, -184);
  line(-318, -184, -305, -184);
  line(-368, -255, -368, -224);
  line(-368, -144, -368, -113);
  line(-286, -14, -226, 46);
  line(-226, -14, -286, 46);

  // streets: the carriageway over the pavement, the ring road wider and brighter, the track in its own colours
  const streets = (pass: 0 | 1) => {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        if (!plan.isRoad(i, j)) continue;
        const bridge = plan.kind(i, j) === "bridge";
        const track = plan.circuit(i, j);
        const fast = plan.ring(i, j);
        const half = ((track ? 6 : 5) + (pass === 0 ? (bridge ? 3 : 1.6) : 0)) * MAP_SCALE;
        const cx = i * T + T / 2;
        const cy = j * T + T / 2;
        if (pass === 0) c.fillStyle = bridge ? "#c9d4f5" : track ? "#ffb800" : "#141a2c";
        else c.fillStyle = bridge ? "#8f9bc8" : track ? "#3a3f55" : fast ? "#8793c4" : "#68739e";
        c.fillRect(cx - half, cy - half, half * 2, half * 2);
        const m = plan.mask(i, j);
        DIRS.forEach(([di, dj], d) => {
          if (!(m & (1 << d))) return;
          const reach = T / 2 + 0.5;
          if (di) c.fillRect(di > 0 ? cx : cx - reach, cy - half, reach, half * 2);
          else c.fillRect(cx - half, dj > 0 ? cy : cy - reach, half * 2, reach);
        });
      }
    }
  };
  streets(0);
  streets(1);
  // the middle line of the ring road
  c.strokeStyle = "rgba(255,210,90,0.8)";
  c.lineWidth = 1.2;
  c.beginPath();
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!plan.ring(i, j)) continue;
      const m = plan.mask(i, j);
      const cx = i * T + T / 2;
      const cy = j * T + T / 2;
      DIRS.forEach(([di, dj], d) => {
        if (!(m & (1 << d)) || !plan.ring(i + di, j + dj)) return;
        c.moveTo(cx, cy);
        c.lineTo(cx + (di * T) / 2, cy + (dj * T) / 2);
      });
    }
  }
  c.stroke();

  // the jumps: a small arrow pointing the way to take them
  for (const r of city.ramps) {
    c.save();
    c.translate(px(r.x + (Math.sin(r.heading) * r.length) / 2), px(r.z + (Math.cos(r.heading) * r.length) / 2));
    c.rotate(-r.heading + Math.PI);
    c.fillStyle = "#ffb800";
    c.strokeStyle = "#141a2c";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(6, 6);
    c.lineTo(0, 2.5);
    c.lineTo(-6, 6);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }
  return canvas;
}
