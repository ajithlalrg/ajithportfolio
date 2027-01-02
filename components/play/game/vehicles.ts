/**
 * Vehicles: twelve kinds, how they are drawn, how they drive and how they meet walls, water and each other.
 *
 * Drawing is kept cheap: a body is one mesh coloured by vertex (its finish too, so paint, glass and rubber share one
 * material), its lamps are a second small mesh that is drawn unlit so that it can glow, and the wheels, ground
 * shadows, headlight pools and lamp glows of every vehicle are four instanced meshes for the whole game.
 */
import * as THREE from "three";
import { SEA } from "./config";
import type { ModuleFactory, Vehicle, VehicleKind, VehiclesApi } from "./types";
import { clamp, clamp01, damp, lerp, seeded, turn } from "./util";
import { beamTexture, blobTexture, glowTexture, ROLES, skyTexture, wheelGeometry } from "./vehicles/build";
import { Car, drive, follow, gearbox, groundAt } from "./vehicles/car";
import type { Host } from "./vehicles/car";
import { designOf, forgetDesigns } from "./vehicles/designs";
import type { Design } from "./vehicles/designs";
import { SPECS } from "./vehicles/specs";

/** Lamp colours, unlit and lit, in linear light: lit ones are far above 1 so that they bloom. Order as ROLES. */
const LAMP_OFF = [0.62, 0.66, 0.7, 0.3, 0.02, 0.03, 0.55, 0.55, 0.58, 0.42, 0.03, 0.04, 0.03, 0.08, 0.46, 0.85, 0.6, 0.1];
const LAMP_ON = [5.5, 5, 3.8, 6.5, 0.25, 0.15, 4, 4, 4, 9, 0.3, 0.25, 0.3, 1, 10, 3.2, 2.2, 0.4];
const TAIL_LIT = [1.5, 0.05, 0.04];
/** The glow in the air around a lamp. Order as ROLES. */
const FLARE = [1, 0.9, 0.72, 1, 0.07, 0.04, 1, 1, 1, 1, 0.1, 0.08, 0.1, 0.32, 1, 1, 0.7, 0.15];
const NEAR = 170 * 170;
const FAR_LIGHTS = 320;
const BLAST = 7.5;

