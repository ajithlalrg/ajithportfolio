import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { kits, paint } from "@/lib/kit";
import { clamp, ease, glyph, merge, Model, plastic, type Live } from "./parts";
import { me, models, pot, team } from "./models";
import { cutSprue, wordSprue, type Cut, type Sprue } from "./sprue";

const TALL = 10; // the screen is always this many units high at the distance of the models
const FOV = 22; // a long lens: parts that come towards the viewer do not swell much
const PI = Math.PI;
/** How far into a step the page must scroll before the step begins, as a share of the whole pinned stretch. */
const START = 0.012;
/** Seconds a step takes when nobody scrolls it along, seconds for what follows a step, and seconds for the empty frame to leave. */
const STEP_TIME = 0.9,
  TAIL_TIME = 0.4,
  LEAVE_TIME = 0.85;
/** A project's build: the frame is in by FIRST, each step takes LEN of the pinned stretch, and the frame leaves over FALL. The rest is for looking. */
const FIRST = 0.05,
  LEN = 0.17,
  FALL = 0.17;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const span = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

const m4 = new THREE.Matrix4(),
  m5 = new THREE.Matrix4(),
  v = new THREE.Vector3(),
  w = new THREE.Vector3(),
  one = new THREE.Vector3(),
  q1 = new THREE.Quaternion(),
  q2 = new THREE.Quaternion(),
  q3 = new THREE.Quaternion(),
  eu = new THREE.Euler(),
  Z = new THREE.Vector3(0, 0, 1);

type Part = Cut & {
  mesh: THREE.Mesh;
  u: ReturnType<typeof plastic>["u"];
  /** when it leaves the frame, and when it is in place */
  a: number;
  b: number;
  axis: THREE.Vector3;
  live: THREE.Matrix4;
};

/** Turns cut parts into meshes that share one plastic colour. */
function makeParts(sprue: Sprue, color: string) {
  const root = new THREE.Group(),
    frame = new THREE.Group();
  const runners = new THREE.Mesh(sprue.runners, plastic(color).m);
  runners.castShadow = runners.receiveShadow = true;
  frame.add(runners);
  root.add(frame);
  const parts = sprue.cuts.map((c, i): Part => {
    const { m, u } = plastic(color, c.piece.clear);
    const mesh = new THREE.Mesh(c.geo, m);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    const axis = new THREE.Vector3(Math.sin(i * 2.1), Math.cos(i * 1.3), Math.sin(i * 0.7) * 0.6).normalize();
    return { ...c, mesh, u, a: 0, b: 1, axis, live: new THREE.Matrix4() };
  });
  return { root, frame, parts };
}
type Made = ReturnType<typeof makeParts>;

