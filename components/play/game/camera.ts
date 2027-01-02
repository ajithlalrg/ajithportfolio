/**
 * The camera: one lens, four ways of holding it (on foot, behind a vehicle, a scripted shot, a slow circle),
 * and a soft hand-over whenever one gives way to another.
 */
import * as THREE from "three";
import type { CameraApi, CameraMode, ModuleFactory, Shot } from "./types";
import { clamp, clamp01, damp, lerp } from "./util";
import { createChase } from "./camera/chase";
import { createFoot } from "./camera/foot";
import { Shake, type View } from "./camera/rig";
import { createCutscene, createOrbits } from "./camera/scenes";

const UP = new THREE.Vector3(0, 1, 0);

/** Between the street cameras and after a scene, a hand-over further than this is a cut: a flight that long goes through houses. */
const FAR = 45;

/** Seconds a hand-over takes, by how far the camera has to travel. */
function handOver(from: CameraMode, to: CameraMode, metres: number): number {
  // a scripted shot begins on a cut, as in a film
  if (to === "cinematic") return 0;
  // in and out of a car is a step to the side; further than that, the player was put somewhere else
  if (from !== "orbit" && to !== "orbit") return metres > FAR ? 0 : from === "cinematic" ? clamp(0.5 + metres / 40, 0.6, 1.5) : 0.6;
  // to and from a circle the camera flies: down from the title into the street
  return clamp(0.7 + metres / 45, 0.8, 2.3);
}
/** Slow, fast, slow, with no jolt at either end. */
const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

