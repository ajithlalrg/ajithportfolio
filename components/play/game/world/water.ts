/**
 * The sea, the canal and the pond: one sheet at sea level with a shader that moves it.
 * Small waves slide over each other, the sky shows at a shallow angle, the sun or the moon lays a path of light,
 * beaches show through clear water and get lines of foam, and walls get a thin line where the water laps.
 */
import * as THREE from "three";
import { HALF, N, tileOf } from "../city";
import { SEA } from "../config";
import { seeded } from "../util";
import { tileNoise } from "./atlas";
import type { Shore } from "./shore";

/** Slopes of a wavy surface that repeats: east-west in red, north-south in green, and the height itself in blue. */
function wavesTexture(): THREE.DataTexture {
  const size = 256;
  const h = tileNoise(size, 6, 5, seeded(1217));
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 14;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 14;
      const k = (y * size + x) * 4;
      data[k] = Math.round(Math.min(1, Math.max(0, 0.5 + dx * 0.5)) * 255);
      data[k + 1] = Math.round(Math.min(1, Math.max(0, 0.5 + dy * 0.5)) * 255);
      data[k + 2] = Math.round(Math.min(1, Math.max(0, 0.5 + (at(x, y) - 0.5) * 2.2)) * 255);
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const VERT = /* glsl */ `
varying vec3 vWorld;
#include <common>
#include <fog_pars_vertex>
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uCanal;
uniform vec3 uFoam;
uniform float uRough;
uniform vec2 uShoreMap;
uniform sampler2D uShore;
uniform sampler2D uWaves;
#ifdef WATER_MIRROR
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorMix;
#endif
varying vec3 vWorld;
#include <common>
#include <fog_pars_fragment>

void main() {
  vec2 p = vWorld.xz;
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  // where the shores are: red 0 at a beach, green 0 at a wall, blue 1 in sheltered water
  vec4 shore = texture2D(uShore, (p + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)} * uShoreMap.x + uShoreMap.y);
  float offshore = shore.r;
  float wall = 1.0 - shore.g;
  float calm = shore.b;
  float chop = mix(1.0, 0.4, calm) * uRough;

  // far away the small waves blur into one another: they are faded out there, or they would show as a grid of dots
  float far = clamp(dist / 500.0, 0.0, 1.0);
  float mid = 1.0 / (1.0 + dist * 0.005);
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
  vec3 w1 = texture2D(uWaves, p * 0.047 + uTime * vec2(0.023, 0.014)).rgb;
  vec2 slope = (w1.rg - 0.5) * 1.1 * (0.2 + 0.8 * mid);
  float lace = w1.b;
  float patches = 0.5;
  #ifndef WATER_LOW
    float close = 1.0 / (1.0 + dist * 0.015);
    vec3 w2 = texture2D(uWaves, q * 0.131 + uTime * vec2(-0.041, 0.03)).rgb;
    vec3 w3 = texture2D(uWaves, q.yx * 0.0113 + uTime * vec2(0.007, -0.005)).rgb;
    // wide patches of rougher and smoother water, so that the swell never looks like a pattern
    patches = texture2D(uWaves, p * 0.0019 + uTime * vec2(0.0012, 0.0007)).b;
    slope += (w2.rg - 0.5) * 1.7 * close + (w3.rg - 0.5) * 0.75 * (0.35 + 0.65 * patches);
    lace = mix(lace, w2.b, 0.5);
  #endif
  slope *= chop;
  vec3 N = normalize(vec3(slope.x * 0.42, 1.0, slope.y * 0.42));

  float facing = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.03 + 0.8 * pow(1.0 - facing, 5.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.32));
  #ifdef WATER_MIRROR
    // the city and the sky as drawn from under the water line, pushed about by the waves: more the nearer they are
    vec4 mirrored = uMirrorMatrix * vec4(vWorld, 1.0);
    vec2 at = mirrored.xy / mirrored.w + N.xz * (0.05 + 2.6 / (dist + 6.0));
    sky = mix(sky, texture2D(uMirror, clamp(at, vec2(0.002), vec2(0.998))).rgb, uMirrorMix);
    fresnel = 0.04 + 0.78 * pow(1.0 - facing, 4.0);
  #endif

  // the path of light: tight close by, spreading out with distance as the ripples blur together
  float s = max(dot(R, uSun), 0.0);
  float tight = mix(650.0, 200.0, far);
  vec3 glint = uSunColor * (pow(s, tight) * mix(4.0, 1.0, far) + pow(s, 18.0) * 0.08);

  float shallow = 1.0 - smoothstep(0.0, 1.0, offshore);
  vec3 body = mix(uDeep, uShallow, shallow * (0.35 + 0.65 * shallow));
  body = mix(body, uCanal, calm * (1.0 - shallow) * 0.85);
  // the faces of the waves turned to the light are a touch brighter
  body *= (0.9 + 0.35 * clamp(slope.x * uSun.x + slope.y * uSun.z + 0.25, 0.0, 1.0)) * (0.9 + 0.2 * patches);
  vec3 color = mix(body, sky, fresnel) + glint;

  // foam: a ragged fringe where the water meets a beach, rollers coming in, and a thin line along the walls
  float line = offshore - 0.24;
  float wash = 0.5 + 0.5 * sin(uTime * 0.8 + p.x * 0.06 + p.y * 0.05);
  float fringe = (1.0 - smoothstep(0.0, 0.07 + 0.06 * wash, line)) * smoothstep(0.2, 0.55, lace + 0.35);
  float foam = fringe;
  #ifndef WATER_LOW
    float roll = fract(line * 6.0 + uTime * 0.11);
    float band = smoothstep(0.0, 0.06, roll) * (1.0 - smoothstep(0.06, 0.32, roll));
    foam += band * (1.0 - smoothstep(0.08, 0.5, line)) * smoothstep(0.3, 0.75, lace) * 0.55;
  #endif
  foam += smoothstep(0.9, 1.0, wall + (lace - 0.5) * 0.14) * 0.38;
  foam = clamp(foam, 0.0, 1.0);
  color = mix(color, uFoam, foam);

  float alpha = max(foam, mix(0.42, 1.0, smoothstep(0.02, 0.6, offshore)));
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface Sea {
  readonly mesh: THREE.Mesh;
  /** The water mirrors the city and the sky: the scene is drawn a second time from below the water line, at half size. */
  setMirror(on: boolean): void;
  /** night 0..1, wet 0..1, sun: towards the sun or the moon, fog: the colour of the far distance if the sky has one */
  update(time: number, night: number, wet: number, sun: THREE.Vector3, fog: THREE.Color | null): void;
  setLow(low: boolean): void;
  dispose(): void;
}

/** How far every tile of the map is from the nearest water, in metres, measured in two sweeps over the grid. */
function waterDistance(isWater: (i: number, j: number) => boolean) {
  const far = new Float32Array(N * N).fill(1e4);
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= N || j >= N ? 0 : far[j * N + i]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (isWater(i, j)) far[j * N + i] = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) far[j * N + i] = Math.min(at(i, j), at(i - 1, j) + 16, at(i, j - 1) + 16, at(i - 1, j - 1) + 22.6, at(i + 1, j - 1) + 22.6);
  for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) far[j * N + i] = Math.min(at(i, j), at(i + 1, j) + 16, at(i, j + 1) + 16, at(i + 1, j + 1) + 22.6, at(i - 1, j + 1) + 22.6);
  return (x: number, z: number) => at(tileOf(x), tileOf(z));
}
/** From this far inland the streets hide the sea: the mirror fades out and the second drawing of the city is saved. */
const INLAND = 120;
const INLAND_FADE = 40;

export function createSea(shore: Shore, isWater: (i: number, j: number) => boolean): Sea {
  const inland = waterDistance(isWater);
  const map = new THREE.DataTexture(shore.map, shore.mapSize, shore.mapSize, THREE.RGBAFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  const waves = wavesTexture();
  const size = shore.mapSize;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uZenith: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color() },
        uShallow: { value: new THREE.Color() },
        uCanal: { value: new THREE.Color() },
        uFoam: { value: new THREE.Color() },
        uRough: { value: 1 },
        // the map has one pixel for each corner of its grid: the first and last sit on the edges of the land's square
        uShoreMap: { value: new THREE.Vector2((size - 1) / size, 0.5 / size) },
        uShore: { value: null },
        uWaves: { value: null },
        uMirror: { value: null },
        uMirrorMatrix: { value: new THREE.Matrix4() },
        uMirrorMix: { value: 0 },
      },
    ]),
    fog: true,
    transparent: true,
  });
  material.uniforms.uShore.value = map;
  material.uniforms.uWaves.value = waves;
  // far wider than the map, so that the sea runs to the horizon whichever way the player looks
  const geometry = new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = SEA;
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  const day = {
    deep: new THREE.Color("#0a5f96"),
    shallow: new THREE.Color("#4fe0cf"),
    canal: new THREE.Color("#167a7e"),
    horizon: new THREE.Color("#d4ecff"),
    zenith: new THREE.Color("#3f8fe0"),
    foam: new THREE.Color("#ffffff"),
  };
  const dark = {
    deep: new THREE.Color("#040b1e"),
    shallow: new THREE.Color("#0c3746"),
    canal: new THREE.Color("#06202a"),
    horizon: new THREE.Color("#222c56"),
    zenith: new THREE.Color("#080d22"),
    foam: new THREE.Color("#46527a"),
  };
  const storm = new THREE.Color("#55677a");
  const sunHigh = new THREE.Color("#fff4d6");
  const sunLow = new THREE.Color("#ff9a4a");
  const moon = new THREE.Color("#b4c6ff");
  const u = material.uniforms;
  const blend = (name: keyof typeof day, target: THREE.Color, night: number) => target.copy(day[name]).lerp(dark[name], night);


  /* ---- the mirror: the scene seen by a camera that is the player's own, turned over in the water line */
  const MIRROR_Y = SEA - 0.04;
  const eye = new THREE.PerspectiveCamera();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const corner = new THREE.Vector4();
  const from = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const turn = new THREE.Matrix4();
  const sizeNow = new THREE.Vector2();
  const planeUp = new THREE.Vector3(0, 1, 0);
  const planeAt = new THREE.Vector3(0, MIRROR_Y, 0);
  let target: THREE.WebGLRenderTarget | null = null;
  let mirror = false;
  let low = false;
  /** once a frame at most, however many times the picture is drawn */
  let due = false;
  /** how far the mirror sees: it shortens when the second drawing gets too dear */
  let reach = 420;
  const defines = () => {
    const d: Record<string, string> = {};
    if (low) d.WATER_LOW = "";
    if (mirror && !low) d.WATER_MIRROR = "";
    material.defines = d;
    material.needsUpdate = true;
  };
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (!mirror || low || !due || !(camera instanceof THREE.PerspectiveCamera)) return;
    due = false;
    from.setFromMatrixPosition(camera.matrixWorld);
    if (from.y < SEA + 0.3) {
      u.uMirrorMix.value = 0;
      return;
    }
    // from high up it is seen over the roofs again
    const mix = Math.min(1, Math.max(0, (INLAND + Math.max(0, from.y - 12) * 4 - inland(from.x, from.z)) / INLAND_FADE));
    if (mix <= 0) {
      u.uMirrorMix.value = 0;
      return;
    }
    renderer.getDrawingBufferSize(sizeNow);
    const w = Math.max(64, Math.round(sizeNow.x / 2));
    const h = Math.max(64, Math.round(sizeNow.y / 2));
    if (!target) {
      target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
      u.uMirror.value = target.texture;
    } else if (target.width !== w || target.height !== h) target.setSize(w, h);
    turn.extractRotation(camera.matrixWorld);
    ahead.set(0, 0, -1).applyMatrix4(turn).add(from);
    eye.position.set(from.x, 2 * MIRROR_Y - from.y, from.z);
    eye.up.set(0, 1, 0).applyMatrix4(turn).reflect(planeUp);
    eye.lookAt(ahead.x, 2 * MIRROR_Y - ahead.y, ahead.z);
    eye.fov = camera.fov;
    eye.aspect = camera.aspect;
    eye.near = camera.near;
    eye.far = reach;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    const matrix: THREE.Matrix4 = u.uMirrorMatrix.value;
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    matrix.multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // nothing below the water line may show in the mirror: the near side of the view is slanted to lie in the water
    plane.setFromNormalAndCoplanarPoint(planeUp, planeAt).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    corner.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1 - 0.003;
    e[14] = clip.w;

    const before = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    mesh.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.state.buffers.depth.setMask(true);
    if (!renderer.autoClear) renderer.clear();
    renderer.render(scene, eye);
    const calls = renderer.info.render.calls;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(before);
    mesh.visible = true;
    u.uMirrorMix.value = mix;
    if (calls > 260) reach = Math.max(140, reach * 0.94);
    else if (calls < 170) reach = Math.min(520, reach * 1.03);
  };

  return {
    mesh,
    setMirror(on) {
      if (mirror === on) return;
      mirror = on;
      if (!on) {
        target?.dispose();
        target = null;
        u.uMirror.value = null;
        u.uMirrorMix.value = 0;
      }
      defines();
    },
    update(time, night, wet, sun, fog) {
      due = true;
      u.uTime.value = time;
      blend("deep", u.uDeep.value, night);
      blend("shallow", u.uShallow.value, night);
      blend("canal", u.uCanal.value, night);
      blend("zenith", u.uZenith.value, night);
      blend("foam", u.uFoam.value, night);
      const horizon: THREE.Color = blend("horizon", u.uHorizon.value, night);
      if (fog) horizon.lerp(fog, 0.6);
      // under rain the sea goes grey and gets up
      const grey = wet * (1 - night * 0.7);
      u.uDeep.value.lerp(storm, grey * 0.55);
      u.uShallow.value.lerp(storm, grey * 0.4);
      u.uCanal.value.lerp(storm, grey * 0.4);
      u.uZenith.value.lerp(storm, grey * 0.8);
      u.uRough.value = 1 + wet * 0.9;
      u.uSun.value.copy(sun);
      const low = 1 - Math.min(1, Math.max(0, sun.y / 0.45));
      const light: THREE.Color = u.uSunColor.value;
      light.copy(sunHigh).lerp(sunLow, low * 0.85).multiplyScalar(2.1 * (1 - wet * 0.7));
      if (night > 0) light.lerp(moon, night).multiplyScalar(1 - night * 0.45);
    },
    setLow(on) {
      if (low === on) return;
      low = on;
      defines();
    },
    dispose() {
      target?.dispose();
      geometry.dispose();
      material.dispose();
      map.dispose();
      waves.dispose();
    },
  };
}