/** A model that is put together from its frame as `q` goes from 0 to 1. */
class Build {
  made: Made;
  private c = new THREE.Vector3();
  private ms = 1;
  private done = -1;
  private wasDone = false;
  private from = 0;
  private to = 1;
  private ends: number[] = [];
  private gates: [number, number][] = [];
  private fall = FALL;
  private tail = 0;
  /** how far the building has got, measured like the scrolling, and where the eased scrolling was a frame ago */
  private head = NaN;
  private led = 0;
  /** the last part is in and the frame is on its way out */
  built = false;
  /** the empty frame goes up and away instead of down: for a model that is pinned above its text */
  lift = false;
  spin = 0;
  fling = 0;
  constructor(
    private model: Model,
    color: string,
    tabColor: string,
    readonly W: number,
    readonly H: number,
    fit: [number, number],
  ) {
    const sprue = cutSprue(model, W, H);
    this.made = makeParts(sprue, color);
    const tabMat = new THREE.MeshStandardMaterial({ color: tabColor, roughness: 0.5 });
    for (const t of sprue.tabs) {
      const d = new THREE.Mesh(glyph(t.text, 0.52, 0.05, 0.01), tabMat);
      d.position.set(t.x, t.y, 0.09);
      this.made.frame.add(d);
    }
    const box = new THREE.Box3();
    for (const p of this.made.parts)
      box.expandByPoint(v.copy(p.mid).addScaledVector(p.size, 0.5)).expandByPoint(v.copy(p.mid).addScaledVector(p.size, -0.5));
    box.getCenter(this.c);
    box.getSize(v);
    // wide enough to be turned right round without leaving its space
    this.ms = Math.min(fit[0] / Math.hypot(v.x, v.z), fit[1] / v.y);
    const steps = Math.max(...model.pieces.map((p) => p.step)) + 1;
    this.retime(Array.from({ length: steps }, (_, s) => [FIRST + s * LEN, FIRST + (s + 1) * LEN]));
  }
  /**
   * Sets the stretch of scrolling in which each step happens, the stretch in which the empty frame leaves, and how
   * much scrolling after a step still belongs to it (the figure on the stairs hops once its block has landed).
   */
  retime(windows: [number, number][], fall = FALL, tail = 0) {
    this.fall = fall;
    this.tail = tail;
    this.gates = windows;
    this.from = windows[0][0];
    this.to = windows[windows.length - 1][1];
    this.ends = windows.map((x) => x[1]);
    windows.forEach(([a, b], s) => {
      const group = this.made.parts.filter((p) => p.piece.step === s),
        long = (b - a) * (group.length > 1 ? 0.6 : 0.9);
      group.forEach((p, i) => {
        p.a = a + ((b - a - long) * i) / Math.max(1, group.length - 1);
        p.b = p.a + long;
      });
    });
  }
  /** how many steps have started */
  get step() {
    const q = this.head;
    return this.made.parts.reduce((n, p) => (q > p.a + 0.02 ? Math.max(n, p.piece.step + 1) : n), 0);
  }
  /** The next time the model is seen it stands as the scrolling has left it, without playing what was missed. */
  forget() {
    this.head = NaN;
  }
  /**
   * Scrolling starts a step. Once started, a step always runs to its end: at its own pace if the scrolling stops, and
   * at the speed of the scrolling if that is faster. Scrolling back undoes a whole step in the same way. Before the
   * first step, the frame simply follows the scrolling.
   */
  private advance(lead: number, raw: number, dt: number) {
    const { gates } = this,
      last = gates.length - 1,
      end = this.to + this.fall;
    // where the building comes to rest for this much scrolling
    let rest = Math.min(raw, gates[0][0]);
    for (let i = 0; i <= last; i++) {
      const [a, b] = gates[i];
      if (raw <= a + START) break;
      rest = i === last ? end : Math.max(b + this.tail, Math.min(raw, gates[i + 1][0]));
    }
    const h = this.head,
      moved = lead - this.led;
    this.led = lead;
    if (Number.isNaN(h) || dt <= 0) return (this.head = rest);
    if (rest > h) this.head = Math.min(rest, h + Math.max(this.pace(h, true) * dt, moved));
    else if (rest < h) this.head = Math.max(rest, h - Math.max(this.pace(h, false) * dt, -moved));
    return this.head;
  }
  /** how fast the building moves by itself at this point, in shares of the stretch a second */
  private pace(h: number, forward: boolean) {
    const { gates } = this;
    if (forward ? h < gates[0][0] : h <= gates[0][0]) return 0;
    for (const [a, b] of gates) {
      if (forward ? h >= a && h < b : h > a && h <= b) return (b - a) / STEP_TIME;
      if (this.tail && (forward ? h >= b && h < b + this.tail : h > b && h <= b + this.tail)) return this.tail / TAIL_TIME;
    }
    // past the last step the empty frame leaves; between two steps nothing moves, so there is nothing to wait for
    return (forward ? h >= this.to : h > this.to) ? this.fall / LEAVE_TIME : 1000;
  }
  /** every part at rest as one mesh, for the shelf */
  static whole(model: Model) {
    const group = new THREE.Group(),
      inner = new THREE.Group();
    for (const clear of [false, true]) {
      const shapes = model.pieces.filter((p) => p.clear === clear).flatMap((p) => p.shapes);
      if (!shapes.length) continue;
      const { geo } = merge(shapes, false),
        { m, u } = plastic("#fff", clear);
      u.paint.value = 1;
      u.light.value = 0.5;
      if (clear) m.opacity = 0.5;
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = !clear;
      mesh.receiveShadow = true;
      inner.add(mesh);
    }
    const box = new THREE.Box3().setFromObject(inner),
      size = box.getSize(new THREE.Vector3()),
      s = 1 / Math.max(size.y, size.x, size.z * 0.7);
    inner.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-s);
    inner.scale.setScalar(s);
    group.add(inner);
    return { group, half: (size.y * s) / 2 };
  }
  /** `lead` is the scrolling, eased; `raw` is the scrolling itself. Both run from 0 to 1 over the pinned stretch. */
  update(lead: number, raw: number, t: number, dt: number, tilt: THREE.Vector2) {
    const { frame, parts } = this.made,
      { live } = this.model,
      q = this.advance(lead, raw, dt);
    // the frame swings in, steps back while the model is put together, then drops away
    const into = ease(span(q, this.from - 0.25, this.from)),
      back = ease(span(q, this.from, this.from + 0.24)),
      drop = span(q, this.to - this.fall * 0.2, this.to + this.fall * 0.8) ** 2,
      way = this.lift ? 1 : -1;
    const fs = mix(1, 0.94, back);
    frame.position.set(0, mix(-0.8, 0, into) + back * 0.2 + way * drop * 17, mix(1.4, 0, into) - back * 1.2);
    frame.rotation.set(
      mix(-0.75, -0.06, into) + way * drop * 0.9 + tilt.y * 0.06,
      mix(0.7, 0.12, into) + tilt.x * 0.08,
      mix(0.14, 0, into) + drop * 0.5,
    );
    frame.scale.setScalar(fs);
    frame.visible = drop < 0.98;

    const finished = (this.built = q > this.to + this.fall * 0.15);
    if (finished !== this.wasDone) {
      this.wasDone = finished;
      if (finished) this.done = t;
    }
    const since = finished ? t - this.done : 0,
      on = finished ? ease(clamp((since - 0.25) / 1.1)) : 0,
      pop = finished ? 1 + 0.11 * Math.exp(-5 * since) * Math.sin(since * 19) : 1;
    this.spin += this.fling * dt;
    this.fling *= Math.exp(-dt * 2.6);
    const [px, py] = this.model.pose;
    eu.set(
      px + tilt.y * 0.1,
      py + mix(-0.5, 0, ease(span(q, this.from - 0.1, this.to))) + Math.sin(since * 0.55) * 0.42 + this.spin + tilt.x * 0.16,
      0,
    );
    q1.setFromEuler(eu);
    const front = 0.6 * (1 - ease(span(q, this.to, this.to + this.fall)));

    for (const p of parts) p.live.identity();
    if (live) {
      const hit = (id: string, m: THREE.Matrix4) => {
        for (const p of parts) if (p.piece.id.startsWith(id)) p.live.premultiply(m);
      };
      const l: Live = {
        t: since,
        q,
        ends: this.ends,
        on,
        move: (id, x, y, z) => hit(id, m4.makeTranslation(x, y, z)),
        turn: (id, [x, y, z], axis, a) => {
          if (axis === "x") m4.makeRotationX(a);
          else if (axis === "y") m4.makeRotationY(a);
          else m4.makeRotationZ(a);
          m4.premultiply(m5.makeTranslation(x, y, z)).multiply(m5.makeTranslation(-x, -y, -z));
          hit(id, m4);
        },
      };
      live(l);
    }

    for (const p of parts) {
      const { mesh, seat } = p,
        k = span(q, p.a, p.b);
      // where it belongs
      m4.copy(p.live)
        .multiply(m5.makeTranslation(p.mid.x, p.mid.y, p.mid.z))
        .decompose(v, q2, one);
      v.sub(this.c).multiplyScalar(this.ms * pop);
      w.copy(v).setZ(v.z + 0.4);
      w.multiplyScalar(1.5 / (w.length() || 1)).applyQuaternion(q1);
      v.applyQuaternion(q1);
      v.z += front;
      q2.premultiply(q1);
      if (k >= 1) {
        mesh.position.copy(v);
        mesh.quaternion.copy(q2);
        mesh.scale.setScalar(this.ms * pop);
      } else {
        // where it hangs, and the way from there: off the frame, across, and the last bit straight in
        const fly = ease(span(k, 0.08, 0.76)),
          click = span(k, 0.76, 1) ** 2.4;
        v.addScaledVector(w, 1 - click);
        mesh.position.copy(seat.p).multiplyScalar(fs).applyEuler(frame.rotation).add(frame.position).lerp(v, fly);
        mesh.position.z += Math.sin(PI * fly) * 1.3;
        q3.setFromEuler(frame.rotation).multiply(seat.q);
        // it wiggles before it comes loose
        if (k > 0 && k < 0.14) q3.multiply(m2q(Math.sin(k * 180) * 0.16));
        mesh.quaternion.copy(q3).slerp(q2, fly);
        if (fly > 0 && fly < 1) mesh.quaternion.premultiply(q3.setFromAxisAngle(p.axis, fly * PI * 2));
        mesh.scale.setScalar(mix(seat.s * fs, this.ms, fly));
      }
      const wet = span(k, 0.5, 0.95);
      p.u.paint.value = wet;
      p.u.light.value = on * 0.75;
      if (p.piece.clear) (mesh.material as THREE.Material).opacity = mix(1, 0.5, wet);
    }
  }
}
const qz = new THREE.Quaternion();
const m2q = (a: number) => qz.setFromAxisAngle(Z, a);