const factory: ModuleFactory = (g) => {
  const cam = g.camera;
  const shake = new Shake();
  const foot = createFoot(g);
  const chase = createChase(g, shake);
  const scene = createCutscene(g);
  const orbits = createOrbits(g);

  const want: View = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0 };
  const wantQuat = new THREE.Quaternion();
  const outPos = new THREE.Vector3().copy(cam.position);
  const outQuat = new THREE.Quaternion().copy(cam.quaternion);
  let outFov = cam.fov;
  const fromPos = new THREE.Vector3();
  const fromQuat = new THREE.Quaternion();
  let fromFov = 60;
  /** seconds into the hand-over, and how long it lasts: nothing is blending once the first has passed the second */
  let blendAt = 0;
  let blendFor = 0;
  let blendRise = 0;

  let mode: CameraMode = "foot";
  let started = false;
  let yaw = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "YXZ");
  const dir = new THREE.Vector3();

  const viewYaw = () => {
    dir.set(0, 0, -1).applyQuaternion(outQuat);
    return Math.hypot(dir.x, dir.z) > 0.01 ? Math.atan2(dir.x, dir.z) : yaw;
  };
  const pickMode = (): CameraMode => {
    if (scene.active) return "cinematic";
    if (orbits.active) return "orbit";
    return g.player.mode === "vehicle" && g.player.vehicle ? "chase" : "foot";
  };

  const offs = [
    g.events.on("vehicle:crash", (ev) => {
      const mine = g.player.vehicle;
      if (!mine || (ev.vehicle !== mine && ev.with !== mine)) return;
      const force = clamp01(ev.force / 20);
      api.shake(0.15 + force * 0.75);
      chase.hit(force);
    }),
    g.events.on("player:hurt", (ev) => api.shake(clamp(ev.amount / 45, 0.15, 0.6))),
    g.events.on("player:down", () => api.shake(0.5)),
    // the small knocks: a punch that lands, a bin sent flying, a drone going down close by
    g.events.on("ped:hit", (ev) => {
      if (ev.by === "player" || (ev.by === "vehicle" && ev.vehicle === g.player.vehicle)) api.shake(0.22);
    }),
    g.events.on("prop:hit", (ev) => {
      if (ev.by && ev.by === g.player.vehicle) api.shake(0.13);
    }),
    g.events.on("enemy:down", (ev) => {
      const near = 1 - Math.hypot(ev.x - cam.position.x, ev.z - cam.position.z) / 30;
      if (near > 0) api.shake(near * 0.35);
    }),
    g.events.on("boss:phase", () => api.shake(0.6)),
    g.events.on("vehicle:destroyed", (ev) => {
      const near = 1 - Math.hypot(ev.vehicle.x - cam.position.x, ev.vehicle.z - cam.position.z) / 60;
      if (near > 0) api.shake(near * 0.8);
    }),
  ];

  const api: CameraApi = {
    get mode() {
      return mode;
    },
    get yaw() {
      return yaw;
    },
    get inCutscene() {
      return scene.active;
    },
    shake(amount) {
      if (!(amount > 0)) return;
      shake.add(amount);
      // the hands feel what the eyes see
      if (amount > 0.12) g.input?.rumble(clamp01(amount), clamp01(amount * 0.7), 110 + amount * 260);
    },
    cutscene(shots: Shot[]) {
      return scene.play(shots);
    },
    orbit(target, radius, height, speed) {
      return orbits.add(target, radius, height, speed);
    },
    cycle() {
      if (mode === "foot") foot.cycle();
      else chase.cycle();
    },

    update(dt) {
      const real = Math.min(0.1, g.realDt > 0 ? g.realDt : dt);
      // a scripted shot keeps its own time: slow motion in the world does not stretch it, a pause holds it
      scene.tick(g.paused ? 0 : real);
      const next = pickMode();
      // while the world is held the view is held with it, except the circle (the garage turns a car round in the phone)
      if (g.paused && next !== "orbit") {
        g.ui.fast.camYaw = yaw;
        return;
      }
      const step = next === "orbit" || next === "cinematic" ? real : dt;

      const switched = next !== mode || !started;
      const prev = mode;
      if (switched) {
        const facing = started ? viewYaw() : null;
        mode = next;
        if (next === "foot") foot.enter(prev === "chase" ? facing : null);
        else if (next === "chase") chase.enter(prev === "foot" ? facing : null);
      }
      if (!g.input.menu && (mode === "foot" || mode === "chase") && g.input.pressed("camera")) api.cycle();

      let cut = false;
      if (mode === "cinematic") scene.view(want);
      else if (mode === "orbit") orbits.view(step, want);
      else if (mode === "chase" && g.player.vehicle) cut = chase.update(step, g.player.vehicle, want);
      else cut = foot.update(step, want);
      if (mode !== "chase") {
        shake.floor = 0;
        if (g.post.speed > 0.001) g.post.speed = damp(g.post.speed, 0, 6, step);
        else if (g.post.speed !== 0) g.post.speed = 0;
      }

      // one bad number from anywhere (a car thrown out of the world) must not black out the picture: the last view stays
      if (!Number.isFinite(want.pos.x + want.pos.y + want.pos.z + want.look.x + want.look.y + want.look.z + want.fov)) {
        g.ui.fast.camYaw = yaw;
        return;
      }
      m.lookAt(want.pos, want.look, UP);
      wantQuat.setFromRotationMatrix(m);
      if (want.roll !== 0) wantQuat.multiply(q.setFromEuler(e.set(0, 0, want.roll)));

      if (switched) {
        const metres = outPos.distanceTo(want.pos);
        blendFor = started ? handOver(prev, mode, metres) : 0;
        blendAt = 0;
        fromPos.copy(outPos);
        fromQuat.copy(outQuat);
        fromFov = outFov;
        // a long way to go is flown in an arc, over the roofs rather than through them
        blendRise = metres > 20 ? Math.min(12, metres * 0.1) : 0;
        started = true;
      } else if (cut) {
        // the player was put somewhere else: the view is there at once
        blendFor = 0;
      }

      if (blendAt < blendFor) {
        blendAt += real;
        const k = glide(clamp01(blendAt / blendFor));
        outPos.lerpVectors(fromPos, want.pos, k);
        outPos.y += Math.sin(Math.PI * k) * blendRise;
        outQuat.slerpQuaternions(fromQuat, wantQuat, k);
        outFov = lerp(fromFov, want.fov, k);
      } else {
        outPos.copy(want.pos);
        outQuat.copy(wantQuat);
        outFov = want.fov;
      }

      shake.update(step, g.save.data.settings.shake ? 1 : 0);
      cam.position.copy(outPos);
      cam.quaternion.copy(outQuat);
      if (shake.yaw !== 0 || shake.pitch !== 0 || shake.roll !== 0) {
        // along the lens's own axes, so that a shake looks the same whichever way the view points
        cam.position.x += shake.x;
        cam.position.y += shake.y;
        cam.quaternion.multiply(q.setFromEuler(e.set(shake.pitch, shake.yaw, shake.roll)));
      }
      if (Math.abs(cam.fov - outFov) > 0.01) {
        cam.fov = outFov;
        cam.updateProjectionMatrix();
      }

      // on foot and at the wheel the controls lean on this, so it is the steady heading; otherwise what is seen
      yaw = mode === "foot" ? foot.yaw : mode === "chase" ? chase.yaw : viewYaw();
      g.ui.fast.camYaw = yaw;
    },

    dispose() {
      for (const off of offs) off();
      scene.finish();
      orbits.clear();
      if (g.post) g.post.speed = 0;
    },
  };

  return { cam: api };
};

export default factory;
