/**
 * The robot bodies: one model, loaded once, and a light copy of it for everyone who walks the city.
 *
 * The file holds the robot as nineteen small meshes hung on its bones. Drawn like that, a pavement of twenty robots
 * would cost four hundred draw calls, and as many again for their shadows. So the pieces are welded here into a single
 * skinned mesh: every robot is then one draw call. A number on each vertex says which paint it carries (body colour,
 * grey metal, or the glass of the eyes), and the material reads that number.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { PALETTE } from "../config";
import type { Clip, Game, Rig, RigsApi } from "../types";
import { clamp } from "../util";

const HEIGHT = 1.75;
/** The paint each of the file's three materials becomes. */
const PAINT: Record<string, number> = { Main: 0, Grey: 1, Black: 2 };
const FACES = ["Angry", "Surprised", "Sad"] as const;
const EXPRESSION: Record<string, number> = { neutral: -1, angry: 0, surprised: 1, sad: 2 };

/** Metres covered by one turn of each walking clip at its own speed: the pace that keeps the feet from sliding. */
const WALK_PACE = 1.13;
/** Where in each cycle the left foot comes down: the two clips start on different feet. */
const STEP_AT = { Walking: 0.02, Running: 0.27 };
const RUN_ABOVE = 2.9;
const WALK_BELOW = 2.5;
/** How long a capsule pretends to play a clip that runs once. */
const PRETEND = 0.8;

/** The clip the player's body holds in the air: the jump without its own rise, so that the game can do the rising. */
export type Pose = "Air";

/** What the player's code may ask of its own body, beyond what every rig offers. */
export interface KitRig extends Rig {
  /** Sits between the root and the model, so the body can lean, squash and roll without moving the root. */
  readonly pivot: THREE.Group;
  /** The colour of the eyes, as light: brighter than 1 glows. */
  readonly eyes: THREE.Color;
  /** 0..1 through the clip that is playing. */
  readonly phase: number;
  /** true once the robot has replaced the capsule */
  readonly built: boolean;
  move(speed: number): void;
  /** Holds a clip still at a time in seconds. */
  pose(clip: Pose, time: number, fade?: number): void;
  /** Jumps to a time in the clip that is playing. */
  seek(time: number): void;
  /** 0..1: how far the arms are held out ahead, to the bars or the wheel, whatever the clip does with them. */
  reach(weight: number): void;
  /** Hangs an object, made in metres with +Z ahead, on a bone so that it rests at (x, y, z) from the feet. */
  mount(bone: string, object: THREE.Object3D, x: number, y: number, z: number): void;
  /** Runs now if the robot is there, otherwise when it arrives. */
  whenBuilt(fn: () => void): void;
}
export interface Rigs extends RigsApi {
  /** The hero's body: a material of its own, so its eyes can change colour. */
  createKit(color: string): KitRig;
}

interface Template {
  scene: THREE.Object3D;
  geometry: THREE.BufferGeometry;
  clips: Map<string, THREE.AnimationClip>;
  /** model units to metres, and how far to lift the model so the soles are at y = 0 */
  scale: number;
  lift: number;
}

/** One value of a vector track at a time, between its keys. */
function sample(track: THREE.KeyframeTrack, t: number, component: number) {
  const times = track.times;
  const size = track.getValueSize();
  let i = 0;
  while (i < times.length - 1 && times[i + 1] < t) i++;
  const j = Math.min(times.length - 1, i + 1);
  const span = times[j] - times[i];
  const k = span > 0 ? clamp((t - times[i]) / span, 0, 1) : 0;
  return track.values[i * size + component] * (1 - k) + track.values[j * size + component] * k;
}