/** Letters on a frame. */
class Word {
  made: Made;
  private hop: { v: number; y: number; wet: number; want: number; reached: boolean }[];
  constructor(
    rows: string[],
    readonly W: number,
    readonly H: number,
    color: string,
    inks: string[],
    filler?: (m: Model) => void,
  ) {
    this.made = makeParts(wordSprue(rows, W, H, inks, filler), color);
    this.hop = this.made.parts.map(() => ({ v: 0, y: 0, wet: 0, want: 0, reached: false }));
  }
  /** a push from the pointer: the letter gets painted and bounces */
  poke(mesh: THREE.Object3D) {
    const h = this.hop[this.made.parts.findIndex((p) => p.mesh === mesh)];
    if (!h || h.y > 0.02) return;
    h.v = 5.5;
    h.want = 1;
  }
  /**
   * `enter` 0 to 1 swings the frame in, and `painted` 0 to 1 paints the letters from first to last.
   * `gone` is how many screens the page has scrolled since the word was at rest: the letters snap off one after
   * another and fall out of the picture. `screen` is the height of a screen in the word's own units.
   */
  update(enter: number, gone: number, painted: number, dt: number, tilt: THREE.Vector2, t: number, screen = 0) {
    const { frame, parts } = this.made,
      loose = span(gone, 0.04, 0.6);
    // swings in like a sign on a hook, and settles
    const swing = enter >= 1 ? 0 : 1 - ease(clamp(enter * 1.6)) + Math.exp(-enter * 5) * Math.sin(enter * 22) * 0.12;
    frame.position.set(0, swing * 7, -swing * 2);
    frame.rotation.set(
      -0.1 - swing * 1.1 + tilt.y * 0.1 + Math.sin(t * 0.8) * 0.012,
      0.1 + swing * 0.5 + tilt.x * 0.14,
      swing * 0.12 + loose * 0.1,
    );
    q1.setFromEuler(frame.rotation);
    parts.forEach((p, i) => {
      const h = this.hop[i],
        order = ((i * 7) % parts.length) / parts.length,
        from = 0.04 + order * 0.25,
        k = span(gone, from, from + 0.31);
      h.v -= 22 * dt;
      h.y = Math.max(0, h.y + h.v * dt);
      if (h.y === 0) h.v = 0;
      // the brush reaches it: a little jump, and it stays painted
      const reached = painted * parts.length > i + 0.5;
      if (reached && !h.reached && dt > 0 && painted < 1) h.v = 4.2;
      h.reached = reached;
      const want = Math.max(h.want, k > 0 || reached ? 1 : 0);
      h.wet += (want - h.wet) * (1 - Math.exp(-dt * 5));
      p.u.paint.value = h.wet;
      v.copy(p.seat.p);
      v.z += h.y * 0.8;
      v.applyQuaternion(q1).add(frame.position);
      const side = p.seat.p.x / (this.W / 2);
      v.x += side * k * 3.5;
      // Once loose, a letter no longer rides up with the page: it falls a screen and a half, right out of the picture.
      v.y += Math.sin(Math.min(1, k * 2) * PI) * 0.7 - (k * k * 1.5 + Math.max(0, gone - from)) * screen;
      v.z += k * 3.2;
      p.mesh.position.copy(v);
      p.mesh.quaternion.copy(q1).premultiply(q2.setFromAxisAngle(p.axis, k * 4 + h.y * 0.5));
      p.mesh.scale.setScalar(p.seat.s);
      p.mesh.visible = k < 1;
    });
  }
}

type Rect = { x: number; y: number; w: number; h: number };
/**
 * The picture of the plastic that belongs to one section. Its canvas is fixed to the section, or to the part of the
 * section that stays pinned, so the browser itself moves it with the page and the plastic can never trail the scrolling.
 */
