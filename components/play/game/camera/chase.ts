/** The camera behind a vehicle: on a spring, following where the car is going rather than where it points. */
import * as THREE from "three";
import { SEA } from "../config";
import type { Game, Vehicle } from "../types";
import { clamp, clamp01, damp, turn } from "../util";
import { Shake, Spring, sight, type View } from "./rig";

/** The views the key steps through. The last one rides on the roof's front edge, over the bonnet. */
const VIEWS = [
  { name: "near", dist: 6.1, height: 2.25, fov: 60, bonnet: false },
  { name: "far", dist: 9.2, height: 3.5, fov: 58, bonnet: false },
  { name: "bonnet", dist: 0, height: 0, fov: 70, bonnet: true },
];
/** An upright phone sees a narrow slice, which a car at the usual distance fills: there the camera stands further back and a little higher. */
const UPRIGHT_BACK = 1.4;
const UPRIGHT_UP = 1.25;
/** How stiffly the camera swings round behind the car (higher is tighter). */
const FOLLOW = 6.2;
/** The most the view turns away from the nose to follow a slide, in radians. */
const SLIDE = 0.75;
/** Going backwards for this long, the camera comes round to look where the car is going. */
const REVERSE_AFTER = 0.8;
/** After this long without a look, a view swung by the player settles back. */
const PATIENCE = 0.9;
const JUMP = 16;