/** The jump clip with its lift taken out: the lower foot stays where it stands, and the pose is all that is left. */
function withoutLift(jump: THREE.AnimationClip): THREE.AnimationClip {
  const clip = jump.clone();
  clip.name = "Air";
  const track = (name: string) => clip.tracks.find((t) => t.name === name);
  const feet = [track("FootL.position"), track("FootR.position")].filter((t): t is THREE.KeyframeTrack => Boolean(t));
  if (!feet.length) return clip;
  const ground = Math.min(...feet.map((f) => f.values[1]));
  // read the lift from the untouched clip: the copy is being changed as we go
  const source = feet.map((f) => jump.tracks.find((t) => t.name === f.name) ?? f);
  const lift = (t: number) => Math.min(...source.map((f) => sample(f, t, 1))) - ground;
  for (const name of ["FootL.position", "FootR.position", "Body.position"]) {
    const t = track(name);
    if (!t) continue;
    for (let i = 0; i < t.times.length; i++) t.values[i * 3 + 1] -= lift(t.times[i]);
  }
  return clip;
}

/**
 * The black of the face is two lenses and two brows. Each lens gets, on every vertex, how far it is from the middle
 * (2.0 in the middle to 2.9 at the rim), so the material can light a pupil inside dark glass; the brows get 3.5.
 */
function lenses(position: Float32Array, paint: Float32Array, index: number[], base: number, count: number, axis: THREE.Vector3) {
  // the pieces are told apart by what is joined to what
  const group = new Int32Array(count).map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const seen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const o = (base + i) * 3;
    const key = `${position[o].toFixed(3)},${position[o + 1].toFixed(3)},${position[o + 2].toFixed(3)}`;
    const twin = seen.get(key);
    if (twin === undefined) seen.set(key, i);
    else group[find(i)] = find(twin);
  }
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = index[t] - base;
    if (a < 0 || a >= count) continue;
    group[find(a)] = find(index[t + 1] - base);
    group[find(index[t + 1] - base)] = find(index[t + 2] - base);
  }
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const list = pieces.get(find(i));
    if (list) list.push(i);
    else pieces.set(find(i), [i]);
  }
  const mid = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (const list of pieces.values()) {
    if (list.length < 60) {
      for (const i of list) paint[base + i] = 3.5;
      continue;
    }
    // each lens is a whole ball sunk into the head: its middle is the mean of its points
    mid.set(0, 0, 0);
    for (const i of list) {
      const o = (base + i) * 3;
      mid.x += position[o] / list.length;
      mid.y += position[o + 1] / list.length;
      mid.z += position[o + 2] / list.length;
    }
    // across the lens, not along the way it looks
    const across = (i: number) => {
      const o = (base + i) * 3;
      v.set(position[o] - mid.x, position[o + 1] - mid.y, position[o + 2] - mid.z);
      return v.addScaledVector(axis, -v.dot(axis)).length();
    };
    let rim = 0;
    for (const i of list) rim = Math.max(rim, across(i));
    for (const i of list) paint[base + i] = 2 + (0.9 * across(i)) / Math.max(rim, 1e-6);
  }
}

