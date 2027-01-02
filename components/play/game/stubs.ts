/**
 * The simplest thing that could stand in for each module: a flat plain, box cars, a capsule for the player.
 * The engine uses a stand-in when a module fails to load, and when the address asks for it (?only=vehicles,fx
 * keeps only those modules real; ?stub=traffic swaps that one out), which lets one module be tried on its own.
 * Stand-ins are loosely typed on purpose: they do not grow when the contract does.
 */
import * as THREE from "three";
import type { Action, Controls, Driver, DrivePlan, Enemy, Game, ModuleFactory, Modules, Ped, Rig, Vehicle, VehicleKind, VehicleSpec } from "./types";
import { buildCity, createPhysics, drawMap, HALF, N } from "./city";
import { TILE } from "./config";
import { clamp, damp, dampAngle, headingTo, turn } from "./util";

const as = <T>(v: unknown) => v as T;

export const input: ModuleFactory = (g) => {
  const down = new Set<string>();
  const queue: Action[] = [];
  let pressed = new Set<Action>();
  const actions: Record<string, Action> = {
    f: "interact",
    e: "interact",
    " ": "jump",
    escape: "pause",
    p: "phone",
    tab: "phone",
    m: "map",
    r: "radio",
    c: "camera",
    h: "horn",
    enter: "confirm",
    backspace: "back",
    arrowup: "up",
    arrowdown: "down",
    arrowleft: "left",
    arrowright: "right",
    j: "melee",
    k: "fire",
  };
  const onDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (!down.has(k) && actions[k]) queue.push(actions[k]);
    down.add(k);
    if (k === " " || k.startsWith("arrow") || k === "tab") e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => down.delete(e.key.toLowerCase());
  addEventListener("keydown", onDown);
  addEventListener("keyup", onUp);
  const has = (...keys: string[]) => keys.some((k) => down.has(k));
  const api = {
    moveX: 0,
    moveY: 0,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    sprint: false,
    lookX: 0,
    lookY: 0,
    device: "keyboard",
    menu: false,
    pressed: (a: Action) => pressed.has(a),
    held: () => false,
    rumble() {},
    touch: { stick() {}, look() {}, button() {} },
    update() {
      pressed = new Set(queue);
      queue.length = 0;
      const play = !api.menu;
      const x = (has("d", "arrowright") ? 1 : 0) - (has("a", "arrowleft") ? 1 : 0);
      const y = (has("w", "arrowup") ? 1 : 0) - (has("s", "arrowdown") ? 1 : 0);
      api.moveX = play ? x : 0;
      api.moveY = play ? y : 0;
      api.throttle = play && y > 0 ? 1 : 0;
      api.brake = play && y < 0 ? 1 : 0;
      api.steer = play ? -x : 0;
      api.handbrake = play && has(" ");
      api.boost = api.sprint = play && has("shift");
    },
    dispose() {
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
    },
  };
  void g;
  return { input: as<Modules["input"]>(api) };
};

export const world: ModuleFactory = (g) => {
  const city = buildCity(() => g.time);
  const map = drawMap(city, 1);
  const root = new THREE.Group();
  const size = N * TILE;
  const texture = new THREE.CanvasTexture(map);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  // the plan itself is the ground: streets, lots and water exactly where they are
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85 }));
  root.add(ground);
  for (const r of city.ramps) {
    const wedge = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.2, Math.hypot(r.length, r.height)), new THREE.MeshStandardMaterial({ color: "#ffb800" }));
    wedge.position.set(r.x + (Math.sin(r.heading) * r.length) / 2, r.height / 2, r.z + (Math.cos(r.heading) * r.length) / 2);
    wedge.rotation.set(-Math.atan2(r.height, r.length), r.heading, 0, "YXZ");
    root.add(wedge);
  }
  g.scene.add(root);
  const height = (x: number, z: number) => {
    let h = 0;
    for (const r of city.ramps) {
      const dx = x - r.x;
      const dz = z - r.z;
      const along = dx * Math.sin(r.heading) + dz * Math.cos(r.heading);
      const across = dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
      if (along >= 0 && along <= r.length && Math.abs(across) <= r.width / 2) h = Math.max(h, (along / r.length) * r.height);
    }
    return h;
  };
  const api = {
    root,
    bounds: city.bounds,
    districts: city.districts,
    lots: city.lots,
    ramps: city.ramps,
    pois: city.pois,
    roads: city.roads,
    poi: city.poi,
    tile: city.tile,
    districtAt: city.districtAt,
    isWater: city.isWater,
    ground: height,
    randomLane: city.randomLane,
    randomPavement: city.randomPavement,
    mapCanvas: map,
    mapScale: 1,
    mapOrigin: { x: -HALF, z: -HALF },
    dispose() {
      g.scene.remove(root);
      texture.dispose();
    },
  };
  return { world: as<Modules["world"]>(api), physics: createPhysics(height) };
};

