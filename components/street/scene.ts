import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { shops as shopStops } from "@/lib/street";
import { family, glow, lightSigns, pause, resetKit, rnd } from "./kit";
import { buildBalloon, buildBirds, buildBoats, buildDucks, buildFireworks } from "./life";
import { buildDog, buildPeople, someone, type Look } from "./people";
import { WATER, buildRiver } from "./river";
import { buildShop, shops } from "./shops";
import {
  FH,
  buildDepot,
  buildHouse,
  buildKiosk,
  buildName,
  buildScooter,
  buildSky,
  buildStreet,
  buildTower,
  type Floor,
} from "./world";

type Options = {
  host: HTMLElement;
  /** One element per stop, in ride order (see lib/street.ts). */
  stops: HTMLElement[];
  signal: AbortSignal;
  onMove: (progress: number) => void;
  onStop: (index: number) => void;
  onRide: (riding: boolean) => void;
};
type View = { x: number; d: number; y: number; ly: number; sx: number; t: number; yaw: number };

// Where things stand along the street, in metres.
const GAP = 15.5;
const shopX = (i: number) => 48 + i * GAP;
const towerX = shopX(12) + 25;
const depotX = towerX + 24;
const kioskX = depotX + 23;
const houseX = kioskX + 22;
const SPAN = 0.536; // visible height per metre of distance, for a 30 degree lens

const floors: Floor[] = [
  { y: "2016", t: "CodeAfterBuild", c: "#ff8a3d", fg: "#1c1f4a", i: "#ffe9c9", n: 1 },
  { y: "2018", t: "Vedang Consultancy", c: "#0f8f82", i: "#d9fff2", n: 1 },
  { y: "2019", t: "Springbord Systems", c: "#8a45e6", i: "#eadcff", n: 1 },
  { y: "2019", t: "Truetech Solutions", c: "#e0357c", i: "#ffe0ee", n: 1 },
  { y: "2020", t: "PwC India, Associate", c: "#e8433a", i: "#ffe2d6", n: 2 },
  { y: "2022", t: "PwC India, Senior Associate", c: "#ffb81f", fg: "#1c1f4a", i: "#fff3c9", n: 3 },
  { y: "2025", t: "PwC India, Manager", c: "#2f62ff", i: "#dfe9ff", n: 4 },
];
const shelves = [
  "Next.js",
  "React",
  ["React", "Native"],
  "TypeScript",
  "GraphQL",
  "AEM",
  "Magento 2",
  "Shopify",
  "Redux",
  "Tailwind",
  "Firebase",
  "GA4",
  ["REST", "APIs"],
  "CI/CD",
  "Figma",
];

// Time of day along the street: morning at the start, night at the end.
const C = (h: string) => new THREE.Color(h);
const day = [
  {
    t: 0,
    top: C("#2f9df4"),
    mid: C("#86d3ff"),
    low: C("#ffe9c4"),
    s: C("#fff0d8"),
    si: 3.1,
    d: [-0.55, 0.95, 0.75],
    hs: C("#dff1ff"),
    hg: C("#cfe6a0"),
    hi: 1.15,
    g: 0,
    sun: [0.9, 0.665, 0.05],
    halo: C("#fff3c8"),
  },
  {
    t: 0.42,
    top: C("#1f86ee"),
    mid: C("#74c8ff"),
    low: C("#dcf4ff"),
    s: C("#ffffff"),
    si: 3.2,
    d: [-0.25, 1, 0.65],
    hs: C("#dff1ff"),
    hg: C("#cfe6a0"),
    hi: 1.15,
    g: 0,
    sun: [0.42, 0.86, 0.045],
    halo: C("#fff8dc"),
  },
  {
    t: 0.62,
    top: C("#4f9bf0"),
    mid: C("#ffc48a"),
    low: C("#ffdca6"),
    s: C("#ffc680"),
    si: 3.2,
    d: [0.7, 0.62, 0.7],
    hs: C("#ffe3c4"),
    hg: C("#d8c68a"),
    hi: 1.3,
    g: 0.3,
    sun: [0.4, 0.72, 0.055],
    halo: C("#ffe08a"),
  },
  {
    t: 0.76,
    top: C("#6a54d8"),
    mid: C("#ff8078"),
    low: C("#ffbd72"),
    s: C("#ff9a62"),
    si: 2.7,
    d: [0.9, 0.42, 0.7],
    hs: C("#ffb9c9"),
    hg: C("#a88aa0"),
    hi: 1.15,
    g: 0.85,
    sun: [0.2, 0.55, 0.065],
    halo: C("#ffd05e"),
  },
  {
    t: 0.88,
    top: C("#2c2a86"),
    mid: C("#9a55bd"),
    low: C("#ff9a90"),
    s: C("#c69cff"),
    si: 1.5,
    d: [0.6, 0.7, 0.7],
    hs: C("#a58ae0"),
    hg: C("#5d4f86"),
    hi: 1.05,
    g: 1.3,
    sun: [0.12, 0.3, 0],
    halo: C("#ff8a6a"),
  },
  {
    t: 1,
    top: C("#0d1346"),
    mid: C("#27307f"),
    low: C("#5650b4"),
    s: C("#a9bcff"),
    si: 1.25,
    d: [-0.5, 0.9, 0.7],
    hs: C("#7080e6"),
    hg: C("#3a3a72"),
    hi: 0.95,
    g: 1.7,
    sun: [0.86, 0.82, 0.04],
    halo: C("#e8ecff"),
  },
];