export function createChase(g: Game, shake: Shake) {
  let view = 0;
  let car: Vehicle | null = null;
  /** the height of the car's roof above its wheels, measured from its model */
  let tall = 1.45;
  let yaw = 0;
  let yawSpeed = 0;
  let swing = 0;
  let tilt = 0;
  let quiet = 9;
  let dist = VIEWS[0].dist;
  let height = VIEWS[0].height;
  let camY = 0;
  let lookY = 0;
  let fov = 60;
  let blur = 0;
  let roll = 0;
  let nose = 0;
  let room = 1;
  let reversing = 0;
  let wasAir = false;
  let lastVy = 0;
  let lastX = 0;
  let lastZ = 0;
  /** a crash throws the camera at the car; a landing presses it down */
  const lurch = new Spring(11, 0.5);
  const dip = new Spring(10, 0.55);
  const box = new THREE.Box3();
  const ahead = new THREE.Vector3();

  const take = (v: Vehicle) => {
    car = v;
    try {
      box.setFromObject(v.root);
      tall = clamp(box.max.y - v.y, 0.9, 3.4);
    } catch {
      tall = 1.45;
    }
    if (!Number.isFinite(tall)) tall = 1.45;
  };
  const settle = (v: Vehicle) => {
    yawSpeed = 0;
    swing = 0;
    tilt = 0;
    reversing = 0;
    camY = lookY = v.y;
    lastX = v.x;
    lastZ = v.z;
    lastVy = 0;
    wasAir = v.airborne;
    room = 1;
    nose = 0;
    lurch.reset();
    dip.reset();
  };

  return {
    /** Where the view points, without the look back: the map and the radar must not spin for a glance in the mirror. */
    get yaw() {
      return yaw + swing;
    },
    get viewName() {
      return VIEWS[view].name;
    },
    cycle() {
      view = (view + 1) % VIEWS.length;
    },
    /** A crash: force is 0..1. */
    hit(force: number) {
      // whoever switched the shake off wants a calm picture: no lurch either
      if (g.save.data.settings.shake) lurch.kick(-(5 + force * 20));
    },
    /** Takes over from another behaviour. facing: the way the view pointed, to swing round from; null: start behind the car. */
    enter(facing: number | null) {
      car = null;
      const v = g.player.vehicle;
      yaw = facing ?? v?.heading ?? 0;
    },
    /** Writes the view. True when the camera had to jump (another car, or the car was moved). */
    update(dt: number, v: Vehicle, out: View): boolean {
      const input = g.input;
      const fresh = v !== car;
      const moved = !fresh && (v.x - lastX) ** 2 + (v.z - lastZ) ** 2 > JUMP * JUMP;
      if (fresh) {
        const first = car === null;
        take(v);
        settle(v);
        if (!first) yaw = v.heading;
      } else if (moved) {
        settle(v);
        yaw = v.heading;
      }
      lastX = v.x;
      lastZ = v.z;

      const speed = Math.hypot(v.vx, v.vz);
      const top = Math.max(10, v.spec.topSpeed);
      const pace = clamp01(speed / top);
      const boosting = v.controls.boost && v.boostTank > 0.02 && v.controls.throttle > 0.1 && speed > 4;

      /* which way to face: the nose when slow, the way it travels when fast, and the way it backs up when it keeps backing */
      let aim = v.heading;
      if (speed > 2) {
        const travel = Math.atan2(v.vx, v.vz);
        const off = turn(v.heading, travel);
        if (Math.abs(off) < 1.75) {
          reversing = Math.max(0, reversing - dt * 3);
          aim = v.heading + clamp(off, -SLIDE, SLIDE) * 0.85 * clamp01((speed - 2) / 6);
        } else {
          reversing += dt;
        }
        if (reversing > REVERSE_AFTER) aim = travel;
      } else reversing = Math.max(0, reversing - dt);

      const gap = turn(yaw, aim);
      yawSpeed += (FOLLOW * FOLLOW * gap - 2 * FOLLOW * yawSpeed) * dt;
      yaw += yawSpeed * dt;
      if (yaw > Math.PI * 64 || yaw < -Math.PI * 64) yaw = turn(0, yaw);

      /* the player's own look swings the view for a moment */
      if (input.lookX !== 0 || input.lookY !== 0) {
        swing = clamp(swing - input.lookX, -Math.PI, Math.PI);
        tilt = clamp(tilt - input.lookY, -0.22, 0.7);
        quiet = 0;
      } else {
        quiet += dt;
        if (quiet > PATIENCE) {
          swing = damp(swing, 0, 3.5, dt);
          tilt = damp(tilt, 0, 3.5, dt);
        }
      }
      const back = input.held("lookBack");
      const face = yaw + swing + (back ? Math.PI : 0);
      const sin = Math.sin(face);
      const cos = Math.cos(face);

      /* the landing, the crash, the boost */
      if (wasAir && !v.airborne && lastVy < -3) {
        const drop = -lastVy;
        dip.kick(-drop * 0.22);
        shake.add(clamp(drop / 24, 0.08, 0.5));
      }
      wasAir = v.airborne;
      lastVy = v.vy;
      shake.floor = boosting ? 0.2 : 0;

      const spec = VIEWS[view];
      const fovWant = spec.fov + 15 * Math.pow(pace, 1.2) + (boosting ? 7 : 0);
      fov = damp(fov, fovWant, boosting ? 6 : 3.5, dt);
      const blurWant = clamp01(Math.pow(clamp01((speed - 15) / 30), 1.3) * 0.85 + (boosting ? 0.25 : 0));
      blur = damp(blur, blurWant, 5, dt);
      g.post.speed = blur;
      // leans into the bend, like a rider
      roll = damp(roll, g.save.data.settings.shake ? clamp(yawSpeed * 0.045, -0.06, 0.06) : 0, 6, dt);
      const press = dip.update(dt);
      const throw_ = lurch.update(dt);

      if (spec.bonnet) {
        // rides with the body: up the ramp with the nose, but the horizon stays level
        ahead.set(0, 0, 1).applyQuaternion(v.root.quaternion);
        nose = damp(nose, clamp(ahead.y, -0.5, 0.5), 10, dt);
        const hx = Math.sin(v.heading);
        const hz = Math.cos(v.heading);
        const fwd = v.spec.length * 0.06;
        const px = v.x + hx * fwd;
        const py = v.y + tall + 0.14 + press * 0.3;
        const pz = v.z + hz * fwd;
        const bsin = Math.sin(v.heading + swing + (back ? Math.PI : 0));
        const bcos = Math.cos(v.heading + swing + (back ? Math.PI : 0));
        out.pos.set(px, py, pz);
        out.look.set(px + bsin * 10, py + (nose * (back ? -1 : 1) - 0.09 - tilt * 0.6) * 10, pz + bcos * 10);
        out.fov = fov;
        out.roll = roll * 0.5;
        camY = lookY = v.y;
        return fresh || moved;
      }

      /* behind and above: further back with speed, further still for a long vehicle */
      const size = clamp(v.spec.length / 4.4, 0.6, 2.2);
      const upright = g.camera.aspect < 1;
      const distWant = spec.dist * (upright ? UPRIGHT_BACK : 1) * (0.45 + 0.55 * size) + 1.9 * pace + (boosting ? 0.9 : 0);
      const heightWant = spec.height * (upright ? UPRIGHT_UP : 1) + (tall - 1.45) * 0.85 + tilt * distWant * 0.8;
      dist = damp(dist, distWant, 3, dt);
      height = damp(height, heightWant, 6, dt);
      // the camera is slow to follow a car off the ground, and the eye quick: a jump looks as high as it is
      camY = damp(camY, v.y, v.airborne ? 2.6 : 8, dt);
      lookY = damp(lookY, v.y, 14, dt);

      const reach = Math.max(1.5, dist + throw_);
      const oy = lookY + 1.2;
      let cx = v.x - sin * reach;
      let cz = v.z - cos * reach;
      let cy = camY + height + press;

      const free = sight(g.physics, v.x, oy, v.z, cx, cy, cz);
      room = free < room ? free : damp(room, free, 3, dt);
      if (room < 1) {
        // squeezed against a wall: closer, and higher so that the car is still seen over its own roof
        const k = Math.max(0.22, room - 0.35 / reach);
        cx = v.x + (cx - v.x) * k;
        cz = v.z + (cz - v.z) * k;
        cy += (1 - k) * 1.1;
      }
      const floor = Math.max(g.world.ground(cx, cz), SEA + 0.2);
      if (cy < floor + 0.45) cy = floor + 0.45;

      // looks past the car, further with speed: the road ahead matters more than the boot
      const far = (4 + speed * 0.12) * (back ? 0.4 : 1);
      out.pos.set(cx, cy, cz);
      out.look.set(v.x + sin * far, lookY + 1.55 + (tall - 1.45) * 0.5, v.z + cos * far);
      // the lens jumps with the lurch of a crash
      out.fov = fov - throw_ * 5;
      out.roll = roll;
      return fresh || moved;
    },
  };
}