type View = {
  section: HTMLElement;
  anchor: HTMLElement;
  sticky: boolean;
  canvas: HTMLCanvasElement;
  pen: CanvasRenderingContext2D;
  top: number;
  height: number;
  pin: number;
  /** how far above and below its section the plastic may show, in screens */
  reach: [number, number];
  shift: number;
  shown: boolean;
};
type Slot = {
  section: HTMLElement;
  spot: HTMLElement;
  view: View;
  group: THREE.Group;
  /** the sheet of page behind it, and how far behind, in the slot's own units */
  wall: THREE.Mesh;
  back: number;
  /** size in units that has to fit in the spot */
  size: [number, number];
  /** `progress` is the scrolling, eased a little; `raw` is the scrolling itself */
  draw(progress: number, t: number, dt: number, raw: number): void;
  /** stays put while its section scrolls by; `pin` is the height of the part that stays */
  sticky: boolean;
  pin: number;
  top: number;
  height: number;
  rect: Rect;
  scale: number;
  /** progress, eased a little behind the scrolling, and how closely it follows */
  smooth: number;
  rate: number;
  seen: boolean;
  build?: Build;
  built?: boolean;
  word?: Word;
  step?: number;
  steps?: number;
  /** Called when the layout changes. It only reads the page; what it wants changed there, it hands back. */
  fit?: () => void | (() => void);
};

export type Options = {
  host: HTMLElement;
  page: HTMLElement;
  signal: AbortSignal;
  /** Made by the page before this code is fetched, so a device that cannot draw 3D never downloads it. */
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  /** Called when the graphics chip has taken the picture away and not given it back. */
  lost?: () => void;
};

