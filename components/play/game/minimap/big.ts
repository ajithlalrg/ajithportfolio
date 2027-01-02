/** The big map: the whole island, north up. Drag, wheel, pinch, keys and a gamepad move it; a tap sets a waypoint. */
import { PALETTE, WORDS } from "../config";
import type { Blip, BlipIcon, Game, Vec2 } from "../types";
import { clamp, damp } from "../util";
import { createSheet, ICON_ORDER, ICONS, type Sheet } from "./icons";
import { drawArea, drawKit, join, joinRoute, onUnit, strokeRoute, type Picture } from "./shared";

type C = CanvasRenderingContext2D;

/** How near the map can be looked at, in page pixels to the metre. */
const CLOSEST = 2.6;
/** From here the names of landmarks are written, and from here the names of things the legend already explains. */
const NAMES_AT = 0.72;
const ALL_AT = 1.25;
/** One press of a direction moves the map this far, in page pixels. */
const STEP = 64;
/** Pixels a finger or the mouse may wander and still have tapped. */
const SLOP = 6;

export interface Big {
  draw(dt: number, time: number): void;
  pick(x: number, y: number): Vec2 | null;
  faces(display: string, text: string): void;
  /** Gives the canvas back as it was. */
  release(): void;
}

interface Place {
  name: string;
  color: string;
  x: number;
  z: number;
  n: number;
  /** metres the name is moved to keep clear of icons: now, and where it is going */
  dx: number;
  dz: number;
  toX: number;
  toZ: number;
}