export const dress: ModuleFactory = (g) => {
  const root = new THREE.Group();
  const lots = g.world.lots.filter((l) => l.kind === "building" || l.kind === "special");
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), lots.length);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  lots.forEach((lot, i) => {
    const inset = 3;
    const tall = lot.kind === "special" ? 30 : 8 + ((lot.id * 37) % 23);
    m.makeScale(lot.x1 - lot.x0 - inset * 2, tall, lot.z1 - lot.z0 - inset * 2).setPosition((lot.x0 + lot.x1) / 2, 0, (lot.z0 + lot.z1) / 2);
    boxes.setMatrixAt(i, m);
    boxes.setColorAt(i, color.set(g.world.districts.find((d) => d.id === lot.district)?.color ?? "#888").multiplyScalar(lot.kind === "special" ? 0.9 : 0.35));
    g.physics.addBox(lot.x0 + inset, lot.z0 + inset, lot.x1 - inset, lot.z1 - inset, tall, "building");
  });
  root.add(boxes);
  g.scene.add(root);
  return { dress: as<Modules["dress"]>({ root, dispose: () => g.scene.remove(root) }) };
};

export const street: ModuleFactory = () => ({ props: as<Modules["props"]>({ add() {}, sweep: () => 0, near: () => [] }) });

export const env: ModuleFactory = (g) => {
  const sky = new THREE.Color("#0b1024");
  g.scene.background = sky;
  g.scene.fog = new THREE.Fog(sky, 120, 520);
  const sun = new THREE.DirectionalLight("#a9b8ff", 1.6);
  sun.position.set(-40, 80, 30);
  const fill = new THREE.HemisphereLight("#8fa0ff", "#20242f", 0.9);
  g.scene.add(sun, fill);
  const api = {
    hour: 21,
    rate: 0,
    weather: "clear",
    night: 1,
    wet: 0,
    sunDir: new THREE.Vector3(-0.4, 0.8, 0.3).normalize(),
    setHour(h: number) {
      api.hour = h;
    },
    setWeather(w: string) {
      api.weather = w;
    },
  };
  const post = {
    speed: 0,
    fade: 0,
    render: () => g.renderer.render(g.scene, g.camera),
    resize() {},
    flash() {},
  };
  return { env: as<Modules["env"]>(api), post: as<Modules["post"]>(post) };
};

export const fx: ModuleFactory = (g) => {
  let left = 0;
  const nothing = () => {};
  const api = {
    smoke: nothing,
    sparks: nothing,
    dust: nothing,
    splash: nothing,
    skid: nothing,
    explosion: nothing,
    fireworks: nothing,
    burst: nothing,
    beam: nothing,
    flame: nothing,
    slowmo(scale: number, seconds: number) {
      g.timeScale = scale;
      left = seconds;
    },
    update() {
      if (left <= 0) return;
      left -= g.realDt;
      if (left <= 0) g.timeScale = 1;
    },
  };
  return { fx: as<Modules["fx"]>(api) };
};

export const audio: ModuleFactory = () => ({
  audio: as<Modules["audio"]>({ unlock() {}, sfx() {}, stations: [], station: -1, nextStation() {}, tension: 0, duck() {} }),
});