export async function startKit({ host, page, signal, canvas, context, lost }: Options): Promise<boolean> {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  let wide = host.clientWidth,
    high = host.clientHeight;
  // While the page is on its way to paper it shows pictures, and the place for the plastic is not laid out. Nothing
  // is measured, drawn or built meanwhile: the sizes from before are kept and taken again when the place is back.
  const hidden = () => !host.clientWidth || !host.clientHeight;
  let shown = !hidden(),
    frames = 0;
  /** Whether the place is laid out now. When it comes back, the picture is drawn afresh whatever it last held. */
  const present = () => {
    const now = !hidden();
    if (now && !shown) frames = 0;
    return (shown = now);
  };
  const laidOut = async () => {
    while (!signal.aborted && hidden()) await new Promise((r) => setTimeout(r, 250));
  };
  const small = Math.min(wide, high) < 600;
  // Sharp enough for each screen, but never more than about four million pixels a frame, and softer on a device that
  // cannot keep up (see `pace`). The text is ordinary page text and stays crisp.
  let soft = 1;
  const sharpness = () => Math.max(1, soft * Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(4e6 / (wide * high)))));
  let ratio = sharpness();
  renderer.setPixelRatio(ratio);
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production"; // checking makes the page wait for each shader
  // No tone mapping: a part painted tomato is exactly the tomato of the page behind it.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 60);
  const FAR = (camera.position.z = TALL / 2 / Math.tan((FOV / 360) * PI));
  const listeners = new AbortController(),
    on = { signal: listeners.signal, passive: true } as const;
  const watch = new ResizeObserver(() => resize());
  const views: View[] = [];
  /**
   * Normally the plastic is drawn once, off the page, and each section's own canvas takes its part of the picture.
   * `direct` is the plain way, one canvas fixed over the whole page: used where taking the picture is slow.
   */
  let direct = false;
  /** Shaders being compiled in the background. Three keeps asking the chip about them, so nothing is taken from it meanwhile. */
  let compiling: Promise<unknown> = Promise.resolve();
  /** The chip has taken its picture away, and the timer that waits for it to come back. */
  let away = false,
    gone = 0;
  /** The reflections: a picture of the studio, made on the chip. */
  let lamp: THREE.WebGLRenderTarget | undefined;
  const dispose = () => {
    listeners.abort();
    watch.disconnect();
    clearTimeout(gone);
    renderer.setAnimationLoop(null);
    for (const v of views) v.canvas.remove();
    canvas.remove();
    const release = () => {
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) m.dispose();
      });
      lamp?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
    compiling.then(release, release);
  };
  signal.addEventListener("abort", dispose, { once: true });

  // Studio light for the reflections. Its shaders compile in the background, so the page never waits for them.
  const studio = new RoomEnvironment(),
    spare = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  renderer.setRenderTarget(spare);
  await (compiling = renderer.compileAsync(studio, camera));
  renderer.setRenderTarget(null);
  spare.dispose();
  if (signal.aborted) return false;
  const reflect = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    lamp?.dispose();
    lamp = pmrem.fromScene(studio, 0.04);
    scene.environment = lamp.texture;
    pmrem.dispose();
  };
  reflect();
  scene.environmentIntensity = 0.3;

  // The chip can take everything it holds away (its driver restarts, a phone runs short of memory). When the browser
  // gives it back, three makes its own things again and the reflections are made again here. If it has not come back
  // after four seconds of the page being looked at, the page goes over to pictures.
  const wait = () => {
    clearTimeout(gone);
    if (away && !document.hidden) gone = window.setTimeout(() => lost?.(), 4000);
  };
  canvas.addEventListener("webglcontextlost", () => ((away = true), wait()), on);
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      away = false;
      wait();
      reflect();
    },
    on,
  );
  // The page gets a turn between the heavier steps, so a tap or a scroll never waits for all of them.
  await breathe();
  await laidOut();
  if (signal.aborted) return false;

  const sun = new THREE.DirectionalLight("#fff", 1.6);
  sun.position.set(-4.5, 7.5, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target, new THREE.HemisphereLight("#fff", "#b9b3e6", 0.4));

  // Behind each model the page is a sheet that catches its shadow. The sheet fades out at its edges, before the text
  // starts, so a shadow never makes words harder to read.
  const shade = new THREE.ShadowMaterial({ color: paint.ink, opacity: 0.22 });
  shade.onBeforeCompile = (x) => {
    x.vertexShader = x.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vAt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = uv;");
    x.fragmentShader = x.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vAt;")
      .replace(
        "opacity * ( 1.0 - getShadowMask() )",
        "opacity * ( 1.0 - getShadowMask() ) * smoothstep( 0.0, 0.07, min( vAt.x, 1.0 - vAt.x ) ) * smoothstep( 0.0, 0.07, min( vAt.y, 1.0 - vAt.y ) )",
      );
  };
  const sheet = new THREE.PlaneGeometry(1, 1);

  // ── What goes where ──
  const slots: Slot[] = [];
  const find = (id: string) => page.querySelector<HTMLElement>(`#${id}`)!;
  const viewOf = (section: HTMLElement, spot: HTMLElement) => {
    let view = views.find((v) => v.section === section);
    if (view) return view;
    const pinned = spot.closest<HTMLElement>("[data-pin]"),
      canvas = document.createElement("canvas");
    canvas.className = "mk-view";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = canvas.height = 0;
    view = {
      section,
      anchor: pinned ?? section,
      sticky: !!pinned,
      canvas,
      pen: canvas.getContext("2d")!,
      top: 0,
      height: 0,
      pin: 0,
      reach: [0.12, 0.12],
      shift: NaN,
      shown: false,
    };
    if (!direct) view.anchor.prepend(canvas);
    views.push(view);
    return view;
  };
  const place = (
    section: HTMLElement,
    spot: HTMLElement,
    root: THREE.Group,
    size: [number, number],
    draw: Slot["draw"],
    back: number,
    more: Partial<Slot> = {},
  ) => {
    const wall = new THREE.Mesh(sheet, shade);
    wall.receiveShadow = true;
    root.visible = wall.visible = false;
    scene.add(root, wall);
    const slot: Slot = {
      section,
      spot,
      view: viewOf(section, spot),
      group: root,
      wall,
      size,
      draw,
      back,
      sticky: !!spot.closest("[data-pin]"),
      pin: 0,
      top: 0,
      height: 0,
      rect: { x: 0, y: 0, w: 1, h: 1 },
      scale: 1,
      smooth: NaN,
      rate: 7,
      seen: false,
      ...more,
    };
    slots.push(slot);
    return slot;
  };
  const tilt = new THREE.Vector2(),
    aim = new THREE.Vector2();
  /** the bottom of the page: no canvas may reach past it, or the page would grow */
  let foot = 0;
  function measure() {
    if (!present()) return;
    wide = host.clientWidth;
    high = host.clientHeight;
    // Every place is asked first and the changes are made together, so the page is laid out once more, not once each.
    for (const change of slots.map((s) => s.fit?.())) change?.();
    foot = page.getBoundingClientRect().bottom + scrollY;
    const lefts = views.map((v) => {
      const a = v.section.getBoundingClientRect(),
        pin = v.sticky ? v.anchor.getBoundingClientRect() : a;
      v.top = a.top + scrollY;
      v.height = a.height;
      v.pin = pin.height;
      return pin.left;
    });
    for (const s of slots) {
      const a = s.section.getBoundingClientRect(),
        pin = s.sticky ? s.spot.closest("[data-pin]")!.getBoundingClientRect() : a,
        b = s.spot.getBoundingClientRect();
      s.top = a.top + scrollY;
      s.height = a.height;
      s.pin = pin.height;
      s.rect = { x: b.left + b.width / 2, y: b.top + b.height / 2 - pin.top, w: b.width, h: b.height };
      s.scale = (Math.min(b.width / s.size[0], b.height / s.size[1]) * TALL) / high;
    }
    // Every canvas is as large as the screen, and lies over the screen whenever its section is pinned.
    views.forEach((v, i) => Object.assign(v.canvas.style, { left: `${-lefts[i]}px`, width: `${wide}px`, height: `${high}px` }));
  }
  let sized = "";
  const resize = () => {
    if (!present()) return;
    wide = host.clientWidth;
    high = host.clientHeight;
    if (ratio !== sharpness()) renderer.setPixelRatio((ratio = sharpness()));
    // A phone reports a new size each time its address bar slides away, though the picture stays as large as it was.
    if (sized !== (sized = [wide, high, ratio].join())) renderer.setSize(wide, high, false);
    if (direct) Object.assign(canvas.style, { width: `${wide}px`, height: `${high}px` });
    camera.aspect = wide / high;
    camera.updateProjectionMatrix();
    const half = (TALL / 2) * camera.aspect;
    Object.assign(sun.shadow.camera, { left: -half - 4, right: half + 4, top: 9, bottom: -9, near: 1, far: 36 });
    sun.shadow.camera.updateProjectionMatrix();
    measure();
  };

  const tallSpot = (spot: HTMLElement) => spot.clientWidth / Math.max(1, spot.clientHeight) < 1.15;
  /** Wide capitals are the capital letters in the letter file, narrow capitals are its small letters. */
  const wording = (spot: HTMLElement, rows: string[], height: number, narrowBelow: number, least: number) => {
    const shape = spot.clientWidth / Math.max(1, spot.clientHeight),
      narrow = shape < narrowBelow;
    return {
      rows: narrow ? rows.map((r) => r.toLowerCase()) : rows,
      W: height * clamp(shape, narrow ? least : narrowBelow, 4),
      H: height,
    };
  };
  let born = 0;
  {
    const section = find("top"),
      spot = section.querySelector<HTMLElement>(".spot")!,
      { rows, W, H } = wording(spot, ["AJITH", "LAL R"], 5, 1.5, 1.05);
    const word = new Word(rows, W, H, paint.cobalt, [paint.tomato, paint.sun, paint.green, paint.white, paint.ink], me);
    const slot = place(
      section,
      spot,
      word.made.root,
      [W * 1.1, H * 1.16],
      (p, t, dt) => {
        if (!born) born = t;
        const age = t - born;
        word.update(
          still ? 1 : age / 1.7,
          still ? 0 : p,
          still ? 1 : span(age, 1.5, 2.9),
          dt,
          tilt,
          still ? 0 : t,
          TALL / slot.scale,
        );
      },
      1.2,
      { word },
    );
    // the letters that come loose fall past the end of their own section
    slot.view.reach = [0.12, 2];
  }
  await breathe();
  if (signal.aborted) return false;
  resize();

  const buildKit = (key: (typeof kits)[number]) => {
    const section = find(key.id),
      spot = section.querySelector<HTMLElement>(".spot")!;
    const model = new Model();
    models[key.key](model);
    const [W, H] = tallSpot(spot) ? [6.2, 5.6] : [8.8, 5.4];
    const tab = key.plastic === paint.cobalt || key.plastic === paint.tomato ? paint.white : paint.ink;
    const b = new Build(model, key.plastic, tab, W, H, [W * 0.96, H * 0.98]);
    const front = section.querySelector<HTMLElement>(".mk-front")!,
      about = section.querySelector<HTMLElement>(".mk-about")!,
      steps = section.querySelector<HTMLElement>(".mk-steps")!;
    // On a wide screen the words stand under the name, and the name is as large as they let it be. The stylesheet
    // allows for the longest words of any project; here each project is told what its own words take (--words).
    // On a small phone the part with the words may be taller than the screen; the name is told how tall (--front).
    const told = { "--words": "", "--front": "" };
    const fit = () => {
      const style = getComputedStyle(front),
        beside = steps.offsetLeft >= about.offsetLeft + about.offsetWidth - 1,
        least = parseFloat(style.minHeight) || 0;
      const now = {
        "--words": beside
          ? `${Math.ceil(Math.max(about.offsetHeight, steps.offsetHeight) + parseFloat(style.paddingBottom) + parseFloat(style.rowGap))}px`
          : "",
        "--front": least && front.offsetHeight > least + 1 ? `${front.offsetHeight}px` : "",
      };
      if (now["--words"] === told["--words"] && now["--front"] === told["--front"]) return;
      return () => {
        for (const name of ["--words", "--front"] as const) {
          told[name] = now[name];
          if (now[name]) section.style.setProperty(name, now[name]);
          else section.style.removeProperty(name);
        }
      };
    };
    place(
      section,
      spot,
      b.made.root,
      [W, H + 0.7],
      (q, t, dt, raw) => (still ? b.update(2, 2, 0, 0, tilt) : b.update(q, raw, t, dt, tilt)),
      2,
      { build: b, steps: 3, rate: 12, fit },
    );
  };
  const buildTeam = () => {
    const section = find("experience"),
      spot = section.querySelector<HTMLElement>(".spot")!,
      stage = spot.closest<HTMLElement>("[data-pin]")!,
      jobs = [...section.querySelectorAll<HTMLElement>(".mk-jobs > ol > li")];
    const model = new Model();
    team(model);
    const [W, H] = tallSpot(spot) ? [6.4, 6] : [8.8, 5.6];
    const b = new Build(model, paint.cobalt, paint.white, W, H, [W, H]);
    // Each block arrives just before its job is read. On a phone the model is pinned above the text, so the
    // empty frame is lifted away there: falling, it would cross the words.
    const fit = () => {
      const box = section.getBoundingClientRect(),
        screen = innerHeight,
        room = Math.max(1, box.height - screen),
        above = stage.clientHeight < screen * 0.9,
        mark = above ? 0.73 : 0.5;
      b.lift = above;
      b.retime(
        jobs.map((li) => {
          const r = li.getBoundingClientRect(),
            at = (r.top + r.height / 2 - box.top - mark * screen) / room;
          return [at - 0.17, at - 0.03];
        }),
        // the frame leaves over the same length of scrolling as in a project
        (0.23 * screen) / room,
        // and the figure hops on to each block as it lands
        0.05,
      );
    };
    place(
      section,
      spot,
      b.made.root,
      [W, H + 0.7],
      (q, t, dt, raw) => (still ? b.update(2, 2, 0, 0, tilt) : b.update(q, raw, t, dt, tilt)),
      2,
      { build: b, steps: jobs.length, rate: 12, fit },
    );
  };
  const buildPots = () => {
    const section = find("skills");
    section.querySelectorAll<HTMLElement>("[data-pot]").forEach((spot, i) => {
      const model = new Model();
      pot(model, spot.dataset.pot!);
      const root = new THREE.Group(),
        tipped = new THREE.Group();
      tipped.rotation.set(0.46, -0.35, 0);
      tipped.position.set(0.4, -0.55, 0);
      root.add(tipped);
      const [, lid] = model.pieces.map((p) => {
        const { m, u } = plastic("#fff");
        u.paint.value = 1;
        const mesh = new THREE.Mesh(merge(p.shapes, false).geo, m);
        mesh.castShadow = mesh.receiveShadow = true;
        tipped.add(mesh);
        return mesh;
      });
      let open = 0;
      place(
        section,
        spot,
        root,
        [3, 3],
        (p, _t, dt) => {
          // the lids come off one after another as the row comes up the screen
          open += ((p > 0.3 + (i % 3) * 0.05 ? 1 : 0) - open) * (1 - Math.exp(-dt * 5));
          const o = still ? 1 : open;
          lid.position.set(-0.5 * o, 0.42 * o + Math.sin(o * PI) * 0.5, 0);
          lid.rotation.z = o * 0.95;
        },
        0.9,
      );
    });
  };
  const buildShelfItem = (key: (typeof kits)[number]) => {
    const section = find("projects"),
      spot = section.querySelector<HTMLElement>(`[data-model="${key.key}"]`)!,
      link = spot.closest<HTMLElement>("a")!,
      model = new Model();
    models[key.key](model);
    // a rug would hide the name under it
    model.pieces = model.pieces.filter((p) => p.id !== "rug");
    const { group, half } = Build.whole(model);
    const root = new THREE.Group();
    root.add(group);
    let jump = 0,
      turn = 0;
    const [px, py] = model.pose;
    place(
      section,
      spot,
      root,
      [1.12, 1.12],
      (_p, _t, dt) => {
        const hot = !still && link.matches(":hover, :focus-visible") ? 1 : 0;
        jump += (hot - jump) * (1 - Math.exp(-dt * 9));
        turn += dt * jump * 3.2;
        // let go, and it turns on to face the front again
        if (!hot) turn += (Math.round(turn / (PI * 2)) * PI * 2 - turn) * (1 - Math.exp(-dt * 4));
        group.position.y = half - 0.5 + jump * 0.1;
        group.scale.setScalar(1 + jump * 0.1);
        group.rotation.set(px * 0.3, py + turn, key.key === "reddys" ? -0.55 : 0);
      },
      // the page is close behind, so each shadow stays by its own model
      0.3,
    );
  };
  const buildEnd = () => {
    const section = find("contact"),
      spot = section.querySelector<HTMLElement>(".spot")!,
      { rows, W, H } = wording(spot, ["YOURS"], 3.4, 2.3, 1.3);
    const word = new Word(rows, W, H, paint.sun, [paint.white, paint.cobalt, paint.pink, paint.ink, paint.green]);
    // the letters are painted one by one as the section comes up the screen
    const draw: Slot["draw"] = (p, t, dt) => word.update(1, 0, still ? 1 : span(p, 0.45, 1), dt, tilt, still ? 0 : t);
    place(section, spot, word.made.root, [W * 1.1, H * 1.2], draw, 1.2, { word });
  };

  // ── Every frame ──
  const drag = { slot: null as Slot | null, x: 0 };
  /** Where the middle of a slot is on the screen right now, and whether any of it shows. */
  const where = (s: Slot, y: number) => {
    // a pinned part waits at the top of the screen until its section has gone by
    const shift = s.sticky ? Math.max(s.top - y, Math.min(0, s.top + s.height - s.pin - y)) : s.top - y;
    const cy = shift + s.rect.y;
    return { cy, seen: cy + s.rect.h * 0.9 > -60 && cy - s.rect.h * 0.9 < innerHeight + 60 };
  };
  /** Gives a section's canvas back to the browser while none of its plastic shows. */
  const hide = (v: View) => {
    if (!v.shown) return;
    v.shown = false;
    v.canvas.width = v.canvas.height = 0;
  };
  /** The plain way: one canvas fixed over the page. */
  const plain = () => {
    direct = true;
    frames = 0;
    for (const v of views) v.canvas.remove();
    renderer.setScissorTest(false);
    Object.assign(canvas.style, { width: `${wide}px`, height: `${high}px` });
    host.append(canvas);
  };
  let copies = 0,
    cost = 0;
  /** Draws one section's plastic and hands that part of the picture to the section's own canvas. */
  const show = (v: View, y: number) => {
    let live = false;
    for (const s of slots) if ((s.group.visible = s.wall.visible = s.view === v && s.seen)) live = true;
    if (!live) return hide(v);
    // where the canvas lies on the screen, for the scroll position this frame is drawn for
    let top: number;
    if (v.sticky) top = Math.max(v.top - y, Math.min(0, v.top + v.height - v.pin - y));
    else {
      const shift = Math.min(y - v.top, foot - v.top - high);
      if (shift !== v.shift) v.canvas.style.transform = `translate3d(0,${(v.shift = shift)}px,0)`;
      top = v.top + shift - y;
    }
    // the rows of the screen that the canvas covers and the section may draw on
    let from = Math.max(0, top),
      to = Math.min(high, top + high);
    if (!v.sticky) {
      from = Math.max(from, v.top - y - v.reach[0] * high);
      to = Math.min(to, v.top + v.height - y + v.reach[1] * high);
    }
    if (to - from < 1) return hide(v);
    renderer.setScissor(0, Math.max(0, high - to - 1), wide, to - from + 2);
    renderer.render(scene, camera);
    const W = canvas.width,
      H = canvas.height,
      k = H / high,
      y0 = Math.max(0, Math.round(from * k)),
      rows = Math.min(H, Math.round(to * k)) - y0,
      timed = copies < 24,
      began = timed ? performance.now() : 0;
    if (v.canvas.width !== W || v.canvas.height !== H) {
      v.canvas.width = W;
      v.canvas.height = H;
    }
    v.shown = true;
    v.pen.clearRect(0, 0, W, H);
    if (rows > 0) v.pen.drawImage(canvas, 0, y0, W, rows, 0, y0 - Math.round(top * k), W, rows);
    // A browser that takes the picture through main memory is far too slow at it: there the plain way is better.
    if (timed && ((cost += performance.now() - began), ++copies === 24) && cost / 24 > 4) plain();
  };

  let last = 0,
    clock = 0,
    /** (the plain way) whether the last frame had anything in it */
    drawn = false,
    /** every model has been made: until then frames are long for that reason, and say nothing about the device */
    made = false;
  /**
   * A slow device gets a softer picture rather than a jerky one. A softer step is taken after a slow stretch: `sum`
   * over `n` is how long a frame took in it, from its first slow frame, so frames from the easy parts of the page are
   * not in it. Each step has to earn its place. The frames that follow it are its trial (`trial` counts them down):
   * when they come no quicker than the stretch did (`was`; a phone that is saving power draws thirty a second
   * whatever it is given), the step is taken back and no more are tried. When they do, the step stays, and a later
   * slow stretch, on a heavier part of the page, may ask for one more.
   */
  const pace = { slow: 0, sum: 0, n: 0, was: 0, trial: 0, settled: false };
  const frame = (now: number) => {
    const raw = now - last,
      dt = Math.min(0.05, raw / 1000);
    last = now;
    if (!shown) return;
    clock += dt;
    const y = scrollY,
      screen = innerHeight,
      unit = TALL / high;
    tilt.lerp(aim, 1 - Math.exp(-dt * 5));
    let any = false;
    for (const s of slots) {
      const { cy, seen } = where(s, y);
      if (!seen) {
        // out of sight: when it shows again it starts from wherever the page is by then
        if (s.seen) s.build?.forget();
        s.seen = s.group.visible = s.wall.visible = false;
        s.smooth = NaN;
        continue;
      }
      s.seen = any = true;
      // pinned: 0 when the section fills the screen, 1 at the end of its pinned stretch. Otherwise: how far it has come up the screen.
      const target = s.sticky
        ? (y - s.top) / Math.max(1, s.height - screen)
        : s.word && s.top < screen
          ? (y - s.top) / screen
          : (y + screen - s.top) / screen;
      s.smooth = Number.isNaN(s.smooth) ? target : s.smooth + (target - s.smooth) * (1 - Math.exp(-dt * s.rate));
      s.group.position.set((s.rect.x - wide / 2) * unit, (high / 2 - cy) * unit, 0);
      s.group.scale.setScalar(s.scale);
      // further away means smaller on screen, so the sheet is made that much bigger
      const back = s.back * s.scale,
        k = ((FAR + back) / FAR) * unit;
      s.wall.position.set((s.rect.x - wide / 2) * k, (high / 2 - cy) * k, -back);
      s.wall.scale.set(s.rect.w * 1.16 * k, s.rect.h * 1.16 * k, 1);
      s.draw(s.smooth, clock, dt, target);
      if (s.build) {
        const step = still ? s.steps : s.build.step;
        if (s.steps && step !== s.step) s.section.dataset.step = String((s.step = step));
        if (s.build.built !== s.built) s.section.toggleAttribute("data-built", (s.built = s.build.built));
      }
    }
    for (const v of views) if (!direct) show(v, y);
    if (direct) {
      for (const s of slots) s.group.visible = s.wall.visible = s.seen;
      // one frame more than there is something to draw: it wipes the last picture off the page
      if (any || drawn || frames < 3) renderer.render(scene, camera);
      drawn = any;
    }
    frames++;
    if (pace.settled || !made || raw >= 200) return;
    pace.sum += raw;
    pace.n++;
    if (pace.trial) {
      if (--pace.trial) return;
      if (pace.sum / pace.n > pace.was * 0.9) {
        soft /= 0.8;
        pace.settled = true;
      }
    } else {
      if (raw > 26) pace.slow++;
      else if (!(pace.slow = Math.max(0, pace.slow - 0.4))) pace.sum = pace.n = 0;
      if (pace.slow <= 40) return;
      if (ratio > 1) {
        soft *= 0.8;
        pace.was = pace.sum / pace.n;
        pace.trial = 40;
      } else pace.settled = true;
    }
    pace.slow = pace.sum = pace.n = 0;
    if (ratio !== sharpness()) {
      renderer.setPixelRatio((ratio = sharpness()));
      sized = [wide, high, ratio].join();
    }
  };

  const ray = new THREE.Raycaster(),
    at = new THREE.Vector2();
  const poke = (e: PointerEvent) => {
    ray.setFromCamera(at.set((e.clientX / wide) * 2 - 1, 1 - (e.clientY / high) * 2), camera);
    for (const s of slots) {
      if (!s.word || !s.seen) continue;
      const hit = ray.intersectObjects(s.word.made.parts.map((p) => p.mesh))[0];
      if (hit) s.word.poke(hit.object);
    }
  };
  if (!still) {
    addEventListener(
      "pointermove",
      (e) => {
        if (!shown) return;
        if (e.pointerType === "mouse") aim.set((e.clientX / wide) * 2 - 1, (e.clientY / high) * 2 - 1);
        if (drag.slot?.build) {
          const d = (e.clientX - drag.x) * 0.011;
          drag.slot.build.spin += d;
          drag.slot.build.fling = clamp(d * 40, -9, 9);
          drag.x = e.clientX;
        } else poke(e);
      },
      on,
    );
    addEventListener(
      "pointerdown",
      (e) => {
        if (!shown) return;
        poke(e);
        if (!(e.target as Element).closest?.(".spot")) return;
        drag.slot = slots.find((s) => s.build && s.seen && s.spot === e.target) ?? null;
        drag.x = e.clientX;
      },
      on,
    );
    for (const type of ["pointerup", "pointercancel"] as const) addEventListener(type, () => (drag.slot = null), on);
  }
  addEventListener("resize", resize, on);
  document.addEventListener(
    "visibilitychange",
    () => {
      last = performance.now();
      renderer.setAnimationLoop(document.hidden ? null : frame);
      wait();
    },
    on,
  );
  // the page (it changes length as its words are laid out) and the place for the picture (it goes while the page is printed)
  watch.observe(page);
  watch.observe(host);

  await (compiling = renderer.compileAsync(scene, camera));
  if (signal.aborted) return false;
  renderer.setScissorTest(!direct);
  last = performance.now();
  renderer.setAnimationLoop(frame);

  // The rest is made in the pauses between frames, nearest first.
  const jobs = kits.map((k) => ({ near: find(k.id), run: () => buildKit(k) }));
  jobs.push(
    { near: find("experience"), run: buildTeam },
    { near: find("skills"), run: buildPots },
    { near: find("contact"), run: buildEnd },
  );
  jobs.push(...kits.map((k) => ({ near: find("projects"), run: () => buildShelfItem(k) })));
  while (jobs.length) {
    // each is made to fit its place, so not while the places are away
    await laidOut();
    if (signal.aborted) return false;
    jobs.sort((a, b) => Math.abs(a.near.getBoundingClientRect().top) - Math.abs(b.near.getBoundingClientRect().top));
    jobs.shift()!.run();
    measure();
    await breathe();
    await breathe();
    if (signal.aborted) return false;
  }
  made = true;
  return true;
}
