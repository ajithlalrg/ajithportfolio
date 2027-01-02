/**
 * The one material all street furniture shares: the standard lit one, with the tint and the signs of each piece,
 * lamps that come on at night, traffic lights, and leaves that move in the wind.
 */
import * as THREE from "three";
import { canvas2d } from "../draw";
import { seeded } from "../util";

export interface StreetMaterial {
  material: THREE.MeshStandardMaterial;
  time: { value: number };
  night: { value: number };
  /** 0 calm .. 1 storm */
  wind: { value: number };
  dispose(): void;
}

/** A picture of leaves that repeats without a seam: layer upon layer of small blades, the lighter ones on top. */
function leafTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, c] = canvas2d(size, size);
  const rng = seeded(5150);
  c.fillStyle = "#2c2c2c";
  c.fillRect(0, 0, size, size);
  const LEAVES = 620;
  for (let i = 0; i < LEAVES; i++) {
    const t = i / LEAVES;
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * Math.PI * 2;
    const long = 9 + rng() * 9;
    const tone = Math.round(70 + t * 120 + rng() * 55);
    c.fillStyle = `rgb(${tone},${tone},${tone})`;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -20 || x + ox > size + 20 || y + oy < -20 || y + oy > size + 20) continue;
        c.beginPath();
        c.ellipse(x + ox, y + oy, long, long * 0.42, a, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 2;
  return texture;
}

/** rects: where each picture lies in the sheet of signs, as left, bottom, width and height in 0..1. */
export function createStreetMaterial(signs: THREE.Texture, rects: THREE.Vector4[]): StreetMaterial {
  const time = { value: 0 };
  const night = { value: 0 };
  const wind = { value: 0.3 };
  const leaves = leafTexture();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSigns: { value: signs }, uLeaves: { value: leaves }, uRects: { value: rects }, uTime: time, uNight: night, uWind: wind });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec4 aFx;
        attribute vec3 iTint;
        attribute vec2 iData;
        uniform vec4 uRects[${rects.length}];
        uniform float uTime;
        uniform float uWind;
        uniform float uNight;
        varying vec3 vSign;
        varying float vGlow;
        varying vec4 vLeaf;
        varying vec3 vLeafN;`,
      )
      .replace(
        "#include <color_vertex>",
        /* glsl */ `#include <color_vertex>
        vColor.rgb *= mix(vec3(1.0), iTint, aFx.x);
        // tinted and moving in the wind: that is foliage
        vLeaf = vec4(position, step(0.001, aFx.z) * aFx.x);
        vLeafN = normal;
        vec4 sRect = vec4(0.0);
        float sPick = aFx.w > 1.5 ? iData.y : iData.x;
        vSign = vec3(0.0);
        if (aFx.w > 0.5 && sPick >= 0.0) {
          sRect = uRects[int(sPick + 0.5)];
          vSign = vec3(sRect.xy + uv * sRect.zw, 1.0);
        }
        if (aFx.y > 19.5) vGlow = abs(aFx.y - 20.0 - iData.x) < 0.5 ? 3.6 : 0.02;
        else if (aFx.y > 9.5) vGlow = 3.4 * step(0.5, fract(uTime * 1.1 + position.x * 0.37 + instanceMatrix[3].x * 0.13));
        else vGlow = aFx.y * mix(0.06, 3.0, uNight);
        // a lamp that was knocked over is out
        if (iData.y < -1.5) vGlow *= 0.01;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        // a piece without this sign: its panel is folded away
        if (aFx.w > 0.5 && sPick < 0.0) transformed = vec3(0.0);
        if (aFx.z > 0.0) {
          float sPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
          float sBlow = sin(uTime * 1.3 + sPhase) + 0.5 * sin(uTime * 3.1 + sPhase * 2.0 + position.x * 1.7 + position.y);
          transformed.x += sBlow * aFx.z * (0.35 + uWind);
          transformed.z += sin(uTime * 1.7 + sPhase + position.z) * aFx.z * (0.25 + uWind) * 0.7;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        uniform sampler2D uSigns;
        varying vec3 vSign;
        varying float vGlow;
        varying vec4 vLeaf;
        varying vec3 vLeafN;
        uniform sampler2D uLeaves;
        /** The picture of leaves, laid on from whichever side the surface faces most. */
        float sLeaves(vec3 p, vec3 n) {
          n = abs(n);
          vec2 at = n.y > n.x && n.y > n.z ? p.xz : (n.x > n.z ? p.zy : p.xy);
          return texture2D(uLeaves, at * 0.8).r;
        }`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        if (vSign.z > 0.99) diffuseColor.rgb = texture2D(uSigns, vSign.xy).rgb;
        if (vLeaf.w > 0.5) {
          // a crown that the camera is in, or right behind, thins out: the view of the street is worth more than its leaves
          float sNear = smoothstep(2.0, 5.0, length(vViewPosition));
          if (sNear < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > sNear) discard;
          float sLeaf = sLeaves(vLeaf.xyz, vLeafN);
          // gaps show along the rim, so that a crown has a leafy edge and not a smooth one
          if (abs(dot(normalize(vNormal), normalize(vViewPosition))) < 0.5 - sLeaf * 0.8) discard;
          diffuseColor.rgb *= 0.34 + 1.25 * sLeaf;
        }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;");
  };
  material.customProgramCacheKey = () => "deadline-street";
  return { material, time, night, wind, dispose: () => (material.dispose(), leaves.dispose()) };
}