const boxSpec = (kind: VehicleKind): VehicleSpec => ({ kind, name: kind, length: 4.4, width: 1.9, mass: 1, topSpeed: 42, accel: 16, brake: 30, grip: 8, steer: 2.2, boost: 3, health: 100, seats: 2, price: 0 });

export const vehicles: ModuleFactory = (g) => {
  const all: Vehicle[] = [];
  let next = 1;
  const model = (_kind: VehicleKind, color = "#ff4a2e") => {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 4.4), new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.4 }));
    body.position.y = 0.65;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 2), new THREE.MeshStandardMaterial({ color: "#11141f", roughness: 0.2 }));
    top.position.set(0, 1.2, -0.3);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.1), new THREE.MeshBasicMaterial({ color: "#fff6d8" }));
    nose.position.set(0, 0.7, 2.2);
    root.add(body, top, nose);
    return root;
  };
  const spawn = (kind: VehicleKind, x: number, z: number, heading: number, opts: { color?: string; tags?: string[]; driver?: Vehicle["driver"]; kinematic?: boolean } = {}) => {
    const root = model(kind, opts.color);
    g.scene.add(root);
    const controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
    const v = {
      id: next++,
      kind,
      spec: boxSpec(kind),
      root,
      x,
      y: 0,
      z,
      heading,
      vx: 0,
      vy: 0,
      vz: 0,
      fwd: 0,
      health: 100,
      dead: false,
      boostTank: 1,
      controls,
      driver: opts.driver ?? "none",
      kinematic: Boolean(opts.kinematic),
      bumpedAt: -99,
      tags: new Set(opts.tags),
      color: opts.color ?? "#ff4a2e",
      data: {},
      passengers: [] as Ped[],
      airborne: false,
      get speed() {
        return v.fwd;
      },
      get slip() {
        return 0;
      },
      get rpm() {
        return clamp(Math.abs(v.fwd) / 42, 0, 1);
      },
      gear: 1,
      setLights() {},
      setSiren() {},
      horn() {},
      damage(amount: number) {
        v.health = Math.max(0, v.health - amount);
      },
      repair() {
        v.health = 100;
      },
      teleport(tx: number, tz: number, h: number) {
        v.x = tx;
        v.z = tz;
        v.heading = h;
        v.fwd = v.vx = v.vz = 0;
      },
      remove() {
        g.scene.remove(root);
        const i = all.indexOf(vehicle);
        if (i >= 0) all.splice(i, 1);
      },
    };
    const vehicle = as<Vehicle>(v);
    all.push(vehicle);
    return vehicle;
  };
  const api = {
    specs: new Proxy({}, { get: (_t, kind: string) => boxSpec(kind as VehicleKind) }),
    all,
    spawn,
    model,
    nearest(x: number, z: number, max: number, filter?: (v: Vehicle) => boolean) {
      let best: Vehicle | null = null;
      let least = max;
      for (const v of all) {
        const d = Math.hypot(v.x - x, v.z - z);
        if (d < least && (!filter || filter(v))) {
          least = d;
          best = v;
        }
      }
      return best;
    },
    update(dt: number) {
      for (const one of all) {
        const v = as<{ fwd: number } & Vehicle>(one);
        if (!v.kinematic) {
          const c = v.controls;
          v.fwd += c.throttle * 16 * Math.max(0, 1 - v.fwd / (c.boost ? 55 : 42)) * dt;
          v.fwd -= c.brake * (v.fwd > 1 ? 30 : 12) * dt;
          v.fwd *= Math.exp(-(c.throttle || c.brake ? 0.1 : 0.6) * dt);
          v.fwd = Math.max(-12, v.fwd);
          v.heading += c.steer * 2.2 * dt * clamp(v.fwd / 6, -1, 1);
          v.vx = Math.sin(v.heading) * v.fwd;
          v.vz = Math.cos(v.heading) * v.fwd;
          v.x += v.vx * dt;
          v.z += v.vz * dt;
        }
        v.y = g.world.ground(v.x, v.z);
        v.root.position.set(v.x, v.y, v.z);
        v.root.rotation.y = v.heading;
      }
    },
  };
  return { vehicles: as<Modules["vehicles"]>(api) };
};

