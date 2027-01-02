/**
 * The final picture. At medium and high the scene is drawn into a buffer that can hold light brighter than white;
 * what is brighter than 1.0 is blurred into a glow at falling sizes (cheap: it never runs at full size), and one
 * grading pass puts it all together: glow, speed blur, tone mapping, contrast, colour, vignette, flash and fade.
 * Then the edges are smoothed. At low the scene goes straight to the screen.
 *
 * Full-size passes after the scene: 2 at medium (grade, FXAA), 4 at high (grade, three of SMAA).
 */
import * as THREE from "three";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import type { Game, PostApi, Quality } from "../types";
import { clamp01, damp } from "../util";

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Scene to half size: keeps only what is brighter than the threshold, so that nothing ordinary glows. */
const BRIGHT = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 bright(vec2 uv) {
  vec3 c = texture2D(tMap, uv).rgb;
  float peak = max(c.r, max(c.g, c.b));
  float soft = clamp(peak - uThreshold + 0.25, 0.0, 0.5);
  float over = max(soft * soft, peak - uThreshold);
  // the brighter, the less of the extra is kept: a neon tube and a lamp glow alike, and the sun, or its glint
  // on a pane of glass, cannot set the whole screen alight
  over = over / (1.0 + 0.55 * over);
  return c * (over / max(peak, 0.0001));
}
void main() {
  vec2 t = uTexel;
  vec3 a = bright(vUv + t * vec2(-2.0, 2.0));
  vec3 b = bright(vUv + t * vec2(0.0, 2.0));
  vec3 c = bright(vUv + t * vec2(2.0, 2.0));
  vec3 d = bright(vUv + t * vec2(-2.0, 0.0));
  vec3 e = bright(vUv);
  vec3 f = bright(vUv + t * vec2(2.0, 0.0));
  vec3 g = bright(vUv + t * vec2(-2.0, -2.0));
  vec3 h = bright(vUv + t * vec2(0.0, -2.0));
  vec3 i = bright(vUv + t * vec2(2.0, -2.0));
  vec3 j = bright(vUv + t * vec2(-1.0, 1.0));
  vec3 k = bright(vUv + t * vec2(1.0, 1.0));
  vec3 l = bright(vUv + t * vec2(-1.0, -1.0));
  vec3 m = bright(vUv + t * vec2(1.0, -1.0));
  vec3 sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(sum, 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 t = uTexel;
  vec3 a = texture2D(tMap, vUv + t * vec2(-2.0, 2.0)).rgb;
  vec3 b = texture2D(tMap, vUv + t * vec2(0.0, 2.0)).rgb;
  vec3 c = texture2D(tMap, vUv + t * vec2(2.0, 2.0)).rgb;
  vec3 d = texture2D(tMap, vUv + t * vec2(-2.0, 0.0)).rgb;
  vec3 e = texture2D(tMap, vUv).rgb;
  vec3 f = texture2D(tMap, vUv + t * vec2(2.0, 0.0)).rgb;
  vec3 g = texture2D(tMap, vUv + t * vec2(-2.0, -2.0)).rgb;
  vec3 h = texture2D(tMap, vUv + t * vec2(0.0, -2.0)).rgb;
  vec3 i = texture2D(tMap, vUv + t * vec2(2.0, -2.0)).rgb;
  vec3 j = texture2D(tMap, vUv + t * vec2(-1.0, 1.0)).rgb;
  vec3 k = texture2D(tMap, vUv + t * vec2(1.0, 1.0)).rgb;
  vec3 l = texture2D(tMap, vUv + t * vec2(-1.0, -1.0)).rgb;
  vec3 m = texture2D(tMap, vUv + t * vec2(1.0, -1.0)).rgb;
  vec3 sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(sum, 1.0);
}`;

/** A smaller level spread back over the level above it (the blend is additive). */
const UP = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uGain;
varying vec2 vUv;
void main() {
  vec2 t = uTexel;
  vec3 sum = texture2D(tMap, vUv).rgb * 4.0;
  sum += (texture2D(tMap, vUv + vec2(t.x, 0.0)).rgb + texture2D(tMap, vUv - vec2(t.x, 0.0)).rgb + texture2D(tMap, vUv + vec2(0.0, t.y)).rgb + texture2D(tMap, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  sum += texture2D(tMap, vUv + t).rgb + texture2D(tMap, vUv - t).rgb + texture2D(tMap, vUv + vec2(t.x, -t.y)).rgb + texture2D(tMap, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(sum * (uGain / 16.0), 1.0);
}`;

const GRADE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uSpeed;
uniform float uFade;
uniform float uContrast;
uniform float uSaturation;
uniform float uVignette;
uniform float uSeed;
uniform vec4 uFlash;
varying vec2 vUv;
#include <common>
#include <tonemapping_pars_fragment>

float grain(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot(d, d);
  float noise = grain(gl_FragCoord.xy + uSeed);
  vec3 hdr;
  if (uSpeed > 0.004) {
    // speed: the picture streaks outwards from the middle, more towards the edges, and the middle stays sharp
    float pull = uSpeed * 0.085 * smoothstep(0.015, 0.4, r2);
    vec2 stepv = -d * pull / 8.0;
    vec2 uv = vUv + stepv * noise;
    hdr = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      hdr += texture2D(tScene, uv).rgb;
      uv += stepv;
    }
    hdr /= 8.0;
  } else {
    hdr = texture2D(tScene, vUv).rgb;
  }
  hdr += texture2D(tBloom, vUv).rgb * uBloom;

  vec3 c = ACESFilmicToneMapping(hdr);
  c = sRGBTransferOETF(vec4(c, 1.0)).rgb;

  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  c *= 1.0 - (uVignette + uSpeed * 0.18) * smoothstep(0.12, 0.62, r2);

  // paused or knocked out: the colour drains and the light goes down
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(0.8, 0.88, 1.0) * grey * 0.42, uFade);

  c = mix(c, uFlash.rgb, uFlash.a);
  c += (noise - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/** The low setting has no passes: a flash or a fade is a tinted sheet over the finished picture. */
const SHEET = /* glsl */ `
uniform vec4 uColor;
varying vec2 vUv;
void main() {
  gl_FragColor = uColor;
}`;

/** True when the picture goes straight to the screen, with no passes: the low setting, or a device that cannot hold bright light in a buffer. */
export function drawsDirect(g: Game): boolean {
  const r = g.renderer;
  const canFloat = r.capabilities.isWebGL2 && (r.extensions.has("EXT_color_buffer_float") || r.extensions.has("EXT_color_buffer_half_float"));
  return g.quality.level === "low" || !canFloat;
}

/**
 * The same curve the renderer and the grading pass put every colour through, for a colour that skips it.
 * three.js mixes fog in after tone mapping when it draws straight to the screen, so there the fog colour has to
 * arrive already mapped, or the haze would not match the sky it is meant to melt into.
 */
export function toneMap(c: THREE.Color, exposure: number): THREE.Color {
  const k = exposure / 0.6;
  const r = c.r * k;
  const g = c.g * k;
  const b = c.b * k;
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const x = fit(0.59719 * r + 0.35458 * g + 0.04823 * b);
  const y = fit(0.076 * r + 0.90834 * g + 0.01566 * b);
  const z = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  c.r = clamp01(1.60475 * x - 0.53108 * y - 0.07367 * z);
  c.g = clamp01(-0.10208 * x + 1.10813 * y - 0.00605 * z);
  c.b = clamp01(-0.00327 * x - 0.07276 * y + 1.07602 * z);
  return c;
}

/** beforeDraw: called at the start of every frame's drawing, for whatever must follow the camera's final place. */
export function createPost(g: Game, beforeDraw: () => void): PostApi {
  const renderer = g.renderer;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // one triangle that covers the screen
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  triangle.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const quad = new THREE.Mesh(triangle);
  quad.frustumCulled = false;

  const flat = { depthTest: false, depthWrite: false, toneMapped: false, fog: false } as const;
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;

  const brightU = { tMap: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } };
  const bright = new THREE.ShaderMaterial({ name: "bloom-bright", uniforms: brightU, vertexShader: VERTEX, fragmentShader: BRIGHT, ...flat });
  const downU = { tMap: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2() } };
  const down = new THREE.ShaderMaterial({ name: "bloom-down", uniforms: downU, vertexShader: VERTEX, fragmentShader: DOWN, ...flat });
  const upU = { tMap: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1.1 } };
  const up = new THREE.ShaderMaterial({
    name: "bloom-up",
    uniforms: upU,
    vertexShader: VERTEX,
    fragmentShader: UP,
    ...flat,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
  const gradeU = {
    tScene: { value: null as THREE.Texture | null },
    tBloom: { value: black as THREE.Texture },
    uBloom: { value: 0 },
    uSpeed: { value: 0 },
    uFade: { value: 0 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.14 },
    uVignette: { value: 0.28 },
    uSeed: { value: 0 },
    uFlash: { value: new THREE.Vector4() },
    toneMappingExposure: { value: 1 },
  };
  const grade = new THREE.ShaderMaterial({ name: "grade", uniforms: gradeU, vertexShader: VERTEX, fragmentShader: GRADE, ...flat });
  const fxaaU = { tDiffuse: { value: null as THREE.Texture | null }, resolution: { value: new THREE.Vector2() } };
  const fxaa = new THREE.ShaderMaterial({ name: "fxaa", uniforms: fxaaU, vertexShader: VERTEX, fragmentShader: FXAAShader.fragmentShader, ...flat });
  const sheetU = { uColor: { value: new THREE.Vector4() } };
  const sheet = new THREE.ShaderMaterial({ name: "sheet", uniforms: sheetU, vertexShader: VERTEX, fragmentShader: SHEET, ...flat, transparent: true });

  let scene: THREE.WebGLRenderTarget | null = null;
  let ldr: THREE.WebGLRenderTarget | null = null;
  let levels: THREE.WebGLRenderTarget[] = [];
  let smaa: SMAAPass | null = null;
  let mode: "plain" | "fxaa" | "smaa" = "plain";
  let bloom = false;
  let width = 1;
  let height = 1;

  function free() {
    scene?.dispose();
    ldr?.dispose();
    for (const l of levels) l.dispose();
    scene = ldr = null;
    levels = [];
  }

  /** Makes the buffers for the current quality and size. */
  function build() {
    free();
    const q: Quality = g.quality;
    mode = drawsDirect(g) ? "plain" : q.level === "high" ? "smaa" : "fxaa";
    bloom = q.bloom && mode !== "plain";
    if (mode === "plain") return;
    scene = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    scene.texture.name = "post.scene";
    ldr = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    ldr.texture.name = "post.graded";
    if (bloom) {
      const count = q.level === "high" ? 6 : 5;
      let w = width;
      let h = height;
      for (let i = 0; i < count; i++) {
        w = Math.max(2, w >> 1);
        h = Math.max(2, h >> 1);
        const level = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
        level.texture.name = `post.glow${i}`;
        levels.push(level);
      }
    }
    if (mode === "smaa") {
      if (!smaa) {
        smaa = new SMAAPass();
        smaa.renderToScreen = true;
        // its edge buffer keeps last frame's edges unless it is wiped
        smaa.clear = true;
      }
      smaa.setSize(width, height);
    } else if (smaa) {
      smaa.dispose();
      smaa = null;
    }
    fxaaU.resolution.value.set(1 / width, 1 / height);
  }

  function pass(material: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, camera);
  }

  const flash = { color: new THREE.Color(), strength: 0, seconds: 1, age: 1 };
  const shown = new THREE.Color();
  let held = 0;
  let unPause: (() => void) | null = null;
  let unQuality: (() => void) | null = null;
  let paused = false;

  const api: PostApi = {
    speed: 0,
    fade: 0,
    start() {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      // the soft kind: three.js folded the old "soft" type into this one
      renderer.shadowMap.type = THREE.PCFShadowMap;
      // counted across the whole frame, passes and shadows included, so that renderer.info tells the truth
      renderer.info.autoReset = false;
      unPause = g.events.on("game:pause", (e) => (paused = e.paused));
      unQuality = g.events.on("quality:change", build);
      paused = g.paused;
      // the engine sized the canvas before this module existed
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      width = Math.max(2, Math.floor(size.x));
      height = Math.max(2, Math.floor(size.y));
      build();
    },
    resize(w, h, pixelRatio) {
      const nw = Math.max(2, Math.floor(w * pixelRatio));
      const nh = Math.max(2, Math.floor(h * pixelRatio));
      if (nw === width && nh === height) return;
      width = nw;
      height = nh;
      build();
    },
    flash(color, strength, seconds) {
      // a weak flash does not cut a strong one short
      const left = flash.strength * (1 - clamp01(flash.age / flash.seconds));
      if (strength < left) return;
      flash.color.set(color);
      flash.strength = clamp01(strength);
      flash.seconds = Math.max(0.02, seconds);
      flash.age = 0;
    },
    render() {
      const real = g.realDt;
      beforeDraw();
      renderer.info.reset();
      flash.age += real;
      const f = flash.age < flash.seconds ? flash.strength * (1 - flash.age / flash.seconds) ** 2 : 0;
      // the world greys out behind a menu or a card, without anyone having to ask
      held = damp(held, paused ? 0.5 : 0, 9, real);
      const fade = clamp01(Math.max(api.fade, held));
      const auto = renderer.autoClear;

      if (mode === "plain" || !scene || !ldr) {
        renderer.setRenderTarget(null);
        renderer.autoClear = true;
        renderer.render(g.scene, g.camera);
        if (fade > 0.004 || f > 0.004) {
          renderer.autoClear = false;
          if (fade > 0.004) {
            sheetU.uColor.value.set(0.02, 0.025, 0.05, fade * 0.62);
            pass(sheet, null);
          }
          if (f > 0.004) {
            shown.copy(flash.color).convertLinearToSRGB();
            sheetU.uColor.value.set(shown.r, shown.g, shown.b, f);
            pass(sheet, null);
          }
        }
        renderer.autoClear = auto;
        return;
      }

      renderer.autoClear = true;
      renderer.setRenderTarget(scene);
      renderer.render(g.scene, g.camera);
      renderer.autoClear = false;

      if (bloom && levels.length) {
        brightU.tMap.value = scene.texture;
        brightU.uTexel.value.set(1 / scene.width, 1 / scene.height);
        pass(bright, levels[0]);
        for (let i = 1; i < levels.length; i++) {
          downU.tMap.value = levels[i - 1].texture;
          downU.uTexel.value.set(1 / levels[i - 1].width, 1 / levels[i - 1].height);
          pass(down, levels[i]);
        }
        for (let i = levels.length - 2; i >= 0; i--) {
          upU.tMap.value = levels[i + 1].texture;
          upU.uTexel.value.set(1 / levels[i + 1].width, 1 / levels[i + 1].height);
          pass(up, levels[i]);
        }
        gradeU.tBloom.value = levels[0].texture;
        gradeU.uBloom.value = 0.62;
      } else {
        gradeU.tBloom.value = black;
        gradeU.uBloom.value = 0;
      }

      gradeU.tScene.value = scene.texture;
      gradeU.toneMappingExposure.value = renderer.toneMappingExposure;
      gradeU.uSpeed.value = clamp01(api.speed);
      gradeU.uFade.value = fade;
      gradeU.uSeed.value = (g.frame % 61) * 7.3;
      shown.copy(flash.color).convertLinearToSRGB();
      gradeU.uFlash.value.set(shown.r, shown.g, shown.b, f);
      pass(grade, ldr);

      if (mode === "smaa" && smaa) {
        // it wipes its own buffers with whatever the clear colour is, and needs that to be nothing
        const alpha = renderer.getClearAlpha();
        renderer.getClearColor(shown);
        renderer.setClearColor(0x000000, 0);
        smaa.render(renderer, ldr, ldr, 0, false);
        renderer.setClearColor(shown, alpha);
      } else {
        fxaaU.tDiffuse.value = ldr.texture;
        pass(fxaa, null);
      }
      renderer.setRenderTarget(null);
      renderer.autoClear = auto;
    },
    dispose() {
      unPause?.();
      unQuality?.();
      free();
      smaa?.dispose();
      smaa = null;
      for (const m of [bright, down, up, grade, fxaa, sheet]) m.dispose();
      triangle.dispose();
      black.dispose();
      renderer.info.autoReset = true;
      renderer.toneMapping = THREE.NoToneMapping;
    },
  };
  return api;
}
