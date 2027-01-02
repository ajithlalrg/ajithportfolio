/**
 * The dance floors: squares of lit tiles that run through their colours day and night, and a short rhythm game on
 * them. Arrows run along a track to a line, two beats a second, and the floor, Kit and the camera go along with it.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE } from "../config";
import { canvas2d } from "../draw";
import type { Action, Game } from "../types";
import { clamp, clamp01, headingTo, seeded } from "../util";
import { paid, type Finder } from "./finder";
import { SIGN, type Glow } from "./glow";
import { FLOOR, type FloorSpot } from "./spots";

const BEAT = 0.5;
const LEAD = 4;
const BEATS = 40;
/** seconds early or late that still count, and that count as spot on */
const GOOD = 0.17;
const SPOT_ON = 0.08;
/** seconds an arrow is on its way */
const AHEAD = 2;
const DANCE_LOOP = 3.2;
const WAYS: readonly Action[] = ["left", "down", "up", "right"];
const WAY_COLORS = ["#ff5fb0", "#35e8a6", "#ffc933", "#4fdcff"];
/** the way each arrow points, as a turn of an arrow that points up */
const WAY_TURN = [-Math.PI / 2, Math.PI, 0, Math.PI / 2];
const GRADES: { from: number; name: string; pay: number; color: string }[] = [
  { from: 0.86, name: "Showstopper", pay: 120, color: "#ffc933" },
  { from: 0.55, name: "In the groove", pay: 60, color: "#4fdcff" },
  { from: 0.2, name: "Warming up", pay: 25, color: "#ff5fb0" },
];