/** Welds the file's meshes into one skinned mesh, bound to every bone of the robot as it stands at rest. */
function weld(scene: THREE.Object3D, material: THREE.Material): Template {
  scene.updateMatrixWorld(true);
  const bones: THREE.Bone[] = [];
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
    else if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  let count = 0;
  for (const m of meshes) count += m.geometry.attributes.position.count;

  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const paint = new Float32Array(count);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const morphs = FACES.map(() => new Float32Array(count * 3));
  const index: number[] = [];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const blend = new THREE.Matrix4();
  const linear = new THREE.Matrix3();
  let base = 0;
  let low = Infinity;
  let high = -Infinity;
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const at = geo.attributes.position;
    const nrm = geo.attributes.normal;
    const one = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const part = PAINT[one.name] ?? 0;
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
    // a rigid piece follows the bone it hangs on; a skinned one keeps its own weights
    let owner = 0;
    if (!skinned) {
      let up = mesh.parent;
      while (up && !(up as THREE.Bone).isBone) up = up.parent;
      owner = Math.max(0, up ? bones.indexOf(up as THREE.Bone) : 0);
    }
    const joints = skinned ? skinned.skeleton.bones.map((b) => Math.max(0, bones.indexOf(b))) : [];
    const carry = skinned ? skinned.skeleton.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, skinned.skeleton.boneInverses[i]).multiply(skinned.bindMatrix)) : [];
    linear.setFromMatrix4(mesh.matrixWorld);
    for (let i = 0; i < at.count; i++) {
      const o = base + i;
      v.fromBufferAttribute(at, i);
      if (nrm) n.fromBufferAttribute(nrm, i);
      else n.set(0, 1, 0);
      if (skinned) {
        const si = geo.attributes.skinIndex;
        const sw = geo.attributes.skinWeight;
        blend.elements.fill(0);
        let total = 0;
        for (let k = 0; k < 4; k++) total += sw.getComponent(i, k);
        for (let k = 0; k < 4; k++) {
          const w = total > 0 ? sw.getComponent(i, k) / total : k === 0 ? 1 : 0;
          const j = si.getComponent(i, k);
          skinIndex[o * 4 + k] = joints[j] ?? 0;
          skinWeight[o * 4 + k] = w;
          if (w > 0 && carry[j]) for (let e = 0; e < 16; e++) blend.elements[e] += carry[j].elements[e] * w;
        }
        v.applyMatrix4(blend);
        n.transformDirection(blend);
      } else {
        v.applyMatrix4(mesh.matrixWorld);
        n.transformDirection(mesh.matrixWorld);
        skinIndex[o * 4] = owner;
        skinWeight[o * 4] = 1;
      }
      position.set([v.x, v.y, v.z], o * 3);
      normal.set([n.x, n.y, n.z], o * 3);
      paint[o] = part;
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
    }
    // the faces: only the head has them, everything else keeps still
    const shapes = geo.morphAttributes.position;
    if (shapes) {
      for (let k = 0; k < FACES.length; k++) {
        const slot = mesh.morphTargetDictionary?.[FACES[k]] ?? k;
        const shape = shapes[slot];
        if (!shape) continue;
        for (let i = 0; i < at.count; i++) {
          v.fromBufferAttribute(shape, i).applyMatrix3(linear);
          morphs[k].set([v.x, v.y, v.z], (base + i) * 3);
        }
      }
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) index.push(base + geo.index.getX(i));
    else for (let i = 0; i < at.count; i++) index.push(base + i);
    // the head's mesh looks along its own -Y
    if (part === PAINT.Black) lenses(position, paint, index, base, at.count, n.set(0, -1, 0).applyMatrix3(linear).normalize());
    base += at.count;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("paint", new THREE.BufferAttribute(paint, 1));
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  geometry.morphAttributes.position = morphs.map((m) => new THREE.BufferAttribute(m, 3));
  geometry.morphTargetsRelative = true;
  geometry.setIndex(index);
  // wide enough for a robot lying flat on its back or in the middle of a jump: the pose is not known when it is culled
  const tall = high - low;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (low + high) / 2, 0), tall * 1.3);
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-tall, low - tall * 0.3, -tall * 1.3), new THREE.Vector3(tall, high + tall * 0.4, tall * 1.3));

  for (const m of meshes) {
    m.removeFromParent();
    m.geometry.dispose();
    for (const old of Array.isArray(m.material) ? m.material : [m.material]) old.dispose();
  }
  const body = new THREE.SkinnedMesh(geometry, material);
  body.name = "Robot";
  body.morphTargetDictionary = Object.fromEntries(FACES.map((f, i) => [f, i]));
  body.morphTargetInfluences = FACES.map(() => 0);
  scene.add(body);
  body.bind(new THREE.Skeleton(bones, bones.map((b) => b.matrixWorld.clone().invert())), new THREE.Matrix4());

  return { scene, geometry, clips: new Map(), scale: HEIGHT / tall, lift: (-low * HEIGHT) / tall };
}