const capsule = (color: string) => {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1, 4, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
  body.position.y = 0.85;
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.1), new THREE.MeshBasicMaterial({ color: "#20e3ff" }));
  eye.position.set(0, 1.35, 0.32);
  root.add(body, eye);
  return root;
};
const stubRig = (color = "#ffb800"): Rig => {
  const root = capsule(color);
  return as<Rig>({ root, clip: "Idle", done: true, play() {}, face() {}, tint() {}, update() {}, dispose() {} });
};

export const characters: ModuleFactory = (g) => {
  const rig = stubRig();
  g.scene.add(rig.root);
  const pos = new THREE.Vector3(0, 0, 4);
  let vy = 0;
  let y = 0;
  const api = {
    root: rig.root,
    pos,
    heading: 0,
    mode: "foot" as "foot" | "vehicle",
    vehicle: null as Vehicle | null,
    speed: 0,
    grounded: true,
    health: 100,
    armor: 0,
    frozen: false,
    safe: false,
    enter(v: Vehicle) {
      api.vehicle = v;
      api.mode = "vehicle";
      v.driver = "player";
      rig.root.visible = false;
      g.ui.set({ mode: "vehicle", vehicleName: v.spec.name });
      g.events.emit("vehicle:enter", { vehicle: v });
    },
    exit() {
      const v = api.vehicle;
      if (!v) return;
      v.driver = "none";
      v.controls.throttle = v.controls.steer = 0;
      v.controls.brake = 1;
      pos.set(v.x + Math.cos(v.heading) * 2, 0, v.z - Math.sin(v.heading) * 2);
      api.vehicle = null;
      api.mode = "foot";
      rig.root.visible = true;
      g.ui.set({ mode: "foot", vehicleName: null });
      g.events.emit("vehicle:exit", { vehicle: v });
    },
    teleport(x: number, z: number, heading?: number) {
      if (api.vehicle) api.vehicle.teleport(x, z, heading ?? api.vehicle.heading);
      pos.set(x, 0, z);
      if (heading !== undefined) api.heading = heading;
    },
    hurt(amount: number, cause: string) {
      if (api.safe) return;
      api.health = Math.max(0, api.health - amount);
      g.events.emit("player:hurt", { amount, health: api.health, cause });
      if (api.health <= 0) {
        const at = g.world.poi("service");
        api.exit();
        api.health = 100;
        api.teleport(at.x, at.z, at.heading);
        g.events.emit("player:respawn", { x: at.x, z: at.z });
      }
    },
    heal(amount: number) {
      api.health = Math.min(100, api.health + amount);
    },
    emote() {},
    aim(x: number, z: number) {
      api.heading = headingTo(pos.x, pos.z, x, z);
    },
    grant(ability: string) {
      g.save.data.upgrades[ability] = 1;
      g.save.commit();
    },
    can: (ability: string) => Boolean(g.save.data.upgrades[ability]),
    update(dt: number) {
      const i = g.input;
      const v = api.vehicle;
      if (v) {
        const c = v.controls;
        const drive = !api.frozen;
        c.throttle = drive ? i.throttle : 0;
        c.brake = drive ? i.brake : 1;
        c.steer = drive ? i.steer : 0;
        c.handbrake = drive && i.handbrake;
        c.boost = drive && i.boost;
        pos.set(v.x, v.y, v.z);
        api.heading = v.heading;
        api.speed = v.speed;
        if (drive && Math.abs(v.speed) < 4) g.interact.offer("Get out", () => api.exit(), 1);
      } else {
        const yaw = g.cam.yaw;
        const mx = api.frozen ? 0 : i.moveX;
        const my = api.frozen ? 0 : i.moveY;
        const len = Math.hypot(mx, my);
        api.speed = len > 0.1 ? (i.sprint ? 7.5 : 4) : 0;
        if (len > 0.1) {
          // forward is where the camera looks; right of it is "minus left"
          const wx = Math.sin(yaw) * my - Math.cos(yaw) * mx;
          const wz = Math.cos(yaw) * my + Math.sin(yaw) * mx;
          api.heading = dampAngle(api.heading, Math.atan2(wx, wz), 12, dt);
          pos.x += (wx / len) * api.speed * dt;
          pos.z += (wz / len) * api.speed * dt;
        }
        g.physics.resolve(pos, 0.4, y, 0.45);
        const floor = g.physics.support(pos.x, pos.z, y, 0.45);
        if (api.grounded && !api.frozen && i.pressed("jump")) {
          vy = 8;
          api.grounded = false;
        }
        vy -= 24 * dt;
        y += vy * dt;
        if (y <= floor) {
          y = floor;
          vy = 0;
          api.grounded = true;
        } else api.grounded = false;
        pos.y = y;
        const near = g.vehicles.nearest(pos.x, pos.z, 4, (c) => !c.dead);
        if (near && !api.frozen) g.interact.offer("Get in", () => api.enter(near), 1);
      }
      rig.root.position.copy(pos);
      rig.root.rotation.y = api.heading;
      g.ui.fast.x = pos.x;
      g.ui.fast.z = pos.z;
      g.ui.fast.heading = api.heading;
      g.ui.fast.speed = Math.abs(api.speed) * 3.6;
      g.ui.fast.health = api.health;
    },
  };
  const rigs = { ready: Promise.resolve(), create: (o?: { color?: string }) => stubRig(o?.color) };
  return { player: as<Modules["player"]>(api), rigs: as<Modules["rigs"]>(rigs) };
};