interface Arrow {
  at: number;
  way: number;
  /** 0 on its way, 1 good, 2 spot on, -1 missed */
  hit: number;
  when: number;
}
export interface Dance {
  readonly on: boolean;
  /** For tests: when each arrow is due, in seconds of the dance, and which way it points. */
  readonly chart: readonly { at: number; way: Action }[];
  readonly clock: number;
  update(dt: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
attribute float aFloor;
varying vec2 vTile;
varying float vTop;
varying vec3 vWorld;
varying float vFloor;
#include <fog_pars_vertex>
void main() {
  vTile = uv;
  vTop = step(0.5, normal.y);
  vFloor = aFloor;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAGMENT = /* glsl */ `
uniform float uBeat;
uniform float uNight;
uniform float uActive;  // which floor is being danced on, -1 for none
uniform vec3 uKit;      // where Kit stands, and 1 while on a floor
uniform vec2 uWave;     // how far the last hit has spread, and how strong it still is
uniform vec3 uWaveColor;
varying vec2 vTile;
varying float vTop;
varying vec3 vWorld;
varying float vFloor;
#include <common>
#include <fog_pars_fragment>
vec3 tone(float k) {
  k = mod(k, 5.0);
  if (k < 1.0) return vec3(1.0, 0.06, 0.34);
  if (k < 2.0) return vec3(1.0, 0.5, 0.03);
  if (k < 3.0) return vec3(0.05, 0.85, 0.46);
  if (k < 4.0) return vec3(0.04, 0.62, 1.0);
  return vec3(0.36, 0.14, 1.0);
}
void main() {
  vec3 c = vec3(0.02, 0.025, 0.05);
  if (vTop > 0.5) {
    float live = 1.0 - step(0.5, abs(uActive - vFloor));
    vec2 q = vTile * 8.0;
    vec2 cell = floor(q);
    vec2 f = abs(fract(q) - 0.5);
    float edge = max(f.x, f.y);
    float pad = 1.0 - smoothstep(0.43, 0.46, edge);
    // one step of the pattern every beat: rings, stripes and a chequer take turns
    float beat = floor(uBeat * mix(0.5, 1.0, live));
    float phase = fract(uBeat * mix(0.5, 1.0, live));
    vec2 mid = abs(cell - 3.5);
    float turnOf = mod(floor(beat / 8.0) + vFloor, 3.0);
    float k = turnOf < 1.0 ? floor(max(mid.x, mid.y)) - beat : turnOf < 2.0 ? cell.x + cell.y + beat : mod(cell.x, 2.0) * 2.0 + mod(cell.y, 2.0) + beat;
    float some = fract(sin(dot(cell + beat * 3.1, vec2(12.9898, 78.233))) * 43758.5);
    float glow = mix(0.26 + 0.34 * step(0.72, some), 0.3 + 0.7 * exp(-phase * 3.2) + 0.4 * step(0.7, some), live);
    // the tiles round Kit light up under its feet
    glow += uKit.z * smoothstep(1.5, 0.2, distance(vWorld.xz, uKit.xy)) * 0.3;
    vec3 hue = tone(k);
    float ring = exp(-pow((distance(vWorld.xz, uKit.xy) - uWave.x) * 1.5, 2.0)) * uWave.y * live;
    hue = mix(hue, uWaveColor, clamp(ring, 0.0, 1.0));
    glow += ring * 1.3;
    // glass: lighter in its middle, a bright bevel round it
    float bevel = smoothstep(0.36, 0.43, edge) * pad;
    vec3 tile = (hue * hue * 0.9 + hue * 0.12 + 0.01) * glow * (0.82 + 0.3 * (1.0 - edge * 2.0)) + hue * bevel * 0.5 * glow;
    c += tile * pad * mix(0.75, 1.25, uNight);
    vec2 rim = abs(vTile - 0.5) * 2.0;
    c += vec3(1.0, 0.85, 0.6) * smoothstep(0.988, 0.994, max(rim.x, rim.y)) * 1.4;
  } else c += vec3(0.1, 0.11, 0.18);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** The steps of one floor: on the beat at first, with off-beats between them the further on and the later the floor. */
function chartOf(floor: number): Arrow[] {
  const rng = seeded(900 + floor * 37);
  const list: Arrow[] = [];
  let way = Math.floor(rng() * 4);
  for (let b = LEAD; b < BEATS - 2; b++) {
    const bar = b % 8;
    // a breath now and then, never on the first beat of a bar
    if (bar === 7 || (bar === 3 && rng() < 0.4)) continue;
    // steps like to travel: the same way twice in a row is a rare joke
    way = rng() < 0.12 ? way : (way + 1 + Math.floor(rng() * 3)) % 4;
    list.push({ at: b * BEAT, way, hit: 0, when: 0 });
    if (b > LEAD + 7 && rng() < 0.08 + floor * 0.06 && bar !== 2 && bar !== 6) {
      way = (way + 1 + Math.floor(rng() * 3)) % 4;
      list.push({ at: (b + 0.5) * BEAT, way, hit: 0, when: 0 });
    }
  }
  return list;
}

export function createDance(g: Game, spots: FloorSpot[], find: Finder, glow: Glow, fonts: { display: string; text: string }): Dance {
  const offs: (() => void)[] = [];
  /* ------------------------------------------------------------- the floors */
  const slabs = spots.map((s, i) => {
    const geo = new THREE.BoxGeometry(FLOOR * 2, 0.06, FLOOR * 2).translate(s.x, 0.21, s.z);
    geo.setAttribute("aFloor", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count).fill(i), 1));
    return geo;
  });
  const geometry = slabs.length ? mergeGeometries(slabs) : new THREE.BufferGeometry();
  for (const s of slabs) s.dispose();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uBeat: { value: 0 }, uNight: { value: 0 }, uActive: { value: -1 }, uKit: { value: new THREE.Vector3() }, uWave: { value: new THREE.Vector2() }, uWaveColor: { value: new THREE.Color("#ffffff") } },
    ]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
  });
  const floors = new THREE.Mesh(geometry, material);
  floors.name = "dance floors";
  floors.frustumCulled = false;
  g.scene.add(floors);
  const u = material.uniforms;

  /* -------------------------------------------------------------- the track */
  const W = 768;
  const H = 288;
  const [canvas, c] = canvas2d(W, H);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const boardGeometry = new THREE.PlaneGeometry(5.2, (5.2 * H) / W);
  const boardMaterial = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false, fog: false });
  boardMaterial.color.setScalar(1.25);
  const board = new THREE.Mesh(boardGeometry, boardMaterial);
  board.name = "dance track";
  // over the sparks and the confetti too: it has to be read
  board.renderOrder = 90;
  board.visible = false;
  g.scene.add(board);

  let now: FloorSpot | null = null;
  let chart: Arrow[] = [];
  let t = 0;
  let beat = -1;
  let score = 0;
  let chain = 0;
  let best = 0;
  let word = "";
  let wordColor = "#ffffff";
  let wordAt = -9;
  let next = 0;
  let clip = 0;
  let wasSafe = false;
  let release: (() => void) | null = null;
  /** the press that ends a dance must not start the next one in the same breath */
  let restUntil = -1;
  let flickX = 0;
  let flickY = 0;
  const focus = new THREE.Vector3();
  const wave = u.uWave.value as THREE.Vector2;
  const LINE = 150;

  const arrow = (x: number, y: number, size: number, way: number, fill: string, edge: string, alpha: number) => {
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.rotate(WAY_TURN[way]);
    c.scale(size, size);
    c.beginPath();
    for (const [px, py] of [
      [0, -1],
      [0.92, -0.08],
      [0.92, 0.3],
      [0.36, -0.1],
      [0.36, 0.95],
      [-0.36, 0.95],
      [-0.36, -0.1],
      [-0.92, 0.3],
      [-0.92, -0.08],
    ])
      c.lineTo(px, py);
    c.closePath();
    c.lineJoin = "round";
    c.lineWidth = 0.2;
    c.strokeStyle = edge;
    c.stroke();
    c.fillStyle = fill;
    c.fill();
    c.restore();
  };
  const draw = () => {
    c.clearRect(0, 0, W, H);
    // the panel, two corners cut
    c.beginPath();
    for (const [x, y] of [
      [30, 6],
      [W - 6, 6],
      [W - 6, H - 30],
      [W - 30, H - 6],
      [6, H - 6],
      [6, 30],
    ])
      c.lineTo(x, y);
    c.closePath();
    c.fillStyle = "rgba(10,13,28,0.9)";
    c.fill();
    const pulse = Math.exp(-(((t / BEAT) % 1) + 1) % 1 * 4);
    c.lineWidth = 5;
    c.strokeStyle = WAY_COLORS[Math.max(0, beat) % 4];
    c.globalAlpha = 0.55 + pulse * 0.45;
    c.stroke();
    c.globalAlpha = 1;

    const y = 142;
    c.fillStyle = "rgba(143,160,255,0.12)";
    c.fillRect(22, y - 56, W - 44, 112);
    // the beats, running with the arrows
    const speed = (W - LINE - 20) / AHEAD;
    for (let b = Math.floor(t / BEAT); b * BEAT < t + AHEAD; b++) {
      const x = LINE + (b * BEAT - t) * speed;
      if (x < 24 || x > W - 24) continue;
      c.fillStyle = b % 4 ? "rgba(247,245,255,0.14)" : "rgba(247,245,255,0.34)";
      c.fillRect(x - 1.5, y - 56, 3, 112);
    }
    // the line, and the ring where an arrow has to be
    c.fillStyle = "#f7f5ff";
    c.fillRect(LINE - 3, y - 62, 6, 124);
    c.lineWidth = 6 + pulse * 5;
    c.strokeStyle = "#f7f5ff";
    c.beginPath();
    c.arc(LINE, y, 47 + pulse * 4, 0, 7);
    c.stroke();
    for (const a of chart) {
      const away = a.at - t;
      if (away > AHEAD || away < -0.6) continue;
      if (a.hit > 0) {
        // taken: it bursts where it was
        const k = (t - a.when) / 0.28;
        if (k < 1) arrow(LINE, y, 40 * (1 + k * 0.9), a.way, "#ffffff", WAY_COLORS[a.way], 1 - k);
        continue;
      }
      const x = LINE + away * speed;
      const k = clamp01((W - 30 - x) / 60);
      arrow(x, y, 40, a.way, a.hit < 0 ? "#4b5170" : WAY_COLORS[a.way], a.hit < 0 ? "#2a2f48" : "#0a0d1c", k * (a.hit < 0 ? clamp01(1 + (away + 0.2) * 3) : 1));
    }

    c.textBaseline = "middle";
    c.textAlign = "left";
    c.font = `800 34px ${fonts.display}`;
    const said = clamp01(1 - (t - wordAt) / 0.7);
    if (t < LEAD * BEAT) {
      c.fillStyle = "#f7f5ff";
      c.fillText("Match the arrows on the line", 34, 46);
    } else if (said > 0) {
      c.globalAlpha = clamp01(said * 2);
      c.fillStyle = wordColor;
      c.fillText(word, 34, 46);
      c.globalAlpha = 1;
    }
    c.textAlign = "right";
    if (chain > 2) {
      c.fillStyle = "#ffc933";
      c.fillText(`${chain} in a row`, W - 30, 46);
    }
    // how far the score has come, with the three grades marked on it
    const x0 = 34;
    const x1 = W - 34;
    const full = chart.length * 2;
    c.fillStyle = "rgba(247,245,255,0.16)";
    c.fillRect(x0, 226, x1 - x0, 14);
    const share = full ? score / full : 0;
    const grade = GRADES.find((q) => share >= q.from);
    c.fillStyle = grade?.color ?? "#8ea0ff";
    c.fillRect(x0, 226, (x1 - x0) * share, 14);
    for (const q of GRADES) {
      c.fillStyle = share >= q.from ? "#ffffff" : q.color;
      c.fillRect(x0 + (x1 - x0) * q.from - 2, 219, 5, 28);
    }
    c.textAlign = "left";
    c.font = `700 24px ${fonts.text}`;
    c.fillStyle = "#b9bfdc";
    const key = g.input.device === "gamepad" ? "Y" : "F";
    c.fillText(grade?.name ?? "No grade yet", x0, 262);
    c.textAlign = "right";
    c.fillText(g.input.device === "touch" ? "Flick the stick" : `${key} to stop`, x1, 262);
    texture.needsUpdate = true;
  };

  /* ---------------------------------------------------------------- the game */

  const stop = (finished: boolean) => {
    const floor = now;
    if (!floor) return;
    now = null;
    restUntil = g.time + 0.5;
    board.visible = false;
    u.uActive.value = -1;
    release?.();
    release = null;
    g.player.frozen = false;
    g.player.safe = wasSafe;
    if (!finished) return;
    const share = chart.length ? score / (chart.length * 2) : 0;
    const grade = GRADES.find((q) => share >= q.from);
    if (!grade) {
      g.ui.banner("info", "Out of step", "Press each arrow as it crosses the line", 3);
      g.player.emote("No");
      return;
    }
    const first = find.take("floors", floor.id, 0);
    // a floor that has been finished before still pays, but it is no way to earn a living
    const pay = first ? grade.pay : Math.round(grade.pay / 3);
    g.wallet.add(pay, "floors");
    g.ui.banner("stunt", grade.name, `${floor.label} · best chain ${best} · ${paid(pay)}`, 4);
    g.fx.burst(floor.x, 1.6, floor.z, grade.color, 36);
    if (grade === GRADES[0]) g.fx.fireworks(floor.x, floor.z, 3);
    g.player.emote(grade === GRADES[2] ? "Yes" : "ThumbsUp");
  };
  const begin = (floor: FloorSpot) => {
    if (now || g.player.mode !== "foot") return;
    now = floor;
    chart = chartOf(spots.indexOf(floor));
    t = 0;
    beat = -1;
    score = chain = best = next = 0;
    wordAt = -9;
    clip = 0;
    flickX = flickY = 0;
    wasSafe = g.player.safe;
    g.player.teleport(floor.x, floor.z, headingTo(floor.x, floor.z, g.camera.position.x, g.camera.position.z));
    g.player.frozen = true;
    g.player.safe = true;
    u.uActive.value = spots.indexOf(floor);
    release = g.cam.orbit(() => focus.set(floor.x, 2.05, floor.z), 6.6, 1.5, 0.11);
    g.audio.sfx("go");
  };
  const judge = (way: number) => {
    // the nearest arrow that is still due counts, whichever way it points: a wrong way is a miss
    let mine: Arrow | null = null;
    for (const a of chart) {
      if (a.hit !== 0) continue;
      const off = Math.abs(a.at - t);
      if (off > GOOD) continue;
      if (!mine || off < Math.abs(mine.at - t)) mine = a;
    }
    if (!mine || !now) return;
    mine.when = t;
    if (mine.way !== way) {
      mine.hit = -1;
      say("Wrong way", "#ff6b5c");
      chain = 0;
      return;
    }
    const spot = Math.abs(mine.at - t) <= SPOT_ON;
    mine.hit = spot ? 2 : 1;
    score += mine.hit;
    chain++;
    best = Math.max(best, chain);
    say(spot ? "On the beat" : "Good", spot ? "#ffc933" : "#4fdcff");
    wave.set(0.2, spot ? 1 : 0.6);
    (u.uWaveColor.value as THREE.Color).set(WAY_COLORS[way]);
    g.audio.sfx("pickup", { rate: 0.8 + (Math.min(chain, 16) / 16) * 0.5, volume: 0.55 });
    g.input.rumble(0, spot ? 0.5 : 0.25, 50);
    if (spot && chain % 8 === 0) g.fx.burst(now.x, 1.2, now.z, WAY_COLORS[way], 16);
  };
  const say = (text: string, color: string) => {
    word = text;
    wordColor = color;
    wordAt = t;
  };
  const listen = () => {
    for (let w = 0; w < 4; w++) if (g.input.pressed(WAYS[w])) judge(w);
    if (g.input.device === "keyboard") return;
    // a flick of the stick counts as a press: once per flick
    const x = Math.abs(g.input.moveX) > 0.6 ? Math.sign(g.input.moveX) : Math.abs(g.input.moveX) < 0.35 ? 0 : flickX;
    const y = Math.abs(g.input.moveY) > 0.6 ? Math.sign(g.input.moveY) : Math.abs(g.input.moveY) < 0.35 ? 0 : flickY;
    if (x && x !== flickX && Math.abs(g.input.moveX) >= Math.abs(g.input.moveY)) judge(x > 0 ? 3 : 0);
    else if (y && y !== flickY && Math.abs(g.input.moveY) > Math.abs(g.input.moveX)) judge(y > 0 ? 2 : 1);
    flickX = x;
    flickY = y;
  };

  for (const s of spots) {
    find.mark({ x: s.x, z: s.z, district: g.world.districtAt(s.x, s.z).id, icon: "dance", label: "Dance floor", near: 170, known: true, done: () => find.has("floors", s.id) });
    if (s.party) {
      const end = g.peds.gather?.(s.party.x, s.party.z, { mood: "dance", count: 3, radius: 1.9 });
      if (end) offs.push(end);
    }
    offs.push(
      g.interact.add({
        x: s.x,
        z: s.z,
        radius: FLOOR + 0.3,
        label: "Dance",
        mode: "foot",
        priority: 2,
        when: () => !now && g.time > restUntil && !find.busy() && !g.ui.get().card && g.player.grounded && g.player.health > 0,
        onUse: () => begin(s),
      }),
    );
  }
  offs.push(
    g.events.on("player:down", () => stop(false)),
    g.events.on("mission:start", () => stop(false)),
    g.events.on("heat:caught", () => stop(false)),
  );

  const amber = new THREE.Color(PALETTE.sun);
  const teal = new THREE.Color(PALETTE.green).lerp(new THREE.Color("#ffffff"), 0.1);
  const washes = ["#ff3d98", "#35a8ff", "#35e8a6", "#ffb020"].map((h) => new THREE.Color(h));
  return {
    get on() {
      return now !== null;
    },
    get chart() {
      return chart.map((a) => ({ at: a.at, way: WAYS[a.way] }));
    },
    get clock() {
      return t;
    },
    update(dt) {
      const night = clamp01(g.env.night);
      const p = g.player.pos;
      const cam = g.camera.position;
      u.uNight.value = night;
      wave.set(wave.x + dt * 9, Math.max(0, wave.y - dt * 1.8));
      const kit = u.uKit.value as THREE.Vector3;
      kit.set(p.x, p.z, g.player.mode === "foot" && p.y < 1 ? 1 : 0);
      if (!now) u.uBeat.value = g.time / BEAT;
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        const d = Math.hypot(s.x - cam.x, s.z - cam.z);
        if (d > 200) continue;
        const done = find.has("floors", s.id);
        // the floor throws its colours on the ground round it
        const beatNow = Math.floor(u.uBeat.value * (now === s ? 1 : 0.5));
        glow.disc(s.x, 0.25, s.z, FLOOR * 2.3, washes[(beatNow + i) % washes.length], 0.1 + night * 0.22);
        if (now === s) continue;
        if (d < 110) glow.sign(s.x, 2.5 + Math.sin(g.time * 2 + i) * 0.07, s.z, 0.95, done ? SIGN.noteDone : SIGN.note);
        if (d > 12) glow.beam(s.x, 0.3, s.z, 0.5, 14, done ? teal : amber, 0.2 + night * 0.26);
      }
      if (!now) return;

      t += dt;
      u.uBeat.value = t / BEAT;
      const b = Math.floor(t / BEAT);
      if (b !== beat) {
        beat = b;
        // the beat itself: a low knock on each, a tick between
        g.audio.sfx("land", { volume: b % 4 ? 0.4 : 0.6, rate: 1.25 });
        if (b < LEAD) g.audio.sfx("countdown", { volume: 0.5, rate: b === LEAD - 1 ? 1.5 : 1 });
      }
      const half = Math.floor(t / BEAT + 0.5);
      if (half !== next) {
        next = half;
        g.audio.sfx("click", { volume: 0.35, rate: 1.9 });
      }
      clip -= dt;
      if (clip <= 0) {
        clip = DANCE_LOOP;
        g.player.emote("Dance");
      }
      if (t > 0.4 && g.input.pressed("interact")) {
        stop(false);
        return;
      }
      listen();
      for (const a of chart) {
        if (a.hit === 0 && t - a.at > GOOD) {
          a.hit = -1;
          chain = 0;
          say("Missed", "#8f97b8");
        }
      }
      draw();
      // it hangs over the dancer, turned to the camera whichever way that has drifted
      const away = headingTo(now.x, now.z, cam.x, cam.z);
      board.position.set(now.x - Math.sin(away) * 0.5, 3.45, now.z - Math.cos(away) * 0.5);
      board.quaternion.copy(g.camera.quaternion);
      const grow = clamp(t / 0.25, 0.01, 1);
      board.scale.setScalar(grow * (2 - grow));
      board.visible = true;
      if (Math.hypot(p.x - now.x, p.z - now.z) > FLOOR + 2 || g.player.mode !== "foot") stop(false);
      else if (t >= BEATS * BEAT) stop(true);
    },
    dispose() {
      stop(false);
      for (const off of offs) off();
      g.scene.remove(floors, board);
      geometry.dispose();
      material.dispose();
      texture.dispose();
      boardGeometry.dispose();
      boardMaterial.dispose();
    },
  };
}