export function createRigs(g: Game): Rigs {
  const all = new Set<RobotRig>();
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const capsules = new Map<string, THREE.MeshStandardMaterial>();
  const capsule = new THREE.CapsuleGeometry(0.34, 1.02, 4, 10).translate(0, 0.85, 0);
  const visor = new THREE.BoxGeometry(0.4, 0.12, 0.1).translate(0, 1.38, 0.31);
  const visorGlow = new THREE.MeshBasicMaterial({ color: PALETTE.cyan });
  let template: Template | null = null;
  let disposed = false;
  let next = 1;

  // every robot's eyes but the hero's share one light
  const eyes = new THREE.Color(PALETTE.cyan).multiplyScalar(1.9);
  const grey = new THREE.Color("#5b6275");
  const rim = new THREE.Color("#9fb4ff").multiplyScalar(0.22);

  /** The body paint: the colour is the material's own, the grey and the eyes are picked by the number on each vertex. */
  function paint(color: string, eye: THREE.Color = eyes) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.18 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGrey = { value: grey };
      shader.uniforms.uEye = { value: eye };
      shader.uniforms.uRim = { value: rim };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float paint;\nvarying float vPaint;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaint = paint;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uGrey;\nuniform vec3 uEye;\nuniform vec3 uRim;\nvarying float vPaint;")
        .replace("#include <color_fragment>", "#include <color_fragment>\nif ( vPaint > 1.5 ) diffuseColor.rgb = vec3( 0.012 ); else if ( vPaint > 0.5 ) diffuseColor.rgb = uGrey;")
        // the lenses are glass, the grey is bare metal
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nif ( vPaint > 1.5 ) roughnessFactor = 0.16; else if ( vPaint > 0.5 ) roughnessFactor = 0.38;")
        .replace(
          "#include <emissivemap_fragment>",
          // a pupil lit from inside each lens, with a faint ring at its rim; and a thin light along every edge of the
          // body, which lifts it off a dark street
          `#include <emissivemap_fragment>
          float lens = step( 1.5, vPaint ) * ( 1.0 - step( 3.2, vPaint ) );
          float across = ( vPaint - 2.0 ) / 0.9;
          float pupil = ( 1.0 - smoothstep( 0.44, 0.6, across ) ) * 0.7 + ( 1.0 - smoothstep( 0.0, 0.45, across ) ) * 0.4 + smoothstep( 0.8, 0.9, across ) * ( 1.0 - smoothstep( 0.93, 1.0, across ) ) * 0.3;
          totalEmissiveRadiance += lens * pupil * uEye;
          totalEmissiveRadiance += uRim * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 );`,
        );
    };
    m.customProgramCacheKey = () => "deadline-robot";
    return m;
  }
  function shared(color: string) {
    let m = materials.get(color);
    if (!m) materials.set(color, (m = paint(color)));
    return m;
  }
  function plain(color: string) {
    let m = capsules.get(color);
    if (!m) capsules.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 })));
    return m;
  }

  /* --------------------------------------------------- what is worth animating */

  // the camera's place and the way it looks, read once a frame
  let seenAt = -1;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let fx = 0;
  let fy = 0;
  let fz = 1;
  /** How many frames may pass between two updates of a body: 1 near the camera, more far away or out of sight. */
  function interval(root: THREE.Object3D) {
    if (seenAt !== g.frame) {
      seenAt = g.frame;
      const e = g.camera.matrixWorld.elements;
      cx = e[12];
      cy = e[13];
      cz = e[14];
      fx = -e[8];
      fy = -e[9];
      fz = -e[10];
    }
    if (!root.visible) return 12;
    const e = root.matrixWorld.elements;
    const dx = e[12] - cx;
    const dy = e[13] - cy;
    const dz = e[14] - cz;
    if (dx * fx + dy * fy + dz * fz < -3) return 12;
    const d2 = dx * dx + dy * dy + dz * dz;
    return d2 < 2500 ? 1 : d2 < 12000 ? 2 : d2 < 40000 ? 4 : 12;
  }

  class RobotRig implements KitRig {
    readonly root = new THREE.Group();
    readonly pivot = new THREE.Group();
    readonly eyes: THREE.Color;
    clip: Clip = "Idle";
    done = false;
    built = false;
    private readonly id = next++;
    private readonly size: number;
    private readonly own: THREE.MeshStandardMaterial | null;
    private color: string;
    private stand: THREE.Object3D | null = null;
    private model: THREE.Object3D | null = null;
    private body: THREE.SkinnedMesh | null = null;
    private mixer: THREE.AnimationMixer | null = null;
    private readonly actions = new Map<string, THREE.AnimationAction>();
    private now: THREE.AnimationAction | null = null;
    private nowName = "";
    private once = false;
    private asked: { name: string; fade: number; once: boolean; speed: number } | null = null;
    private readonly want = [0, 0, 0];
    private readonly have = [0, 0, 0];
    private settled = true;
    private acc = 0;
    private seen = -1;
    private fresh = true;
    private pretend = 0;
    private readonly onBuilt: (() => void)[] = [];
    // the hero's arms hang on a joint of their own, which no clip moves: turning it re-poses the arm
    private readonly arms: { joint: THREE.Object3D; out: THREE.Quaternion }[] = [];
    private reached = 0;
    private readonly finished = (e: { action: THREE.AnimationAction }) => {
      if (e.action === this.now) this.done = true;
    };

    constructor(color: string, size: number, hero: boolean) {
      this.color = color;
      this.size = size;
      this.eyes = hero ? eyes.clone() : eyes;
      this.own = hero ? paint(color, this.eyes) : null;
      this.root.add(this.pivot);
      if (template) this.build();
      else {
        // until the robot arrives: a capsule with a visor
        const stand = new THREE.Group();
        const shell = new THREE.Mesh(capsule, plain(color));
        shell.castShadow = true;
        stand.add(shell, new THREE.Mesh(visor, visorGlow));
        stand.scale.setScalar(size);
        this.stand = stand;
        this.pivot.add(stand);
      }
    }

    build() {
      const t = template;
      if (!t || this.model) return;
      if (this.stand) {
        this.pivot.remove(this.stand);
        this.stand = null;
      }
      const model = cloneSkinned(t.scene);
      model.scale.setScalar(t.scale * this.size);
      model.position.y = t.lift * this.size;
      const body = model.getObjectByName("Robot") as THREE.SkinnedMesh;
      body.material = this.own ?? shared(this.color);
      body.castShadow = true;
      body.receiveShadow = true;
      this.pivot.add(model);
      this.model = model;
      this.body = body;
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.addEventListener("finished", this.finished);
      this.built = true;
      // the gear goes on while the robot stands as it does at the start of "Idle": the pose it was measured in
      // (the pose the file rests in has the head turned aside)
      this.start("Idle", 0, false, 1);
      this.mixer.update(0);
      for (const fn of this.onBuilt.splice(0)) fn();
      if (this.own) this.hangArms(model);
      const a = this.asked;
      this.asked = null;
      if (a) this.start(a.name, 0, a.once, a.speed);
      this.fresh = true;
    }

    /** Works out, in the seated pose, the turn at each shoulder that brings the hand out ahead. */
    private hangArms(model: THREE.Object3D) {
      if (!this.mixer) return;
      this.start("Sitting", 0, true, 1);
      if (this.now) this.now.time = this.now.getClip().duration;
      this.mixer.update(0);
      model.updateWorldMatrix(true, true);
      const from = new THREE.Vector3();
      const to = new THREE.Vector3();
      const frame = new THREE.Quaternion();
      const root = model.getWorldQuaternion(new THREE.Quaternion());
      for (const side of ["L", "R"]) {
        const arm = model.getObjectByName(`UpperArm${side}`);
        const hand = model.getObjectByName(`Middle1${side}`);
        const shoulder = arm?.parent;
        if (!arm || !hand || !shoulder) continue;
        const joint = new THREE.Object3D();
        shoulder.add(joint);
        joint.add(arm);
        // both ways are taken into the shoulder's own frame, where the joint turns
        shoulder.getWorldQuaternion(frame).invert();
        from.subVectors(hand.getWorldPosition(to), arm.getWorldPosition(from)).normalize().applyQuaternion(frame);
        // ahead and a little down, the hands a touch closer together than the shoulders
        to.set(side === "L" ? -0.1 : 0.1, -0.42, 0.9).normalize().applyQuaternion(root).applyQuaternion(frame);
        this.arms.push({ joint, out: new THREE.Quaternion().setFromUnitVectors(from, to) });
      }
      this.start("Idle", 0, false, 1);
      this.mixer.update(0);
    }

    reach(weight: number) {
      if (weight === this.reached) return;
      this.reached = weight;
      for (const a of this.arms) a.joint.quaternion.identity().slerp(a.out, weight);
    }

    private action(name: string) {
      let a = this.actions.get(name);
      if (!a && this.mixer && template) {
        const clip = template.clips.get(name);
        if (!clip) return null;
        a = this.mixer.clipAction(clip);
        this.actions.set(name, a);
      }
      return a ?? null;
    }

    private start(name: string, fade: number, once: boolean, speed: number) {
      if (!this.mixer) {
        this.pretend = once ? PRETEND : 0;
        this.asked = { name, fade, once, speed };
        this.done = false;
        return;
      }
      const a = this.action(name);
      if (!a) return;
      const prev = this.now;
      if (prev === a && !once && !this.once) {
        // the same loop: only its pace changes
        a.timeScale = speed;
        return;
      }
      this.once = once;
      this.done = false;
      a.reset();
      a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      a.clampWhenFinished = once;
      a.setEffectiveTimeScale(speed);
      a.setEffectiveWeight(1);
      // played backwards, a clip starts from its end
      if (speed < 0) a.time = a.getClip().duration;
      if (prev && prev !== a) {
        if (fade > 0) a.crossFadeFrom(prev, fade, false);
        else prev.stop();
      }
      a.play();
      this.now = a;
      this.nowName = name;
    }

    play(clip: Clip, opts?: { fade?: number; once?: boolean; speed?: number }) {
      this.clip = clip;
      this.start(clip, opts?.fade ?? 0.2, opts?.once ?? false, opts?.speed ?? 1);
    }

    move(speed: number) {
      const was = this.nowName;
      if (speed < 0.3) {
        this.play("Idle", { fade: 0.22 });
        return;
      }
      const running = was === "Running" ? speed > WALK_BELOW : speed > RUN_ABOVE;
      if (!running) {
        this.play("Walking", { fade: 0.18, speed: clamp(speed / WALK_PACE, 0.7, 2.3) });
        if (was === "Running") this.inStep(STEP_AT.Walking - STEP_AT.Running);
        return;
      }
      // a sprint at the clip's true pace would be a blur of legs: past a jog the stride grows instead
      this.play("Running", { fade: 0.18, speed: clamp(1.02 + (speed - RUN_ABOVE) * 0.2, 1, 2.3) });
      if (was === "Walking") this.inStep(STEP_AT.Running - STEP_AT.Walking);
    }
    /** Carries the place in the stride over from the clip that is fading out, so the same foot comes down next. */
    private inStep(shift: number) {
      const a = this.now;
      const from = this.actions.get(this.nowName === "Running" ? "Walking" : "Running");
      if (!a || !from) return;
      const phase = from.time / from.getClip().duration + shift;
      a.time = (phase - Math.floor(phase)) * a.getClip().duration;
    }

    pose(clip: Pose, time: number, fade = 0.12) {
      if (!this.mixer) return;
      if (this.nowName !== clip || this.once) {
        this.clip = "Jump";
        this.start(clip, fade, false, 0);
        // a held pose is a loop that does not run; "once" must not be left over from the clip before
        this.once = false;
      }
      if (this.now) this.now.time = time;
    }

    seek(time: number) {
      if (this.now) this.now.time = time;
    }

    get phase() {
      const a = this.now;
      return a ? a.time / a.getClip().duration : 0;
    }

    face(expression: "neutral" | "angry" | "surprised" | "sad") {
      const at = EXPRESSION[expression] ?? -1;
      for (let i = 0; i < 3; i++) this.want[i] = i === at ? 1 : 0;
      this.settled = false;
    }

    tint(color: string) {
      if (color === this.color) return;
      this.color = color;
      if (this.own) this.own.color.set(color);
      else if (this.body) this.body.material = shared(color);
      else if (this.stand) (this.stand.children[0] as THREE.Mesh).material = plain(color);
    }

    mount(bone: string, object: THREE.Object3D, x: number, y: number, z: number) {
      const model = this.model;
      const t = template;
      const at = model?.getObjectByName(bone);
      if (!model || !t || !at) return;
      // where the bone is in the model's own space, as it stands now
      model.updateWorldMatrix(true, true);
      const inModel = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(at.matrixWorld);
      const s = 1 / (t.scale * this.size);
      const wanted = new THREE.Matrix4().compose(new THREE.Vector3(x * s, (y - t.lift * this.size) * s, z * s), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
      inModel.invert().multiply(wanted).decompose(object.position, object.quaternion, object.scale);
      at.add(object);
    }

    whenBuilt(fn: () => void) {
      if (this.built) fn();
      else this.onBuilt.push(fn);
    }

    update(dt: number) {
      // the owner and the module may both call: once a frame is enough
      if (this.seen === g.frame) return;
      this.seen = g.frame;
      if (!this.mixer) {
        if (this.pretend > 0 && (this.pretend -= dt) <= 0) this.done = true;
        return;
      }
      this.acc += dt;
      if (!this.fresh && (g.frame + this.id) % interval(this.root) !== 0) return;
      this.fresh = false;
      this.mixer.update(this.acc);
      if (!this.settled && this.body?.morphTargetInfluences) {
        const k = 1 - Math.exp(-14 * this.acc);
        let far = 0;
        for (let i = 0; i < 3; i++) {
          this.have[i] += (this.want[i] - this.have[i]) * k;
          far = Math.max(far, Math.abs(this.want[i] - this.have[i]));
          this.body.morphTargetInfluences[i] = this.have[i];
        }
        this.settled = far < 0.005;
      }
      this.acc = 0;
    }

    dispose() {
      all.delete(this);
      this.root.removeFromParent();
      if (this.mixer) {
        this.mixer.removeEventListener("finished", this.finished);
        this.mixer.stopAllAction();
        if (this.model) this.mixer.uncacheRoot(this.model);
      }
      this.body?.skeleton.dispose();
      this.own?.dispose();
      this.mixer = null;
      this.now = null;
    }
  }

  const ready = new GLTFLoader()
    .loadAsync("/play/robot.glb")
    .then((gltf) => {
      if (disposed) return;
      const made = weld(gltf.scene, shared(PALETTE.sun));
      for (const clip of gltf.animations) {
        // the faces are the game's to set, and the meshes those tracks moved are gone
        clip.tracks = clip.tracks.filter((t) => !t.name.endsWith(".morphTargetInfluences"));
        made.clips.set(clip.name, clip);
      }
      const jump = made.clips.get("Jump");
      if (jump) made.clips.set("Air", withoutLift(jump));
      template = made;
      for (const rig of all) rig.build();
    })
    .catch((err: unknown) => g.warn("robot model", err));

  const make = (color: string, size: number, hero: boolean) => {
    const rig = new RobotRig(color, size, hero);
    all.add(rig);
    return rig;
  };

  return {
    ready,
    create: (opts) => make(opts?.color ?? PALETTE.violet, opts?.scale ?? 1, false),
    createKit: (color) => make(color, 1, true),
    update(dt) {
      for (const rig of all) rig.update(dt);
    },
    dispose() {
      disposed = true;
      for (const rig of [...all]) rig.dispose();
      template?.geometry.dispose();
      template = null;
      for (const m of materials.values()) m.dispose();
      for (const m of capsules.values()) m.dispose();
      materials.clear();
      capsules.clear();
      capsule.dispose();
      visor.dispose();
      visorGlow.dispose();
    },
  };
}