export const peds: ModuleFactory = (g) => {
  const all: Ped[] = [];
  let next = 1;
  const api = {
    all,
    density: 1,
    spawn(x: number, z: number, opts: { color?: string; scripted?: boolean; heading?: number } = {}) {
      const rig = g.rigs.create({ color: opts.color ?? "#8fa0ff" });
      g.scene.add(rig.root);
      const p = {
        id: next++,
        rig,
        x,
        z,
        heading: opts.heading ?? 0,
        state: "idle",
        scripted: Boolean(opts.scripted),
        data: {},
        target: null as { x: number; z: number } | null,
        riding: null as Vehicle | null,
        walkTo(tx: number, tz: number) {
          p.x = tx;
          p.z = tz;
          return Promise.resolve();
        },
        follow(t: { x: number; z: number } | null) {
          p.target = t;
        },
        board(v: Vehicle) {
          p.riding = v;
          v.passengers.push(ped);
          rig.root.visible = false;
        },
        alight() {
          const v = p.riding;
          if (!v) return;
          v.passengers.splice(v.passengers.indexOf(ped), 1);
          p.x = v.x + 2;
          p.z = v.z;
          p.riding = null;
          rig.root.visible = true;
        },
        knock() {},
        remove() {
          g.scene.remove(rig.root);
          const i = all.indexOf(ped);
          if (i >= 0) all.splice(i, 1);
        },
      };
      const ped = as<Ped>(p);
      all.push(ped);
      return ped;
    },
    clear() {},
    update(dt: number) {
      for (const one of all) {
        const p = as<{ target: { x: number; z: number } | null } & Ped>(one);
        if (p.target && Math.hypot(p.target.x - p.x, p.target.z - p.z) > 2) {
          const h = headingTo(p.x, p.z, p.target.x, p.target.z);
          p.x += Math.sin(h) * 4 * dt;
          p.z += Math.cos(h) * 4 * dt;
          p.heading = h;
        }
        p.rig.root.position.set(p.x, 0, p.z);
        p.rig.root.rotation.y = p.heading;
      }
    },
  };
  return { peds: as<Modules["peds"]>(api) };
};