const factory: ModuleFactory = (g) => {
  const all: Car[] = [];
  const work: Car[] = [];
  let nextId = 1;
  const rng = seeded(90417);
  const offs: (() => void)[] = [];

  /* ---------------------------------------------------------------- materials */

  /** Takes roughness, metalness and lacquer from the vertices, so that one material is paint, glass, chrome and rubber. */
  const finish = (material: THREE.MeshStandardMaterial) => {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 surf;\nvarying vec3 vSurf;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = surf;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vSurf;")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = vSurf.x;")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = vSurf.y;")
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vSurf.z;\n#endif");
    };
    material.customProgramCacheKey = () => "vehicle-finish";
    return material;
  };
  const paintFine = finish(new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.07, side: THREE.DoubleSide }));
  const paintPlain = finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const burnt = new THREE.MeshStandardMaterial({ vertexColors: true, color: "#55483f", roughness: 0.95, metalness: 0.05, side: THREE.DoubleSide });
  const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  const wheelGeo = wheelGeometry();
  let paint: THREE.MeshStandardMaterial = g.quality.level === "low" ? paintPlain : paintFine;

  // a sky for the paint to mirror when the scene brings none
  let ownSky: THREE.Texture | null = null;
  let skyCheck = 0;
  const skyFor = (night: number) => {
    const has = g.scene.environment !== null;
    if (!has && !ownSky) ownSky = skyTexture();
    const map = has ? null : ownSky;
    for (const m of [paintFine, paintPlain, wheelMat]) {
      if (m.envMap !== map) {
        m.envMap = map;
        m.needsUpdate = true;
      }
      if (map) m.envMapIntensity = lerp(1, 0.16, night);
    }
  };

  /* ------------------------------------------------- what all vehicles share */

  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const ahead = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.5);
  const upright = new THREE.PlaneGeometry(1, 1);
  const blobTex = blobTexture();
  const beamTex = beamTexture();
  const glowTex = glowTexture();
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, color: "#000", transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });

  /** A set of instances that is filled afresh every frame, and grows when it is too small. */
  class Pool {
    mesh: THREE.InstancedMesh;
    n = 0;
    constructor(
      private readonly geo: THREE.BufferGeometry,
      private readonly mat: THREE.Material,
      private cap: number,
      private readonly order: number,
      private readonly shadow = false,
    ) {
      this.mesh = this.make();
    }
    private make() {
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, this.cap);
      mesh.frustumCulled = false;
      mesh.renderOrder = this.order;
      mesh.castShadow = this.shadow && g.quality.shadows;
      mesh.setColorAt(0, white);
      mesh.count = 0;
      g.scene.add(mesh);
      return mesh;
    }
    begin() {
      this.n = 0;
    }
    put(m: THREE.Matrix4, r: number, gr: number, b: number) {
      if (this.n >= this.cap) {
        // out of room: what is already in is kept, the new mesh is twice the size
        const old = this.mesh;
        this.cap *= 2;
        this.mesh = this.make();
        (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
        if (old.instanceColor && this.mesh.instanceColor) (this.mesh.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
        g.scene.remove(old);
        old.dispose();
      }
      m.toArray(this.mesh.instanceMatrix.array, this.n * 16);
      const c = this.mesh.instanceColor;
      if (c) {
        const a = c.array as Float32Array;
        a[this.n * 3] = r;
        a[this.n * 3 + 1] = gr;
        a[this.n * 3 + 2] = b;
      }
      this.n++;
    }
    end() {
      this.mesh.count = this.n;
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    dispose() {
      g.scene.remove(this.mesh);
      this.mesh.dispose();
    }
  }
  const white = new THREE.Color(1, 1, 1);
  const wheels = new Pool(wheelGeo, wheelMat, 192, 0, true);
  const blobs = new Pool(flat, blobMat, 48, 1);
  const beams = new Pool(ahead, beamMat, 48, 2);
  const glows = new Pool(upright, glowMat, 192, 3);

  // the one real light: the headlights of whatever the player drives. It stays in the scene, dark, so that nothing recompiles when it comes on.
  const lampRig = new THREE.Group();
  const lamp = new THREE.SpotLight("#fff0d2", 0, 80, 0.52, 0.8, 1.4);
  lamp.castShadow = false;
  lampRig.add(lamp, lamp.target);
  lampRig.matrixAutoUpdate = false;
  g.scene.add(lampRig);

  /* --------------------------------------------------------------- geometry */

  const bodies = new Map<string, { geo: THREE.BufferGeometry; refs: number }>();
  const lampSpare = new Map<VehicleKind, THREE.BufferGeometry[]>();
  const lampGeos = new Set<THREE.BufferGeometry>();
  const spheres = new Map<VehicleKind, THREE.Sphere>();
  const tint = new THREE.Color();
  const tint2 = new THREE.Color();

  const sphereOf = (kind: VehicleKind, d: Design) => {
    let s = spheres.get(kind);
    if (!s) spheres.set(kind, (s = new THREE.Sphere(new THREE.Vector3(0, d.height / 2, (d.frontZ + d.rearZ) / 2), Math.hypot(d.length / 2 + 0.3, d.height / 2 + 0.3, d.width / 2))));
    return s;
  };
  /** The body of a kind in a paint: the shape is shared by the whole kind, only the colours are its own. */
  const bodyOf = (kind: VehicleKind, color: string) => {
    const key = `${kind} ${color}`;
    const had = bodies.get(key);
    if (had) {
      had.refs++;
      return { geo: had.geo, key };
    }
    const d = designOf(kind);
    const t = d.body;
    tint.set(color);
    tint2.set(d.second);
    const out = new Float32Array(t.tone.length);
    for (let i = 0; i < t.mask.length; i++) {
      const c = t.mask[i] === 1 ? tint : t.mask[i] === 2 ? tint2 : white;
      out[i * 3] = t.tone[i * 3] * c.r;
      out[i * 3 + 1] = t.tone[i * 3 + 1] * c.g;
      out[i * 3 + 2] = t.tone[i * 3 + 2] * c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", t.position);
    geo.setAttribute("normal", t.normal);
    geo.setAttribute("surf", t.surf);
    geo.setAttribute("color", new THREE.BufferAttribute(out, 3));
    geo.boundingSphere = sphereOf(kind, d).clone();
    if (bodies.size > 56) {
      // paints nobody wears any more make room
      for (const [k, e] of bodies) {
        if (e.refs <= 0) {
          e.geo.dispose();
          bodies.delete(k);
        }
      }
    }
    bodies.set(key, { geo, refs: 1 });
    return { geo, key };
  };
  const lampsOf = (kind: VehicleKind) => {
    const spare = lampSpare.get(kind)?.pop();
    if (spare) return spare;
    const d = designOf(kind);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", d.lamps.position.clone());
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(d.lamps.position.count * 3), 3));
    geo.boundingSphere = sphereOf(kind, d).clone();
    lampGeos.add(geo);
    return geo;
  };
  const roleColour = new Float32Array(18);
  /** Writes the colours of a vehicle's lenses for the state its lamps are in. */
  const paintLamps = (geo: THREE.BufferGeometry, d: Design, lit: boolean, braking: boolean, reversing: boolean, red: boolean, blue: boolean, night: number, dead = false) => {
    const dimmed = dead ? 0.08 : lerp(1, 0.22, night);
    const on = [lit, braking, reversing, red, blue, lit];
    for (let r = 0; r < 6; r++) {
      for (let k = 0; k < 3; k++) roleColour[r * 3 + k] = on[r] ? LAMP_ON[r * 3 + k] : LAMP_OFF[r * 3 + k] * (!dead && (r === 3 || r === 4) ? Math.max(0.5, dimmed) : dimmed);
    }
    if (lit && !braking) for (let k = 0; k < 3; k++) roleColour[3 + k] = TAIL_LIT[k];
    const attr = geo.getAttribute("color") as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    const role = d.lamps.role;
    for (let i = 0; i < role.length; i++) {
      const r = role[i] * 3;
      a[i * 3] = roleColour[r];
      a[i * 3 + 1] = roleColour[r + 1];
      a[i * 3 + 2] = roleColour[r + 2];
    }
    attr.needsUpdate = true;
  };

  /* ------------------------------------------------------------------- host */

  const blasts: { x: number; z: number; at: number; by: Car }[] = [];
  const playerCar = () => {
    for (const v of all) if (v.driver === "player") return v;
    return null;
  };
  const particles = () => g.quality.particles;

  const host: Host = {
    g,
    remove(v) {
      if (v.removed) return;
      v.removed = true;
      const i = all.indexOf(v);
      if (i >= 0) all.splice(i, 1);
      g.scene.remove(v.root);
      const body = bodies.get(v.geoKey);
      if (body) body.refs--;
      if (v.lampMesh) {
        const list = lampSpare.get(v.kind);
        if (list) list.push(v.lampMesh.geometry);
        else lampSpare.set(v.kind, [v.lampMesh.geometry]);
      }
      g.events.emit("vehicle:removed", { vehicle: v });
    },
    destroyed(v) {
      if (v.dead) return;
      v.dead = true;
      v.deadAt = g.time;
      v.health = 0;
      v.siren = false;
      v.boosting = false;
      v.kinematic = false;
      v.lampKey = -1;
      if (v.bodyMesh) v.bodyMesh.material = burnt;
      g.fx.explosion(v.x, v.y + 0.7, v.z, 1 + v.spec.mass * 0.22);
      // the blast lifts it and spins it
      v.avy[0] = 5.5 + rng() * 2;
      v.avy[1] = 4.5 + rng() * 2;
      v.aon[0] = v.aon[1] = 0;
      v.yawRate += (rng() - 0.5) * 5;
      blasts.push({ x: v.x, z: v.z, at: g.time + 0.16, by: v });
      const p = g.player?.pos;
      if (p) {
        const near = clamp01(1 - Math.hypot(p.x - v.x, p.z - v.z) / 40);
        if (near > 0) g.input.rumble(near, near, 450);
      }
      g.events.emit("vehicle:destroyed", { vehicle: v });
    },
    revived(v) {
      v.lampKey = -1;
      v.fade = 0;
      if (v.bodyMesh) v.bodyMesh.material = paint;
      if (v.y < SEA) v.settle();
    },
    crashed(v, force, other, x, z, nx, nz, withV) {
      if (force < 1.2 || v.sunk) return;
      v.bumpedAt = g.time;
      const sin = Math.sin(v.heading);
      const cos = Math.cos(v.heading);
      // the body rocks away from the blow
      v.bodyRollV += clamp((nx * cos - nz * sin) * force * 0.09, -1.5, 1.5);
      v.bodyPitchV += clamp(-(nx * sin + nz * cos) * force * 0.07, -1.5, 1.5);
      // running into something far heavier stops a light one dead: that is punishment enough without taking most of its health too
      const heavy = withV ? Math.max(0, withV.spec.mass / v.spec.mass - 1) : 0;
      // and a wall is forgiven a little: three missed corners should not end a drive
      const hurt = (force / (1 + heavy * 0.35) - 2.6) * (other === "vehicle" ? 1.9 : v.driver === "player" ? 1.3 : 1.7) * (v.kind === "bike" ? 1.3 : 1);
      if (hurt > 0) v.damage(hurt);
      if (force > 4) v.driftSpoiled = true;
      // one report for one crash: the steps of a frame would each send their own
      if (g.time - v.crashAt < 0.22 && force < v.crashForce * 1.6) return;
      v.crashAt = g.time;
      v.crashForce = force;
      if (v.camD2 < NEAR) g.fx.sparks(x, v.y + 0.45, z, nx, nz, Math.round(Math.min(28, 4 + force * 1.3) * particles()));
      if (v.driver === "player") g.input.rumble(clamp01(force / 18), clamp01(force / 9), 120 + Math.min(260, force * 14));
      g.events.emit("vehicle:crash", { vehicle: v, force, other, with: withV, x, z });
    },
    scraped(v, x, z, nx, nz) {
      const along = Math.hypot(v.vx, v.vz);
      if (along < 6 || g.time - v.scrapeAt < 0.05 || v.camD2 > NEAR) return;
      v.scrapeAt = g.time;
      // sparks fly back along the wall
      const inv = 1 / along;
      g.fx.sparks(x, v.y + 0.4, z, -v.vx * inv * 0.8 + nx * 0.4, -v.vz * inv * 0.8 + nz * 0.4, Math.max(1, Math.round(3 * particles())));
      if (v.driver === "player" && g.time - scrapeSound > 0.28) {
        scrapeSound = g.time;
        g.audio.sfx("scrape", { x, z, volume: clamp01(along / 30) });
      }
    },
    landed(v, impact) {
      if (v.sunk || v.y < SEA + 0.3) return;
      // the springs take it: the body drops onto its wheels and comes back up
      v.heaveV -= Math.min(2.4, impact * 0.17);
      if (impact < 5 || g.time - v.landAt < 0.25) return;
      v.landAt = g.time;
      if (impact > 15) v.damage((impact - 15) * 2.4);
      if (v.camD2 < NEAR) {
        g.fx.dust(v.x, v.z, Math.round(Math.min(18, 5 + impact) * particles()));
        g.audio.sfx("land", { x: v.x, z: v.z, volume: clamp01(impact / 14) });
      }
      if (v.driver === "player") {
        g.input.rumble(clamp01(impact / 14), clamp01(impact / 10), 220);
        g.cam?.shake(clamp01(impact / 30) * 0.6);
      }
    },
  };
  let scrapeSound = -9;

  /** Into the water: it is lost. */
  const sink = (v: Car) => {
    if (v.sunk) return;
    v.sunk = true;
    v.sunkAt = g.time;
    v.kinematic = false;
    v.siren = false;
    v.boosting = false;
    v.lampKey = -1;
    if (!v.dead) {
      v.dead = true;
      v.deadAt = g.time;
      v.health = 0;
    }
    g.fx.splash(v.x, v.z, 1 + v.spec.mass * 0.45);
    g.events.emit("vehicle:water", { vehicle: v });
  };

  /* ------------------------------------------------------------ the public part */

  const build = (v: Car) => {
    const body = bodyOf(v.kind, v.color);
    v.geoKey = body.key;
    const mesh = new THREE.Mesh(body.geo, paint);
    mesh.castShadow = g.quality.shadows;
    const lamps = new THREE.Mesh(lampsOf(v.kind), lampMat);
    v.bodyMesh = mesh;
    v.lampMesh = lamps;
    v.body.add(mesh, lamps);
  };

  const spawn: VehiclesApi["spawn"] = (kind, x, z, heading, opts = {}) => {
    const d = designOf(kind);
    const color = opts.color ?? d.colors[Math.floor(rng() * d.colors.length)];
    const v = new Car(nextId++, kind, SPECS[kind], d, color, host);
    if (opts.tags) for (const t of opts.tags) v.tags.add(t);
    v.driver = opts.driver ?? "none";
    v.kinematic = Boolean(opts.kinematic);
    build(v);
    v.teleport(x, z, heading);
    v.root.position.set(v.x, v.y, v.z);
    v.root.rotation.set(-v.pitch, v.heading, 0);
    v.root.updateMatrix();
    g.scene.add(v.root);
    all.push(v);
    return v;
  };

  const models: THREE.Object3D[] = [];
  const model = (kind: VehicleKind, color?: string) => {
    const d = designOf(kind);
    const root = new THREE.Group();
    const body = bodyOf(kind, color ?? d.colors[0]);
    const mesh = new THREE.Mesh(body.geo, paint);
    mesh.castShadow = true;
    const lampGeo = lampsOf(kind);
    paintLamps(lampGeo, d, true, false, false, false, false, 0.5);
    root.add(mesh, new THREE.Mesh(lampGeo, lampMat));
    for (const w of d.wheels) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(w.x, w.r, w.z);
      wheel.scale.set(w.w, w.r, w.r);
      if (w.x < 0) wheel.rotation.y = Math.PI;
      wheel.castShadow = true;
      root.add(wheel);
    }
    root.userData.kind = kind;
    models.push(root);
    return root;
  };

  const nearest: VehiclesApi["nearest"] = (x, z, maxDist, filter) => {
    let best: Vehicle | null = null;
    let least = maxDist * maxDist;
    for (const v of all) {
      const d2 = (v.x - x) * (v.x - x) + (v.z - z) * (v.z - z);
      if (d2 < least && (!filter || filter(v))) {
        least = d2;
        best = v;
      }
    }
    return best;
  };

  /* ------------------------------------------------------- vehicle meets vehicle */

  const nearDone = (p: Car, o: Car) => {
    o.nearArmed = false;
    if (g.time - o.nearAt > 1.5 || p.fwd < 15) return;
    o.nearBlock = g.time + 4;
    g.events.emit("stunt", { kind: "nearmiss", value: p.fwd, x: p.x, z: p.z });
  };

  const collide = () => {
    const n = work.length;
    for (let i = 0; i < n; i++) {
      const a = work[i];
      if (a.removed || a.sunk) continue;
      for (let j = i + 1; j < n; j++) {
        const b = work[j];
        if (b.removed || b.sunk || (a.kinematic && b.kinematic)) continue;
        const reach = a.reach + b.reach;
        const ddx = b.x - a.x;
        const ddz = b.z - a.z;
        const player = a.driver === "player" ? a : b.driver === "player" ? b : null;
        const other = player === a ? b : a;
        if (ddx * ddx + ddz * ddz > reach * reach) {
          if (player && other.nearArmed) nearDone(player, other);
          continue;
        }
        if (Math.abs(a.y - b.y) > 1.5) continue;
        // the deepest overlap of any circle of one with any circle of the other
        const sinA = Math.sin(a.heading);
        const cosA = Math.cos(a.heading);
        const sinB = Math.sin(b.heading);
        const cosB = Math.cos(b.heading);
        let pen = -1e9;
        let ax = 0;
        let az = 0;
        let bx = 0;
        let bz = 0;
        let ao = 0;
        let bo = 0;
        let ra = 0;
        for (const ca of a.design.circles) {
          const pax = a.x + sinA * ca.z;
          const paz = a.z + cosA * ca.z;
          for (const cb of b.design.circles) {
            const pbx = b.x + sinB * cb.z;
            const pbz = b.z + cosB * cb.z;
            const p = ca.r + cb.r - Math.hypot(pbx - pax, pbz - paz);
            if (p > pen) {
              pen = p;
              ax = pax;
              az = paz;
              bx = pbx;
              bz = pbz;
              ao = ca.z;
              bo = cb.z;
              ra = ca.r;
            }
          }
        }
        if (pen <= 0) {
          // close, not touching: a near miss if the player is quick and the other is on the move
          if (player) {
            const gap = -pen;
            if (gap < 1.5 && player.fwd > 15 && !player.air && !other.dead && other.vx * other.vx + other.vz * other.vz > 9 && g.time > other.nearBlock) {
              other.nearArmed = true;
              other.nearAt = g.time;
            } else if (other.nearArmed && gap > 3) nearDone(player, other);
          }
          continue;
        }
        const gapNow = Math.hypot(bx - ax, bz - az);
        const nx = gapNow > 1e-4 ? (bx - ax) / gapNow : sinA;
        const nz = gapNow > 1e-4 ? (bz - az) / gapNow : cosA;
        const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        // a vehicle that its owner was moving becomes a body of its own once it is really hit
        if (closing < -1) {
          if (a.kinematic) {
            a.kinematic = false;
            a.bumpedAt = g.time;
          }
          if (b.kinematic) {
            b.kinematic = false;
            b.bumpedAt = g.time;
          }
        }
        const ia = a.kinematic ? 0 : 1 / a.spec.mass;
        const ib = b.kinematic ? 0 : 1 / b.spec.mass;
        const sum = ia + ib;
        if (sum <= 0) continue;
        a.x -= (nx * pen * ia) / sum;
        a.z -= (nz * pen * ia) / sum;
        b.x += (nx * pen * ib) / sum;
        b.z += (nz * pen * ib) / sum;
        if (closing >= 0) continue;
        const jolt = (-1.25 * closing) / sum;
        a.vx -= jolt * ia * nx;
        a.vz -= jolt * ia * nz;
        b.vx += jolt * ib * nx;
        b.vz += jolt * ib * nz;
        // a blow off the middle spins it
        a.yawRate += clamp(-(nx * cosA - nz * sinA) * (ao / (ao * ao + a.gyr2)) * jolt * ia * 0.9, -2.5, 2.5);
        b.yawRate += clamp((nx * cosB - nz * sinB) * (bo / (bo * bo + b.gyr2)) * jolt * ib * 0.9, -2.5, 2.5);
        a.fwd = a.vx * sinA + a.vz * cosA;
        a.lat = a.vx * cosA - a.vz * sinA;
        b.fwd = b.vx * sinB + b.vz * cosB;
        b.lat = b.vx * cosB - b.vz * sinB;
        const cx = ax + nx * ra;
        const cz = az + nz * ra;
        other.nearArmed = false;
        other.nearBlock = g.time + 3;
        host.crashed(a, jolt * ia, "vehicle", cx, cz, -nx, -nz, b);
        host.crashed(b, jolt * ib, "vehicle", cx, cz, nx, nz, a);
      }
    }
  };

  /* ------------------------------------------------------------------ drawing */

  const mBase = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const mOut = new THREE.Matrix4();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const camQuat = new THREE.Quaternion();
  const p3 = new THREE.Vector3();

  /** A point of the vehicle's own space, out in the world. */
  const toWorld = (m: THREE.Matrix4, x: number, y: number, z: number) => p3.set(x, y, z).applyMatrix4(m);

  const show = (v: Car, dt: number, night: number, player: Car | null) => {
    const d = v.design;
    const near = v.camD2 < NEAR;
    const bike = v.kind === "bike";

    /* ---- what the body feels: read from the motion itself, so that vehicles moved by their owner lean and nod too */
    const aLong = clamp((v.fwd - v.lastFwd) / dt, -30, 30);
    const yaw = turn(v.lastHeading, v.heading) / dt;
    v.lastFwd = v.fwd;
    v.lastHeading = v.heading;
    v.feelLong = damp(v.feelLong, aLong, 10, dt);
    v.feelLat = damp(v.feelLat, clamp(yaw * v.fwd, -26, 26), 10, dt);
    const down = !v.air && !v.sunk;
    const wantPitch = down ? clamp(-v.feelLong * d.pitchGain, -0.09, 0.12) : 0;
    const wantRoll = down ? clamp(v.feelLat * d.rollGain, bike ? -0.62 : -0.14, bike ? 0.62 : 0.14) : 0;
    // springs, a little under-damped: the body overshoots and settles, which is what reads as weight
    v.bodyPitchV += (-110 * (v.bodyPitch - wantPitch) - 12 * v.bodyPitchV) * dt;
    v.bodyPitch = clamp(v.bodyPitch + v.bodyPitchV * dt, -0.2, 0.2);
    v.bodyRollV += (-(bike ? 60 : 110) * (v.bodyRoll - wantRoll) - (bike ? 11 : 12) * v.bodyRollV) * dt;
    v.bodyRoll = clamp(v.bodyRoll + v.bodyRollV * dt, -0.7, 0.7);
    v.heaveV += (-170 * (v.heave - (down ? 0 : 0.05)) - 13 * v.heaveV) * dt;
    v.heave = clamp(v.heave + v.heaveV * dt, -0.15, 0.1);

    /* ---- the ground across the body, for the lean on a kerb or a camber */
    let roll = 0;
    if (near && down && !v.kinematic && !bike) {
      const lx = Math.cos(v.heading) * d.width * 0.4;
      const lz = -Math.sin(v.heading) * d.width * 0.4;
      const left = groundAt(g, v.x + lx, v.z + lz, v.y);
      const right = groundAt(g, v.x - lx, v.z - lz, v.y);
      if (Math.abs(left - right) < 0.45) roll = Math.atan2(left - right, d.width * 0.8);
    }
    v.roll = damp(v.roll, roll, 10, dt);

    const shrink = v.fade > 0 ? Math.max(0.001, 1 - v.fade / 0.4) : 1;
    v.root.position.set(v.x, v.y, v.z);
    v.root.rotation.set(-v.pitch - (v.sunk ? v.sinkTilt : 0), v.heading, v.roll + (bike ? v.bodyRoll : 0));
    v.root.scale.setScalar(shrink);
    v.root.updateMatrix();
    v.body.position.y = v.heave;
    v.body.rotation.x = v.bodyPitch;
    v.body.rotation.z = bike ? 0 : v.bodyRoll;
    const visible = v.camD2 < g.quality.drawDistance * g.quality.drawDistance;
    v.root.visible = visible;
    if (!visible) return;
    mBase.copy(v.root.matrix);

    /* ---- wheels */
    const r0 = d.wheels[0].r;
    const manned = v.driver !== "none" && !v.dead;
    const steerWant = v.kinematic ? clamp(Math.atan2((d.frontZ - d.rearZ) * yaw, Math.max(2, Math.abs(v.fwd))), -0.5, 0.5) : manned ? clamp(v.controls.steer, -1, 1) * (0.55 / (1 + Math.abs(v.fwd) * 0.035)) : 0;
    v.steerShown = damp(v.steerShown, steerWant, 12, dt);
    v.spin += (v.fwd / r0) * dt;
    if (v.wheelspin) v.spinRear += (Math.max(v.fwd, 10) / r0) * dt;
    else if (!(manned && v.controls.handbrake && !v.air)) v.spinRear += (v.fwd / r0) * dt;
    v.droop = damp(v.droop, v.air ? 0.1 : 0, 10, dt);
    const shade = v.dead ? 0.16 : 1;
    const cy0 = Math.cos(v.steerShown / 2);
    const sy0 = Math.sin(v.steerShown / 2);
    for (const w of d.wheels) {
      const flip = w.x < 0;
      // a wheel on the right is the same wheel turned round, so that its face looks out
      let cy = w.front ? cy0 : 1;
      let sy = w.front ? sy0 : 0;
      if (flip) {
        const t = cy;
        cy = -sy;
        sy = t;
      }
      const a = ((w.front ? v.spin : v.spinRear) * (r0 / w.r) * (flip ? -1 : 1)) / 2;
      const cx = Math.cos(a);
      const sx = Math.sin(a);
      quat.set(cy * sx, sy * cx, -sy * sx, cy * cx);
      vPos.set(w.x, w.r - v.droop, w.z);
      vScale.set(w.w, w.r, w.r);
      mLocal.compose(vPos, quat, vScale);
      mOut.multiplyMatrices(mBase, mLocal);
      wheels.put(mOut, shade, shade, shade);
    }

    /* ---- the shadow under it: smaller the higher it flies, gone over water */
    const groundY = Math.min(v.ag[0], v.ag[1]);
    if (!v.sunk && groundY > SEA) {
      const high = clamp01(1 - (v.y - groundY) / 9);
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, v.heading);
      vPos.set(v.x, Math.max(v.ag[0], v.ag[1]) + 0.035, v.z);
      vScale.set(d.width * 1.32 * high * shrink, 1, d.length * 1.18 * high * shrink);
      mLocal.compose(vPos, quat, vScale);
      blobs.put(mLocal, 1, 1, 1);
    }

    /* ---- lamps */
    const threshold = 0.42 + (v.id % 7) * 0.025;
    const lit = !v.dead && (v.lightMode === 1 || (v.lightMode === -1 && night > threshold && (v.driver !== "none" || v.kinematic)));
    const braking = !v.dead && ((manned && !v.kinematic && (v.controls.handbrake || (v.controls.brake > 0.1 && v.fwd > 0.4))) || (v.fwd > 1 && v.feelLong < -2.2));
    const reversing = !v.dead && v.fwd < -0.4 && (manned || v.kinematic);
    // two quick flashes to one side, then two to the other
    const beat = v.siren && !v.dead ? Math.floor(g.time * 11 + v.id * 3) % 8 : -1;
    const red = beat === 0 || beat === 2;
    const blue = beat === 4 || beat === 6;
    const key = (lit ? 1 : 0) | (braking ? 2 : 0) | (reversing ? 4 : 0) | (red ? 8 : 0) | (blue ? 16 : 0) | (v.dead ? 32 : 0) | (Math.round(night * 4) << 6);
    if (key !== v.lampKey && v.lampMesh) {
      v.lampKey = key;
      paintLamps(v.lampMesh.geometry, d, lit, braking, reversing, red, blue, night, v.dead);
    }
    const dist = Math.sqrt(v.camD2);
    if (dist < FAR_LIGHTS && (lit || braking || red || blue)) {
      const fadeOut = clamp01((FAR_LIGHTS - dist) / 80);
      const sin = Math.sin(v.heading);
      const cos = Math.cos(v.heading);
      // which end faces the camera: the lamps of the other end are hidden by the body
      const cam = g.camera.position;
      const facing = ((cam.x - v.x) * sin + (cam.z - v.z) * cos) / Math.max(1, dist);
      mOut.multiplyMatrices(mBase, v.body.matrix);
      for (const f of d.lamps.flares) {
        const r = ROLES.indexOf(f.role);
        let power = 0;
        if (r === 0) power = lit ? 0.5 : 0;
        else if (r === 1) power = braking ? 0.55 : lit ? 0.22 : 0;
        else if (r === 3) power = red ? 0.45 + 0.55 * night : 0;
        else if (r === 4) power = blue ? 0.45 + 0.55 * night : 0;
        else if (r === 5) power = lit ? 0.3 : 0;
        if (f.face !== 0) power *= clamp01(f.face * facing * 2.2 + 0.25);
        power *= fadeOut;
        if (power <= 0.01) continue;
        toWorld(mOut, f.x, f.y, f.z);
        // a far lamp keeps a little size, so that night traffic reads as strings of lights
        const size = f.size * (1 + Math.min(2.2, dist * 0.014));
        vScale.set(size, size, 1);
        mLocal.compose(p3, camQuat, vScale);
        glows.put(mLocal, FLARE[r * 3] * power, FLARE[r * 3 + 1] * power, FLARE[r * 3 + 2] * power);
      }
      if (lit && d.beam > 0 && down && dist < 200) {
        // the pool of light on the road: fainter under the player's own vehicle, which has a real lamp
        const power = (v === player ? 0.3 : 0.75) * fadeOut * clamp01(night * 1.4);
        vPos.set(0, 0.06, d.length / 2 - 0.2);
        quat.identity();
        vScale.set(d.beam, 1, d.beam * 2.1);
        mLocal.compose(vPos, quat, vScale);
        mOut.multiplyMatrices(mBase, mLocal);
        beams.put(mOut, power, power * 0.93, power * 0.78);
      }
    }
    v.lit = lit;
    if (!near) return;

    /* ---- what it throws off: flames, smoke, dust, rubber */
    const sin = Math.sin(v.heading);
    const cos = Math.cos(v.heading);
    const rate = Math.max(0.3, particles());
    if (v.boosting) {
      for (const e of d.exhausts) {
        toWorld(mBase, e[0], e[1], e[2]);
        g.fx.flame(p3.x, p3.y, p3.z, -sin, -cos);
      }
    }
    const frac = v.health / v.spec.health;
    if (v.sunk) return;
    if (v.dead || frac < 0.5) {
      v.smokeT -= dt;
      if (v.smokeT <= 0) {
        const burning = !v.dead && frac < 0.2;
        const age = g.time - v.deadAt;
        if (!v.dead || age < 22) {
          toWorld(mBase, d.bonnet[0], d.bonnet[1], d.bonnet[2]);
          g.fx.smoke(p3.x, p3.y, p3.z, { size: v.dead ? 1.3 : 0.5 + (0.5 - frac) * 1.5, dark: v.dead || frac < 0.32, rise: 1.8 });
          if (burning || (v.dead && age < 6)) g.fx.flame(p3.x, p3.y - 0.05, p3.z, -sin * 0.25, -cos * 0.25);
        }
        v.smokeT = (v.dead ? 0.22 : burning ? 0.05 : lerp(0.09, 0.32, frac * 2)) / rate;
      }
    }
    const sideways = Math.abs(v.lat);
    const hand = manned && v.controls.handbrake && Math.abs(v.fwd) > 5;
    const marking = down && !v.kinematic && ((sideways > 3.2 && Math.abs(v.fwd) + sideways > 5) || hand || v.wheelspin);
    if (marking) {
      const rear = d.wheels[0];
      const single = rear.x === 0;
      toWorld(mBase, Math.abs(rear.x), 0, rear.z);
      const lx = p3.x;
      const lz = p3.z;
      toWorld(mBase, -Math.abs(rear.x), 0, rear.z);
      const rx = p3.x;
      const rz = p3.z;
      if (!v.offroad) {
        if (v.skidOn) {
          g.fx.skid(v.skid[0], v.skid[1], lx, lz, rear.w);
          if (!single) g.fx.skid(v.skid[2], v.skid[3], rx, rz, rear.w);
        }
        v.skid[0] = lx;
        v.skid[1] = lz;
        v.skid[2] = rx;
        v.skid[3] = rz;
        v.skidOn = true;
      } else v.skidOn = false;
      v.tyreT -= dt;
      if (v.tyreT <= 0) {
        v.tyreT = 0.07 / rate;
        const left = rng() < 0.5;
        if (v.offroad) g.fx.dust(left ? lx : rx, left ? lz : rz, 2);
        else g.fx.smoke(left ? lx : rx, v.y + 0.18, left ? lz : rz, { size: 0.7 + Math.min(1, sideways * 0.07), rise: 0.7 });
      }
    } else {
      v.skidOn = false;
      if (down && v.offroad && Math.abs(v.fwd) > 7) {
        v.tyreT -= dt;
        if (v.tyreT <= 0) {
          v.tyreT = 0.11 / rate;
          g.fx.dust(v.x - sin * d.length * 0.4, v.z - cos * d.length * 0.4, 2);
        }
      }
    }
  };

  /* ------------------------------------------------------------------- frame */

  const update = (dt: number) => {
    if (dt <= 0) return;
    const night = clamp01(g.env.night);
    const wet = clamp01(g.env.wet);
    const cam = g.camera.position;
    g.camera.getWorldQuaternion(camQuat);
    skyCheck -= dt;
    if (skyCheck <= 0) {
      skyCheck = 1;
      skyFor(night);
    }

    work.length = 0;
    for (const v of all) work.push(v);
    const player = playerCar();

    for (const v of work) {
      if (v.removed) continue;
      v.camD2 = (v.x - cam.x) * (v.x - cam.x) + (v.z - cam.z) * (v.z - cam.z);
      if (v.sunk) {
        // going down: it drifts to a stop and tips forward as it goes under
        const k = Math.exp(-2.5 * dt);
        v.vx *= k;
        v.vz *= k;
        v.x += v.vx * dt;
        v.z += v.vz * dt;
        v.fwd *= k;
        v.lat *= k;
        const bottom = SEA - v.design.height - 0.4;
        if (v.y > bottom) {
          const dy = Math.min(v.y - bottom, 1.15 * dt);
          v.y -= dy;
          v.ay[0] -= dy;
          v.ay[1] -= dy;
          v.sinkTilt = Math.min(0.4, v.sinkTilt + dt * 0.25);
          v.smokeT -= dt;
          if (v.smokeT <= 0 && v.camD2 < NEAR) {
            v.smokeT = 0.6;
            g.fx.splash(v.x, v.z, 0.35);
          }
        }
        gearbox(v, dt, 0);
        continue;
      }
      if (v.kinematic) follow(v, dt, host, v.camD2 < NEAR);
      else if (v.driver === "none" && v.aon[0] === 1 && v.aon[1] === 1 && v.vx * v.vx + v.vz * v.vz < 0.0004 && Math.abs(v.yawRate) < 0.01) {
        // parked and still: nothing to work out
        v.vx = v.vz = v.fwd = v.lat = v.yawRate = 0;
        v.sliding = v.wheelspin = v.boosting = false;
        gearbox(v, dt, 0);
      } else drive(v, dt, host, wet);
      if (v.removed) continue;
      if (!v.dead) {
        if (v.health <= 0) host.destroyed(v);
        // on fire: it will not last
        else if (v.health < v.spec.health * 0.2) v.damage(v.spec.health * 0.03 * dt);
      }
      if (v.y < SEA + 0.35 && g.world.isWater(v.x, v.z)) sink(v);
    }

    collide();

    // blasts reach the vehicles around them a moment after the flash, so that a row of cars goes up one after another
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      if (g.time < b.at) continue;
      blasts.splice(i, 1);
      for (const o of work) {
        if (o === b.by || o.removed || o.sunk) continue;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        const far = Math.hypot(dx, dz);
        if (far > BLAST) continue;
        const k = 1 - far / BLAST;
        const inv = far > 0.01 ? 1 / far : 0;
        if (o.kinematic) {
          o.kinematic = false;
          o.bumpedAt = g.time;
        }
        o.vx += (dx * inv * 7 * k) / Math.sqrt(o.spec.mass);
        o.vz += (dz * inv * 7 * k) / Math.sqrt(o.spec.mass);
        o.bumpedAt = g.time;
        o.damage(60 * k);
      }
    }

    wheels.begin();
    blobs.begin();
    beams.begin();
    glows.begin();
    for (const v of work) {
      if (v.removed) continue;
      // wrecks are cleared away once they have had their moment
      if (v.dead && v.driver !== "player") {
        const age = g.time - (v.sunk ? v.sunkAt : v.deadAt);
        if (v.fade > 0 || (v.sunk ? age > 9 : (age > 28 && v.camD2 > 70 * 70) || age > 80)) {
          v.fade += dt;
          if (v.fade >= 0.4) {
            host.remove(v);
            continue;
          }
        }
      }
      show(v, dt, night, player);
      v.px = v.x;
      v.pz = v.z;
    }
    wheels.end();
    blobs.end();
    beams.end();
    glows.end();

    /* ---- the player's own vehicle: the real lamp, and the dials */
    if (player && !player.removed) {
      const want = player.lit ? 200 * clamp01(night * 1.3) : 0;
      lamp.intensity = damp(lamp.intensity, want, 8, dt);
      lampRig.matrix.copy(player.root.matrix);
      lampRig.matrixWorldNeedsUpdate = true;
      // it hangs above and ahead of the nose, so that the road is lit evenly and not burnt white at the bumper
      lamp.position.set(0, 2.3, player.design.length / 2 + 0.6);
      lamp.target.position.set(0, 0, player.design.length / 2 + 24);
      const fast = g.ui.fast;
      fast.rpm = player.rpm;
      fast.gear = player.gear;
      fast.boost = player.boostTank;
      fast.damage = clamp01(1 - player.health / player.spec.health);
    } else lamp.intensity = 0;
  };

  /* ----------------------------------------------------------------- the rest */

  offs.push(
    g.events.on("quality:change", ({ quality }) => {
      const next = quality.level === "low" ? paintPlain : paintFine;
      for (const v of all) {
        if (!v.bodyMesh) continue;
        v.bodyMesh.castShadow = quality.shadows;
        if (!v.dead && next !== paint) v.bodyMesh.material = next;
      }
      for (const root of models) root.traverse((o) => o instanceof THREE.Mesh && o.material === paint && (o.material = next));
      paint = next;
      wheels.mesh.castShadow = quality.shadows;
    }),
  );

  const api: VehiclesApi = {
    specs: SPECS,
    all,
    spawn,
    nearest,
    model,
    start() {
      skyFor(clamp01(g.env.night));
    },
    update,
    dispose() {
      for (const off of offs) off();
      for (const v of [...all]) {
        v.removed = true;
        g.scene.remove(v.root);
      }
      all.length = 0;
      for (const root of models) root.removeFromParent();
      for (const e of bodies.values()) e.geo.dispose();
      for (const geo of lampGeos) geo.dispose();
      for (const p of [wheels, blobs, beams, glows]) p.dispose();
      for (const geo of [wheelGeo, flat, ahead, upright]) geo.dispose();
      for (const m of [paintFine, paintPlain, burnt, lampMat, wheelMat, blobMat, beamMat, glowMat]) m.dispose();
      for (const t of [blobTex, beamTex, glowTex]) t.dispose();
      ownSky?.dispose();
      g.scene.remove(lampRig);
      lamp.dispose();
      forgetDesigns();
    },
  };
  return { vehicles: api };
};

export default factory;