const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (f: number) => f * f * (3 - 2 * f);

async function loadSignFonts() {
  const files = {
    Righteous: "righteous",
    Bungee: "bungee",
    Limelight: "limelight",
    "Oleo Script": "oleo",
    "Alfa Slab One": "alfa",
  };
  const style = getComputedStyle(document.querySelector(".street-root") ?? document.documentElement);
  family.Unbounded = style.getPropertyValue("--font-unbounded") || "sans-serif";
  family.Onest = style.getPropertyValue("--font-onest") || "sans-serif";
  // A sign whose font fails to load still gets painted, in the fallback face.
  await Promise.allSettled([
    ...Object.entries(files).map(async ([name, file]) =>
      document.fonts.add(await new FontFace(name, `url(/street/fonts/${file}.woff2)`).load()),
    ),
    document.fonts.load(`800 40px ${family.Unbounded}`),
    document.fonts.load(`700 40px ${family.Onest}`),
  ]);
}

/** Builds the street and follows the page scroll until `signal` ends it. Returns a switch for the ride that scrolls by itself. */
export async function startStreet({
  host,
  stops,
  signal,
  onMove,
  onStop,
  onRide,
}: Options): Promise<((on: boolean) => void) | void> {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = Math.min(innerWidth, innerHeight) < 600;
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  // Sharp enough for each screen, but never more than about four million pixels a frame. The text is ordinary page text and stays crisp.
  const sharpness = () => Math.min(devicePixelRatio, small ? 1.75 : 2, Math.max(1, Math.sqrt(4e6 / (innerWidth * innerHeight))));
  let ratio = sharpness();
  renderer.setPixelRatio(ratio);
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; // checking makes the page wait for each shader
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  const fog = (scene.fog = new THREE.Fog("#ffffff", 60, 200));

  const listeners = new AbortController();
  let river: ReturnType<typeof buildRiver> | undefined;
  const dispose = () => {
    listeners.abort();
    renderer.setAnimationLoop(null);
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat()) {
        m.map?.dispose();
        m.dispose();
      }
    });
    scene.environment?.dispose();
    river?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  signal.addEventListener("abort", dispose, { once: true });

  // Soft studio light for reflections. Its shaders compile in the background first, so the page never waits for them.
  const studio = new RoomEnvironment(),
    spare = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  renderer.setRenderTarget(spare);
  await Promise.all([renderer.compileAsync(studio, camera), loadSignFonts()]);
  renderer.setRenderTarget(null);
  spare.dispose();
  if (signal.aborted) return;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.04).texture;
  pmrem.dispose();
  await pause();

  // ── Build the town, a piece at a time ──
  resetKit();
  const sky = buildSky();
  scene.add(sky.m);
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(hemi, sun, sun.target);
  const lamps = [0, 1].map(() => {
    const l = new THREE.PointLight("#ffb35c", 0, 26, 1.4);
    scene.add(l);
    return l;
  });

  const gaps = [-32, 30, towerX + 11.5, depotX - 11.5, depotX + 11.5, houseX - 10.5, houseX + 14, houseX + 22];
  for (let i = -1; i < shops.length; i++) gaps.push(shopX(i) + GAP / 2);
  const street = await buildStreet(scene, -40, houseX + 30, gaps);

  const moving: { x: number; tick: (t: number) => void; posed?: boolean }[] = [];
  const doors: number[] = [];
  const fronts: { g: THREE.Group; box: THREE.Box3; hop: number; v: number }[] = [];
  for (const [i, spec] of shops.entries()) {
    const shop = buildShop(spec, shopX(i));
    scene.add(shop.g);
    doors.push(shop.door);
    if (shop.tick) moving.push({ x: shopX(i), tick: shop.tick });
    const box = new THREE.Box3(
      new THREE.Vector3(shopX(i) - spec.w / 2, 0, -7),
      new THREE.Vector3(shopX(i) + spec.w / 2, 10.5, 0.6),
    );
    fronts.push({ g: shop.g, box, hop: 0, v: 0 });
    await pause();
    if (signal.aborted) return;
  }
  const tower = buildTower(towerX, floors);
  scene.add(tower.g);
  await pause();
  const kiosk = buildKiosk(kioskX);
  moving.push({ x: kioskX, tick: kiosk.tick });
  const house = buildHouse(houseX);
  scene.add(buildDepot(depotX, shelves), kiosk.g, house.g);
  await pause();
  const name = buildName(["#ff5a4e", "#ffc21f", "#2f62ff", "#ff7ab6", "#19b58a", "#9c6bff", "#ff8a3d", "#1fb8c4", "#ff4a3d"]);
  name.root.position.z = 1.6;
  const scooter = buildScooter(shopStops.map((s) => s.color));
  scene.add(name.root, scooter.g, ...scooter.parcels);
  await pause();
  const boats = buildBoats();
  await pause();
  const ducks = buildDucks();
  const birds = buildBirds();
  const fireworks = buildFireworks(houseX);
  const balloons: { g: THREE.Group; x: number; y: number; z: number }[] = [];
  for (const [cols, x, y, z] of [
    [["#ff5a4e", "#fff8ee", "#ffc21f"], 1.5, 16.5, -44],
    [["#2f62ff", "#fff8ee", "#ff7ab6"], 76, 20, -58],
    [["#19b58a", "#ffd21f", "#fff8ee"], shopX(3) + 6, 19, -40],
    [["#9c6bff", "#ffc21f", "#ff7ab6"], shopX(9) + 8, 19, -40],
    [["#ff5a4e", "#ffc21f", "#fff8ee"], towerX + 15, 27, -44],
  ] as [string[], number, number, number][]) {
    await pause();
    balloons.push({ g: buildBalloon(cols), x, y, z });
  }
  await pause();
  const dog = buildDog();
  const people = buildPeople(26);
  const keepers = shopStops.map((stop) => ({ ...someone(stop.color, 0.94), bag: null }));
  const askers = [-4.6, 4.4].map((x) => ({ x: kioskX + x, who: { ...someone(), bag: null } }));
  const resident = { ...someone("#2f62ff", 0.98), bag: null };
  // Walkers stroll back and forth, each on their own stretch of pavement.
  const walkers: { who: Look; x: number; z: number; far: number; v: number; ph: number }[] = [];
  const stroll = (x: number, i: number) => {
    const child = i % 5 === 4;
    walkers.push({
      who: someone(undefined, child ? 0.6 : undefined),
      x,
      z: i % 2 ? 3 : 3.55,
      far: 9 + rnd() * 8,
      v: (child ? 1.7 : 1.05) + rnd() * 0.4,
      ph: rnd() * 40,
    });
  };
  [-31, -14, 6, 19].forEach(stroll);
  for (let x = shopX(0) - 9, i = 0; x < depotX + 4; x += 7.2, i++) stroll(x, i);
  scene.add(dog.g, people.g, ducks.g, birds.m, fireworks.m, ...boats.map((b) => b.g), ...balloons.map((b) => b.g));
  const water = (river = buildRiver(renderer, scene, sky.u, -64, houseX + 44, small));
  scene.add(water.m);
  boats.forEach((b, i) => water.u.hull.value[i].set(b.c));
  // Layer 1 holds everything that moves along the street, so the river can mirror it live.
  for (const o of [name.root, scooter.g, dog.g, people.g, ...scooter.parcels]) o.traverse((c) => c.layers.enable(1));
  scooter.beamMesh.layers.disable(1);
  for (const l of [hemi, sun, ...lamps]) l.layers.enable(1);
  if (signal.aborted) return;

  // ── One camera position per stop ──
  let W = 0,
    H = 0,
    aspect = 1;
  let current = -1;
  let views: View[] = [];
  let marks: number[] = [];
  let cards: { el: HTMLElement; top: number; h: number; shown: number }[] = [];

  function measureStops() {
    const max = document.documentElement.scrollHeight - H;
    const tops = stops.map((el) => el.getBoundingClientRect().top + scrollY);
    marks = stops.map((el, i) => (i === 0 ? 0 : Math.min(tops[i] + el.offsetHeight / 2 - H / 2, max)));
    cards = stops.map((el, i) => {
      const card = el.querySelector<HTMLElement>(".label, .panel, .hero-in")!;
      return { el: card, top: tops[i] + card.offsetTop - el.offsetTop, h: card.offsetHeight, shown: cards[i]?.shown ?? 1 };
    });
  }
  function measure() {
    W = innerWidth;
    H = innerHeight;
    aspect = W / H;
    if (ratio > sharpness()) renderer.setPixelRatio((ratio = sharpness())); // the window grew
    renderer.setSize(W, H, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    sky.u.asp.value = aspect;

    const tall = aspect < 0.95; // phones and upright tablets: scene above, label below
    const nameWidth = name.layout(tall);
    const near = Math.max(42, (nameWidth * 1.1) / (SPAN * aspect));
    for (const l of name.letters) {
      l.h.position.x = l.x;
      if (current < 0)
        l.y = l.base + near * SPAN * 1.1; // waiting just above the top of the screen
      else if (l.v === 0) l.y = l.base;
    }
    const D = tall ? Math.max(38, 11.6 / (SPAN * aspect)) : Math.max(39, 29 / (SPAN * aspect));
    const wide = Math.max(D, 14.5 / (SPAN * aspect));
    const off = tall ? 0 : D * SPAN * aspect * 0.5 * 0.36; // leaves room for the label on the left
    /** A stop at street level: subject centred at height `at`, scooter `back` metres before it, camera `yaw` metres to one side. */
    const ground = (x: number, at: number, back: number, t: number, d = D, yaw = 5): View =>
      tall
        ? { x, d, y: 8.5, ly: at - d * SPAN * 0.2, sx: x - 1.2, t, yaw: yaw * 0.6 }
        : { x: x - off, d: D, y: 8, ly: at - 1.3, sx: x - back, t, yaw };
    const climb = (y: number, t: number): View =>
      tall
        ? { x: towerX, d: D * 1.06, y: y + 3, ly: y + 0.8 - D * SPAN * 0.19, sx: towerX - 1, t, yaw: 2 }
        : { x: towerX - off, d: D, y: y + 2.8, ly: y + 0.2, sx: towerX - 7.4, t, yaw: 5 };
    const sides = [6, -3, 8, 2, -4, 7, -2, 9, 3, -4, 7, -3, 6]; // a different angle at each shop

    views = [
      { x: 0, d: near, y: tall ? 13 : 9.5, ly: tall ? near * SPAN * 0.1 : 4.7, sx: tall ? 1.5 : 0.8, t: 0, yaw: tall ? 0 : 3 },
      ...shops.map((s, i) =>
        ground(shopX(i), 5.5, s.w / 2 + 0.4, i < 8 ? (i / 8) * 0.42 : 0.42 + ((i - 7) / 5) * 0.2, D, sides[i]),
      ),
      ...[0.5, 1.5, 2.5, 3.5, 5.6].map((f, i) => climb(f * FH, 0.66 + i * 0.03)),
      tall
        ? { x: towerX, d: D, y: tower.top + 8, ly: tower.top + 1.4 - D * SPAN * 0.2, sx: towerX - 1, t: 0.84, yaw: 2 }
        : { x: towerX - off, d: D, y: tower.top + 6, ly: tower.top + 1.6, sx: towerX - 7.4, t: 0.84, yaw: 5 },
      // the shelves are wide, so the whole view moves over to keep the parcels clear of the panel
      { ...ground(depotX, 4.8, 7.3, 0.9, wide), ...(tall ? {} : { x: depotX - off * 1.36 }) },
      ground(kioskX, 5.4, 6.6, 0.95),
      tall
        ? { x: houseX - 0.6, d: D * 1.3, y: 10, ly: -2.6, sx: houseX - 4.6, t: 1, yaw: 3 }
        : { x: houseX - off * 1.25, d: D * 1.25, y: 9.5, ly: 7.2, sx: houseX - 6, t: 1, yaw: 6 },
    ];
    measureStops();
  }
  measure();
  let timer: ReturnType<typeof setTimeout>;
  addEventListener(
    "resize",
    () => {
      // Ignore the small height changes phones make when the address bar slides away.
      if (innerWidth === W && Math.abs(innerHeight - H) < 140) return;
      clearTimeout(timer);
      timer = setTimeout(measure, 120);
    },
    { signal: listeners.signal },
  );
  const grown = new ResizeObserver(measureStops); // opening a question or "What I did" moves the stops below it
  grown.observe(document.body);
  listeners.signal.addEventListener("abort", () => {
    grown.disconnect();
    clearTimeout(timer);
  });

  /** Scroll position to a position along the stops, resting a little at each one. */
  const where = (y: number) => {
    let i = 0;
    while (i < marks.length - 2 && y > marks[i + 1]) i++;
    return i + smooth(clamp((clamp((y - marks[i]) / Math.max(1, marks[i + 1] - marks[i])) - 0.1) / 0.8));
  };
  const at = (s: number, k: keyof View) => {
    const i = Math.min(views.length - 2, Math.floor(s));
    return mix(views[i][k], views[i + 1][k], s - i);
  };

  /** Each label is solid at its own stop and gone before the next one arrives, so two never compete. */
  function showCards() {
    const band = H * 0.14;
    cards.forEach((c, i) => {
      const rest = c.top - marks[i],
        now = c.top - scrollY,
        up = Math.min(rest + c.h, H - 64) - (now + c.h), // how far it has left at the top
        down = now - Math.max(rest, 64); // how far it still has to come
      const shown = Math.round(clamp(1 - (Math.max(up, down) - band) / band) * 100) / 100;
      if (shown === c.shown) return;
      c.shown = shown;
      c.el.style.opacity = `${shown}`;
      c.el.style.transform = shown === 1 || still ? "" : `rotate(${((1 - shown) * (up > down ? -2.5 : 2.5)).toFixed(2)}deg)`;
    });
  }

  // ── Light ──
  let night = 0;
  const tint = new THREE.Color();
  function setLight(t: number, distance: number, x: number) {
    let i = 0;
    while (i < day.length - 2 && t > day[i + 1].t) i++;
    const a = day[i],
      b = day[i + 1],
      f = clamp((t - a.t) / (b.t - a.t)),
      u = sky.u;
    u.top.value.lerpColors(a.top, b.top, f);
    u.mid.value.lerpColors(a.mid, b.mid, f);
    u.low.value.lerpColors(a.low, b.low, f);
    u.sc.value.lerpColors(a.halo, b.halo, f);
    u.sun.value.set(mix(a.sun[0], b.sun[0], f), mix(a.sun[1], b.sun[1], f), mix(a.sun[2], b.sun[2], f));
    if (aspect < 0.95) u.sun.value.y = 0.12 + u.sun.value.y * 0.68; // phones: below the intro text
    u.off.value = x * 0.002;
    const g = mix(a.g, b.g, f);
    night = Math.min(1, g / 1.5);
    u.night.value = Math.max(0, (g - 0.9) / 0.8);
    glow.value = g;
    lightSigns(g);
    sun.color.lerpColors(a.s, b.s, f);
    sun.intensity = mix(a.si, b.si, f);
    hemi.color.lerpColors(a.hs, b.hs, f);
    hemi.groundColor.lerpColors(a.hg, b.hg, f);
    hemi.intensity = mix(a.hi, b.hi, f);
    scene.environmentIntensity = mix(0.36, 0.16, night);
    fog.color.lerpColors(a.low, b.low, f).lerp(u.mid.value, 0.35);
    fog.near = distance + 14;
    fog.far = distance + 210;
    street.cm.emissiveIntensity = mix(0.4, 0.02, night);
    street.cm.color.set("#ffffff").lerp(tint.set("#8a86d8"), night * 0.8);
    const w = water.u;
    w.night.value = night;
    w.lamps.value = clamp((g - 0.5) / 0.9);
    w.warm.value.copy(sun.color).lerp(tint.set("#ffffff"), 0.35);
    w.deep.value
      .set("#1fa3c4")
      .lerp(tint.set("#c4567e"), clamp(g / 0.85) * 0.55)
      .lerp(tint.set("#141b5c"), clamp((g - 0.6) / 0.9));
    w.shade.value.set("#a8785c").lerp(tint.set("#2a2658"), night);
    return a.d.map((v, n) => mix(v, b.d[n], f));
  }

  // ── Pointer: a small camera drift, and name letters that hop when touched ──
  const pointer = new THREE.Vector2(9, 9),
    ray = new THREE.Raycaster();
  let driftX = 0,
    driftY = 0,
    easeX = 0,
    easeY = 0;
  let touched: (typeof name.letters)[number] | null = null;
  const track = (e: PointerEvent) => {
    pointer.set((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2);
    if (e.pointerType === "mouse" && !still) {
      driftX = pointer.x;
      driftY = pointer.y;
    }
  };
  addEventListener("pointermove", track, { signal: listeners.signal, passive: true });
  addEventListener(
    "pointerdown",
    (e) => {
      track(e);
      touched = null;
    },
    { signal: listeners.signal, passive: true },
  );

  // Point at a shop and it hops; click it to ride there.
  const pointedShop = (e: MouseEvent) => {
    pointer.set((e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2);
    ray.setFromCamera(pointer, camera);
    return fronts.findIndex((f) => ray.ray.intersectsBox(f.box));
  };
  let pointed = -1;
  host.addEventListener(
    "pointermove",
    (e) => {
      const i = pointedShop(e);
      if (i !== pointed && i >= 0) hop(i);
      pointed = i;
      host.style.cursor = i >= 0 ? "pointer" : "";
    },
    { signal: listeners.signal, passive: true },
  );
  host.addEventListener(
    "click",
    (e) => {
      const i = pointedShop(e);
      if (i >= 0) scrollTo({ top: marks[i + 1] }); // follows the page's own smooth or instant scrolling
    },
    { signal: listeners.signal },
  );

  // Hand every piece to the graphics card before showing the scene, a few at a time, so nothing has to load mid-scroll.
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh && o.frustumCulled) meshes.push(o);
  });
  for (const m of meshes) m.visible = m.frustumCulled = false;
  await renderer.compileAsync(scene, camera);
  for (let i = 0; i < meshes.length; i += 6) {
    const few = meshes.slice(i, i + 6);
    for (const m of few) m.visible = true;
    renderer.render(scene, camera);
    for (const m of few) m.visible = false;
    await pause();
    if (signal.aborted) return;
  }
  for (const m of meshes) m.visible = m.frustumCulled = true;
  // ── The river's picture of the street ──
  const unseen = [sky.m, water.m, birds.m, fireworks.m, name.root, scooter.g, dog.g, people.g, ...scooter.parcels];
  for (const o of unseen) o.visible = false;
  renderer.setRenderTarget(water.day);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  if (signal.aborted) return;
  await water.photograph((time, x) => {
    const dir = setLight(time === "day" ? 0.2 : 1, 60, x);
    sun.target.position.set(x, 6, 0);
    sun.position.set(x + dir[0] * 60, 6 + dir[1] * 60, dir[2] * 60);
    Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 20, bottom: -20, near: 5, far: 130 });
    sun.shadow.camera.updateProjectionMatrix();
  }, pause);
  for (const o of unseen) o.visible = true;
  if (signal.aborted) return;

  host.append(canvas);

  let s = where(scrollY);
  let last = performance.now();
  const begin = last;
  let scooterX = still || scrollY > H ? at(s, "sx") : -46;
  let speed = 0,
    spin = 0;
  if (still || scrollY > H)
    for (const l of name.letters) {
      l.y = l.base;
      l.delay = 0;
    }

  let slow = 0,
    seen = 0;
  /** Older devices: lower the resolution first, then drop shadows, until scrolling is smooth. */
  function keepSmooth(ms: number) {
    seen++;
    if (ms > 26) slow++;
    if (seen < 60) return;
    if (slow > 12) {
      if (ratio > 1) {
        ratio = Math.max(1, ratio - 0.25);
        renderer.setPixelRatio(ratio);
        renderer.setSize(W, H, false);
      } else if (sun.castShadow) sun.castShadow = false;
    }
    seen = slow = 0;
  }

  /** Shops hop when the scooter arrives, and when touched. */
  function moveShops(dt: number) {
    for (const f of fronts) {
      if (!f.hop && !f.v) continue;
      f.v += (-280 * f.hop - 10 * f.v) * dt;
      f.hop += f.v * dt;
      if (Math.abs(f.hop) + Math.abs(f.v) < 0.002) f.hop = f.v = 0;
      f.g.scale.set(1 - f.hop * 0.45, 1 + f.hop, 1 - f.hop * 0.45);
    }
  }
  const hop = (i: number) => {
    if (!still && fronts[i] && Math.abs(fronts[i].v) < 0.2) fronts[i].v = 1.25;
  };

  function moveName(t: number, dt: number) {
    name.root.visible = s < 1.2;
    if (!name.root.visible) return;
    for (const l of name.letters) {
      if (t >= l.delay && (l.y > l.base || l.v > 0)) {
        l.v -= 62 * dt;
        l.y += l.v * dt;
        if (l.y <= l.base) {
          l.y = l.base;
          l.v = l.v < -5 ? -l.v * 0.3 : 0;
        }
      }
      l.spin *= Math.exp(-dt * 3.5);
      l.h.position.y = l.y;
      l.h.rotation.y = l.tilt + l.spin;
    }
    if (still || pointer.x > 2) return;
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(name.letters.map((l) => l.m))[0];
    const letter = name.letters.find((l) => l.m === hit?.object) ?? null;
    if (letter && letter !== touched && letter.y <= letter.base + 0.01) {
      letter.v = 15;
      letter.y = letter.base + 0.01;
      letter.spin = -0.7;
    }
    touched = letter;
  }

  /** Seconds since the scooter reached the house: the door opens, the parcels hop off, then the fireworks start. */
  let delivered = still ? 9 : 0;
  const pile = [4, 3, 3, 2, 1].flatMap((n, row) => Array.from({ length: n }, (_, i) => [row, i - (n - 1) / 2] as const));

  let dogX = scooterX + 3,
    dogZ = 6.2,
    dogRun = 0,
    dogStep = 0,
    dogTurn = 0;
  /** The dog runs ahead of the scooter, turns round when you scroll back, and goes to the door at the end. */
  function moveDog(t: number, dt: number) {
    const home = smooth(clamp((delivered - 0.3) / 1.1)),
      toX = mix(scooterX + (aspect < 0.95 ? 2.7 : 3.3), houseX + 1.35, home),
      toZ = mix(6.2, 4.5, home),
      ease = still ? 1 : 1 - Math.exp(-dt * 6),
      dx = (toX - dogX) * ease;
    dogX += dx;
    dogZ += (toZ - dogZ) * ease;
    const v = still ? 0 : Math.abs(dx) / Math.max(dt, 0.004);
    dogRun += (clamp((v - 0.25) / 3) - dogRun) * (still ? 1 : 1 - Math.exp(-dt * 9));
    dogStep += Math.min(v, 11) * dt * 2.3;
    if (v > 0.6) dogTurn += ((dx < 0 ? Math.PI : 0) - dogTurn) * (1 - Math.exp(-dt * 10));
    else dogTurn += (0 - dogTurn) * (1 - Math.exp(-dt * 4));
    dog.g.position.set(dogX, mix(-0.22, 0, clamp((5.3 - dogZ) * 3)) + Math.abs(Math.sin(dogStep)) * 0.2 * dogRun, dogZ);
    dog.g.rotation.y = -dogTurn;
    dog.pose(dogRun, dogStep, still ? 0 : t);
  }

  /** Only the people near the camera are drawn. */
  function movePeople(t: number, x: number, half: number) {
    const near = (px: number) => Math.abs(px - x) < half;
    people.clear();
    for (const w of walkers) {
      const u = (t * w.v + w.ph) % (w.far * 2),
        back = u > w.far,
        px = w.x + (back ? w.far * 2 - u : u);
      if (!near(px)) continue;
      // turn towards the river, not the wall, at each end of the walk
      const end = Math.min(u, Math.abs(u - w.far), w.far * 2 - u),
        turning = smooth(clamp(end / 0.45));
      people.put(
        w.who,
        {
          x: px,
          z: w.z,
          face: (back ? -1 : 1) * turning * (Math.PI / 2),
          step: u * 2.7,
          stride: still ? 0.6 : 0.4 + turning * 0.6,
        },
        t,
      );
    }
    keepers.forEach((who, i) => {
      if (!near(doors[i])) return;
      const by = s - (i + 1),
        hello = smooth(clamp((0.5 - Math.abs(by)) / 0.22)),
        toss = Math.sin(clamp((by + 0.5) / 0.22) * Math.PI);
      people.put(who, { x: doors[i], z: 1.35, y: toss * 0.35, face: 0, wave: hello, cheer: toss }, t);
    });
    askers.forEach(({ x: px, who }, i) => {
      if (near(px))
        people.put(who, { x: px, z: 1.3, face: (i ? -1 : 1) * 2.2, wave: Math.max(0, Math.sin(t * 0.9 + i * 3)) ** 3 * 0.7 }, t);
    });
    const out = smooth(clamp((delivered - 0.55) / 0.8));
    if (out > 0 && near(houseX)) {
      const joy = clamp((delivered - 1.5) / 0.4);
      const walking = still ? 0 : Math.sin(out * Math.PI);
      people.put(
        resident,
        {
          x: houseX + 0.15,
          z: mix(0.35, 1.75, out),
          y: 0.2 + (still ? 0 : Math.max(0, Math.sin(t * 5.4)) * 0.28 * joy),
          face: 0,
          step: out * 9,
          stride: walking,
          cheer: joy,
        },
        t,
      );
    }
    people.done();
  }

  function moveScooter(t: number, dt: number) {
    const before = scooterX;
    scooterX += (at(s, "sx") - scooterX) * (still ? 1 : 1 - Math.exp(-dt * (t < 4 && s < 0.5 ? 1.5 : 7)));
    speed += ((scooterX - before) / Math.max(dt, 0.004) - speed) * (1 - Math.exp(-dt * 5));
    if (still) speed = 0;
    spin -= (scooterX - before) / 0.45;
    scooter.g.position.set(scooterX, -0.22 + (Math.abs(speed) > 0.4 ? Math.sin(t * 26) * 0.012 : 0), 6.9);
    scooter.lean.rotation.z = clamp(speed * 0.0035, -0.12, 0.12);
    for (const w of scooter.wheels) w.rotation.z = spin;
    scooter.beam.uniforms.a.value = clamp((night - 0.5) * 2) * 0.34;
    // Each parcel jumps from its shop's door to the carrier, and the stack sways with speed.
    const sway = clamp(speed * 0.022, -1, 1);
    let top = 1.36;
    scooter.parcels.forEach((p, i) => {
      const f = clamp((s - (i + 1) + 0.5) / 0.48),
        k = smooth(f),
        h: number = p.userData.h,
        up = i / 12;
      p.visible = f > 0.001;
      const x = scooterX - 1.32 - sway * up * up * 2.4 + (still ? 0 : Math.sin(t * 2.1 + i * 0.4) * 0.05 * up);
      const y = top + h / 2 - Math.abs(sway) * up * up * 0.5;
      top += h;
      p.position.set(mix(doors[i], x, k), mix(1.9, y, k) + Math.sin(k * Math.PI) * 3.2, mix(1.6, 6.9, k));
      p.rotation.set((1 - k) * 5, p.userData.ry * k + (1 - k) * 2, sway * up * 0.5);
      // At the house they hop off again, top one first, and pile up beside the door.
      const down = smooth(clamp((delivered - 0.9 - (12 - i) * 0.11) / 0.7));
      if (!down) return;
      const [row, along] = pile[12 - i];
      p.position.set(
        mix(p.position.x, houseX + 4.5 + along * 1.02, down),
        mix(p.position.y, 0.2 + row * 0.4, down) + Math.sin(down * Math.PI) * 3.4,
        mix(p.position.z, 2.1, down),
      );
      p.rotation.set(Math.sin(down * Math.PI) * 1.2, p.userData.ry, 0);
    });
  }

  // ── The ride that scrolls by itself ──
  const LEG = 2,
    REST = 3;
  let riding = false,
    legFrom = 0,
    legTo = 0,
    legTime = 0;
  function ride(on: boolean) {
    if (on === riding || (on && still)) return;
    if (on) {
      legFrom = scrollY;
      legTo = marks.findIndex((m) => m > scrollY + 8);
      legTime = 0;
      if (legTo < 0) {
        // Already at the house: start the ride again from the top.
        scrollTo({ top: (legFrom = 0), behavior: "instant" });
        legTo = 1;
        s = delivered = 0;
        scooterX = views[0].sx;
        dogX = scooterX + 3;
      }
    }
    riding = on;
    onRide(on);
  }
  function moveRide(dt: number) {
    if (!riding) return;
    legTime += dt;
    scrollTo({ top: mix(legFrom, marks[legTo], smooth(clamp(legTime / LEG))), behavior: "instant" });
    if (legTime < LEG + REST && legTo < marks.length - 1) return;
    if (legTime < LEG) return;
    legFrom = marks[legTo++];
    legTime = 0;
    if (legTo >= marks.length) ride(false);
  }
  // Touching anything hands the page back.
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"])
    addEventListener(type, (e) => (e.target as Element).closest?.("[data-ride]") || ride(false), {
      signal: listeners.signal,
      passive: true,
    });
  addEventListener(
    "keydown",
    (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (step && !document.querySelector("dialog[open]")) scrollTo({ top: marks[clamp(current + step, 0, marks.length - 1)] });
    },
    { signal: listeners.signal },
  );

  function frame(now: number) {
    const ms = now - last,
      dt = clamp(ms / 1000, 0, 0.05),
      t = (now - begin) / 1000;
    last = now;
    keepSmooth(ms);
    moveRide(dt);
    const goal = where(scrollY);
    s = still || Math.abs(goal - s) < 1e-4 ? goal : s + (goal - s) * (1 - Math.exp(-dt * 6.5));
    easeX += (driftX - easeX) * (1 - Math.exp(-dt * 4));
    easeY += (driftY - easeY) * (1 - Math.exp(-dt * 4));

    // Between two places the camera swings out over the river.
    const from = Math.min(views.length - 2, Math.floor(s)),
      swing = views[from + 1].x - views[from].x > 5 ? Math.sin((s - from) * Math.PI) : 0,
      x = at(s, "x"),
      d = at(s, "d") + swing * 5,
      look = at(s, "ly") - swing * 0.8;
    camera.position.set(x - at(s, "yaw") + easeX * 1.6, at(s, "y") + swing * 2.6 + easeY * 0.8, d);
    camera.lookAt(x, look, 0);

    const dir = setLight(at(s, "t"), d, x);
    sun.target.position.set(x + 2, look, 0);
    sun.position.set(x + 2 + dir[0] * 60, look + dir[1] * 60, dir[2] * 60);
    const half = Math.min(44, d * SPAN * aspect * 0.62 + 6),
      tallHalf = Math.max(20, d * 0.4),
      box = sun.shadow.camera;
    if (Math.abs(box.right - half) > 0.5 || Math.abs(box.top - tallHalf) > 0.5) {
      Object.assign(box, { left: -half, right: half, top: tallHalf, bottom: -tallHalf, near: 5, far: 130 });
      box.updateProjectionMatrix();
    }
    lamps.forEach((l, i) => {
      l.position.set(at(s, "sx") + 3 + i * 6, 3.6, 3.4);
      l.intensity = night * 46;
    });

    if (!still) delivered = s > stops.length - 1.06 ? Math.min(9, delivered + dt) : Math.max(0, Math.min(3, delivered) - dt * 5);
    house.door.rotation.y = -1.95 * smooth(clamp((delivered - 0.25) / 0.7));
    moveScooter(t, dt);
    moveDog(t, dt);
    movePeople(still ? 0 : t, x, d * SPAN * aspect * 0.5 + 6);
    moveName(t, dt);
    for (const m of moving) {
      if (still ? !m.posed : Math.abs(m.x - x) < 34) {
        m.tick(still ? 1 : t);
        m.posed = true;
      }
    }
    for (const c of tower.crew) c.m.position.y = c.y + (still ? 0 : Math.max(0, Math.sin(t * 5 + c.ph)) * 0.22);
    street.clouds.position.x = still ? 0 : Math.sin(t * 0.03) * 14;
    const drift = still ? 0 : t;
    boats.forEach((b, i) => {
      const bx = x + ((((b.x - b.v * drift - x) % 120) + 120) % 120) - 60;
      b.g.position.set(bx, WATER + 0.12 + Math.sin(drift * 1.3 + i * 2) * 0.05, b.z);
      b.g.rotation.set(Math.sin(drift * 1.1 + i) * 0.025, 0, Math.sin(drift * 0.9 + i * 3) * 0.012);
      water.u.boat.value[i].set(bx, b.z + 0.7, b.half, b.tall);
    });
    ducks.g.position.set(x + ((((7 - 0.55 * drift - x) % 90) + 90) % 90) - 45, WATER, 13);
    ducks.birds.forEach((b, i) => {
      b.position.y = Math.sin(drift * 2.4 + i) * 0.05;
      b.position.z = Math.sin(drift * 0.7 - i * 0.8) * 0.3;
    });
    balloons.forEach((b, i) => {
      b.g.position.set(
        b.x + Math.sin(drift * 0.09 + i) * 3,
        b.y + Math.sin(drift * 0.35 + i * 2) * 0.7 - (aspect < 0.95 && i < 2 ? 22 * smooth(clamp(1 - s * 2)) : 0),
        b.z,
      );
      b.g.rotation.y = drift * 0.08 + i;
    });
    birds.m.visible = night < 0.7 && s > 0.3; // not behind the intro text
    birds.m.position.set(x - 34 + ((drift * 2.6 + 26) % 90), look + d * 0.17 + Math.sin(drift * 0.4) * 1.2, -24);
    birds.u.time.value = water.u.time.value = drift;
    birds.u.fade.value = clamp((0.7 - night) * 4) * clamp((s - 0.3) * 4);
    fireworks.u.on.value = still ? 0 : clamp((delivered - 2.7) / 0.5);
    fireworks.m.visible = fireworks.u.on.value > 0;
    fireworks.u.time.value = delivered < 9 ? delivered - 2.7 : (fireworks.u.time.value += dt);
    fireworks.u.size.value = H * renderer.getPixelRatio() * 0.8;
    fireworks.u.lift.value = aspect < 0.95 ? -6 : 0;

    onMove(s / (stops.length - 1));
    const n = Math.round(s);
    showCards();
    moveShops(dt);
    if (n !== current) {
      if (current >= 0) hop(n - 1);
      current = n;
      onStop(n);
      document.documentElement.toggleAttribute("data-night", views[n].t > 0.8);
    }
    water.follow(x, mix(2.4, 7, smooth(clamp(s * 1.6))));
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);
  document.addEventListener(
    "visibilitychange",
    () => {
      last = performance.now();
      renderer.setAnimationLoop(document.hidden ? null : frame);
    },
    { signal: listeners.signal },
  );

  return ride;
}