export const traffic: ModuleFactory = (g) => {
  const drivers: Driver[] = [];
  const api = {
    density: 1,
    clear() {},
    drive(v: Vehicle, plan: DrivePlan, aggression = 0.5) {
      v.driver = "ai";
      const d = {
        vehicle: v,
        plan,
        aggression,
        arrived: false,
        at: 0,
        release() {
          const i = drivers.indexOf(driver);
          if (i >= 0) drivers.splice(i, 1);
          v.controls.throttle = 0;
          v.controls.brake = 1;
          v.driver = "none";
        },
      };
      const driver = as<Driver>(d);
      drivers.push(driver);
      return driver;
    },
    update() {
      for (const one of drivers) {
        const d = as<{ at: number; arrived: boolean } & Driver>(one);
        const v = d.vehicle;
        const p = d.plan;
        let to: { x: number; z: number } | null = null;
        if (p.mode === "goto") to = p;
        else if (p.mode === "chase") to = p.target();
        else if (p.mode === "route") to = p.points[d.at] ?? null;
        else if (p.mode === "flee") {
          const f = p.from();
          to = { x: v.x * 2 - f.x, z: v.z * 2 - f.z };
        }
        if (!to) {
          v.controls.throttle = 0;
          v.controls.brake = 1;
          continue;
        }
        const gap = Math.hypot(to.x - v.x, to.z - v.z);
        if (p.mode === "route" && gap < 10) {
          d.at = p.loop ? (d.at + 1) % p.points.length : d.at + 1;
          if (d.at >= p.points.length) d.arrived = true;
        }
        if (p.mode === "goto" && gap < 8) d.arrived = true;
        const steer = turn(v.heading, headingTo(v.x, v.z, to.x, to.z));
        v.controls.steer = clamp(steer * 2, -1, 1);
        const want = d.arrived ? 0 : Math.min("speed" in p && p.speed ? p.speed : 26, 8 + gap * 0.6);
        v.controls.throttle = v.speed < want ? 1 : 0;
        v.controls.brake = v.speed > want + 3 ? 1 : 0;
      }
      void g;
    },
  };
  return { traffic: as<Modules["traffic"]>(api) };
};

export const heat: ModuleFactory = (g) => {
  const api = {
    level: 0,
    enabled: true,
    pin: null as number | null,
    units: [],
    seen: false,
    add(points: number) {
      if (!api.enabled) return;
      const before = Math.floor(api.level);
      api.level = clamp(api.level + points, 0, 5);
      if (Math.floor(api.level) !== before) g.events.emit("heat:change", { level: Math.floor(api.level), prev: before });
    },
    clear() {
      api.level = 0;
    },
    update(dt: number) {
      const before = Math.floor(api.level);
      api.level = Math.max(api.pin ?? 0, api.level - dt * 0.05);
      g.ui.fast.heat = api.level;
      if (Math.floor(api.level) !== before) {
        g.ui.set({ heat: Math.floor(api.level) });
        g.events.emit("heat:change", { level: Math.floor(api.level), prev: before });
      }
    },
  };
  return { heat: as<Modules["heat"]>(api) };
};

export const combat: ModuleFactory = (g) => {
  const enemies: Enemy[] = [];
  let next = 1;
  const api = {
    enemies,
    armed: false,
    spawn(kind: string, x: number, z: number, opts: { y?: number } = {}) {
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshStandardMaterial({ color: "#ff2d95", emissive: "#ff2d95", emissiveIntensity: 0.6 }));
      mesh.position.set(x, opts.y ?? 2.2, z);
      g.scene.add(mesh);
      const e = {
        id: next++,
        kind,
        x,
        y: opts.y ?? 2.2,
        z,
        health: 30,
        dead: false,
        hit(amount: number) {
          e.health -= amount;
          if (e.health <= 0 && !e.dead) {
            e.dead = true;
            g.events.emit("enemy:down", { kind, x: e.x, z: e.z });
            e.remove();
          }
        },
        remove() {
          g.scene.remove(mesh);
          const i = enemies.indexOf(enemy);
          if (i >= 0) enemies.splice(i, 1);
        },
      };
      const enemy = as<Enemy>(e);
      enemies.push(enemy);
      return enemy;
    },
    spawnBoss: () => ({ health: 1, phase: 1, dead: false, remove() {} }),
    pickup: () => ({ remove() {} }),
    blast() {},
    clear() {
      for (const e of [...enemies]) e.remove();
    },
    update() {
      // the stand-in blaster: fire takes down the nearest enemy within 30 m
      if (api.armed && g.input.pressed("fire")) {
        const p = g.player.pos;
        const near = enemies.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 30)[0];
        near?.hit(30);
      }
    },
  };
  return { combat: as<Modules["combat"]>(api) };
};

