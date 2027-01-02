/**
 * The sky: one shader on a box round the camera. It draws the gradient, the glow of the sun, the sun and the moon,
 * the stars and two layers of cloud. A second copy of it, simplified, is what the city's paint and glass reflect.
 */
import * as THREE from "three";
import { seeded } from "../util";

/** Cloud shapes come from a texture of smooth noise that repeats without a seam: three different patterns, one per channel. */
function noiseTexture(): THREE.DataTexture {
  const size = 256;
  const rng = seeded(90210);
  const data = new Uint8Array(size * size * 4);
  const field = new Float32Array(size * size);
  for (let channel = 0; channel < 3; channel++) {
    field.fill(0);
    let amp = 0.5;
    let total = 0;
    // each octave is a grid of random values, twice as fine and half as strong as the one before
    for (let period = channel === 2 ? 16 : 4; period <= 64; period *= 2) {
      const grid = new Float32Array(period * period);
      for (let i = 0; i < grid.length; i++) grid[i] = rng();
      const cell = size / period;
      for (let y = 0; y < size; y++) {
        const gy = y / cell;
        const y0 = Math.floor(gy);
        const fy = gy - y0;
        const sy = fy * fy * (3 - 2 * fy);
        const r0 = (y0 % period) * period;
        const r1 = ((y0 + 1) % period) * period;
        for (let x = 0; x < size; x++) {
          const gx = x / cell;
          const x0 = Math.floor(gx);
          const fx = gx - x0;
          const sx = fx * fx * (3 - 2 * fx);
          const c0 = x0 % period;
          const c1 = (x0 + 1) % period;
          const top = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * sx;
          const bottom = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * sx;
          field[y * size + x] += (top + (bottom - top) * sy) * amp;
        }
      }
      total += amp;
      amp *= 0.5;
    }
    // stretched to fill 0..1, so the cover setting means the same whatever the seed
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < field.length; i++) {
      const v = field[i] / total;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    for (let i = 0; i < field.length; i++) data[i * 4 + channel] = Math.round(((field[i] / total - lo) / (hi - lo)) * 255);
  }
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 255;
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // only the camera's turn counts, never its place: the sky is always at the far end of the view
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uGlowAmt;
uniform vec3 uFog;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunDisc;
uniform vec3 uMoonDir;
uniform float uMoon;
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform vec3 uRim;
uniform vec3 uLightDir;
uniform float uCover;
uniform float uCirrus;
uniform float uHaze;
uniform float uHazeFall;
uniform float uFlash;
uniform float uStars;
uniform float uTime;
uniform vec2 uDrift;
uniform mat3 uStarTurn;
uniform sampler2D uNoise;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(vDir);
  float y = dir.y;
  float up = max(y, 0.0);
  float cs = dot(dir, uSunDir);
  float sunny = max(cs, 0.0);

  // top to bottom
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, up));
  col = mix(col, uZenith, smoothstep(0.12, 0.72, up));

  // the sun's glow: a wash that hugs the horizon on its side of the sky, and a halo round the disc
  float low = exp(-up * 4.2);
  float wash = pow(sunny, 2.5) * low + pow(cs * 0.5 + 0.5, 2.0) * low * 0.4;
  col = mix(col, uGlow, clamp(wash * uGlowAmt, 0.0, 1.0));
  col += uGlow * (pow(sunny, 60.0) * 0.3 + pow(sunny, 900.0) * 1.2) * uGlowAmt;

#ifndef SKY_ENV
  if (uStars > 0.01 && y > 0.0) {
    vec3 p = (uStarTurn * dir) * 64.0;
    vec3 id = floor(p);
    float h = hash(id);
    if (h < 0.1) {
      vec3 at = 0.25 + 0.5 * vec3(hash(id + 11.3), hash(id + 27.1), hash(id + 41.7));
      float d = length(p - id - at);
      float size = hash(id + 5.9);
      float bright = 0.35 + 3.2 * size * size * size * size;
      float twinkle = 0.68 + 0.32 * sin(uTime * (1.5 + 38.0 * h) + h * 700.0);
      vec3 tint = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), hash(id + 3.1));
      col += tint * bright * twinkle * smoothstep(0.1 + 0.07 * size, 0.015, d) * uStars * smoothstep(0.02, 0.3, y);
    }
  }

  // the sun, cut by the horizon
  col += uSunDisc * smoothstep(0.99922, 0.99956, cs) * smoothstep(-0.004, 0.004, y);

  float cm = dot(dir, uMoonDir);
  if (uMoon > 0.01 && cm > 0.96) {
    col += vec3(0.42, 0.58, 1.0) * (pow(cm, 110.0) * 0.16 + pow(cm, 1400.0) * 0.45) * uMoon;
    vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
    vec3 my = cross(uMoonDir, mx);
    vec2 q = vec2(dot(dir, mx), dot(dir, my)) / 0.031;
    float rr = dot(q, q);
    if (rr < 1.0) {
      vec3 n = vec3(q, sqrt(1.0 - rr));
      float lit = smoothstep(-0.2, 0.4, dot(n, vec3(-0.5, 0.42, 0.757)));
      float seas = smoothstep(0.42, 0.72, texture2D(uNoise, q * 0.17 + 0.37).g);
      vec3 face = vec3(0.9, 0.94, 1.0) * (0.42 + 0.58 * seas) * (0.06 + lit) * 1.25;
      col = mix(col, face, smoothstep(1.0, 0.9, rr) * uMoon);
    }
  }
