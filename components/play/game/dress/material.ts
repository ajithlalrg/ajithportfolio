/**
 * The one material every building is drawn with. It is the standard lit material with a few lines added:
 *
 * - The picture comes from a stack of layers (walls, windows, doors...) and, for signs, from a second stack.
 *   Its alpha says what a texel is: 1 is wall (tinted by the vertex colour), 0.5 is trim (its own colour), 0 is glass.
 * - Glass is shiny, mirrors a little of the sky, and at night each pane decides for itself whether its light is on:
 *   a few change their mind now and then.
 * - The fourth info byte makes a surface glow: neon edges and beacons in their own colour, signs in the colours drawn on them.
 */
import * as THREE from "three";

export interface FacadeMaterial {
  material: THREE.MeshStandardMaterial;
  /** seconds, for the windows that change and the beacons that blink */
  time: { value: number };
  /** 0 by day .. 1 at night */
  night: { value: number };
  /** what the glass mirrors */
  sky: { value: THREE.Color };
  dispose(): void;
}

export function createFacadeMaterial(facade: THREE.DataArrayTexture, signs: THREE.DataArrayTexture, tintFrom: number): FacadeMaterial {
  const time = { value: 0 };
  const night = { value: 0 };
  const sky = { value: new THREE.Color("#9fc4ff") };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFacade = { value: facade };
    shader.uniforms.uSigns = { value: signs };
    shader.uniforms.uTime = time;
    shader.uniforms.uNight = night;
    shader.uniforms.uSky = sky;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aInfo;\nvarying vec2 vFUv;\nvarying vec4 vInfo;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFUv = uv;\nvInfo = aInfo;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray uFacade;
        uniform sampler2DArray uSigns;
        uniform float uTime;
        uniform float uNight;
        uniform vec3 uSky;
        varying vec2 vFUv;
        varying vec4 vInfo;
        float dHash(vec2 p) {
          p = fract(p * vec2(0.1031, 0.1030));
          p += dot(p, p.yx + 33.33);
          return fract((p.x + p.y) * p.x);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        float dLayer = floor(vInfo.x * 255.0 + 0.5);
        float dMode = floor(vInfo.w * 255.0 + 0.5);
        bool dSign = dMode > 200.5;
        vec4 dTex = dSign ? texture(uSigns, vec3(vFUv, dLayer)) : texture(uFacade, vec3(vFUv, dLayer));
        vec3 dVc = pow(vColor.rgb, vec3(2.2));
        float dWall = smoothstep(0.5, 0.95, dTex.a);
        float dGlass = dSign ? 0.0 : 1.0 - smoothstep(0.05, 0.5, dTex.a);
        // from layer ${tintFrom} on the glass itself takes the colour of the building: the towers
        float dTint = max(dWall, dGlass * step(${tintFrom.toFixed(1)} - 0.5, dLayer));
        diffuseColor.rgb *= mix(dTex.rgb, dTex.rgb * dVc, dTint);`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, dGlass);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.25, dGlass);")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        if (dGlass > 0.001) {
          vec2 dCell = floor(vFUv * 2.0);
          float dSeed = vInfo.y * 255.0;
          float h1 = dHash(dCell + dSeed * 1.37);
          float h2 = dHash(dCell * 1.31 + dSeed * 0.71 + 11.0);
          // one pane in eight throws the dice again every so often
          float slot = floor(uTime * 0.11 + h2 * 40.0);
          float h3 = dHash(dCell + slot * 3.1 + dSeed);
          float dice = h2 > 0.875 ? h3 : h1;
          // whole floors differ: one is working late, the next went home
          float dFloor = dHash(vec2(dCell.y * 0.73 + 3.0, dSeed * 2.1 + 7.0));
          float share = vInfo.z * uNight * (vInfo.z > 0.9 ? 1.0 : 0.3 + 1.2 * dFloor * dFloor);
          float on = step(dice, share) * step(0.004, vInfo.z);
          vec3 lamp = h2 < 0.6 ? vec3(1.0, 0.72, 0.4) : (h2 < 0.86 ? vec3(0.75, 0.88, 1.0) : mix(vec3(1.0, 0.4, 0.72), vec3(0.35, 0.9, 1.0), step(0.5, h1)));
          float lum = dot(dTex.rgb, vec3(0.3333));
          float dBright = dHash(dCell.yx + dSeed);
          totalEmissiveRadiance += lamp * on * dGlass * (0.2 + 0.5 * lum) * (0.3 + 0.9 * dBright * dBright);
          float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
          totalEmissiveRadiance += uSky * dGlass * (0.1 + 0.55 * fres) * (1.0 - on * 0.8);
        }
        if (dSign) {
          totalEmissiveRadiance += diffuseColor.rgb * ((dMode - 200.0) / 25.0) * mix(0.1, 2.6, uNight);
        } else if (dMode > 0.5) {
          float blink = dMode > 100.5 ? step(0.5, fract(uTime * 0.7 + vInfo.y * 9.0)) : 1.0;
          float k = (dMode > 100.5 ? dMode - 100.0 : dMode) / 50.0;
          totalEmissiveRadiance += dVc * k * blink * mix(0.45, 3.2, uNight);
        }`,
      );
  };
  material.customProgramCacheKey = () => `dress-facade-${tintFrom}`;
  return {
    material,
    time,
    night,
    sky,
    dispose: () => material.dispose(),
  };
}