export const activities: ModuleFactory = () => ({ activities: as<Modules["activities"]>({ completion: 0 }) });

export const gigs: ModuleFactory = () => ({
  garage: as<Modules["garage"]>({ items: [], buy: () => false, call: () => null, respray: () => false }),
});

export const jobs: ModuleFactory = () => ({ jobs: as<Modules["jobs"]>({ active: null, abort() {} }) });

/** Nobody talks: no bubbles, no favours, no friends. */
export const social: ModuleFactory = () => ({
  social: as<Modules["social"]>({ enabled: true, talk: () => false, talking: null, next() {}, favour: null, abort() {}, friends: 0, gesture() {}, wheel: { open: false, at: 0, items: [] }, openWheel() {}, bubbles: [] }),
});

export const missions: ModuleFactory = () => {
  const defs: unknown[] = [];
  return {
    missions: as<Modules["missions"]>({ defs, active: null, state: () => "locked", register: (d: unknown) => void defs.push(d), begin() {}, abort() {}, pass() {}, retry() {} }),
  };
};

export const camera: ModuleFactory = (g) => {
  const eye = new THREE.Vector3(0, 4, -8);
  const look = new THREE.Vector3();
  const want = new THREE.Vector3();
  let orbit: { target: () => THREE.Vector3; radius: number; height: number; speed: number } | null = null;
  let yaw = 0;
  const api = {
    mode: "chase",
    inCutscene: false,
    get yaw() {
      return yaw;
    },
    shake() {},
    cutscene: () => new Promise<void>((done) => setTimeout(done, 300)),
    orbit(target: () => THREE.Vector3, radius: number, height: number, speed = 0.15) {
      const mine = (orbit = { target, radius, height, speed });
      return () => {
        if (orbit === mine) orbit = null;
      };
    },
    cycle() {},
    update(dt: number) {
      const p = g.player.pos;
      if (orbit) {
        const t = orbit.target();
        const a = g.time * orbit.speed + 1;
        want.set(t.x + Math.sin(a) * orbit.radius, t.y + orbit.height, t.z + Math.cos(a) * orbit.radius);
        eye.lerp(want, 1 - Math.exp(-3 * dt));
        look.lerp(t, 1 - Math.exp(-6 * dt));
      } else {
        const driving = g.player.mode === "vehicle";
        yaw = driving ? dampAngle(yaw, g.player.heading, 5, dt) : yaw - g.input.lookX + (Math.abs(g.input.moveX) > 0.1 ? -g.input.moveX * dt * 1.2 : 0);
        const back = driving ? 8 : 5.5;
        want.set(p.x - Math.sin(yaw) * back, p.y + (driving ? 3 : 2.6), p.z - Math.cos(yaw) * back);
        eye.x = damp(eye.x, want.x, 8, dt);
        eye.y = damp(eye.y, want.y, 8, dt);
        eye.z = damp(eye.z, want.z, 8, dt);
        look.set(p.x + Math.sin(yaw) * 4, p.y + 1.3, p.z + Math.cos(yaw) * 4);
      }
      g.camera.position.copy(eye);
      g.camera.lookAt(look);
      g.ui.fast.camYaw = yaw;
    },
  };
  return { cam: as<Modules["cam"]>(api) };
};

export const minimap: ModuleFactory = () => ({ minimap: as<Modules["minimap"]>({ attach() {}, pick: () => null }) });

export type StubName = "input" | "world" | "dress" | "street" | "env" | "fx" | "audio" | "vehicles" | "characters" | "peds" | "traffic" | "heat" | "combat" | "activities" | "gigs" | "jobs" | "social" | "missions" | "camera" | "minimap";
export const stubs: Record<StubName, ModuleFactory> = { input, world, dress, street, env, fx, audio, vehicles, characters, peds, traffic, heat, combat, activities, gigs, jobs, social, missions, camera, minimap };
/** The engine reports which modules are still stand-ins. */
export const isStub = (f: ModuleFactory) => Object.values(stubs).includes(f);
export type { Game };