export function createBig(g: Game, canvas: HTMLCanvasElement, picture: Picture): Big {
  const c = canvas.getContext("2d", { alpha: false });
  const offs: (() => void)[] = [];
  let display = "system-ui";
  let text = "system-ui";
  let w = 0;
  let h = 0;
  /** drawing pixels per pixel of the page */
  let u = 1;
  /** sizes follow the screen a little: 1 on a laptop, less on a phone */
  let e = 1;
  let sheet: Sheet | null = null;
  /** the icons' size in drawing pixels when the map is near, and now: seen from far they are smaller, so they hide less */
  let full = 24;
  let icon = 24;

  /* ------------------------------------------------------ what is on the land */

  const world = g.world;
  const land = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const districts: Place[] = [];
  {
    const byId = new Map<string, Place>();
    for (const d of world.districts) byId.set(d.id, { name: d.name.toUpperCase(), color: d.color, x: 0, z: 0, n: 0, dx: 0, dz: 0, toX: 0, toZ: 0 });
    const B = world.bounds;
    for (let z = B.minZ + 8; z < B.maxZ; z += 16) {
      for (let x = B.minX + 8; x < B.maxX; x += 16) {
        if (world.isWater(x, z)) continue;
        land.minX = Math.min(land.minX, x - 8);
        land.maxX = Math.max(land.maxX, x + 8);
        land.minZ = Math.min(land.minZ, z - 8);
        land.maxZ = Math.max(land.maxZ, z + 8);
        const kind = world.tile(x, z);
        // the name belongs over the streets and houses, not over the grass and sand round them
        if (kind !== "road" && kind !== "lot" && kind !== "plaza") continue;
        const d = byId.get(world.districtAt(x, z).id);
        if (!d) continue;
        d.x += x;
        d.z += z;
        d.n++;
      }
    }
    for (const d of byId.values()) {
      if (!d.n) continue;
      d.x /= d.n;
      d.z /= d.n;
      districts.push(d);
    }
    if (!(land.maxX > land.minX)) Object.assign(land, B);
  }
  const landmarks: Place[] = [];
  for (const lot of world.lots) {
    const at = lot.special ? world.pois.find((p) => p.id === lot.special) : undefined;
    // the plan's own name for this one is not the game's word for it
    if (at) landmarks.push({ name: at.id === "police" ? WORDS.police : at.label, color: "", x: (lot.x0 + lot.x1) / 2, z: (lot.z0 + lot.z1) / 2, n: 0, dx: 0, dz: 0, toX: 0, toZ: 0 });
  }

  /* --------------------------------------------------------------- the view */

  /** the world under the middle of the free part of the canvas, and metres per drawing pixel: now, and where they are going */
  let cx = 0;
  let cz = 0;
  let k = 1;
  let toX = 0;
  let toZ = 0;
  let toK = 1;
  let fitK = 1;
  /** the middle of the part the legend leaves free */
  let midX = 0;
  let midY = 0;
  const legend = { x: 0, y: 0, w: 0, h: 0, cols: 1, row: 20, under: false };
  const shown: BlipIcon[] = [];
  const counts = new Map<BlipIcon, number>();

  let placed = false;
  const sx = (x: number) => midX + (x - cx) / k;
  const sy = (z: number) => midY + (z - cz) / k;
  const hold = () => {
    toK = clamp(toK, 1 / (CLOSEST * u), fitK * 1.15);
    toX = clamp(toX, land.minX, land.maxX);
    toZ = clamp(toZ, land.minZ, land.maxZ);
    if (placed) helped = true;
  };
  /** Zooms to nk keeping what lies under (x, y) where it is. */
  const zoomAt = (x: number, y: number, nk: number) => {
    const before = toK;
    toK = nk;
    hold();
    toX += (x - midX) * (before - toK);
    toZ += (y - midY) * (before - toK);
    hold();
  };
  const settle = () => {
    cx = toX;
    cz = toZ;
    k = toK;
  };

  const measure = () => {
    const first = !placed;
    w = canvas.width;
    h = canvas.height;
    u = canvas.clientWidth > 0 ? w / canvas.clientWidth : 1;
    e = clamp(Math.min(w / u / 1180, h / u / 560), 0.86, 1.5);
    icon = full = 24 * e * u;
    sheet?.free();
    sheet = createSheet(full);
    layout();
    const pad = 22 * e * u;
    const freeW = legend.under ? w - pad * 2 : w - legend.x - legend.w - pad * 2;
    const freeH = (legend.under ? legend.y : h) - pad * 2;
    midX = w - pad - freeW / 2;
    midY = pad + freeH / 2;
    fitK = Math.max((land.maxX - land.minX) / Math.max(40, freeW), (land.maxZ - land.minZ) / Math.max(40, freeH));
    if (first) {
      // the whole island; a gamepad has no wheel, so it starts nearer, over Kit
      const near = g.input.device === "gamepad";
      toK = near ? fitK * 0.5 : fitK;
      toX = near ? g.ui.fast.x : (land.minX + land.maxX) / 2;
      toZ = near ? g.ui.fast.z : (land.minZ + land.maxZ) / 2;
      hold();
      settle();
      // it opens with a short push in
      k = toK * 1.12;
      placed = true;
    } else {
      const was = helped;
      hold();
      helped = was;
    }
  };
  /** The legend names what is on the map now. It stands on the left, or along the bottom where the screen is narrow. */
  const layout = () => {
    counts.clear();
    for (const b of g.blips.all) if (!plain(b)) counts.set(b.icon, (counts.get(b.icon) ?? 0) + 1);
    if (g.heat.units.length) counts.set("police", (counts.get("police") ?? 0) + g.heat.units.length);
    shown.length = 0;
    for (const i of ICON_ORDER) if (counts.has(i)) shown.push(i);
    const s = e * u;
    const m = 14 * u;
    const n = shown.length + 1;
    legend.under = w < 560 * u;
    if (legend.under) {
      legend.cols = Math.max(1, Math.floor((w - m * 2) / (150 * s)));
      legend.row = 20 * s;
      legend.w = w - m * 2;
      legend.h = Math.ceil(n / legend.cols) * legend.row + 14 * s;
      legend.x = m;
      legend.y = h - legend.h - 50 * s;
    } else {
      legend.cols = 1;
      legend.row = clamp((h - m * 2 - 52 * s) / n, 14 * s, 25 * s);
      legend.w = 176 * s;
      legend.h = n * legend.row + 52 * s;
      legend.x = m;
      // below the corner that the frame cuts off
      legend.y = Math.min(h - m - legend.h, m + 16 * u);
    }
  };

  /* -------------------------------------------------- waypoints and pointing */

  /** the pointer over the canvas, or -1 */
  let overX = -1;
  let overY = -1;
  let hovered: Blip | null = null;
  /** aiming with the crosshair: keys or a gamepad moved the map last */
  let aim = false;
  /** how clearly the line of help is drawn: it goes once the map has been moved */
  let help = 1;
  let helped = false;

  const onLegend = (x: number, y: number) => x >= legend.x && x <= legend.x + legend.w && y >= legend.y && y <= legend.y + legend.h;
  /** Blips without an icon here: a search area is only its circle, and Traffic Control's cars are drawn as arrows. */
  const plain = (b: Blip) => b.icon === "police" && (Boolean(b.radius) || onUnit(g, b));
  const lift = (b: Blip) => (b.icon === "waypoint" ? icon * 0.56 : 0);
  /** The blip under a point of the canvas: the nearest one within an icon's width. */
  const blipAt = (x: number, y: number): Blip | null => {
    let best: Blip | null = null;
    let least = Infinity;
    for (const b of g.blips.all) {
      if (plain(b)) continue;
      const d = Math.hypot(sx(b.x) - x, sy(b.z) - lift(b) - y);
      const r = icon * 0.62 * (ICONS[b.icon]?.size ?? 1);
      if (d > r) continue;
      // a waypoint lies on top of what it points at
      const score = b.icon === "waypoint" ? -1 : d;
      if (score < least) {
        least = score;
        best = b;
      }
    }
    return best;
  };
  const pick = (x: number, y: number): Vec2 | null => {
    if (!w || !(x >= 0 && y >= 0 && x <= w && y <= h)) return null;
    const on = blipAt(x, y);
    if (on) return { x: on.x, z: on.z };
    const B = world.bounds;
    const px = cx + (x - midX) * k;
    const pz = cz + (y - midY) * k;
    // out on the open sea there is nowhere to go: a waypoint pushed back to the edge would stand far from the finger
    return px < B.minX || px > B.maxX || pz < B.minZ || pz > B.maxZ ? null : { x: px, z: pz };
  };
  /** Pointing at the waypoint that is there takes it away. */
  const unset = (x: number, y: number) => {
    if (blipAt(x, y)?.icon !== "waypoint") return false;
    g.nav.set(null);
    return true;
  };
  const confirm = () => {
    // the first press only shows where the crosshair is
    if (!aim) {
      aim = true;
      return;
    }
    if (unset(midX, midY)) return;
    const at = pick(midX, midY);
    if (at) g.nav.set(at, "Waypoint");
  };

  /* ---------------------------------------------------------------- controls */

  const listen = <K extends keyof HTMLElementEventMap>(type: K, fn: (ev: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
    canvas.addEventListener(type, fn, options);
    offs.push(() => canvas.removeEventListener(type, fn, options));
  };
  /** An event's place in drawing pixels, without the cost of a new object each time. */
  const at = { x: 0, y: 0 };
  const locate = (ev: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    at.x = ((ev.clientX - r.left) / Math.max(1, r.width)) * canvas.width;
    at.y = ((ev.clientY - r.top) / Math.max(1, r.height)) * canvas.height;
    return at;
  };

  const fingers = new Map<number, { x: number; y: number }>();
  let wandered = 0;
  let swallow = false;
  let glideX = 0;
  let glideZ = 0;
  let movedAt = 0;
  listen("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const p = locate(ev);
    if (!fingers.size) {
      wandered = 0;
      swallow = false;
    } else swallow = true;
    fingers.set(ev.pointerId, { x: p.x, y: p.y });
    glideX = glideZ = 0;
    aim = false;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // a pointer that is already gone: it just cannot be followed outside the canvas
    }
  });
  listen("pointermove", (ev) => {
    const p = locate(ev);
    if (ev.pointerType === "mouse") {
      overX = p.x;
      overY = p.y;
      aim = false;
    }
    const f = fingers.get(ev.pointerId);
    if (!f) return;
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    wandered += Math.hypot(dx, dy);
    if (wandered > SLOP * u) swallow = true;
    if (!swallow) return;
    if (fingers.size === 2) {
      // the other finger stays where it is: the map turns about it in size, and moves by half of this one's step
      let ox = f.x;
      let oy = f.y;
      for (const o of fingers.values()) {
        if (o === f) continue;
        ox = o.x;
        oy = o.y;
      }
      const was = Math.max(20, Math.hypot(f.x - ox, f.y - oy));
      const is = Math.max(20, Math.hypot(p.x - ox, p.y - oy));
      zoomAt((f.x + ox) / 2, (f.y + oy) / 2, (toK * was) / is);
      toX -= (dx / 2) * toK;
      toZ -= (dy / 2) * toK;
    } else {
      toX -= dx * toK;
      toZ -= dy * toK;
      const now = performance.now();
      const dt = Math.max(0.008, (now - movedAt) / 1000);
      movedAt = now;
      glideX = glideX * 0.6 - ((dx * toK) / dt) * 0.4;
      glideZ = glideZ * 0.6 - ((dy * toK) / dt) * 0.4;
    }
    f.x = p.x;
    f.y = p.y;
    hold();
    settle();
    canvas.style.cursor = "grabbing";
  });
  const lifted = (ev: PointerEvent) => {
    if (!fingers.delete(ev.pointerId)) return;
    canvas.style.cursor = "";
    // let go while moving: it slides on a little
    if (!fingers.size && swallow && performance.now() - movedAt < 60) {
      const most = 420 * u * toK;
      toX += clamp(glideX * 0.14, -most, most);
      toZ += clamp(glideZ * 0.14, -most, most);
      hold();
    }
  };
  listen("pointerup", lifted);
  listen("pointercancel", lifted);
  listen("pointerleave", () => {
    overX = overY = -1;
  });
  listen(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const p = locate(ev);
      const lines = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      // a pinch on a trackpad arrives as a wheel with ctrl held, in much smaller steps
      const by = clamp(ev.deltaY * lines * (ev.ctrlKey ? 0.01 : 0.0016), -0.5, 0.5);
      zoomAt(p.x, p.y, toK * Math.exp(by));
    },
    { passive: false },
  );

  let confirmedAt = -1e9;
  listen("click", (ev) => {
    // a click that no pointer made is the menu pressing what has the focus (a gamepad's button): that means the crosshair
    if (ev.detail === 0 && ev.clientX === 0 && ev.clientY === 0) {
      ev.stopPropagation();
      if (performance.now() - confirmedAt > 120) confirm();
      return;
    }
    const p = locate(ev);
    // the end of a drag is no tap, and the legend is no place to drive to
    if (swallow || onLegend(p.x, p.y) || unset(p.x, p.y)) ev.stopPropagation();
  });

  /* Keys while the map has the focus: held, they move it smoothly. Everything else (M, Escape, Tab) goes on to the game. */
  const held = new Set<string>();
  const KEYS: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    KeyW: [0, -1],
    KeyS: [0, 1],
    KeyA: [-1, 0],
    KeyD: [1, 0],
  };
  const ZOOMS: Record<string, number> = { Equal: 0.75, NumpadAdd: 0.75, Minus: 1 / 0.75, NumpadSubtract: 1 / 0.75 };
  listen("keydown", (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (KEYS[ev.code]) {
      held.add(ev.code);
      aim = true;
    } else if (ZOOMS[ev.code]) zoomAt(midX, midY, toK * ZOOMS[ev.code]);
    else if (ev.key === "Enter") {
      if (!ev.repeat) confirm();
    } else {
      // the game holds on to Tab, but here it has to lead on to the buttons
      if (ev.key === "Tab") ev.stopPropagation();
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
  });
  listen("keyup", (ev) => void held.delete(ev.code));
  listen("blur", () => held.clear());

  const focused = () => document.activeElement === canvas;
  offs.push(
    g.events.on("ui:action", ({ action }) => {
      if (!focused()) return;
      const x = action === "left" ? -1 : action === "right" ? 1 : 0;
      const z = action === "up" ? -1 : action === "down" ? 1 : 0;
      if (x || z) {
        aim = true;
        toX += x * STEP * u * toK;
        toZ += z * STEP * u * toK;
        hold();
        // the menu takes the same press as a step to its next button: the map keeps the focus
        queueMicrotask(() => canvas.isConnected && canvas.focus({ preventScroll: true }));
      } else if (action === "confirm") {
        confirmedAt = performance.now();
        confirm();
      }
    }),
  );

  // the map takes the keys when it opens; a screen reader is told what it is, since something with the focus must not be hidden from it
  const were = ["tabindex", "role", "aria-label", "aria-hidden"].map((name) => [name, canvas.getAttribute(name)] as const);
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", "City map. Arrow keys move it, plus and minus zoom, Enter sets a waypoint at the middle.");
  canvas.removeAttribute("aria-hidden");
  canvas.style.touchAction = "none";
  canvas.style.outline = "none";
  canvas.focus({ preventScroll: true });
  aim = g.input.device === "gamepad";

  /* ----------------------------------------------------------------- drawing */

  const widths = new Map<string, number>();
  const wide = (c2: C, s: string) => {
    const key = `${c2.font}|${s}`;
    let v = widths.get(key);
    if (v === undefined) widths.set(key, (v = c2.measureText(s).width));
    return v;
  };
  /** Boxes already taken by names and important icons this frame: left, top, right, bottom, one after another. */
  const taken: number[] = [];
  let used = 0;
  const free = (l: number, t: number, r: number, b: number) => {
    for (let i = 0; i < used; i += 4) if (l < taken[i + 2] && r > taken[i] && t < taken[i + 3] && b > taken[i + 1]) return false;
    return true;
  };
  const take = (l: number, t: number, r: number, b: number) => {
    taken[used++] = l;
    taken[used++] = t;
    taken[used++] = r;
    taken[used++] = b;
  };
  const plate = (c2: C, x: number, y: number, pw: number, ph: number, cut: number) => {
    c2.beginPath();
    c2.moveTo(x + cut, y);
    c2.lineTo(x + pw, y);
    c2.lineTo(x + pw, y + ph - cut);
    c2.lineTo(x + pw - cut, y + ph);
    c2.lineTo(x, y + ph);
    c2.lineTo(x, y + cut);
    c2.closePath();
  };
  /** A name beside a point: right of it, or left, below or above, wherever there is room. force: shown even when there is none. */
  const name = (c2: C, s: string, x: number, y: number, r: number, color: string, force: boolean) => {
    const size = 12.5 * e * u;
    c2.font = `700 ${size}px ${text}`;
    const pad = 5 * e * u;
    const tw = wide(c2, s) + pad * 2;
    const th = size * 1.5;
    const gap = r + 2 * u;
    for (let side = 0; side < 4; side++) {
      const l = side === 0 ? x + gap : side === 1 ? x - gap - tw : x - tw / 2;
      const t = side === 2 ? y + gap : side === 3 ? y - gap - th : y - th / 2;
      const fits = l > 2 && t > 2 && l + tw < w - 2 && t + th < h - 2 && free(l, t, l + tw, t + th);
      if (!fits && !(force && side === 3)) continue;
      const fl = fits ? l : clamp(l, 2, w - tw - 2);
      const ft = fits ? t : clamp(t, 2, h - th - 2);
      take(fl, ft, fl + tw, ft + th);
      plate(c2, fl, ft, tw, th, 4 * e * u);
      c2.fillStyle = "rgba(10,13,28,0.88)";
      c2.fill();
      c2.fillStyle = color;
      c2.fillRect(fl, ft + th - 1.6 * u, tw - 4 * e * u, 1.6 * u);
      c2.fillStyle = PALETTE.paper;
      c2.textAlign = "left";
      c2.textBaseline = "middle";
      c2.fillText(s, fl + pad, ft + th * 0.5);
      return;
    }
  };

  /** the way from Kit to the waypoint: the GPS stands still while the map is open, so a new one is worked out here */
  let route: Vec2[] = [];
  let routeX = NaN;
  let routeZ = NaN;
  let metres = "";
  const findRoute = () => {
    const dest = g.nav.dest;
    if (!dest) {
      route = [];
      routeX = NaN;
      return;
    }
    if (dest.x === routeX && dest.z === routeZ) return;
    routeX = dest.x;
    routeZ = dest.z;
    const fast = g.ui.fast;
    route = world.roads.route(fast.x, fast.z, dest.x, dest.z);
    let long = Math.hypot(dest.x - fast.x, dest.z - fast.z);
    if (route.length > 1) {
      joinRoute(route, fast.x, fast.z);
      let x = join.x;
      let z = join.z;
      long = Math.hypot(x - fast.x, z - fast.z);
      for (let i = join.next; i <= join.last; i++) {
        long += Math.hypot(route[i].x - x, route[i].z - z);
        x = route[i].x;
        z = route[i].z;
      }
      long += Math.hypot(join.endX - x, join.endZ - z) + Math.hypot(dest.x - join.endX, dest.z - join.endZ);
    }
    metres = long < 1000 ? `${Math.round(long / 10) * 10} m` : `${(long / 1000).toFixed(1)} km`;
  };

  /**
   * Finds each district's name the spot near its middle where it hides the fewest icons. Only asked again when the zoom
   * or the number of things has changed enough, and the names then slide to their new spots.
   */
  let arranged = "";
  const arrange = (size: number) => {
    const key = `${Math.round(Math.log(toK) * 4)} ${g.blips.all.length} ${w} ${display}`;
    if (key === arranged) return;
    const first = arranged === "";
    arranged = key;
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      // in metres: half the name's width and height, with half an icon round it
      const hw = ((wide(c as C, d.name) + icon) / 2) * toK;
      const hh = ((size * 1.3 + icon * 0.8) / 2) * toK;
      let least = Infinity;
      for (let j = -4; j <= 4; j++) {
        for (let l = -2; l <= 2; l++) {
          const x = l * 34;
          const z = j * 32;
          let cost = Math.hypot(x, z) * 0.012;
          for (const b of g.blips.all) if (Math.abs(b.x - d.x - x) < hw && Math.abs(b.z - d.z - z) < hh) cost += important(b) ? 2.5 : 1;
          for (let o = 0; o < i; o++) if (Math.abs(districts[o].x + districts[o].toX - d.x - x) < hw * 2 && Math.abs(districts[o].z + districts[o].toZ - d.z - z) < hh * 1.6) cost += 6;
          if (cost >= least) continue;
          least = cost;
          d.toX = x;
          d.toZ = z;
        }
      }
      if (first) {
        d.dx = d.toX;
        d.dz = d.toZ;
      }
    }
  };

  const title = (b: Blip) => (b.icon === "waypoint" ? metres : (b.label ?? ICONS[b.icon]?.name ?? ""));
  const important = (b: Blip) => (ICONS[b.icon]?.rank ?? 3) === 3;

  const grid = (c2: C) => {
    const cell = 160;
    const B = world.bounds;
    c2.strokeStyle = "rgba(150,210,255,0.11)";
    c2.lineWidth = u;
    c2.beginPath();
    const x0 = Math.ceil((cx - midX * k - B.minX) / cell);
    const x1 = (cx + (w - midX) * k - B.minX) / cell;
    for (let i = x0; i <= x1; i++) {
      const x = Math.round(sx(B.minX + i * cell)) + 0.5;
      c2.moveTo(x, 0);
      c2.lineTo(x, h);
    }
    const z0 = Math.ceil((cz - midY * k - B.minZ) / cell);
    const z1 = (cz + (h - midY) * k - B.minZ) / cell;
    for (let i = z0; i <= z1; i++) {
      const y = Math.round(sy(B.minZ + i * cell)) + 0.5;
      c2.moveTo(0, y);
      c2.lineTo(w, y);
    }
    c2.stroke();
  };

  const drawLegend = (c2: C, time: number) => {
    if (!sheet) return;
    const s = e * u;
    plate(c2, legend.x, legend.y, legend.w, legend.h, 13 * s);
    c2.fillStyle = "rgba(10,13,28,0.86)";
    c2.fill();
    let top = legend.y + 7 * s;
    c2.textAlign = "left";
    c2.textBaseline = "middle";
    if (!legend.under) {
      c2.fillStyle = PALETTE.sun;
      c2.fillRect(legend.x + 13 * s, legend.y, legend.w - 13 * s, 3 * s);
      c2.font = `800 ${13.5 * s}px ${display}`;
      c2.fillText("On the map", legend.x + 16 * s, legend.y + 24 * s);
      top = legend.y + 42 * s;
    }
    const size = Math.min(12.5 * s, legend.row * 0.8);
    const col = legend.w / legend.cols;
    const rows = Math.ceil((shown.length + 1) / legend.cols);
    for (let i = 0; i <= shown.length; i++) {
      const x = legend.x + Math.floor(i / rows) * col + 24 * s;
      const y = top + ((i % rows) + 0.5) * legend.row;
      c2.font = `600 ${size}px ${text}`;
      if (i === 0) {
        drawKit(c2, x, y, 0, legend.row * 0.27, time);
        c2.fillStyle = PALETTE.paper;
        c2.fillText(WORDS.hero, x + 19 * s, y);
        continue;
      }
      const kind = shown[i - 1];
      sheet.icon(c2, kind, undefined, x, y, (legend.row * 0.86) / (full * ICONS[kind].size));
      c2.fillStyle = PALETTE.paper;
      c2.fillText(ICONS[kind].name, x + 19 * s, y);
      const n = counts.get(kind) ?? 1;
      if (n > 1 && !legend.under) {
        c2.textAlign = "right";
        c2.font = `700 ${size}px ${text}`;
        c2.fillStyle = ICONS[kind].color;
        c2.fillText(String(n), legend.x + legend.w - 14 * s, y);
        c2.textAlign = "left";
      }
    }
  };

  /** North, the scale, and what moves the map, in the corner that is left. */
  const drawMargin = (c2: C) => {
    const s = e * u;
    const right = w - 22 * u;
    const ny = 40 * s;
    const nx = right - 8 * s;
    c2.fillStyle = PALETTE.tomato;
    c2.beginPath();
    c2.moveTo(nx, ny - 26 * s);
    c2.lineTo(nx + 9 * s, ny);
    c2.lineTo(nx, ny - 6 * s);
    c2.lineTo(nx - 9 * s, ny);
    c2.closePath();
    c2.fill();
    c2.textAlign = "center";
    c2.textBaseline = "middle";
    c2.font = `800 ${14 * s}px ${display}`;
    c2.fillStyle = PALETTE.paper;
    c2.fillText("N", nx, ny + 11 * s);

    // a round number of metres that is between 60 and 150 page pixels long
    const room = 130 * s * k;
    const m = room >= 500 ? 500 : room >= 200 ? 200 : room >= 100 ? 100 : 50;
    const long = m / k;
    const by = h - 26 * s;
    // the frame cuts this corner off
    const br = w - 44 * u;
    c2.fillStyle = PALETTE.ink;
    c2.fillRect(br - long - 2 * u, by - 2 * u, long + 4 * u, 8 * s + 4 * u);
    for (let i = 0; i < 4; i++) {
      c2.fillStyle = i % 2 ? "#5d6a9a" : PALETTE.paper;
      c2.fillRect(br - long + (i * long) / 4, by, long / 4 + 0.5, 8 * s);
    }
    c2.textAlign = "right";
    c2.font = `700 ${12 * s}px ${text}`;
    c2.lineJoin = "round";
    c2.lineWidth = 3.5 * s;
    c2.strokeStyle = PALETTE.ink;
    c2.strokeText(`${m} m`, br, by - 11 * s);
    c2.fillStyle = PALETTE.paper;
    c2.fillText(`${m} m`, br, by - 11 * s);

    const device = g.input.device;
    const how = device === "touch" ? "Drag to move, pinch to zoom" : device === "gamepad" ? "Move with the stick, A sets a waypoint" : "Drag or arrow keys to move, wheel or + and - to zoom";
    c2.font = `600 ${12 * s}px ${text}`;
    const hx = legend.under ? legend.x : legend.x + legend.w + 16 * s;
    if (help > 0.02 && hx + wide(c2, how) + 20 * s < br - long - 24 * s) {
      c2.globalAlpha = help;
      c2.textAlign = "left";
      plate(c2, hx, by - 9 * s, wide(c2, how) + 20 * s, 25 * s, 6 * s);
      c2.fillStyle = "rgba(10,13,28,0.86)";
      c2.fill();
      c2.fillStyle = PALETTE.paper;
      c2.fillText(how, hx + 10 * s, by + 4 * s);
      c2.globalAlpha = 1;
    }
  };

  const drawBlip = (c2: C, b: Blip, time: number) => {
    if (!sheet || plain(b)) return;
    const x = sx(b.x);
    const y = sy(b.z) - lift(b);
    if (x < -icon || y < -icon || x > w + icon || y > h + icon * 2) return;
    const on = b === hovered;
    if (on || b.icon === "target" || b.icon === "mission") {
      const beat = (time * 0.7) % 1;
      c2.globalAlpha = on ? 0.9 : (1 - beat) * 0.75;
      c2.strokeStyle = on ? "#ffffff" : b.color || ICONS[b.icon].color;
      c2.lineWidth = 2 * u;
      c2.beginPath();
      c2.arc(x, y, icon * (on ? 0.82 : 0.5 + beat * 0.6), 0, Math.PI * 2);
      c2.stroke();
      c2.globalAlpha = 1;
    }
    sheet.icon(c2, b.icon, b.color, x, y, ((on ? 1.18 : 1) * icon) / full);
  };

  return {
    pick,
    faces(d, t) {
      display = d;
      text = t;
      widths.clear();
    },
    release() {
      for (const off of offs) off();
      offs.length = 0;
      fingers.clear();
      held.clear();
      for (const [key, was] of were) {
        if (was === null) canvas.removeAttribute(key);
        else canvas.setAttribute(key, was);
      }
      canvas.style.touchAction = canvas.style.outline = canvas.style.cursor = "";
      sheet?.free();
      sheet = null;
    },
    draw(dt, time) {
      if (!c || canvas.width < 8 || canvas.height < 8) return;
      if (canvas.width !== w || canvas.height !== h || !sheet) measure();
      else layout();
      if (!sheet) return;

      if (held.size) {
        let x = 0;
        let z = 0;
        for (const code of held) {
          x += KEYS[code][0];
          z += KEYS[code][1];
        }
        toX += clamp(x, -1, 1) * 620 * u * toK * dt;
        toZ += clamp(z, -1, 1) * 620 * u * toK * dt;
        hold();
      }
      // place and zoom close in at the same rate, which keeps the point under the cursor where it is all the way
      cx = damp(cx, toX, 13, dt);
      cz = damp(cz, toZ, 13, dt);
      k = damp(k, toK, 13, dt);
      const near = 1 / (k * u);
      if (helped) help = damp(help, 0, 3, dt);
      icon = full * clamp(0.74 + (near - 0.4) * 0.55, 0.74, 1);

      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = "#0a2440";
      c.fillRect(0, 0, w, h);
      c.setTransform(1 / k, 0, 0, 1 / k, midX - cx / k, midY - cz / k);
      c.imageSmoothingQuality = "high";
      picture.draw(c, true, 1 / k < world.mapScale * 0.55);
      c.setTransform(1, 0, 0, 1, 0, 0);
      grid(c);

      used = 0;
      take(legend.x, legend.y, legend.x + legend.w, legend.y + legend.h);

      const all = g.blips.all;
      for (const b of all) if (b.radius) drawArea(c, sx(b.x), sy(b.z), b.radius / k, b.color || ICONS[b.icon]?.color || PALETTE.sun, b.icon === "police", time, 2 * u);

      findRoute();
      const fast = g.ui.fast;
      const kx = sx(fast.x);
      const ky = sy(fast.z);

      // the districts' names lie under everything that can be pointed at, and fade as the map comes nearer
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineJoin = "round";
      const size = clamp(17 * e * (near / 0.44) ** 0.45, 13 * e, 30 * e) * u;
      c.font = `800 ${size}px ${display}`;
      c.lineWidth = size * 0.3;
      arrange(size);
      for (const d of districts) {
        d.dx = damp(d.dx, d.toX, 9, dt);
        d.dz = damp(d.dz, d.toZ, 9, dt);
        const x = sx(d.x + d.dx);
        const y = sy(d.z + d.dz);
        c.strokeStyle = PALETTE.ink;
        c.globalAlpha = 0.85;
        c.strokeText(d.name, x, y);
        c.globalAlpha = 1;
        c.fillStyle = "#ffffff";
        c.fillText(d.name, x, y);
        const tw = wide(c, d.name);
        c.fillStyle = d.color;
        c.fillRect(x - tw / 2, y + size * 0.62, tw, size * 0.17);
        take(x - tw / 2, y - size * 0.6, x + tw / 2, y + size * 0.85);
      }

      if (route.length > 1) {
        joinRoute(route, fast.x, fast.z);
        c.beginPath();
        c.moveTo(kx, ky);
        c.lineTo(sx(join.x), sy(join.z));
        for (let i = join.next; i <= join.last; i++) c.lineTo(sx(route[i].x), sy(route[i].z));
        const goal = route[route.length - 1];
        c.lineTo(sx(join.endX), sy(join.endZ));
        c.lineTo(sx(goal.x), sy(goal.z));
        strokeRoute(c, clamp(3.4 * (near / 0.44) ** 0.5, 3.2, 7) * e * u, time);
      }

      hovered = aim ? blipAt(midX, midY) : overX >= 0 && !(fingers.size && swallow) && !onLegend(overX, overY) ? blipAt(overX, overY) : null;
      if (!fingers.size) canvas.style.cursor = hovered ? "pointer" : "";

      for (let rank = 0; rank < 4; rank++) {
        for (const b of all) if ((ICONS[b.icon]?.rank ?? 3) === rank) drawBlip(c, b, time);
        if (rank === 2) for (const v of g.heat.units) if (!v.dead) sheet.unit(c, Math.floor(time * 5) % 2 === 0, sx(v.x), sy(v.z), Math.PI - v.heading, (0.85 * icon) / full);
      }
      drawKit(c, kx, ky, Math.PI - fast.heading, 11.5 * e * u, time);

      // names: first whatever matters, then the rest where there is room
      const half = icon * 0.6;
      take(kx - half, ky - half, kx + half, ky + half);
      for (const b of all) if (important(b)) take(sx(b.x) - half, sy(b.z) - lift(b) - half, sx(b.x) + half, sy(b.z) - lift(b) + half);
      if (hovered) name(c, title(hovered), sx(hovered.x), sy(hovered.z) - lift(hovered), half * 1.3, ICONS[hovered.icon]?.color ?? PALETTE.sun, true);
      for (const b of all) if (b !== hovered && important(b) && title(b)) name(c, title(b), sx(b.x), sy(b.z) - lift(b), half, b.color || ICONS[b.icon].color, false);
      for (const b of all) {
        // a search area has no icon: its name stands at the top of its circle
        if (b.icon === "police" && b.radius && b.label) name(c, b.label, sx(b.x), sy(b.z) - b.radius / k, 0, b.color || PALETTE.pink, false);
        if (b === hovered || important(b) || !b.label || plain(b)) continue;
        // what the legend says already is only said again when there is room for it
        if (near < ALL_AT && b.label === ICONS[b.icon]?.name) continue;
        name(c, b.label, sx(b.x), sy(b.z), half, b.color || (ICONS[b.icon]?.color ?? PALETTE.sun), false);
      }
      if (near >= NAMES_AT) {
        const s = 11.5 * e * u;
        c.font = `700 ${s}px ${text}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.lineWidth = s * 0.32;
        c.strokeStyle = PALETTE.ink;
        c.fillStyle = PALETTE.paper;
        for (const b of all) take(sx(b.x) - half * 0.7, sy(b.z) - half * 0.7, sx(b.x) + half * 0.7, sy(b.z) + half * 0.7);
        for (const p of landmarks) {
          const x = sx(p.x);
          const y = sy(p.z) + 13 * e * u;
          const tw = wide(c, p.name) / 2;
          if (!free(x - tw, y - s * 0.6, x + tw, y + s * 0.6)) continue;
          take(x - tw, y - s * 0.6, x + tw, y + s * 0.6);
          c.strokeText(p.name, x, y);
          c.fillText(p.name, x, y);
        }
      }

      if (aim) {
        // the crosshair: a ring with four marks, where Enter or A sets the waypoint
        const r = 15 * e * u;
        for (const [tone, width] of CROSS) {
          c.strokeStyle = tone;
          c.lineWidth = width * u;
          c.beginPath();
          c.arc(midX, midY, r, 0, Math.PI * 2);
          for (let i = 0; i < 4; i++) {
            const ax = i === 0 ? 1 : i === 1 ? -1 : 0;
            const ay = i === 2 ? 1 : i === 3 ? -1 : 0;
            c.moveTo(midX + ax * r * 0.55, midY + ay * r * 0.55);
            c.lineTo(midX + ax * r * 1.6, midY + ay * r * 1.6);
          }
          c.stroke();
        }
      }
      drawLegend(c, time);
      drawMargin(c);
    },
  };
}
const CROSS: [string, number][] = [
  [PALETTE.ink, 5],
  ["#ffffff", 2],
];