#endif

  if (y > 0.0) {
    // as if the clouds lay on a shallow dome: they shrink and crowd towards the horizon
    vec2 uv = dir.xz / (y + 0.16);
    float fade = smoothstep(0.012, 0.19, y);
    float edge = mix(0.8, 0.1, uCover);

    // high streaks of ice cloud: they take the colour of a sunset first
    vec2 cu = uv * vec2(0.045, 0.15) + uDrift * 0.35;
    float ci = texture2D(uNoise, cu).g * 0.65 + texture2D(uNoise, cu * 3.1 + 0.31).r * 0.35;
    float ca = smoothstep(0.55, 0.9, ci) * uCirrus * fade;
    col = mix(col, uCloudLit * 1.05 + uRim * pow(sunny, 5.0) * 0.4, ca * 0.5);

    vec2 p = uv * 0.14 + uDrift;
    float n0 = texture2D(uNoise, p).r;
    float n = n0 * 0.6 + texture2D(uNoise, p * 2.9 - uDrift * 0.7).g * 0.26;
#ifndef SKY_ENV
    n += texture2D(uNoise, p * 8.3 + uDrift * 1.3).b * 0.14;
#else
    n += 0.07;
#endif
    float a = smoothstep(edge, edge + 0.13, n);
    // less cloud towards the light means this side of the cloud faces it
    float ns = texture2D(uNoise, p + uLightDir.xz * 0.03).r;
    float sunSide = clamp(0.5 + (n0 - ns) * 6.0, 0.0, 1.0);
    float thick = smoothstep(edge + 0.04, edge + 0.3, n);
    vec3 cc = mix(uCloudDark, uCloudLit, clamp(sunSide * (1.0 - 0.45 * thick) + 0.38 * (1.0 - thick), 0.0, 1.0));
    cc += uRim * pow(sunny, 6.0) * (1.0 - thick) * 0.8;
    // a full sky is not one grey sheet: the heavy parts hang darker
    cc *= mix(1.0, 0.5 + 0.75 * (1.0 - smoothstep(0.3, 0.75, n)), uCover * uCover);
    cc += vec3(0.8, 0.88, 1.0) * uFlash * (0.12 + 0.5 * n0);
    col = mix(col, cc, a * fade * 0.97);
  }

  // mist and rain swallow the lower sky
  col = mix(col, uFog, clamp(uHaze * exp(-up * uHazeFall), 0.0, 1.0));
  col += vec3(0.5, 0.6, 0.85) * uFlash * 0.08;

#ifdef SKY_ENV
  col = mix(col, uGround, smoothstep(0.02, -0.1, y));
#else
  // under the horizon is where the sea fades into the haze
  col = mix(col, uFog, 0.5 * smoothstep(0.0, -0.008, y));
  col = mix(col, uFog * 0.7, smoothstep(-0.02, -0.5, y));
#endif

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
#ifndef SKY_ENV
  // a grain finer than one step of colour: without it the dark gradients show bands
  gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
#endif
}`;

export type SkyUniforms = {
  uZenith: { value: THREE.Color };
  uMid: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  uGlowAmt: { value: number };
  uFog: { value: THREE.Color };
  uGround: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunDisc: { value: THREE.Color };
  uMoonDir: { value: THREE.Vector3 };
  uMoon: { value: number };
  uCloudLit: { value: THREE.Color };
  uCloudDark: { value: THREE.Color };
  uRim: { value: THREE.Color };
  uLightDir: { value: THREE.Vector3 };
  uCover: { value: number };
  uCirrus: { value: number };
  uHaze: { value: number };
  uHazeFall: { value: number };
  uFlash: { value: number };
  uStars: { value: number };
  uTime: { value: number };
  uDrift: { value: THREE.Vector2 };
  uStarTurn: { value: THREE.Matrix3 };
  uNoise: { value: THREE.Texture };
};

export interface Sky {
  readonly mesh: THREE.Mesh;
  /** a scene with only the simplified sky in it, for making the reflection map */
  readonly mirror: THREE.Scene;
  readonly u: SkyUniforms;
  dispose(): void;
}

export function createSky(): Sky {
  const noise = noiseTexture();
  const u: SkyUniforms = {
    uZenith: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uGlowAmt: { value: 0 },
    uFog: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunDisc: { value: new THREE.Color() },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoon: { value: 0 },
    uCloudLit: { value: new THREE.Color() },
    uCloudDark: { value: new THREE.Color() },
    uRim: { value: new THREE.Color() },
    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uCover: { value: 0.4 },
    uCirrus: { value: 0.6 },
    uHaze: { value: 0 },
    uHazeFall: { value: 6 },
    uFlash: { value: 0 },
    uStars: { value: 0 },
    uTime: { value: 0 },
    uDrift: { value: new THREE.Vector2() },
    uStarTurn: { value: new THREE.Matrix3() },
    uNoise: { value: noise },
  };
  const geometry = new THREE.BoxGeometry(2, 2, 2);
  const make = (mirror: boolean) =>
    new THREE.ShaderMaterial({
      name: mirror ? "sky-mirror" : "sky",
      uniforms: u,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: mirror ? { SKY_ENV: "" } : {},
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
  const material = make(false);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  // after everything solid, so that only the pixels left open pay for the clouds; before anything see-through
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;

  const mirrorMaterial = make(true);
  const mirror = new THREE.Scene();
  const mirrorMesh = new THREE.Mesh(geometry, mirrorMaterial);
  mirrorMesh.frustumCulled = false;
  mirror.add(mirrorMesh);

  return {
    mesh,
    mirror,
    u,
    dispose() {
      geometry.dispose();
      material.dispose();
      mirrorMaterial.dispose();
      noise.dispose();
    },
  };
}
